// ZoomZoom — scheda tecnica degli immobili (anno di costruzione, ultimo
// intervento). Un dato attivo per scheda e per tipo: dichiarato dalla
// community, confermato dagli utenti, verificabile dallo staff con fonte.
// Nessun dato personale nelle API pubbliche: l'autore della dichiarazione
// resta lato server (e il legame si stacca alla cancellazione account).
import { db } from "@/lib/db";

export const FACT_KINDS = ["construction-year", "last-intervention"] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export type PublicFact = {
  year: number;
  label: string | null;
  status: "dichiarato" | "verificato";
  confirms: number;
  source: string | null;
};

export type TechnicalSheetPayload = {
  construction: PublicFact | null;
  lastIntervention: PublicFact | null;
  // per l'utente connesso: ha già contribuito (dichiarato o confermato)
  myContributed: { construction: boolean; lastIntervention: boolean };
};

const FACT_LABELS: Record<FactKind, string> = {
  "construction-year": "Anno di costruzione",
  "last-intervention": "Ultimo intervento",
};

export function factKindLabel(kind: string): string {
  return FACT_LABELS[kind as FactKind] || kind;
}

function toPublic(f: { year: number; label: string | null; status: string; confirmCount: number; source: string | null }): PublicFact {
  return {
    year: f.year,
    label: f.label,
    status: f.status === "verificato" ? "verificato" : "dichiarato",
    confirms: Math.max(0, f.confirmCount),
    source: f.source,
  };
}

/** Scheda tecnica pubblica di un immobile (nessun dato personale). */
export async function technicalSheetForEntity(entityId: string, userId: string | null): Promise<TechnicalSheetPayload> {
  const facts = await db.buildingFact.findMany({ where: { entityId } });
  const construction = facts.find(f => f.kind === "construction-year") ?? null;
  const lastIntervention = facts.find(f => f.kind === "last-intervention") ?? null;
  let myConstruction = false;
  let myIntervention = false;
  if (userId && (construction || lastIntervention)) {
    const mine = await db.buildingFactConfirm.findMany({
      where: { userId, fact: { entityId } },
      select: { factId: true },
    });
    const mineIds = new Set(mine.map(m => m.factId));
    if (construction) myConstruction = construction.createdById === userId || mineIds.has(construction.id);
    if (lastIntervention) myIntervention = lastIntervention.createdById === userId || mineIds.has(lastIntervention.id);
  }
  return {
    construction: construction ? toPublic(construction) : null,
    lastIntervention: lastIntervention ? toPublic(lastIntervention) : null,
    myContributed: { construction: myConstruction, lastIntervention: myIntervention },
  };
}

export type DeclareResult =
  | { ok: true; fact: PublicFact; mine: boolean }
  | { ok: false; error: string };

/** Dichiarazione o conferma di un dato tecnico da parte di un utente.
 *  - nessun dato → nasce «dichiarato» (0 conferme);
 *  - stesso valore → conferma (una sola per utente, mai sul proprio dato);
 *  - valore diverso → rifiutato, a meno che sia la correzione del proprio
 *    dato ancora senza conferme (auto-correzione pulita);
 *  - il tipo dell'ultimo intervento è obbligatorio (etichetta breve). */
