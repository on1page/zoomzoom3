// GET /api/public/zone-context?zone=<id> — contesto della zona per la
// scheda della mappa ridisegnata: copertura reale dei servizi entro 500 m
// (importazione OpenStreetMap/Overpass con cache nel database) per ogni
// indicatore della categoria zone. È l'endpoint che sostituisce il modulo
// dimostrativo coverage-demo: stesso contratto UI, dati veri.
//
// PRIVACY: nessun dato personale in gioco — si interrogano punti di
// interesse pubblici intorno al CENTRO del comune presente nel catalogo,
// mai la posizione dell'utente. Risposta con i soliti limiti:
//  - zona assente → 404;
//  - rate limiting 10 richieste/minuto per IP (le interrogazioni Overpass
//    sono poche: una per zona, condivisa tra richieste simultanee);
//  - importazione non riuscita → indicatori con value null e nota esplicita,
//    MAI un valore di fantasia.
import { NextRequest, NextResponse } from "next/server";
import { getCategories } from "@/lib/server/categories";
import { zoneContext } from "@/lib/server/zone-context";
import { clientIp, rateLimit, sweepRateLimits } from "@/lib/server/rate-limit";
import { handleError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(`zone-context:${clientIp(req)}`, 10, 60);
    sweepRateLimits();
    if (!rl.ok) {
      return NextResponse.json(
        { ok: false, error: "Troppe richieste: riprova tra qualche secondo." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
      );
    }
    const zoneId = String(req.nextUrl.searchParams.get("zone") || "").trim();
    if (!zoneId || zoneId.length > 80) {
      return NextResponse.json({ ok: false, error: "Serve l'id della zona: ?zone=…" }, { status: 400 });
    }
    const criteriaList = (await getCategories()).find(c => c.id === "zona")?.criteria || [];
    const ctx = await zoneContext(zoneId, criteriaList);
    if (!ctx) {
      return NextResponse.json({ ok: false, error: "Zona non trovata." }, { status: 404 });
    }
    return NextResponse.json({
      ok: true,
      zone: zoneId,
      imported: ctx.imported,
      coverage: ctx.coverage,
      notice: "Copertura reale dei servizi entro 500 m dal centro del comune (OpenStreetMap). Nessun dato personale: solo punti di interesse pubblici.",
    });
  } catch (e) {
    return handleError(e);
  }
}
