// GET /api/cron/resident-contact — manutenzione periodica del blocco
// «Chiedi a chi ci ha vissuto» (pianificato ogni ora da Vercel Cron,
// vercel.json). Protetto da CRON_SECRET come gli altri job; senza segreto
// la rotta resta spenta. Le stesse scope girano pigramente quando gli
// utenti aprono le proprie pagine, così il cron è ridondanza, non dipendenza.
//   1. scadenze: domande aperte oltre 7 giorni senza risposte → credito
//      restituito automaticamente (idempotente);
//   2. notifiche maturate: email raggruppata una sola volta per consegna;
//   3. retention configurabile: conversazioni scadute eliminate.
import { NextResponse } from "next/server";
import { getSettings } from "@/lib/server/settings";
import { sweepExpiredQuestions, sweepDueNotifications, applyRetention } from "@/lib/server/resident-contact";
import { handleError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return NextResponse.json({ ok: false, error: "Job non configurato: manca CRON_SECRET." }, { status: 503 });
    }
    const auth = req.headers.get("authorization") || "";
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ ok: false, error: "Non autorizzato." }, { status: 401 });
    }
    const settings = await getSettings();
    if (!settings.residentContactEnabled) {
      return NextResponse.json({ ok: true, skipped: "Blocco ex residenti disattivato nelle impostazioni." });
    }
    const refunded = await sweepExpiredQuestions();
    const notified = await sweepDueNotifications();
    const purged = await applyRetention();
    return NextResponse.json({ ok: true, refunded, notified, purged });
  } catch (e) {
    return handleError(e);
  }
}
