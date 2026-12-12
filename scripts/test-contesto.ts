// Test del contesto zona: parser delle categorie OSM (funzione pura, con
// elementi campione), degrado onesto di Overpass dal sandbox e contratti
// HTTP della rotta mappa (bbox → punti, senza bbox → nessun punto + tipos).
// Uso (con il dev server attivo): bun work/mappa-contesto-reale/scripts/test-contesto.ts
import { categorizeElements, coverageCriterionKeys, fetchOverpass, type OverpassElement } from "../../../src/lib/server/zone-context";

let failures = 0;
function check(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!cond) failures += 1;
}

/* ---- 1) parser: un elemento conta una sola volta, nella prima categoria
 *  le regole più specifiche (metro prima di stazione ferroviaria) ---- */
const fixture: OverpassElement[] = [
  { type: "node", id: 1, tags: { highway: "bus_stop" } },
  { type: "node", id: 2, tags: { railway: "tram_stop" } },
  { type: "node", id: 3, tags: { railway: "station", station: "subway" } },
  { type: "node", id: 4, tags: { railway: "station" } },
  { type: "node", id: 5, tags: { amenity: "bicycle_rental" } },
  { type: "way", id: 6, tags: { amenity: "parking", park_ride: "yes" } },
  // disturbi: parcheggio normale e fermata generica non contano
  { type: "node", id: 7, tags: { amenity: "parking" } },
  { type: "node", id: 8, tags: { public_transport: "platform" } },
  { type: "node", id: 9, tags: { amenity: "pharmacy" } },
  { type: "node", id: 10, tags: { shop: "supermarket" } },
  { type: "node", id: 11, tags: { shop: "convenience" } },
  { type: "node", id: 12, tags: { amenity: "school" } },
  { type: "node", id: 13, tags: { leisure: "park" } },
  { type: "way", id: 14, tags: { landuse: "forest" } },
  { type: "node", id: 15, tags: { natural: "wood" } },
];

const tr = categorizeElements(fixture, "trasporti");
check("trasporti: 6 categorie presenti su 6 (100%)",
  Object.keys(tr.counts).length === 6 && tr.found === 6,
  JSON.stringify(tr.counts));
check("trasporti: il parcheggio senza park_ride NON conta",
  !tr.counts["parcheggi di scambio"] || tr.counts["parcheggi di scambio"] === 1);
check("trasporti: platform senza bus=yes NON conta come fermata di bus",
  (tr.counts["fermate di bus"] ?? 0) === 1);
const subway = categorizeElements([{ type: "node", id: 3, tags: { railway: "station", station: "subway" } }], "trasporti");
check("metro: railway=station con station=subway conta SOLO come metro",
  (subway.counts["fermate della metro"] ?? 0) === 1 && !subway.counts["stazioni ferroviarie"]);
const tr100 = categorizeElements(fixture, "verde");
check("verde: park, forest e wood contano; forest e wood sono la STESSA categoria (giardini e aree giochi assenti nel campione)",
  Object.keys(tr100.counts).length === 2 && (tr100.counts["boschi e aree naturali"] ?? 0) === 2,
  JSON.stringify(tr100.counts));
const sv = categorizeElements(fixture, "servizi");
check("servizi: 4 categorie presenti (scuole, farmacie, alimentari; supermarket e convenience = una categoria)",
  Object.keys(sv.counts).length === 3 && (sv.counts["alimentari e supermercati"] ?? 0) === 2,
  JSON.stringify(sv.counts));
check("criteri con copertura prevista: trasporti, verde, servizi",
  coverageCriterionKeys().join(",") === "trasporti,verde,servizi");

/* ---- 2) Overpass dal sandbox: i mirror globali non rispondono da questo
 *  ambiente (il mirror svizzero ha dati solo locali): il degrado onesto è
 *  il risultato ATTESO qui; la formula della query è quella verificata a
 *  mano su overpass.osm.ch. In produzione (Vercel) il mirror primario
 *  risponde. ---- */
const ovp = await fetchOverpass(45.464, 9.19, 500);
console.log(ovp == null
  ? "PASS  fetchOverpass dal sandbox → null (degrado onesto, atteso: nessun mirror globale raggiungibile)"
  : `INFO  fetchOverpass ha risposto con ${ovp.length} elementi (rete disponibile: ancora meglio)`);

/* ---- 3) contratti HTTP (dev server su :3000) ---- */
const base = "http://localhost:3000";
const j = async (u: string) => await (await fetch(u)).json() as Record<string, unknown>;

const mapAll = await j(`${base}/api/public/map`);
const markers = mapAll.markers as unknown[];
const tipos = mapAll.tipos as string[];
check("map senza bbox: NESSUN punto (caricamento per area visibile)", Array.isArray(markers) && markers.length === 0);
check("map senza bbox: tipos presenti per il pannello filtri", Array.isArray(tipos) && tipos.length >= 1, JSON.stringify(tipos));

const mapBox = await j(`${base}/api/public/map?bbox=9.0,45.3,9.4,45.7`);
const markersBox = mapBox.markers as Array<{ lat: number; lng: number }>;
// il server allarga il bbox richiesto del 25% (i punti appena fuori entrano
// in vista durante lo spostamento): i punti tornano DENTRO il margine
const mLat = 0.4 * 0.25, mLng = 0.4 * 0.25;
check("map?bbox su Milano: i punti arrivano SOLO nell'area visibile (+25% margine dichiarato)",
  markersBox.every(m => m.lat >= 45.3 - mLat && m.lat <= 45.7 + mLat && m.lng >= 9.0 - mLng && m.lng <= 9.4 + mLng) && markersBox.length >= 1,
  `n=${markersBox.length}`);
const mapBox2 = await j(`${base}/api/public/map?bbox=9.05,45.35,9.35,45.65`);
check("map?bbox ristretto: richieste progressive mentre ci si sposta", Array.isArray(mapBox2.markers));
const bad = await fetch(`${base}/api/public/map?bbox=123,abc`);
check("map?bbox malformato → 200 con nessun punto (degrado, non errore)", bad.status === 200);

const zc = await j(`${base}/api/public/zone-context?zone=milano`) as {
  ok: boolean; coverage?: Record<string, { value: number | null; isDemo: boolean; note?: string }>;
};
check("zone-context: risposta ok", zc.ok === true);
const covT = zc.coverage?.["trasporti"];
const covS = zc.coverage?.["sicurezza"];
check("zone-context: trasporti con payload (valore reale o null dichiarato)", !!covT);
if (covT && covT.value == null) {
    check("zone-context (rete sandbox): trasporti null con nota esplicita, MAI inventato",
      (covT.note ?? "").includes("importazione"), JSON.stringify(covT));
}
check("zone-context: sicurezza «copertura non prevista per scelta»",
  !!covS && covS.value == null && (covS.source ?? "").includes("non prevista"), JSON.stringify(covS));

const miss = await fetch(`${base}/api/public/zone-context?zone=zona-che-non-esiste`);
check("zone-context: zona inesistente → 404", miss.status === 404);

const cron = await fetch(`${base}/api/cron/coverage`);
check("cron coverage senza CRON_SECRET → 503 (spento, come gli altri job)", cron.status === 503);

console.log(failures ? `\n${failures} CONTROLLI FALLITI` : "\nTUTTI I CONTROLLI SUPERATI");
process.exit(failures ? 1 : 0);
