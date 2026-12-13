// ZoomZoom — timeline delle recensioni nella scheda immobile («Recensioni
// nel tempo»). Funzioni PURE, senza database: la rotta pubblica prepara i
// dati grezzi, questo modulo li trasforma, il client disegna l'SVG.
//
// PRIVACY (criterio di accettazione): un punto per recensione, posizionato
// per ANNO dell'esperienza (Experience.period è un anno), MAI per data
// esatta; nessun identificativo, nessun autore, nessuna data oltre l'anno.
// Se il periodo manca si usa l'anno di pubblicazione (sempre anno, mai il
// giorno): la posizione resta comunque a granularità annuale.

export type TimelinePoint = { year: number; score: number };

/** Anno di pubblicazione come fallback quando il periodo dell'esperienza
 *  manca: SI TORNA SEMPRE E SOLO L'ANNO, mai la data esatta. */
export function fallbackYear(iso: string | Date): number {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.getUTCFullYear();
}

/** Costruisce i punti della timeline: uno per recensione pubblicata,
 *  all'anno dell'esperienza quando c'è, altrimenti all'anno di
 *  pubblicazione. Uscita ordinata per anno (i punti dello stesso anno
 *  restano sfalsati in verticale nel disegno, qui si conserva l'ordine). */
export function buildTimelinePoints(
  items: Array<{ year: number | null; createdAt: string | Date; score: number }>,
): TimelinePoint[] {
  const out: TimelinePoint[] = [];
  for (const it of items) {
    const year = Number.isFinite(it.year) && it.year != null
      ? Math.trunc(it.year as number)
      : fallbackYear(it.createdAt);
    // anni plausibili: fuori intervallo il punto tornerebbe comunque
    // all'anno di pubblicazione (dato comunque pubblico a livello anno)
    const y = year >= 1900 && year <= 2100 ? year : fallbackYear(it.createdAt);
    out.push({ year: y, score: it.score });
  }
  out.sort((a, b) => a.year - b.year || a.score - b.score);
  return out;
}

export type TimelineStats = {
  total: number;
  /** conteggi dei filtri: Tutte / Prima del X / Dal X (i punti dell'anno
   *  dell'intervento contano come «dopo»: l'intervento può cadere in
   *  qualunque mese di quell'anno) */
  counts: { all: number; before: number; after: number };
  /** medie per lato, solo se ogni lato ha abbastanza recensioni */
  beforeAvg: number | null;
  afterAvg: number | null;
  /** la frase «voto medio prima X → dopo Y» compare solo se ogni lato ha
   *  almeno minPerSide recensioni (default 3, configurabile dal back office) */
  showSplit: boolean;
};

/** Statistiche dei filtri «Tutte / Prima del / Dal» con la soglia minima
 *  per lato. lastInterventionYear nullo → nessun filtro prima/dopo. */
export function timelineStats(
  points: TimelinePoint[],
  lastInterventionYear: number | null,
  minPerSide: number,
): TimelineStats {
  const total = points.length;
  if (lastInterventionYear == null || total === 0) {
    return { total, counts: { all: total, before: 0, after: 0 }, beforeAvg: null, afterAvg: null, showSplit: false };
  }
  const before = points.filter(p => p.year < lastInterventionYear);
  const after = points.filter(p => p.year >= lastInterventionYear);
  const avg = (arr: TimelinePoint[]) => arr.length
    ? Math.round((arr.reduce((a, p) => a + p.score, 0) / arr.length) * 10) / 10
    : null;
  const min = Math.max(1, Math.trunc(minPerSide) || 1);
  return {
    total,
    counts: { all: total, before: before.length, after: after.length },
    beforeAvg: avg(before),
    afterAvg: avg(after),
    showSplit: before.length >= min && after.length >= min,
  };
}

/** Etichetta sintetica dell'aria-label dell'SVG (accessibilità):
 *  un riepilogo, non l'elenco puntuale (che sta nella lista nascosta). */
export function timelineAriaLabel(
  points: TimelinePoint[],
  lastInterventionYear: number | null,
): string {
  if (!points.length) return "Nessuna recensione nel tempo.";
  const first = points[0].year;
  const last = points[points.length - 1].year;
  const mean = Math.round((points.reduce((a, p) => a + p.score, 0) / points.length) * 10) / 10;
  const base = `Grafico delle recensioni nel tempo: ${points.length} ${points.length === 1 ? "recensione" : "recensioni"} tra il ${first} e il ${last}, voto medio ${String(mean).replace(".", ",")} su 10.`;
  return lastInterventionYear != null
    ? `${base} Riferimento: ultimo intervento ${lastInterventionYear}.`
    : base;
}

/** Data ridotta al MESE per le recensioni altrui nel payload pubblico:
 *  nessuna data esatta di singole recensioni lascia il server (le proprie
 *  restano precise: servono alla finestra di rettifica dell'autore). */
export function monthFloorIso(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01T00:00:00.000Z`;
}
