// GET/POST /api/me/credits — crediti per le domande («Chiedi a chi ci ha
// vissuto» e «Chiedi al proprietario»).
//   GET  → saldo, registro movimenti, pacchetti in vendita, propri ordini
//   POST → apre un ordine di un pacchetto: pagamento con BONIFICO TRACCIATO
//          e causale-codice CRE-XXXXXX (come abbonamenti e perizie — K8);
//          alla registrazione dello staff nasce il movimento «purchase».
// Nessun circuito di pagamento automatico: Stripe resta l'evoluzione
// successiva, non un prerequisito.
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/server/auth";
import { getSettings } from "@/lib/server/settings";
import { creditBalance, creditHistory } from "@/lib/server/credits";
import { uniqueCreditCode } from "@/lib/server/perizie";
import { guard, readJson, handleError, fail } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/rate-limit";
import { sendMail } from "@/lib/server/mailer";
import { auditLog } from "@/lib/server/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireUser();
    const settings = await getSettings();
    const [balance, history, orders] = await Promise.all([
      creditBalance(user.id),
      creditHistory(user.id, 12),
      db.creditOrder.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    return NextResponse.json({
      ok: true,
      balance,
      packsEnabled: settings.creditPacksEnabled,
      packs: settings.creditPacks,
      payment: { iban: settings.platformIban, instructions: settings.paymentInstructions },
      history: history.map(h => ({ id: h.id, kind: h.kind, amount: h.amount, note: h.note, createdAt: h.createdAt.toISOString() })),
      orders: orders.map(o => ({
        id: o.id, packSlug: o.packSlug, packName: o.packName, credits: o.credits,
        priceCents: o.priceCents, code: o.code, status: o.status, paymentRef: o.paymentRef,
        createdAt: o.createdAt.toISOString(), creditedAt: o.creditedAt ? o.creditedAt.toISOString() : null,
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    if (!user.emailVerified) return fail("Conferma prima l'indirizzo email dal collegamento ricevuto via email.", 403);
    guard(req, "credit-order", 20, 3600);

    const settings = await getSettings();
    if (!settings.creditPacksEnabled) {
      return fail("La vendita di pacchetti di crediti è temporaneamente sospesa.", 403);
    }
    if (!settings.residentContactEnabled) {
      return fail("La funzione «Chiedi a chi ci ha vissuto» non è attiva su questa piattaforma: i crediti servono per le domande.", 403);
    }
    // anti-abuso: 5 ordini al giorno e massimo 3 ordini in attesa insieme
    const rl = rateLimit(`credit-order:${user.id}`, 5, 86400);
    if (!rl.ok) return fail("Hai già aperto 5 ordini nelle ultime 24 ore: riprova domani.", 429);
    const pending = await db.creditOrder.count({ where: { userId: user.id, status: "pending" } });
    if (pending >= 3) {
      return fail("Hai già 3 ordini in attesa di pagamento: attendi la registrazione o annullane qualcuno.", 429);
    }

    const p = await readJson<{ packSlug?: string }>(req);
    const pack = settings.creditPacks.find(x => x.slug === String(p.packSlug || ""));
    if (!pack) return fail("Pacchetto non disponibile: scegli uno dei pacchetti in elenco.", 400);

    const code = await uniqueCreditCode();
    const order = await db.creditOrder.create({
      data: {
        userId: user.id,
        packSlug: pack.slug,
        packName: pack.name,
        credits: pack.credits,
        priceCents: pack.priceCents,
        code,
      },
    });
    await auditLog({
      actorId: user.id, actorRole: user.role,
      action: "Ordine di crediti aperto",
      targetType: "creditOrder", targetId: order.id,
      reason: `pacchetto ${pack.name}: ${pack.credits} crediti per € ${(pack.priceCents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2 })}`,
      isDemo: user.isDemo,
    });

    // istruzioni di pagamento: causale-codice univoca per riconciliare il
    // bonifico (nessun circuito automatico — K8)
    void sendMail(
      user.email,
      `ZoomZoom — ordine ${pack.name}: istruzioni di pagamento`,
      `Hai aperto l'ordine del pacchetto ${pack.name} (${pack.credits} ${pack.credits === 1 ? "credito" : "crediti"} per le domande, € ${(pack.priceCents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2 })}).\nPer accreditarli salda con bonifico usando ESATTAMENTE questa causale: ${code}\nI crediti si accreditano quando lo staff registra il pagamento (di solito entro un giorno lavorativo).\nPuoi annullare l'ordine in ogni momento, finché è in attesa, dalla pagina «Crediti».`,
      [{ label: "La pagina dei crediti", href: "/#/crediti" }],
    );

    return NextResponse.json({
      ok: true,
      order: {
        id: order.id,
        packSlug: order.packSlug,
        packName: order.packName,
        credits: order.credits,
        priceCents: order.priceCents,
        code: order.code,
        status: order.status,
        createdAt: order.createdAt.toISOString(),
      },
      payment: {
        iban: settings.platformIban,
        instructions: settings.paymentInstructions,
        causale: `ZoomZoom Crediti ${code}`,
        importo: `€ ${(order.priceCents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2 })}`,
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
