// POST /api/resident-contact — azioni del blocco «Chiedi a chi ci ha
// vissuto» (dietro l'impostazione residentContactEnabled, default SPENTA:
// con l'impostazione spenta TUTTE le azioni rispondono 404 e il blocco
// non compare sulla scheda).
//
//   question        → crea la domanda (1 credito, fasce fisse, screening),
//                     con destinatario: residents (ex residenti) o owner
//   availability    → opt-in/out «disponibile a rispondere» per una scheda
//                     dove l'utente ha pubblicato un'indagine
//   accept|refuse|ignore → gestione di una consegna da parte del destinatario
//   answer          → risposta privata (etichetta di ruolo, mai il nome),
//                     con opzione «pubblica anche sulla scheda»
//   block           → blocca chi chiede (e rifiuta la consegna corrente)
//   report-question → segnalazione della domanda da parte di un destinatario
//   report-answer   → segnalazione di una risposta da parte di chi ha chiesto
//
// PRIVACY: nessuna risposta espone identità (né destinatari né autori);
// i conteggi per fascia non vengono MAI comunicati a chi chiede.
import { NextResponse } from "next/server";
import { getSettings } from "@/lib/server/settings";
import { requireUser } from "@/lib/server/auth";
import {
  createQuestion, setAvailability, acceptDelivery, refuseDelivery, ignoreDelivery,
  answerQuestion, blockAskerFromQuestion, reportQuestion, reportAnswer,
} from "@/lib/server/resident-contact";
import { guard, handleError, fail, assertSameOrigin } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type Body = {
  action?: string;
  entityId?: string;
  band?: unknown;
  text?: unknown;
  addressee?: unknown; // residents | owner
  deliveryId?: string;
  answerId?: string;
  reason?: string;
  publishOnCard?: boolean;
  optIn?: boolean;
};

export async function POST(req: Request) {
  try {
    // con l'impostazione spenta l'API non esiste: 404 (criterio di accettazione)
    const settings = await getSettings();
    if (!settings.residentContactEnabled) {
      return fail("Funzione non attiva su questa piattaforma.", 404);
    }
    assertSameOrigin(req);
    const user = await requireUser();
    const p = (await req.json().catch(() => ({}))) as Body;

    switch (p.action) {
      case "question": {
        guard(req, "resident-question", 5, 3600);
        if (!p.entityId) return fail("Scheda mancante.");
        const res = await createQuestion({
          userId: user.id,
          entityId: String(p.entityId),
          band: p.band,
          text: p.text,
          addressee: p.addressee,
        });
        if (!res.ok) return fail(res.error, res.code ?? 400);
        return NextResponse.json({ ok: true, credits: res.credits });
      }
      case "availability": {
        guard(req, "resident-availability", 30, 3600);
        if (!p.entityId) return fail("Scheda mancante.");
        const res = await setAvailability({ userId: user.id, entityId: String(p.entityId), optIn: !!p.optIn });
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "accept": {
        guard(req, "resident-delivery", 40, 3600);
        const res = await acceptDelivery(user.id, String(p.deliveryId || ""));
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "refuse": {
        guard(req, "resident-delivery", 40, 3600);
        const res = await refuseDelivery(user.id, String(p.deliveryId || ""));
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "ignore": {
        guard(req, "resident-delivery", 40, 3600);
        const res = await ignoreDelivery(user.id, String(p.deliveryId || ""));
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "block": {
        guard(req, "resident-delivery", 40, 3600);
        const res = await blockAskerFromQuestion(user.id, String(p.deliveryId || ""));
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "answer": {
        guard(req, "resident-answer", 20, 3600);
        const res = await answerQuestion({
          userId: user.id,
          deliveryId: String(p.deliveryId || ""),
          text: p.text,
          publishOnCard: p.publishOnCard,
        });
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "report-question": {
        guard(req, "resident-report", 20, 3600);
        const res = await reportQuestion(user.id, String(p.deliveryId || ""), String(p.reason || ""));
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      case "report-answer": {
        guard(req, "resident-report", 20, 3600);
        const res = await reportAnswer(user.id, String(p.answerId || ""), String(p.reason || ""));
        if (!res.ok) return fail(res.error!);
        return NextResponse.json({ ok: true });
      }
      default:
        return fail("Azione non riconosciuta.", 404);
    }
  } catch (e) {
    return handleError(e);
  }
}
