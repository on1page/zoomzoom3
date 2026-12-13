// ZoomZoom — contesto zona: copertura REALE dei servizi entro 500 m dal
// centro del comune, importata da OpenStreetMap (Overpass API) e messa in
// cache nel database (tabella ZoneCoverage). È l'endpoint dati promesso
// dal ridisegno della mappa: sostituisce il modulo dimostrativo
// coverage-demo.ts mantenendo lo STESSO contratto UI (valore 0–100 oppure
// null = «dato non disponibile», raggio/fonte/data/licenza dichiarati,
// badge «dato dimostrativo» solo se isDemo).
//
// COME SI CALCOLA (formula trasparente, nessun dato inventato):
//  - per ogni indicatore del catalogo zone con copertura PREVISTA esiste
//    un elenco di CATEGORIE di servizio (es. Trasporti: fermate di bus,
//    fermate di tram, stazioni ferroviarie, metro, noleggio bici, parcheggi
//    di scambio);
//  - una sola interrogazione Overpass per zona conta i punti di interesse
//    entro 500 m dal centro del COMUNE nel catalogo (mai la posizione di
//    una persona: qui non entrano dati personali, solo POI pubblici OSM);
//  - value = 100 × (categorie presenti con almeno 1 punto) / (categorie
//    previste): una percentuale di copertura leggibile, indipendente dalla
//    densità assoluta; found e categoriesJson dichiarano i conteggi.
//
// CATEGORIE NON PREVISTE PER SCELTA (contratto della scheda zona):
//  - «sicurezza» e «costi» non hanno copertura oggettiva da POI: restituiscono
//    null con fonte esplicita; in scheda si mostra solo la qualità percepita.
//  - i criteri del catalogo fuori mappa (aggiunti dal back office) cadono
//    anch'essi su null «copertura non prevista», finché la mappa non si estende.
//
// RISORSE E LIMITI (dichiarati onestamente):
//  - Overpass è un servizio pubblico con quote: mirror in failover, timeout
//    breve, importazione on demand al primo interessamento e cache in
//    database; il cron /api/cron/coverage rinfresca poche zone al giorno;
//  - se l'importazione non riesce, gli indicatori restituiscono value null
//    con nota «importazione non riuscita»: MAI un valore di fantasia;
//  - rate limiting per IP del chiamante (10 richieste/minuto).

import { db } from "@/lib/db";
import type { ZoneCoveragePayload } from "@/lib/map-criteria";

export const COVERAGE_RADIUS_M = 500;
// fonte e licenza dichiarate in scheda: uniche costanti, usate sia nel
// payload verso il client sia nelle righe messe in cache (colonne obbligatorie)
export const COVERAGE_SOURCE = "OpenStreetMap (Overpass): servizi entro 500 m dal centro";
export const COVERAGE_LICENSE = "© OpenStreetMap contributors (ODbL)";
const STALE_MS = 30 * 24 * 3600 * 1000; // 30 giorni
// timeout per singolo mirror: il failover è sequenziale, quindi nel caso
// peggiore (tutti i mirror lenti) l'importazione rinuncia dopo ~24 s e la
// scheda mostra «dato non disponibile» — mai un'attesa senza limite
const OVERPASS_TIMEOUT_MS = 8_000;

// endpoint Overpass in failover: il principale è quello ufficiale, gli
// altri sono mirror pubblici da provare in ordine quando il primo non
// risponde (nessuna chiave, servizio pubblico)
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

export type OverpassElement = { type: string; id: number; tags?: Record<string, string> };

/** Categoria di servizio: nome leggibile (mostrato nei conteggi, mai un
 *  nome di città) + regola di riconoscimento sui tag OSM dell'elemento. */
type CategoryRule = { name: string; match: (t: Record<string, string>) => boolean };

/** Regole per indicatore: l'ORDINE conta (le regole più specifiche prima,
 *  un elemento conta una sola volta, nella prima categoria che riconosce). */