export async function declareOrConfirmFact(p: {
  userId: string;
  entityId: string;
  kind: string;
  year: unknown;
  label?: unknown;
}): Promise<DeclareResult> {
  if (!FACT_KINDS.includes(p.kind as FactKind)) return { ok: false, error: "Tipo di dato non valido." };
  const kind = p.kind as FactKind;
  const currentYear = new Date().getUTCFullYear();
  const year = Math.trunc(Number(p.year));
  if (!Number.isFinite(year) || year < 1200 || year > currentYear + 1) {
    return { ok: false, error: `Anno non valido (1200–${currentYear + 1}).` };
  }
  let label: string | null = null;
  if (kind === "last-intervention") {
    label = String(p.label || "").trim().slice(0, 80);
    if (label.length < 3) return { ok: false, error: "Indica il tipo di intervento (es. «Impianti idraulici e serramenti»)." };
  }
  const entity = await db.entity.findUnique({ where: { id: p.entityId }, select: { id: true, status: true, categoryId: true } });
  if (!entity || entity.status !== "published") return { ok: false, error: "Scheda non trovata." };
  if (entity.categoryId !== "immobile") return { ok: false, error: "La scheda tecnica esiste solo per gli immobili." };

  const existing = await db.buildingFact.findUnique({ where: { entityId_kind: { entityId: p.entityId, kind } } });

  if (!existing) {
    const fact = await db.buildingFact.create({
      data: { entityId: p.entityId, kind, year, label, status: "dichiarato", confirmCount: 0, createdById: p.userId },
    });
    return { ok: true, fact: toPublic(fact), mine: true };
  }

  // stesso anno: conferma della community
  if (existing.year === year && (!label || existing.label === label)) {
    if (existing.createdById === p.userId) {
      return { ok: false, error: "Hai già dichiarato questo dato: lo vedono tutti nella scheda tecnica." };
    }
    const already = await db.buildingFactConfirm.findUnique({ where: { factId_userId: { factId: existing.id, userId: p.userId } } });
    if (already) return { ok: false, error: "Hai già confermato questo dato." };
    const [fact] = await db.$transaction([
      db.buildingFact.update({ where: { id: existing.id }, data: { confirmCount: { increment: 1 } } }),
      db.buildingFactConfirm.create({ data: { factId: existing.id, userId: p.userId } }),
    ]);
    return { ok: true, fact: toPublic(fact), mine: true };
  }

  // anno diverso: solo auto-correzione del proprio dato senza conferme
  if (existing.createdById === p.userId && existing.confirmCount === 0) {
    const fact = await db.buildingFact.update({
      where: { id: existing.id },
      data: { year, label: label ?? existing.label, status: "dichiarato", source: null, verifiedById: null, verifiedAt: null },
    });
    return { ok: true, fact: toPublic(fact), mine: true };
  }

  return {
    ok: false,
    error: `Esiste già ${factKindLabel(kind).toLowerCase()} nel ${existing.year}. Se è sbagliato, contesta l'associazione della scheda: la correzione passa dalla moderazione.`,
  };
}

/** Verifica dello staff: marca il dato «Verificato» con una fonte (es.
 *  visura, atto, documento d'archivio). Può correggere anno e tipo. */
export async function verifyFact(p: {
  actorId: string;
  entityId: string;
  kind: string;
  year?: unknown;
  label?: unknown;
  source?: unknown;
}): Promise<DeclareResult> {
  if (!FACT_KINDS.includes(p.kind as FactKind)) return { ok: false, error: "Tipo di dato non valido." };
  const kind = p.kind as FactKind;
  const currentYear = new Date().getUTCFullYear();
  const existing = await db.buildingFact.findUnique({ where: { entityId_kind: { entityId: p.entityId, kind } } });
  const year = p.year === undefined || p.year === null || p.year === ""
    ? existing?.year
    : Math.trunc(Number(p.year));
  if (!Number.isFinite(year as number) || (year as number) < 1200 || (year as number) > currentYear + 1) {
    return { ok: false, error: `Anno non valido (1200–${currentYear + 1}).` };
  }
  let label: string | null = existing?.label ?? null;
  if (kind === "last-intervention") {
    label = String(p.label ?? existing?.label ?? "").trim().slice(0, 80) || existing?.label || null;
    if (!label) return { ok: false, error: "Indica il tipo di intervento." };
  }
  const source = String(p.source || "").trim().slice(0, 120) || "Verifica documentale dello staff";
  const data = {
    year: year as number,
    label,
    status: "verificato",
    source,
    verifiedById: p.actorId,
    verifiedAt: new Date(),
  };
  const fact = existing
    ? await db.buildingFact.update({ where: { id: existing.id }, data })
    : await db.buildingFact.create({
        data: { entityId: p.entityId, kind, status: "verificato", confirmCount: 0, createdById: p.actorId, ...data },
      });
  return { ok: true, fact: toPublic(fact), mine: false };
}

/** Dati tecnici di tutte le schede per il back office (solo staff). */
export async function allTechnicalFacts(limit = 200) {
  return db.buildingFact.findMany({
    include: { entity: { select: { id: true, name: true, status: true } } },
    orderBy: { updatedAt: "desc" },
    take: limit,
  });
}
