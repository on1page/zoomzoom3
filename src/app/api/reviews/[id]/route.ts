// PUT /api/reviews/[id] — rettifica tracciata entro la finestra configurabile.
// Non sovrascrive la cronologia: aggiorna i campi e conserva data + motivo.
// DELETE /api/reviews/[id] — cancellazione diretta da parte dell'autore,
// sempre entro la stessa finestra di rettifica (dopo, si passa dalla
// moderazione: la cancellazione è una richiesta di dati personali, tracciata
// come le altre). Il contributo si porta via il suo Premio: il grant Premium
// legato alla recensione viene revocato (niente cicli scrivi-elimina-riscrivi
// per accumulare giorni) e la scadenza ricalcolata. Foto, voti, segnalazioni
// e riconoscimenti della recensione se ne vanno con lei (cascade dello
// schema); il ricorso di utilità resta ma si sgancia (reviewId → null).
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/server/auth";
import { getCategory } from "@/lib/server/categories";
import { validateReviewPayload, type ReviewPayload } from "@/lib/server/validation";
import { getSettings } from "@/lib/server/settings";
import { recomputePremiumUntil, revokePremiumForReview } from "@/lib/server/premium";
import { auditLog } from "@/lib/server/audit";
import { guard, readJson, handleError, fail } from "@/lib/server/http";

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const user = await requireUser();
    guard(req, "review-edit", 15, 3600);
    const rev = await db.review.findUnique({ where: { id } });
    if (!rev || rev.userId !== user.id) return fail("Recensione non trovata.", 404);
    if (rev.status !== "published") {
      return fail("La recensione non è modificabile in autonomia: è stata nascosta dalla moderazione. Scrivi dal modulo contatti per la procedura di correzione.", 409);
    }
    const settings = await getSettings();
    const days = (Date.now() - rev.createdAt.getTime()) / 86400000;
    if (days > settings.rettificaDays) {
      return fail(`Finestra di rettifica conclusa: puoi aggiornare autonomamente entro ${settings.rettificaDays} giorni. Dopo, le correzioni passano dalla moderazione.`, 409);
    }
    const p = await readJson<ReviewPayload & { updateReason?: string; showIdentity?: boolean }>(req);
    const reason = String(p.updateReason || "").trim();
    if (reason.length < 10) return fail("Indica il motivo della rettifica (almeno 10 caratteri).");
    const ent = await db.entity.findUnique({ where: { id: rev.entityId } });
    const cat = await getCategory(ent!.categoryId);
    if (!cat) return fail("Categoria non trovata.", 400);
    const val = validateReviewPayload(p, cat);
    if (!val.ok) return fail(val.error);

    await db.review.update({
      where: { id: rev.id },
      data: {
        score: val.score, criteriaJson: JSON.stringify(val.criteria),
        prosJson: JSON.stringify(val.pros), consJson: JSON.stringify(val.cons),
        priceAmount: val.price?.amount ?? null, priceUnit: val.price?.unit ?? null, priceKind: val.price?.kind ?? null,
        text: val.text, updatedAt: new Date(), updateReason: reason,
        // anche il flag privacy è rettificabile: scelta esplicita per singola recensione
        ...(typeof p.showIdentity === "boolean" ? { showIdentity: p.showIdentity } : {}),
      },
    });
    return NextResponse.json({ ok: true, entityId: rev.entityId });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const user = await requireUser();
    guard(req, "review-edit", 15, 3600);
    const rev = await db.review.findUnique({ where: { id } });
    if (!rev || rev.userId !== user.id) return fail("Recensione non trovata.", 404);
    if (rev.status !== "published") {
      return fail("La recensione non è eliminabile in autonomia: è stata nascosta dalla moderazione. Scrivi dal modulo contatti per la procedura di cancellazione.", 409);
    }
    const settings = await getSettings();
    const days = (Date.now() - rev.createdAt.getTime()) / 86400000;
    if (days > settings.rettificaDays) {
      return fail(`Finestra di rettifica conclusa: puoi eliminare autonomamente entro ${settings.rettificaDays} giorni dalla pubblicazione. Dopo, la cancellazione passa dalla moderazione (modulo contatti).`, 409);
    }

    // il Premium guadagnato con QUESTO contributo se ne va con il contributo:
    // revoca del grant e ricalcolo della scadenza (anti-frode sui cicli
    // scrivi → leggi → elimina → riscrivi)
    await revokePremiumForReview(rev.id, "Recensione eliminata dall'autore.");

    // la cancellazione è permanente: testo, criteri, foto (i byte compresi,
    // via cascade), voti e segnalazioni. L'esperienza dichiarata resta come
    // record dell'account (senza testo), come per le altre richieste dati.
    const entityId = rev.entityId;
    await db.review.delete({ where: { id: rev.id } });
    await recomputePremiumUntil(user.id);
    await auditLog({
      actorId: user.id, actorRole: user.role,
      action: "Recensione eliminata dall'autore",
      targetType: "review", targetId: rev.id,
      reason: `Eliminazione diretta entro la finestra di ${settings.rettificaDays} giorni.`,
      isDemo: rev.isDemo,
    });
    return NextResponse.json({ ok: true, entityId });
  } catch (e) {
    return handleError(e);
  }
}