const COVERAGE_RULES: Record<string, CategoryRule[]> = {
  trasporti: [
    { name: "fermate della metro", match: t => t.railway === "station" && t.station === "subway" },
    { name: "stazioni ferroviarie", match: t => (t.railway === "station" || t.railway === "halt") && t.station !== "subway" },
    { name: "fermate di tram", match: t => t.railway === "tram_stop" },
    { name: "fermate di bus", match: t => t.highway === "bus_stop" || (t.public_transport === "platform" && t.bus === "yes") },
    { name: "noleggio di bici", match: t => t.amenity === "bicycle_rental" },
    { name: "parcheggi di scambio", match: t => t.amenity === "parking" && t.park_ride === "yes" },
  ],
  verde: [
    { name: "parchi pubblici", match: t => t.leisure === "park" },
    { name: "giardini", match: t => t.leisure === "garden" },
    { name: "aree giochi", match: t => t.leisure === "playground" },
    { name: "boschi e aree naturali", match: t => t.landuse === "forest" || t.natural === "wood" },
  ],
  servizi: [
    { name: "scuole e asili", match: t => t.amenity === "school" || t.amenity === "kindergarten" },
    { name: "farmacie", match: t => t.amenity === "pharmacy" },
    { name: "medici e ambulatori", match: t => t.amenity === "doctors" || t.amenity === "clinic" },
    { name: "alimentari e supermercati", match: t => t.shop === "supermarket" || t.shop === "convenience" },
    { name: "uffici postali", match: t => t.amenity === "post_office" },
    { name: "biblioteche", match: t => t.amenity === "library" },
    { name: "centri sportivi", match: t => t.leisure === "sports_centre" || t.leisure === "fitness_centre" },
  ],
};

/** Indicatori con copertura NON prevista per scelta progettuale. */
const NO_COVERAGE = new Set(["sicurezza", "costi"]);

export function coverageCriterionKeys(): string[] {
  return Object.keys(COVERAGE_RULES);
}

/** Interrogazione Overpass per una zona: UNA sola union con tutti i filtri
 *  grezzi delle regole (il conteggio per categoria lo fa il parser), poi
 *  out tags: niente geometrie, il minimo di byte possibile. */
function overpassQuery(lat: number, lng: number, radiusM: number): string {
  const r = Math.round(radiusM);
  // i filtri coprono tutti i TAG usati dalle regole: node+way+relation
  const filters = [
    `[highway=bus_stop]`, `[public_transport=platform]`,
    `[railway~"^(tram_stop|station|halt)$"]`,
    `[amenity~"^(bicycle_rental|parking|school|kindergarten|pharmacy|doctors|clinic|post_office|library)$"]`,
    `[shop~"^(supermarket|convenience)$"]`,
    `[leisure~"^(park|garden|playground|sports_centre|fitness_centre)$"]`,
    `[landuse=forest]`, `[natural=wood]`,
  ];
  const union = filters.map(f => `nwr(around:${r},${lat},${lng})${f};`).join("\n");
  return `[out:json][timeout:10];\n(\n${union}\n);\nout tags;`;
}

/** Chiamata Overpass con failover sui mirror: restituisce gli elementi o
 *  null se nessun mirror risponde in tempo (nessun errore lanciato: il
 *  chiamante degrada onestamente su value null). */
export async function fetchOverpass(lat: number, lng: number, radiusM: number): Promise<OverpassElement[] | null> {
  const q = overpassQuery(lat, lng, radiusM);
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), OVERPASS_TIMEOUT_MS);
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: q }).toString(),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue; // prova il mirror successivo
      const json = (await res.json()) as { elements?: OverpassElement[] };
      return Array.isArray(json.elements) ? json.elements : [];
    } catch {
      // mirror non raggiungibile: si prova il prossimo
    }
  }
  return null;
}

/** Conta gli elementi per categoria di un indicatore: un elemento conta
 *  una sola volta, nella prima regola che lo riconosce (l'ordine delle
 *  regole mette prima le categorie più specifiche). Funzione pura: la
 *  collaudano i test con elementi campione. */
export function categorizeElements(
  elements: OverpassElement[], criterion: string
): { counts: Record<string, number>; found: number } {
  const rules = COVERAGE_RULES[criterion];
  if (!rules) return { counts: {}, found: 0 };
  const counts: Record<string, number> = {};
  let found = 0;
  for (const el of elements) {
    const t = el.tags || {};
    for (const rule of rules) {
      if (rule.match(t)) {
        counts[rule.name] = (counts[rule.name] || 0) + 1;
        found += 1;
        break;
      }
    }
  }
  return { counts, found };
}

