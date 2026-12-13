// Collaudo del percorso di SUCCESSO di zone-context con Overpass simulato:
// nella sandbox la rete esterna non è raggiungibile, quindi si sostituisce
// fetch con una risposta Overpass campione (punti di interesse verosimili
// entro 500 m) e si verifica che:
//   1) l'importazione produva valori 0-100 per gli indicatori previsti
//      (trasporti/verde/servizi) e null per quelli senza copertura prevista
//      (sicurezza/costi);
//   2) le righe vengano salvate in cache (tabella ZoneCoverage) con conteggi;
//   3) una seconda chiamata legga dalla CACHE senza una nuova importazione.
// Uso: cd /home/z/my-project && bun scripts/tests/zone-context-successo.ts
import { db } from "../../src/lib/db";
import { zoneContext, coverageCriterionKeys } from "../../src/lib/server/zone-context";
import { getCategories } from "../../src/lib/server/categories";
import type { OverpassElement } from "../../src/lib/server/zone-context";

// risposta Overpass campione: 2 fermate di bus, 1 stazione, 1 parco, 1
// supermercato, 1 farmacia, 1 scuola (etichette OSM realistiche)
const FAKE_ELEMENTS: OverpassElement[] = [
  { type: "node", id: 1, tags: { highway: "bus_stop" } },
  { type: "node", id: 2, tags: { highway: "bus_stop" } },
  { type: "node", id: 3, tags: { railway: "station" } },
  { type: "way", id: 4, tags: { leisure: "park" } },
  { type: "node", id: 5, tags: { shop: "supermarket" } },
  { type: "node", id: 6, tags: { amenity: "pharmacy" } },
  { type: "way", id: 7, tags: { amenity: "school" } },
];

let fetchCalls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  fetchCalls += 1;
  return new Response(JSON.stringify({ elements: FAKE_ELEMENTS }), {
    status: 200, headers: { "Content-Type": "application/json" },
  });
}) as typeof fetch;

async function main() {
  const ZONE = "laveno-mombello";
  await db.zoneCoverage.deleteMany({ where: { zoneId: ZONE } }); // parte pulita
  const criteriaList = ((await getCategories()).find(c => c.id === "zona")?.criteria) || [];

  console.log("== 1ª chiamata: importazione con Overpass simulato ==");
  const r1 = await zoneContext(ZONE, criteriaList);
  if (!r1) { console.log("FALLITO: zona non trovata"); process.exitCode = 1; return; }
  console.log(`   imported=${r1.imported}, chiamate Overpass=${fetchCalls}`);
  for (const crit of criteriaList) {
    const p = r1.coverage[crit.key];
    console.log(`   ${crit.key.padEnd(11)} value=${String(p?.value).padEnd(4)} nota=${p?.note ?? "—"}`);
  }
  const previste = coverageCriterionKeys();
  const valoriOk = previste.every(k => typeof r1.coverage[k]?.value === "number" && r1.coverage[k]!.value! >= 0 && r1.coverage[k]!.value! <= 100);
  const nonPreviste = ["sicurezza", "costi"].every(k => r1.coverage[k]?.value == null);
  console.log(`   indicatori previsti con valore 0-100: ${valoriOk ? "OK" : "NO <-- KO"}`);
  console.log(`   sicurezza/costi a null (non previsti):  ${nonPreviste ? "OK" : "NO <-- KO"}`);

  console.log("\n== cache: righe salvate con conteggi ==");
  const rows = await db.zoneCoverage.findMany({ where: { zoneId: ZONE } });
  for (const row of rows.sort((a, b) => a.criterion.localeCompare(b.criterion))) {
    console.log(`   ${row.criterion.padEnd(11)} value=${String(row.value).padEnd(3)} found=${String(row.found).padEnd(2)} categorie=${row.categoriesJson}`);
  }
  const cachedOk = rows.length === previste.length && rows.every(r => typeof r.value === "number");
  console.log(`   ${rows.length}/${previste.length} righe con value: ${cachedOk ? "OK" : "NO <-- KO"}`);

  console.log("\n== 2ª chiamata: lettura dalla cache, nessuna nuova importazione ==");
  const callsBefore = fetchCalls;
  const r2 = await zoneContext(ZONE, criteriaList);
  console.log(`   imported=${r2?.imported}, chiamate Overpass in più=${fetchCalls - callsBefore}`);
  const cacheOk = r2?.imported === true && fetchCalls === callsBefore
    && previste.every(k => r2.coverage[k]?.value === r1.coverage[k]?.value);
  console.log(`   valori identici dalla cache: ${cacheOk ? "OK" : "NO <-- KO"}`);

  if (!(valoriOk && nonPreviste && cachedOk && cacheOk)) process.exitCode = 1;

  console.log("\n== pulizia: righe di prova rimosse ==");
  await db.zoneCoverage.deleteMany({ where: { zoneId: ZONE } });
  console.log("   fatto");
}

main()
  .catch(e => { console.error("ERRORE:", e); process.exitCode = 1; })
  .finally(() => { globalThis.fetch = realFetch; return db.$disconnect(); });
