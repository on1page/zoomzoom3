// POST /api/entity/technical — contributi alla scheda tecnica di un
// immobile (anno di costruzione, ultimo intervento con tipo).
//   action=declare  → dichiara un dato mancante o conferma quello esistente
//   action=verify   → solo staff (admin.entities): marca «Verificato» con fonte
// Nessun dato personale nel payload di risposta. Rate limit anti-abuso.
import { NextResponse } from "next/server";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { auditLog } from "@/lib/server/audit";
import { declareOrConfirmFact, verifyFact } from "@/lib/server/technical";
import { guard, handleError, fail } from "@/lib/server/http";

export const dynamic = "force-dynamic";

type Body = {
  action?: "declare" | "verify";
  entityId?: string;
  kind?: string;
  year?: unknown;
  label?: unknown;
  source?: unknown;
};

export async function POST(req: Request) {
  try {
    guard(req, "entity-technical", 20, 3600);
    const user = await getCurrentUser();
    if (!user) return fail("Autenticazione necessaria.", 401);
    const p = (await req.json().catch(() => ({}))) as Body;
    const entityId = String(p.entityId || "").trim();
    if (!entityId) return fail("Scheda mancante.");

    if (p.action === "verify") {
      // verifica dello staff: richiede il permesso delle schede (admin.entities)
      if (!hasPerm(user.role, "admin.entities")) return fail("Permesso negato per il tuo ruolo.", 403);
      const res = await verifyFact({
        actorId: user.id,
        entityId,
        kind: String(p.kind || ""),
        year: p.year,
        label: p.label,
        source: p.source,
      });
      if (!res.ok) return fail(res.error);
      await auditLog({
        actorId: user.id, actorRole: user.role,
        action: `Scheda tecnica verificata (${res.fact.label ? `ultimo intervento ${res.fact.year}` : `anno di costruzione ${res.fact.year}`})`,
        targetType: "entity", targetId: entityId,
        reason: res.fact.source || "Verifica dello staff",
      });
      return NextResponse.json({ ok: true, fact: res.fact });
    }

    // dichiarazione / conferma della community
    const res = await declareOrConfirmFact({
      userId: user.id,
      entityId,
      kind: String(p.kind || ""),
      year: p.year,
      label: p.label,
    });
    if (!res.ok) return fail(res.error);
    return NextResponse.json({ ok: true, fact: res.fact });
  } catch (e) {
    return handleError(e);
  }
}