/** Payload quando la copertura non è prevista per l'indicatore. */
function notPlanned(): ZoneCoveragePayload {
  return {
    value: null, radiusM: COVERAGE_RADIUS_M,
    source: "Copertura non prevista per questo indicatore",
    date: null, license: "—", isDemo: false,
  };
}

/** Payload quando l'importazione non è riuscita: MAI un valore inventato. */
function importFailed(): ZoneCoveragePayload {
  return {
    value: null, radiusM: COVERAGE_RADIUS_M,
    source: "OpenStreetMap (Overpass)",
    date: null, license: "© OpenStreetMap contributors (ODbL)",
    isDemo: false, note: "importazione non riuscita: riprova più tardi",
  };
}

/** Importa e salva la copertura di TUTTI gli indicatori previsti per una
 *  zona (una sola interrogazione Overpass, riusata per ogni indicatore). */
async function importZoneCoverage(zoneId: string): Promise<Map<string, ZoneCoveragePayload> | null> {
  const zone = await db.zone.findUnique({ where: { id: zoneId } });
  if (!zone) return null;
  // sonda di accessibilità della tabella delle coperture (P2021 = tabella
  // assente nel database, es. schema non applicato): meglio rendersene conto
  // PRIMA di interrogare Overpass, così non si sprecano quote per una
  // importazione che non può essere nemmeno salvata in cache
  try {
    await db.zoneCoverage.count({ where: { zoneId } });
  } catch (e) {
    console.error(`[zone-context] tabella ZoneCoverage non accessibile (schema non applicato al database?): ${(e as Error).message}`);
    return null; // importazione «non riuscita»: la scheda mostra il dato non disponibile, MAI un 500
  }
  const elements = await fetchOverpass(zone.gpsLat, zone.gpsLng, COVERAGE_RADIUS_M);
  if (elements == null) return null; // importazione non riuscita: nessun valore
  const out = new Map<string, ZoneCoveragePayload>();
  for (const crit of coverageCriterionKeys()) {
    const { counts, found } = categorizeElements(elements, crit);
    const total = COVERAGE_RULES[crit].length;
    const present = Object.keys(counts).length;
    const value = Math.round((100 * present) / total);
    out.set(crit, {
      value, radiusM: COVERAGE_RADIUS_M,
      source: COVERAGE_SOURCE,
      date: new Date().toISOString(),
      license: COVERAGE_LICENSE,
      isDemo: false,
    });
    try {
      await db.zoneCoverage.upsert({
        where: { zoneId_criterion: { zoneId, criterion: crit } },
        // source e license sono colonne OBBLIGATORIE dello schema (dichiarazione
        // di fonte e licenza sempre visibili in scheda): senza di loro l'upsert
        // fallisce a ogni giro e la cache non verrebbe mai scritta
        create: {
          zoneId, criterion: crit, value, found, categoriesJson: JSON.stringify(counts),
          source: COVERAGE_SOURCE, license: COVERAGE_LICENSE,
        },
        update: { value, found, categoriesJson: JSON.stringify(counts), fetchedAt: new Date() },
      });
    } catch (e) {
      // la cache è un'ottimizzazione: se un singolo salvataggio fallisce il
      // valore calcolato viene comunque restituito (importato, non cachato)
      console.error(`[zone-context] cache non scrivibile per ${zoneId}/${crit}: ${(e as Error).message}`);
    }
  }
  return out;
}

/** Un'importazione in corso per zona: le richieste simultanee per la
 *  stessa zona condividono la stessa interrogazione (rispetto delle quote
 *  Overpass, niente tempeste di richieste). */
const inFlight = new Map<string, Promise<Map<string, ZoneCoveragePayload> | null>>();

async function importZoneOnce(zoneId: string): Promise<Map<string, ZoneCoveragePayload> | null> {
  const pending = inFlight.get(zoneId);
  if (pending) return pending;
  const job = importZoneCoverage(zoneId).finally(() => { inFlight.delete(zoneId); });
  inFlight.set(zoneId, job);
  return job;
}

/** Contesto della zona per la scheda: per ogni indicatore del catalogo
 *  zone la copertura (reale, con cache), null dove non prevista. Zona
 *  assente → null (il chiamante risponde 404). */
