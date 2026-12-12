// GET /api/cron/coverage — rinfresco periodico della copertura dei servizi
// (importazione OpenStreetMap/Overpass per le zone del catalogo). Pianificato
// ogni giorno da Vercel Cron (vercel.json, ore 04:07 UTC, fuori dai picchi).
// Protetto da CRON_SECRET come gli altri job. POCHE zone per esecuzione
// (15) per rispettare le quote del servizio pubblico Overpass: il catalogo
// si rinfresca a rotazione, le più vecchie prima.
import { NextResponse } from "next/server";
import { refreshStaleCoverages } from "@/lib/server/zone-context";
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
    const stats = await refreshStaleCoverages(15);
    return NextResponse.json({ ok: true, ...stats });
  } catch (e) {
    return handleError(e);
  }
}
