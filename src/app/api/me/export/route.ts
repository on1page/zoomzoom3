// GET /api/me/export — esportazione dati personali (JSON). Esclude i segreti.
// Include anche il registro delle domande agli ex residenti (domande inviate,
// risposte ricevute/scritte, blocchi, disponibilità, crediti) e i propri
// contributi alla scheda tecnica degli immobili: tutto ciò che è personale
// sta nell'esportazione (cancellazione a cascata alla rimozione dell'utente).
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/server/auth";
import { handleError } from "@/lib/server/http";

export async function GET() {
  try {
    const user = await requireUser();
    const [exps, revs, reports, grants, questions, answers, blocksGiven, blocksGot, availability, credits, factConfirms, factDeclarations] = await Promise.all([
      db.experience.findMany({ where: { OR: [{ userId: user.id }, { requestedById: user.id }] } }),
      db.review.findMany({ where: { userId: user.id } }),
      db.report.findMany({ where: { reporterUserId: user.id } }),
      db.premiumGrant.findMany({ where: { userId: user.id }, orderBy: { grantedAt: "asc" } }),
      db.residentQuestion.findMany({ where: { askerId: user.id }, orderBy: { createdAt: "asc" } }),
      db.residentAnswer.findMany({ where: { responderId: user.id }, orderBy: { createdAt: "asc" } }),
      db.residentBlock.findMany({ where: { userId: user.id } }),
      db.residentBlock.findMany({ where: { blockedUserId: user.id } }),
      db.residentAvailability.findMany({ where: { userId: user.id } }),
      db.creditEntry.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } }),
      db.buildingFactConfirm.findMany({ where: { userId: user.id }, include: { fact: { select: { entityId: true, kind: true, year: true } } } }),
      db.buildingFact.findMany({ where: { createdById: user.id }, select: { entityId: true, kind: true, year: true, label: true, createdAt: true } }),
    ]);
    const payload = {
      esportatoIl: new Date().toISOString(),
      profilo: {
        email: user.email, pseudonimo: user.nickname, registrazione: user.createdAt,
        ruolo: user.role, due_fattori: user.totpEnabled,
        premium_attivo_fino_a: user.premiumUntil,
      },
      nota: "Il segreto 2FA non è incluso per sicurezza.",
      esperienze: exps, recensioni: revs, segnalazioni: reports,
      premium_concessioni: grants,
      domande_ex_residenti: questions,
      risposte_ex_residenti: answers,
      blocchi_attivi: [...blocksGiven, ...blocksGot],
      disponibilita_a_rispondere: availability,
      registro_crediti: credits,
      scheda_tecnica: {
        conferme_dati: factConfirms,
        dati_dichiarati: factDeclarations,
      },
    };
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="zoomzoom-dati-${user.nickname.replace(/[^a-z0-9]/gi, "-").toLowerCase()}.json"`,
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