export async function zoneContext(
  zoneId: string,
  criteriaList: Array<{ key: string; label: string }>,
): Promise<{ coverage: Record<string, ZoneCoveragePayload>; imported: boolean } | null> {
  const zone = await db.zone.findUnique({ where: { id: zoneId }, select: { id: true } });
  if (!zone) return null;

  // lettura della cache: se la tabella non è accessibile (schema non
  // applicato, P2021) la scheda degrada onestamente su «dato non
  // disponibile» con importazione non riuscita — MAI un 500 al browser
  let byCrit: Map<string, { criterion: string; value: number | null; radiusM: number; fetchedAt: Date; source: string; license: string }>;
  try {
    const cached = await db.zoneCoverage.findMany({ where: { zoneId } });
    byCrit = new Map(cached.map(c => [c.criterion, c]));
  } catch (e) {
    console.error(`[zone-context] cache non leggibile per ${zoneId} (schema non applicato al database?): ${(e as Error).message}`);
    return { coverage: coverageFor(criteriaList, new Map()), imported: false };
  }
  // serve un'importazione quando manca anche un solo indicatore previsto
  // (o la cache più recente è stantia): una sola interrogazione per zona
  const stale = coverageCriterionKeys().some(k => {
    const c = byCrit.get(k);
    return !c || Date.now() - c.fetchedAt.getTime() > STALE_MS;
  });
  if (stale) {
    const fresh = await importZoneOnce(zoneId);
    if (fresh) {
      return { coverage: coverageFor(criteriaList, fresh), imported: true };
    }
    // importazione non riuscita: si pubblica quello che c'è in cache (che
    // può essere tutto e nulla), con la nota esplicita per i mancanti
    return { coverage: coverageFor(criteriaList, byCrit), imported: false };
  }
  return { coverage: coverageFor(criteriaList, byCrit), imported: true };
}

/** Compone il payload per ogni indicatore del catalogo: previsti → dato;
 *  non previsti → null dichiarato; mancanti dopo un'importazione fallita →
 *  null con nota «importazione non riuscita». */
function coverageFor(
  criteriaList: Array<{ key: string; label: string }>,
  data: Map<string, { value: number | null; radiusM: number; fetchedAt: Date; source: string; license: string } | ZoneCoveragePayload>,
): Record<string, ZoneCoveragePayload> {
  const out: Record<string, ZoneCoveragePayload> = {};
  for (const c of criteriaList) {
    if (NO_COVERAGE.has(c.key)) { out[c.key] = notPlanned(); continue; }
    if (!COVERAGE_RULES[c.key]) { out[c.key] = notPlanned(); continue; }
    const row = data.get(c.key);
    if (!row) {
      // nessuna riga e importazione non riuscita (o dati ancora assenti):
      // «dato non disponibile» con la nota, mai un valore di fantasia
      out[c.key] = importFailed();
      continue;
    }
    out[c.key] = {
      value: row.value == null ? null : Math.max(0, Math.min(100, row.value)),
      radiusM: row.radiusM,
      source: row.source,
      date: row.fetchedAt instanceof Date ? row.fetchedAt.toISOString() : (row as ZoneCoveragePayload).date ?? null,
      license: row.license,
      isDemo: false,
    };
  }
  return out;
}

/** Rinfresca le coperture scadute (per il cron): prima le zone mai
 *  importate, poi quelle con la cache più vecchia; poche per esecuzione
 *  per rispettare le quote Overpass. Restituisce le statistiche del giro. */
export async function refreshStaleCoverages(limit = 15): Promise<{ ok: true; refreshed: number; zones: number }> {
  const zones = await db.zone.findMany({
    select: { id: true, coverages: { select: { criterion: true, fetchedAt: true } } },
    orderBy: { id: "asc" }, // ordine stabile, non casuale
  });
  const targets = zones
    .map(z => {
      const keys = coverageCriterionKeys();
      const times = z.coverages.map(c => c.fetchedAt.getTime());
      const oldest = times.length ? Math.min(...times) : 0; // mai importata → in cima
      const missing = keys.some(k => !z.coverages.some(c => c.criterion === k));
      const stale = !times.length || Date.now() - oldest > STALE_MS || missing;
      return { id: z.id, oldest, stale };
    })
    .filter(t => t.stale)
    .sort((a, b) => a.oldest - b.oldest)
    .slice(0, limit);
  let refreshed = 0;
  for (const t of targets) {
    const res = await importZoneOnce(t.id);
    if (res) refreshed += 1;
  }
  return { ok: true, refreshed, zones: targets.length };
}
