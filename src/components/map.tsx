"use client";
// ZoomZoom — mappa delle reputazioni del territorio italiano (MapLibre GL +
// cartografia MapTiler OMT minimale): la reputazione si legge a prima vista.
//
//   BASEMAP    stile MapTiler "backdrop" (OpenMapTiles, minimale); senza la
//              chiave NEXT_PUBLIC_MAPTILER_KEY ripiega sui tile raster
//              pubblici di OpenStreetMap (la mappa resta pienamente usabile).
//   MASCHERA   tutto ciò che è fuori dall'Italia — terre straniere E mare —
//              viene colorato di grigio scuro: un poligono mondiale con
//              l'Italia «bucata» dal profilo NAZIONALE unificato
//              (public/italia-bordo.geojson: unione ISTAT delle regioni,
//              parti disgiunte — continente, Sicilia, Sardegna, isole
//              maggiori — generate da scripts/mk-italia-bordo.py),
//              indipendente dalla cartografia di base, quindi attivo sia
//              sullo stile vettoriale MapTiler sia sul ripiego raster OSM.
//              Buchi disgiunti: i buchi che si toccano lungo i confini
//              regionali manderebbero in crisi la triangolazione e
//              lascerebbero chiazze scure dentro l'Italia.
//   COROPLETI  il colore è la reputazione aggregata (media delle recensioni
//              presenti, con soglia minima di pubblicazione):
//     - vista Italia  → REGIONI (confini ISTAT in GeoJSON locale: il tileset
//       Countries per l'Italia non contiene le regioni);
//     - zoom intermedio → PROVINCE (tileset Countries, level 1 per IT);
//     - zoom ravvicinato / città cercata → COMUNI: la suddivisione di
//       TUTTI i comuni d'Italia (confini ISTAT in GeoJSON locale, un file
//       per regione in public/comuni/, caricato on demand per le regioni
//       in vista); le città del catalogo con nomi diversi da ISTAT cadono
//       sul contorno del geocoder pubblico tramite il nostro proxy.
//   FILTRI     la colorazione può seguire i SINGOLI CRITERI di valutazione
//              della categoria zone (Servizi, Trasporti, Sicurezza, Verde,
//              Costi): i pulsanti "Criterio" sopra la mappa attivano uno o
//              più criteri e coropleti + pin si ricolorano con la media
//              ponderata dei voti ricevuti su quei criteri; le aree senza
//              voti per i criteri scelti restano neutre (mai il valore
//              complessivo, che è un altro dato).
//   PIN E PUNTI pin delle città con aggregato della scheda città; a zoom
//              ravvicinato punti immobile cliccabili con popup.
// Privacy: punti solo per immobili; zone solo con aggregati sopra soglia;
// mai persone geolocalizzate, mai dati di autori o date; GPS solo su
// richiesta esplicita (le coordinate servono al momento e vengono scartate).
import { useCallback, useEffect, useRef, useState } from "react";
import type * as MapLibreNS from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { api, fmt1 } from "@/lib/client/api";
import { useApp } from "@/lib/client/store";
import { navigate } from "@/lib/client/router";
import { comuneBaseName, comuneKey, comuniFileFor, normName, regionCanonical, tilerProvinceOf } from "@/lib/map-italy";
import { critAggregate, criterionShortLabel, mapQualityColor, MAP_SCALE, scoreBandColor, type CritMap } from "@/lib/map-criteria";

export type AdminRow = { name: string; mean: number; n: number; criteria?: CritMap };
export type ZoneRow = {
  id: string; name: string; province: string | null; region: string | null;
  lat: number; lng: number; radiusM: number;
  aggregate: { mean: number; n: number; sufficient: boolean } | null;
  // reputazione del COMUNE: tutte le schede della zona (per il coropleto),
  // con gli aggregati per criterio (vengono dalle recensioni città)
  place: { mean: number; n: number; criteria?: CritMap } | null;
  // voti per criterio della SCHEDA CITTÀ: colorano pin e chip con i filtri
  crit?: CritMap;
  // recensioni verificate del comune (soppresso sotto soglia, come place)
  verifiedN: number;
  suppressed: boolean; entityId: string | null;
};
export type MapData = {
  demoMode: boolean;
  notice: string;
  zones: ZoneRow[];
  // punti immobile: SOLO quelli dell'area visibile quando la richiesta
  // porta ?bbox= (caricamento per area visibile: il client li accumula);
  // senza bbox l'array è vuoto e il peso resta costante
  markers: Array<{
    id: string; name: string; lat: number; lng: number; zoneId: string | null;
    mean: number | null; n: number; isDemo: boolean;
    verifiedN: number; kinds: string[]; subtitle: string | null;
  }>;
  // tipologie dichiarate distinte degli immobili pubblicati: il pannello
  // filtri non dipende dai punti già caricati
  tipos?: string[];
  admin: { regions: AdminRow[]; provinces: AdminRow[] };
  // criteri della categoria zone: alimentano i pulsanti di filtro "Criterio"
  criteriaList: Array<{ key: string; label: string }>;
  thresholds: { mapMinAggregate: number; minReviews: number };
};

// chiave e stile MapTiler (OMT minimale): senza chiave si usa OSM raster
// (il colore per fascia arriva da lib/map-criteria: unica formula condivisa
// con la rotta e i test). L'URL dei tile raster è configurabile dalla
// variabile d'ambiente NEXT_PUBLIC_MAP_TILE_URL (schema {z}/{x}/{y});
// catena: variabile d'ambiente → stile vettoriale MapTiler → tile pubblici OSM.
// L'attribuzione «© OpenStreetMap contributors» resta sempre visibile.
const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY || "";
const MAPTILER_STYLE = process.env.NEXT_PUBLIC_MAPTILER_STYLE || "backdrop-light";
const CUSTOM_TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || "";
const COUNTRIES_TILES = `https://api.maptiler.com/tiles/countries/tiles.json?key=${MAPTILER_KEY}`;
const MAPTILER_STYLE_URL = `https://api.maptiler.com/maps/${MAPTILER_STYLE}/style.json?key=${MAPTILER_KEY}`;

// worker di MapLibre servito dal progetto: con i bundler (Next/Turbopack)
// l'URL derivato da import.meta.url non è raggiungibile, quindi lo si
// espone da /public e lo si dichiara una volta per tutte
const MAPLIBRE_WORKER_URL = "/maplibre-gl-worker.mjs";
function setupMapLibre(ML: typeof MapLibreNS): void {
  try { ML.setWorkerUrl(MAPLIBRE_WORKER_URL); } catch { /* già impostato */ }
}

// estensione dell'Italia (Sicilia, Sardegna e isole minori comprese):
// è la vista di insieme iniziale della mappa
const ITALY: MapLibreNS.LngLatBoundsLike = [[6.6, 35.3], [18.6, 47.1]];

// soglie di zoom dei livelli amministrativi (il colore segue la reputazione)
const Z_REGIONE_MAX = 6.5;   // fino a qui: coropleto delle regioni
const Z_PROVINCIA_MIN = 5.9; // da qui: province del tileset Countries
const Z_PROVINCIA_MAX = 8.8; // da qui in poi lascia spazio ai comuni
const Z_COMUNE_FETCH = 7.6;  // da qui si caricano i file comuni ISTAT
const Z_COMUNE_MIN = 8.0;    // il livello comunale è disegnato da qui

function esc(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

/** Cerchio geodetico approssimato (WGS84) intorno a un centro: serve per
 *  l'area indicativa della città, come faceva L.circle di Leaflet. */
function circlePolygon(lat: number, lng: number, radiusM: number, segments = 48): GeoJSON.Polygon {
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

// MASCHERA fuori Italia: grigio scuro, la stessa tinta del progetto. L'opacità
// è una costante: 0.62 lascia intuire la struttura del territorio estero
// senza distogliere l'attenzione dall'Italia colorata.
const MASK_COLOR = "#1B2A38";
const MASK_OPACITY = 0.62;

/** Area con segno (formula dello scaffale): >0 = antiorario (CCW). */
function ringSignedArea(ring: Array<[number, number]>): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return s;
}

/** Poligono del mondo con l'Italia «bucata»: rettangolo [-180,-85…180,85]
 *  (antiorario) i cui buchi sono le PARTI DISGIUNTE del profilo nazionale
 *  (italia-bordo.geojson: continente, Sicilia, Sardegna, isole maggiori),
 *  normalizzate in senso ORARIO — MapLibre classifica i ring per winding
 *  relativo al primo, quindi buchi con verso opposto all'esterno. È la
 *  maschera che scurisce tutto ciò che non è Italia — mare compreso — su
 *  qualunque cartografia di base, vettoriale o raster. */
function worldMaskFromItalia(gj: GeoJSON.FeatureCollection): GeoJSON.Feature {
  const holes: Array<Array<[number, number]>> = [];
  for (const f of gj.features) {
    if (f.geometry?.type !== "Polygon") continue;
    const ring = (f.geometry.coordinates[0] || []) as Array<[number, number]>;
    if (ring.length < 4) continue;
    holes.push(ringSignedArea(ring) > 0 ? [...ring].reverse() : ring);
  }
  let world: Array<[number, number]> = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  if (ringSignedArea(world) < 0) world = [...world].reverse(); // esterno sempre CCW
  return {
    type: "Feature",
    properties: { zz: "mondo" },
    geometry: { type: "Polygon", coordinates: [world, ...holes] },
  };
}

/** Installa/aggiorna sorgente e livello della maschera: idempotente, si può
 *  chiamare quando il profilo nazionale arriva (anche a stile già pronto). */
function pushMondo(map: MapLibreNS.Map, bordo: GeoJSON.FeatureCollection | null): void {
  const data: GeoJSON.FeatureCollection = bordo
    ? { type: "FeatureCollection", features: [worldMaskFromItalia(bordo)] }
    : EMPTY_FC;
  const src = map.getSource("zz-mondo") as MapLibreNS.GeoJSONSource | undefined;
  if (!src) map.addSource("zz-mondo", { type: "geojson", data });
  else src.setData(data);
  if (!map.getLayer("zz-mondo-fill")) {
    // sopra ogni livello (ultimi aggiunti = in cima): la maschera copre la
    // cartografia e le etichette straniere, dentro i buchi si vede tutto
    map.addLayer({
      id: "zz-mondo-fill", type: "fill", source: "zz-mondo",
      paint: { "fill-color": MASK_COLOR, "fill-opacity": MASK_OPACITY },
    });
  }
}

/** Estensione (bbox [ovest, sud, est, nord]) di una geometria GeoJSON:
 * serve a capire quali file di comuni (per regione) scaricare in funzione
 * della vista, senza interrogare la mappa. */
function bboxOfGeom(g: GeoJSON.Geometry): [number, number, number, number] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (coords: unknown) => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      const lng = coords[0], lat = coords[1];
      if (lng < w) w = lng;
      if (lng > e) e = lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
      return;
    }
    for (const c of coords) walk(c);
  };
  walk((g as { coordinates?: unknown }).coordinates);
  return w === Infinity ? null : [w, s, e, n];
}

/** Ripiego senza chiave MapTiler: tile raster pubblici OpenStreetMap (o un
 *  provider configurato da NEXT_PUBLIC_MAP_TILE_URL). */
function osmRasterStyle(): MapLibreNS.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: [CUSTOM_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  };
}

/** Filtri visivi dei punti immobile (pannello «Filtri» della mappa
 *  ridisegnata): agiscono solo sui PUNTI e sull'elenco sincronizzato,
 *  mai sugli aggregati di città e territorio. */
export type MapPointFilters = {
  minScore: number | null;   // punteggio minimo della scheda
  minN: number | null;       // numero minimo di indagini
  verifOnly: boolean;        // solo schede con almeno un'indagine verificata
  kinds: string[];           // nature di esperienza selezionate (etichette dal DB)
  tipos: string[];           // tipologie dichiarate selezionate (subtitle)
};

/** Comandi che la mappa espone al contenitore (variante explorer):
 *  volo su una zona, vista Italia, localizzazione GPS. */
export type MapViewportApi = {
  focusZone: (zoneId: string, animate?: boolean) => void;
  italyView: () => void;
  locate: () => void;
  flyTo: (lat: number, lng: number, zoom?: number) => void;
};

export function MapViewport({
  mode = "immobili",
  activeZone,
  variant = "embed",
  indicator = null,
  onIndicatorChange,
  filters,
  onZonePick,
  apiRef,
  data: fetchedData,
}: {
  mode?: "immobili" | "zone";
  activeZone?: string;
  /** "embed": la mappa dentro le pagine del sito (home, scheda zona) con i
   *  propri controlli. "explorer": la mappa ridisegnata a pieno schermo —
   *  niente overlay interni, i controlli stanno nel contenitore e la
   *  selezione dell'indicatore arriva dalla prop. */
  variant?: "embed" | "explorer";
  /** indicatore attivo nella variante explorer: null = reputazione
   *  complessiva, chiave = qualità percepita di quel criterio. */
  indicator?: string | null;
  onIndicatorChange?: (k: string | null) => void;
  /** filtri visivi dei punti immobile (pannello «Filtri»). */
  filters?: MapPointFilters;
  /** click su un comune del catalogo: apre la scheda zona in basso. */
  onZonePick?: (zoneId: string) => void;
  /** comandi esposti al contenitore (focusZone, italyView, locate). */
  apiRef?: { current: MapViewportApi | null };
  /** dati già scaricati dal contenitore (l'esploratore li condivide con
   *  scheda zona e filtri): se presenti non si fa una seconda richiesta. */
  data?: MapData | null;
}) {
  const { myZone, setMyZone, toast } = useApp();
  const [ownData, setOwnData] = useState<MapData | null>(null);
  // dati effettivi: quelli passati dal contenitore, oppure i propri
  const data = fetchedData !== undefined ? fetchedData : ownData;
  // criterio selezionato per la colorazione nella variante embed:
  // null = reputazione complessiva; una sola chiave = quel criterio
  const [critSel, setCritSel] = useState<string[]>([]);
  const holderRef = useRef<HTMLDivElement | null>(null);
  const MLRef = useRef<typeof MapLibreNS | null>(null);
  const mapRef = useRef<MapLibreNS.Map | null>(null);
  const markersRef = useRef<Array<MapLibreNS.Marker>>([]);
  const regioniRef = useRef<GeoJSON.FeatureCollection | null>(null);
  // lo stile è pronto (evento style.load): unica condizione per ridipingere
  // — map.isStyleLoaded() è inutilizzabile come guardia perché dipende dai
  // tile in caricamento (vedi redraw)
  const styleReadyRef = useRef(false);
  // comuni: suddivisione di TUTTI i comuni d'Italia. CONFINI ISTAT in
  // GeoJSON locale per regione (caricati on demand), chiave = nome
  // normalizzato (comuneKey); RISERVA del geocoder (Nominatim) per le
  // città del catalogo che non trovano il proprio poligono ISTAT,
  // chiave = id della zona
  const comuniBundledRef = useRef<Map<string, GeoJSON.Feature>>(new Map());
  const comuniFallbackRef = useRef<Map<string, GeoJSON.Feature>>(new Map());
  const comuniRegionsRef = useRef<Set<string>>(new Set());
  const regioniBboxRef = useRef<Map<string, [number, number, number, number]> | null>(null);
  const comuniAskedRef = useRef<Set<string>>(new Set());
  // profilo NAZIONALE unificato (public/italia-bordo.geojson): serve alla
  // maschera del «resto del mondo in grigio scuro»
  const bordoRef = useRef<GeoJSON.FeatureCollection | null>(null);
  // CARICAMENTO PUNTI PER AREA VISIBILE: i punti immobile arrivano dal
  // server solo per il riquadro in vista (?bbox=…), a ogni spostamento, e si
  // ACCUMULANO per id (niente sfarfallio quando si torna su un'area); il
  // riquadro cumulativo evita di ripetere richieste già coperte
  const pointsRef = useRef<Map<string, MapData["markers"][number]>>(new Map());
  const pointsBoxRef = useRef<[number, number, number, number] | null>(null);
  const pointsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // valori correnti per i ridisegni e i callback (niente closure stantie)
  const live = useRef<{
    data: MapData | null; mode: string; activeZone?: string; myZone: string | null;
    critSel: string[]; indicator: string | null; variant: "embed" | "explorer";
    filters?: MapPointFilters; onZonePick?: (zoneId: string) => void;
  }>({ data: null, mode, activeZone, myZone, critSel: [], indicator, variant, filters, onZonePick });

  useEffect(() => {
    if (fetchedData !== undefined) return; // il contenitore passa i dati suoi
    void api<MapData>("/api/public/map").then(res => { if (res.ok) setOwnData(res); });
  }, [fetchedData]);

  /* ---- espressioni colore dei coropleti (match sui nomi) ---- */

  /** indicatore attivo in questo momento: nella variante explorer arriva
   *  dalla prop (i chip stanno nel contenitore), in embed dallo stato
   *  interno; una sola chiave oppure null = reputazione complessiva. */
  const effKey = (): string | null =>
    live.current.variant === "explorer" ? live.current.indicator : (live.current.critSel[0] ?? null);

  // valore da colorare per una riga di aggregato in funzione dell'indicatore
  // attivo: nessun indicatore → media complessiva; indicatore → media dei voti
  // di quel criterio, null se non ci sono voti (l'area resta trasparente:
  // NON cade sul complessivo, che è un dato diverso da quello richiesto)
  function rowValue(row: { mean: number; n: number; criteria?: CritMap }): number | null {
    const k = effKey();
    if (k) {
      const v = critAggregate(row.criteria, [k]);
      return v ? v.mean : null;
    }
    return row.mean;
  }

  // regioni: chiave = nome normalizzato (proprietà "n" del GeoJSON ISTAT)
  function regionMatch(): MapLibreNS.ExpressionSpecification | string {
    const d = live.current.data;
    const byNorm = new Map<string, AdminRow>();
    for (const r of d?.admin.regions || []) {
      const c = regionCanonical(r.name);
      if (c) byNorm.set(normName(c), r);
    }
    const pairs: Array<string> = [];
    for (const f of regioniRef.current?.features || []) {
      const n = String((f.properties as { n?: string } | null)?.n || "");
      const row = n ? byNorm.get(n) : undefined;
      const v = row ? rowValue(row) : null;
      if (n && v != null) pairs.push(n, scoreBandColor(v));
    }
    // match senza coppie non è un'espressione valida: si usa il colore neutro
    return pairs.length
      ? ["match", ["get", "n"], ...pairs, "rgba(0,0,0,0)"] as unknown as MapLibreNS.ExpressionSpecification
      : "rgba(0,0,0,0)";
  }

  // province: chiave = nome ESATTO del poligono nel tileset Countries
  // (level 1 per l'Italia), tradotto dai nomi d'uso italiani
  function provinceMatch(): MapLibreNS.ExpressionSpecification | string {
    const d = live.current.data;
    const byTiler = new Map<string, AdminRow>();
    for (const p of d?.admin.provinces || []) {
      const t = tilerProvinceOf(p.name);
      if (t) byTiler.set(t, p);
    }
    const pairs: Array<string> = [];
    for (const [t, row] of byTiler) {
      const v = rowValue(row);
      if (v != null) pairs.push(t, scoreBandColor(v));
    }
    return pairs.length
      ? ["match", ["get", "name"], ...pairs, "rgba(0,0,0,0)"] as unknown as MapLibreNS.ExpressionSpecification
      : "rgba(0,0,0,0)";
  }

  // comuni: chiave = nome normalizzato del comune (proprietà "n").
  // Le città del catalogo SOPRA soglia portano il colore della qualità;
  // quelle del catalogo sotto soglia mapMinAggregate portano il grigio
  // «Pochi dati»; i comuni fuori catalogo restano trasparenti.
  function comuneMatch(): MapLibreNS.ExpressionSpecification | string {
    const d = live.current.data;
    const pairs: Array<string> = [];
    for (const z of d?.zones || []) {
      if (!z.place) {
        pairs.push(comuneKey(z.name), MAP_SCALE.few);
        continue;
      }
      const v = rowValue({ mean: z.place.mean, n: z.place.n, criteria: z.place.criteria });
      pairs.push(comuneKey(z.name), v == null ? MAP_SCALE.few : mapQualityColor(v));
    }
    return pairs.length
      ? ["match", ["get", "n"], ...pairs, "rgba(0,0,0,0)"] as unknown as MapLibreNS.ExpressionSpecification
      : "rgba(0,0,0,0)";
  }

  /* ---- installazione di sorgenti e livelli (idempotente) ---- */
  const installLayers = useCallback(() => {
    const map = mapRef.current;
    const ML = MLRef.current;
    if (!map || !ML || !live.current.data) return;
    // con stile ancora non caricato getStyle() può essere undefined: si
    // riproverà al prossimo evento style.load / cambio dati
    const style = map.getStyle();
    if (!style) return;
    const hasCountries = !!MAPTILER_KEY;
    // i coropleti vanno SOTTO le etichette della cartografia di base
    const symbol = style.layers?.find(l => l.type === "symbol")?.id;

    // sorgenti
    if (!map.getSource("zz-regioni")) {
      map.addSource("zz-regioni", { type: "geojson", data: regioniRef.current || EMPTY_FC });
    } else if (regioniRef.current) {
      (map.getSource("zz-regioni") as MapLibreNS.GeoJSONSource).setData(regioniRef.current);
    }
    if (hasCountries && !map.getSource("zz-countries")) {
      map.addSource("zz-countries", { type: "vector", url: COUNTRIES_TILES });
    }
    if (!map.getSource("zz-zone-areas")) map.addSource("zz-zone-areas", { type: "geojson", data: EMPTY_FC });
    if (!map.getSource("zz-comuni")) map.addSource("zz-comuni", { type: "geojson", data: EMPTY_FC });
    if (!map.getSource("zz-props")) map.addSource("zz-props", { type: "geojson", data: EMPTY_FC });

    // REGIONI — coropleto (vista Italia)
    if (!map.getLayer("zz-regioni-fill")) {
      map.addLayer({
        id: "zz-regioni-fill", type: "fill", source: "zz-regioni",
        maxzoom: Z_REGIONE_MAX,
        paint: { "fill-color": regionMatch(), "fill-opacity": live.current.variant === "explorer" ? 0.66 : 0.55 },
      }, symbol);
      map.addLayer({
        id: "zz-regioni-line", type: "line", source: "zz-regioni",
        maxzoom: Z_REGIONE_MAX,
        paint: { "line-color": "#ffffff", "line-opacity": 0.45, "line-width": 1.2 },
      }, symbol);
    } else {
      map.setPaintProperty("zz-regioni-fill", "fill-color", regionMatch());
    }

    // PROVINCE — coropleto dal tileset Countries (zoom intermedio)
    if (hasCountries && map.getSource("zz-countries")) {
      if (!map.getLayer("zz-province-fill")) {
        map.addLayer({
          id: "zz-province-fill", type: "fill",
          source: "zz-countries", "source-layer": "administrative",
          minzoom: Z_PROVINCIA_MIN, maxzoom: Z_PROVINCIA_MAX,
          filter: ["all", ["==", ["get", "level"], 1], ["==", ["get", "iso_a2"], "IT"]] as unknown as MapLibreNS.FilterSpecification,
          paint: { "fill-color": provinceMatch(), "fill-opacity": live.current.variant === "explorer" ? 0.66 : 0.55 },
        }, symbol);
        map.addLayer({
          id: "zz-province-line", type: "line",
          source: "zz-countries", "source-layer": "administrative",
          minzoom: Z_PROVINCIA_MIN, maxzoom: Z_PROVINCIA_MAX,
          filter: ["all", ["==", ["get", "level"], 1], ["==", ["get", "iso_a2"], "IT"]] as unknown as MapLibreNS.FilterSpecification,
          paint: { "line-color": "#ffffff", "line-opacity": 0.4, "line-width": 0.9 },
        }, symbol);
      } else {
        map.setPaintProperty("zz-province-fill", "fill-color", provinceMatch());
      }
    }

    // COMUNI — coropleto della suddivisione comunale (zoom ravvicinato):
    // TUTTI i comuni d'Italia dai file ISTAT per regione, colorati per la
    // reputazione del comune quando la città è nel catalogo con recensioni
    // sopra soglia; riserve del geocoder per i nomi che non matchano
    if (!map.getLayer("zz-comuni-fill")) {
      map.addLayer({
        id: "zz-comuni-fill", type: "fill", source: "zz-comuni",
        minzoom: Z_COMUNE_MIN,
        paint: { "fill-color": comuneMatch(), "fill-opacity": live.current.variant === "explorer" ? 0.62 : 0.5 },
      }, symbol);
      map.addLayer({
        id: "zz-comuni-line", type: "line", source: "zz-comuni",
        minzoom: Z_COMUNE_MIN,
        // blu scuro come il bordo nazionale: i confini comunali devono
        // leggersi anche sui comuni neutri (fill trasparente) sopra la
        // cartografia chiara, che altrimenti li annulla
        paint: { "line-color": "#274B6D", "line-opacity": 0.6, "line-width": 1.5 },
      }, symbol);
      // evidenza del COMUNE SELEZIONATO (scheda zona aperta): contorno
      // spesso e scuro sul poligono comunale — il filtro si aggiorna a ogni
      // ridisegno con l'id della zona attiva (nessun match se assente)
      map.addLayer({
        id: "zz-comune-sel", type: "line", source: "zz-comuni",
        minzoom: Z_COMUNE_MIN,
        filter: ["==", ["coalesce", ["get", "id"], ""], "__zz_nessuno__"] as unknown as MapLibreNS.FilterSpecification,
        paint: { "line-color": "#14212E", "line-width": 3, "line-opacity": 0.95 },
      }, symbol);
    } else {
      map.setPaintProperty("zz-comuni-fill", "fill-color", comuneMatch());
    }

    // AREE CITTÀ (cerchi indicativi, decorativi) + PUNTI IMMOBILE
    if (!map.getLayer("zz-zone-areas-fill")) {
      map.addLayer({
        id: "zz-zone-areas-fill", type: "fill", source: "zz-zone-areas",
        paint: {
          "fill-color": ["get", "color"] as unknown as MapLibreNS.ExpressionSpecification,
          "fill-opacity": ["get", "fillOp"] as unknown as MapLibreNS.ExpressionSpecification,
        },
      }, symbol);
      map.addLayer({
        id: "zz-zone-areas-line", type: "line", source: "zz-zone-areas",
        filter: ["!", ["get", "suppressed"]] as unknown as MapLibreNS.FilterSpecification,
        paint: {
          "line-color": ["get", "lineColor"] as unknown as MapLibreNS.ExpressionSpecification,
          "line-width": ["get", "lineW"] as unknown as MapLibreNS.ExpressionSpecification,
          "line-opacity": ["get", "lineOp"] as unknown as MapLibreNS.ExpressionSpecification,
        },
      }, symbol);
      map.addLayer({
        id: "zz-zone-areas-line-off", type: "line", source: "zz-zone-areas",
        filter: ["get", "suppressed"] as unknown as MapLibreNS.FilterSpecification,
        paint: { "line-color": "#8B95A0", "line-width": 1.2, "line-opacity": 0.6, "line-dasharray": [3, 2] },
      }, symbol);
      map.addLayer({
        id: "zz-props", type: "circle", source: "zz-props",
        minzoom: 6,
        paint: {
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            6, ["+", 5, ["min", 4, ["get", "n"]]],
            10, ["+", 8, ["min", 7, ["get", "n"]]],
          ] as unknown as MapLibreNS.ExpressionSpecification,
          // punti immobile neutri (bianchi), come nel ridisegno grafico:
          // il punteggio si legge nella scheda/popup, non dal colore
          "circle-color": "#FFFFFF",
          "circle-stroke-color": "#274B6D", "circle-stroke-width": 2, "circle-stroke-opacity": 1,
          "circle-opacity": 0.96,
        },
      }, symbol);
    }

    // MASCHERA fuori Italia (grigio scuro): mondo con buco Italia dal
    // profilo nazionale unificato — vettoriale o raster, sempre attiva
    pushMondo(map, bordoRef.current);

    // bordo nazionale luminoso: dal tileset Countries (solo con chiave
    // MapTiler); senza chiave la maschera delimita comunque l'Italia
    if (hasCountries && map.getSource("zz-countries") && !map.getLayer("zz-italy-border")) {
      map.addLayer({
        id: "zz-italy-border", type: "line",
        source: "zz-countries", "source-layer": "administrative",
        filter: ["all", ["==", ["get", "level"], 0], ["==", ["get", "iso_a2"], "IT"]] as unknown as MapLibreNS.FilterSpecification,
        paint: { "line-color": "#274B6D", "line-width": 1.8, "line-blur": 2, "line-opacity": 0.9 },
      });
    }
  }, []);

  /* ---- pin delle città, aree, punti: ridisegno a zoom/dati ---- */
  const redraw = useCallback(() => {
    const ML = MLRef.current;
    const map = mapRef.current;
    const d = live.current.data;
    // NON si usa map.isStyleLoaded() come guardia: resta false finché UN
    // QUALSIASI tile della vista è in caricamento (con lo stile di ripiego
    // OSM quasi sempre), e il ridisegno verrebbe saltato senza riprove.
    // Basta che lo stile sia pronto (evento style.load → styleReadyRef):
    // setPaintProperty/setData funzionano anche con i tile in arrivo.
    if (!ML || !map || !d || !styleReadyRef.current) return;
    const az = live.current.activeZone, mz = live.current.myZone, md = live.current.mode;
    const zoom = map.getZoom();
    // a livello Italia i pin diventano compatti; a zoom cittadino la chip si
    // nasconde (il nome della città è già nella cartografia di base)
    const compact = zoom < 7;
    const chipHidden = zoom >= 10;
    const showProps = md !== "zone" && zoom >= 6;
    // etichettatura anti-collisione a zoom nazionale
    let labeledIds: Set<string> | null = null;
    if (compact) {
      labeledIds = new Set<string>();
      const placed: Array<{ x: number; y: number }> = [];
      const byReviews = [...d.zones].sort((a, b) => (b.place?.n ?? b.aggregate?.n ?? -1) - (a.place?.n ?? a.aggregate?.n ?? -1));
      for (const z of byReviews) {
        const pt = map.project([z.lng, z.lat]);
        const collides = placed.some(p => Math.abs(p.x - pt.x) < 98 && Math.abs(p.y - pt.y) < 26);
        if (!collides) { placed.push({ x: pt.x, y: pt.y }); labeledIds.add(z.id); }
      }
    }

    // valore del pin/area di una città: con un indicatore attivo segue i
    // voti della scheda città per quel criterio; senza indicatore l'aggregato
    // complessivo. Con indicatore attivo ma nessun voto → null (pin "n. d.")
    const pinValue = (z: MapData["zones"][number]) => {
      const k = effKey();
      if (k) return critAggregate(z.crit, [k]);
      return z.aggregate ? { mean: z.aggregate.mean, n: z.aggregate.n, multi: false } : null;
    };

    // contorno del comune selezionato (scheda zona aperta)
    if (map.getLayer("zz-comune-sel")) {
      map.setFilter("zz-comune-sel", ["==", ["coalesce", ["get", "id"], ""], az || "__zz_nessuno__"] as unknown as MapLibreNS.FilterSpecification);
    }

    // marker città: si ricostruiscono (sono pochi). Solo nella variante
    // embed — nel ridisegno a pieno schermo il territorio parla da solo
    // (coropleti + punti immobile) e le città si scelgono dall'elenco,
    // dalla ricerca o cliccando il comune.
    for (const m of markersRef.current) m.remove();
    markersRef.current = [];
    if (live.current.variant !== "explorer") {
    for (const z of d.zones) {
      const pv = pinValue(z);
      const color = mapQualityColor(pv ? pv.mean : null);
      const isActive = az === z.id, isMine = mz === z.id;
      const scoreHtml = pv
        ? `${fmt1(pv.mean)}/10 · ${pv.n}`
        : `<span class="zz-muted">${!effKey() && z.suppressed ? "aggregati sospesi" : "n. d."}</span>`;
      const dotOnly = chipHidden || (compact && !labeledIds!.has(z.id));
      const el = document.createElement("div");
      el.className = "zz-zone-pin-wrap";
      el.innerHTML = `<div class="zz-zone-pin${compact ? " compact" : ""}${dotOnly ? " dotonly" : ""}${isActive ? " active" : ""}${isMine ? " mine" : ""}" style="--pin:${color}">
          <span class="zz-pin-chip">
            <span class="zz-pin-name">${esc(z.name)}</span>
            <span class="zz-pin-score">${scoreHtml}</span>
          </span>
          <span class="zz-pin-dot"></span>
        </div>`;
      if (z.entityId) {
        el.style.cursor = "pointer";
        el.addEventListener("click", () => { navigate(`#/zona/${z.entityId}`); });
      }
      const marker = new ML.Marker({ element: el, anchor: dotOnly ? "center" : "bottom" })
        .setLngLat([z.lng, z.lat])
        .addTo(map);
      markersRef.current.push(marker);
    }
    }

    // aree città (cerchi indicativi): nella variante embed restano sempre; nel
    // ridisegno a pieno schermo lasciano il posto ai poligoni comunali ISTAT
    // appena il livello comunale è attivo (il confine vero batte il cerchio
    // indicativo; l'evidenza della zona selezionata resta sul contorno scuro
    // del poligono e sul pin attivo)
    const areasEmpty = live.current.variant === "explorer" && zoom >= Z_COMUNE_MIN;
    const areas: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: areasEmpty ? [] : d.zones.map(z => {
        const pv = pinValue(z);
        const color = mapQualityColor(pv ? pv.mean : null);
        const isActive = az === z.id, isMine = mz === z.id;
        return {
          type: "Feature",
          properties: {
            color, suppressed: !pv,
            fillOp: pv ? 0.16 : 0.08,
            lineColor: isActive ? "#14212E" : color,
            lineW: isActive ? 3 : isMine ? 2.1 : 1.2,
            lineOp: isActive || isMine ? 0.95 : 0.5,
          },
          geometry: circlePolygon(z.lat, z.lng, z.radiusM),
        };
      }),
    };
    (map.getSource("zz-zone-areas") as MapLibreNS.GeoJSONSource | undefined)?.setData(areas);

    // punti immobile (solo a zoom ravvicinato, modalità immobili):
    // nella variante explorer i punti passano i filtri del pannello
    // (punteggio minimo, numero minimo di indagini, solo verificate,
    // natura dell'esperienza, tipologia)
    const pf = live.current.filters;
    const pointPasses = (mk: MapData["markers"][number]): boolean => {
      if (!pf) return true;
      if (pf.minScore != null && (mk.mean == null || mk.mean < pf.minScore)) return false;
      if (pf.minN != null && mk.n < pf.minN) return false;
      if (pf.verifOnly && !(mk as { verifiedN?: number }).verifiedN) return false;
      if (pf.kinds.length && !mk.kinds?.some(k => pf.kinds.includes(k))) return false;
      if (pf.tipos.length && !(mk.subtitle && pf.tipos.includes(mk.subtitle))) return false;
      return true;
    };
    // unione dei punti: payload iniziale (senza ?bbox non ne porta) +
    // quelli accumulati dalle richieste per area visibile — i più recenti
    // vincono per id (il server ristampa i punti visti)
    const byId = new Map<string, MapData["markers"][number]>();
    for (const mk of d.markers) byId.set(mk.id, mk);
    for (const mk of pointsRef.current.values()) byId.set(mk.id, mk);
    const allPoints = [...byId.values()];
    const propsFc: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: showProps ? allPoints.filter(pointPasses).map(mk => {
        const city = d.zones.find(z => z.id === mk.zoneId)?.name || "";
        return {
          type: "Feature",
          properties: { id: mk.id, name: mk.name, mean: mk.mean, n: mk.n, isDemo: mk.isDemo, city, subtitle: mk.subtitle || "" },
          geometry: { type: "Point", coordinates: [mk.lng, mk.lat] },
        };
      }) : [],
    };
    (map.getSource("zz-props") as MapLibreNS.GeoJSONSource | undefined)?.setData(propsFc);
  }, []);

  /* ---- comuni: la suddivisione di TUTTI i comuni d'Italia ----
   * Da zoom Z_COMUNE_FETCH si caricano i confini comunali ISTAT (un file
   * GeoJSON per regione, public/comuni/r{regione}.geojson) delle regioni
   * che intersecano la vista: la mappa mostra così TUTTI i comuni, colorati
   * per reputazione quando la città è nel catalogo con recensioni sopra
   * soglia, altrimenti solo con il proprio confine. Le città del catalogo
   * che non trovano il poligono ISTAT (nome diverso) cadono sul contorno
   * del geocoder pubblico, come prima. */

  /** Ricostruisce la sorgente "zz-comuni": confini ISTAT (con il
   *  collegamento alla zona del catalogo quando c'è: serve ai popup e ai
   *  link alle schede) + riserve del geocoder non già coperte; aggiorna
   *  anche il colore del coropleto. */
  const pushComuni = useCallback(() => {
    const map = mapRef.current;
    const d = live.current.data;
    if (!map || !d) return;
    const byN = new Map<string, MapData["zones"][number]>();
    for (const z of d.zones) byN.set(comuneKey(z.name), z);
    const features: GeoJSON.Feature[] = [];
    for (const [n, f] of comuniBundledRef.current) {
      const z = byN.get(n);
      features.push({
        type: "Feature",
        properties: { ...(f.properties as Record<string, unknown>), id: z?.id ?? null, entityId: z?.entityId ?? null },
        geometry: f.geometry,
      });
    }
    for (const f of comuniFallbackRef.current.values()) {
      const n = String((f.properties as { n?: string } | null)?.n || "");
      if (comuniBundledRef.current.has(n)) continue; // già coperto dai file ISTAT
      features.push(f);
    }
    (map.getSource("zz-comuni") as MapLibreNS.GeoJSONSource | undefined)
      ?.setData({ type: "FeatureCollection", features });
    if (map.getLayer("zz-comuni-fill")) {
      map.setPaintProperty("zz-comuni-fill", "fill-color", comuneMatch());
    }
  }, []);

  const fetchComuni = useCallback(async () => {
    const map = mapRef.current;
    const d = live.current.data;
    if (!map || !d || map.getZoom() < Z_COMUNE_FETCH) return;
    const b = map.getBounds();
    const latSpan = Math.max(0.02, b.getNorth() - b.getSouth());
    const lngSpan = Math.max(0.02, b.getEast() - b.getWest());

    // 1) file ISTAT delle regioni che intersecano la vista (con margine
    //    generoso: le bboxes regionali sono larghe, meglio un file in più
    //    che un buco nella suddivisione); ogni file si scarica una volta
    //    sola per sessione
    const vw = b.getWest() - lngSpan * 0.35, ve = b.getEast() + lngSpan * 0.35;
    const vs = b.getSouth() - latSpan * 0.35, vn = b.getNorth() + latSpan * 0.35;
    const bboxes = regioniBboxRef.current;
    const jobs: Array<Promise<void>> = [];
    for (const [nome, bb] of bboxes || []) {
      const url = comuniFileFor(nome);
      if (!url || comuniRegionsRef.current.has(url)) continue;
      if (bb[0] > ve || bb[2] < vw || bb[1] > vn || bb[3] < vs) continue;
      comuniRegionsRef.current.add(url); // in carico: niente richieste doppie
      jobs.push(
        fetch(url).then(r => (r.ok ? r.json() : null)).then((gj: GeoJSON.FeatureCollection | null) => {
          if (!gj) return;
          for (const f of gj.features || []) {
            const nome = comuneBaseName((f.properties as { nome?: string } | null)?.nome);
            const n = normName(nome);
            if (!n) continue;
            comuniBundledRef.current.set(n, {
              type: "Feature",
              properties: { nome, n, prov: (f.properties as { prov?: string } | null)?.prov || "" },
              geometry: f.geometry,
            });
          }
        }).catch(() => { comuniRegionsRef.current.delete(url); }) // riprova al prossimo spostamento
      );
    }
    if (jobs.length) await Promise.all(jobs);

    // 2) aggiorna la sorgente con i comuni appena caricati
    pushComuni();

    // 3) riserva geocoder: solo città del catalogo in vista il cui comune
    //    non è nei file ISTAT (nome diverso o geometria mancante)
    const margin = (v: number) => v * 0.15;
    const inView = (lng: number, lat: number) =>
      lng >= b.getWest() - margin(lngSpan) && lng <= b.getEast() + margin(lngSpan) &&
      lat >= b.getSouth() - margin(latSpan) && lat <= b.getNorth() + margin(latSpan);
    const pending = d.zones
      .filter(z => z.place && !comuniAskedRef.current.has(z.id))
      .filter(z => inView(z.lng, z.lat))
      .filter(z => !comuniBundledRef.current.has(comuneKey(z.name)))
      .slice(0, 6);
    let fetched = false;
    for (const z of pending) {
      comuniAskedRef.current.add(z.id);
      const q = new URLSearchParams({ name: z.name, province: z.province || "", region: z.region || "" });
      const res = await api<{ polygon: { type: string; coordinates: unknown } | null }>(`/api/public/zone-outline?${q.toString()}`);
      if (res.ok && res.polygon) {
        comuniFallbackRef.current.set(z.id, {
          type: "Feature",
          properties: { id: z.id, nome: z.name, n: comuneKey(z.name), entityId: z.entityId },
          geometry: res.polygon as GeoJSON.Geometry,
        });
        fetched = true;
      }
    }
    if (fetched) pushComuni();
  }, [pushComuni]);

  /* ---- punti immobile per AREA VISIBILE: la rotta pubblica i punti solo
   * del riquadro richiesto (?bbox=…, margine del 25% già applicato dal
   * server): il client li accumula per id a ogni spostamento e il
   * riquadro cumulativo salta le richieste già coperte. Nessuna
   * richiesta sotto zoom 5.9 (i punti si mostrano da zoom 6: a livello
   * Italia servirebbero TUTTI, esattamente ciò che il caricamento per
   * area serve a evitare). */
  const fetchVisiblePoints = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    if (map.getZoom() < 5.9) return;
    const b = map.getBounds();
    const w = b.getWest(), e = b.getEast();
    if (w >= e) return; // vista attraverso l'antimeridiano: nessun punto lì
    const box: [number, number, number, number] = [w, b.getSouth(), e, b.getNorth()];
    const covered = pointsBoxRef.current;
    if (covered && box[0] >= covered[0] && box[1] >= covered[1] && box[2] <= covered[2] && box[3] <= covered[3]) {
      return; // già caricato
    }
    const q = box.map(v => v.toFixed(4)).join(",");
    const res = await api<MapData>(`/api/public/map?bbox=${q}`);
    if (!res.ok || !Array.isArray(res.markers)) return;
    let added = 0;
    for (const mk of res.markers) {
      if (!pointsRef.current.has(mk.id)) added += 1;
      pointsRef.current.set(mk.id, mk);
    }
    // il riquadro cumulativo cresce della vista appena chiesta: le aree già
    // scaricate restano valide quando si rientra
    pointsBoxRef.current = covered
      ? [Math.min(covered[0], box[0]), Math.min(covered[1], box[1]), Math.max(covered[2], box[2]), Math.max(covered[3], box[3])]
      : box;
    if (added) redraw();
  }, [redraw]);

  const schedulePointFetch = useCallback(() => {
    if (pointsTimerRef.current) clearTimeout(pointsTimerRef.current);
    pointsTimerRef.current = setTimeout(() => { void fetchVisiblePoints(); }, 400);
  }, [fetchVisiblePoints]);

  // inizializzazione MapLibre (una sola volta, all'arrivo dei dati)
  useEffect(() => {
    if (!data || !holderRef.current || mapRef.current) return;
    const holder = holderRef.current;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    let roFit: ResizeObserver | null = null;
    void (async () => {
      const maplibregl = await import("maplibre-gl");
      if (disposed || !holderRef.current) return;
      MLRef.current = maplibregl as unknown as typeof MapLibreNS;
      setupMapLibre(MLRef.current);

      // base: stile MapTiler OMT minimale se c'è la chiave (verificato con
      // una richiesta: chiave errata o stile assente → ripiego OSM raster)
      let style: string | MapLibreNS.StyleSpecification = osmRasterStyle();
      if (MAPTILER_KEY) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 6000);
          const r = await fetch(MAPTILER_STYLE_URL, { signal: ctrl.signal });
          clearTimeout(timer);
          if (!r.ok) throw new Error("stile MapTiler non disponibile");
          style = (await r.json()) as MapLibreNS.StyleSpecification;
        } catch {
          // nessun problema: la mappa funziona con i tile pubblici OSM
        }
      }

      const map = new maplibregl.Map({
        container: holder,
        style,
        // vista di ripiego già sull'Italia: se il contenitore non fosse
        // ancora dimensionato, la mappa non finirebbe mai altrove
        center: [12.5, 42.5],
        zoom: 4.6,
        attributionControl: false,
        maxZoom: 19,
        minZoom: 3.6,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 110 }), "bottom-left");
      map.addControl(new maplibregl.AttributionControl({
        // attribuzione sempre leggibile (non solo l'icona a comparsa)
        compact: false,
        customAttribution: MAPTILER_KEY
          ? '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
          : undefined,
      }));
      // inquadra l'Italia quando la mappa è davvero pronta (contenitore
      // dimensionato e stile caricato): un fitBounds troppo presto, con il
      // contenitore ancora a zero pixel, porterebbe la camera altrove
      let fitted = false;
      const fitItaly = () => {
        if (fitted || !data) return;
        fitted = true;
        const initial = activeZone || myZone;
        if (initial && data.zones.some(z => z.id === initial)) {
          const z = data.zones.find(zz => zz.id === initial)!;
          map.jumpTo({ center: [z.lng, z.lat], zoom: 12 });
        } else {
          map.fitBounds(ITALY, { padding: 14 });
        }
      };
      map.once("load", () => fitItaly());
      // se il contenitore cambia dimensione prima del load (layout che si
      // assesta), l'inquadratura dell'Italia resta quella giusta
      const roFitLocal = new ResizeObserver(() => { if (!fitted && styleReadyRef.current) fitItaly(); });
      roFit = roFitLocal;
      roFitLocal.observe(holder);
      map.on("resize", () => { if (!fitted && styleReadyRef.current) fitItaly(); });

      // profilo NAZIONALE unificato (36 KB): il «bordo Italia» per la
      // maschera del resto del mondo in grigio scuro — parti disgiunte,
      // winding normalizzato in worldMaskFromItalia
      void fetch("/italia-bordo.geojson").then(r => (r.ok ? r.json() : null)).then((gj: GeoJSON.FeatureCollection | null) => {
        if (!gj || disposed) return;
        bordoRef.current = gj;
        pushMondo(map, gj);
      });

      // confini ISTAT delle regioni: GeoJSON locale semplificato (92 KB).
      // Si precalcolano anche i bbox delle regioni: servono a scegliere i
      // file dei comuni (uno per regione) da scaricare in base alla vista
      void fetch("/regioni-italia.geojson").then(r => (r.ok ? r.json() : null)).then((gj: GeoJSON.FeatureCollection | null) => {
        if (!gj || disposed) return;
        regioniRef.current = {
          type: "FeatureCollection",
          features: gj.features.map(f => ({
            type: "Feature",
            properties: { nome: (f.properties as { nome?: string } | null)?.nome || "", n: normName((f.properties as { nome?: string } | null)?.nome) },
            geometry: f.geometry,
          })),
        };
        const bb = new Map<string, [number, number, number, number]>();
        for (const f of regioniRef.current.features) {
          const box = bboxOfGeom(f.geometry);
          const nome = String((f.properties as { nome?: string } | null)?.nome || "");
          if (box && nome) bb.set(nome, box);
        }
        regioniBboxRef.current = bb;
        (map.getSource("zz-regioni") as MapLibreNS.GeoJSONSource | undefined)?.setData(regioniRef.current);
        if (map.getLayer("zz-regioni-fill")) {
          map.setPaintProperty("zz-regioni-fill", "fill-color", regionMatch());
        }
        // la maschera fuori Italia dipende dal profilo nazionale unificato:
        // si (ri)costruisce appena arriva (idempotente)
        pushMondo(map, bordoRef.current);
        void fetchComuni(); // ora che i bbox ci sono, la vista può già avere comuni da caricare
      });

      map.on("style.load", () => { styleReadyRef.current = true; installLayers(); redraw(); });
      map.on("zoomend", () => { redraw(); schedulePointFetch(); });
      map.on("moveend", () => { redraw(); void fetchComuni(); schedulePointFetch(); });

      // popup dei punti immobile
      map.on("click", "zz-props", e => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as { name: string; city: string; mean: number | null; n: number; isDemo: boolean; id: string };
        const mean = p.mean == null ? null : Number(p.mean);
        new maplibregl.Popup({ className: "zz-popup", closeButton: true, maxWidth: "280px" })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="zz-pop">
              <strong>${esc(p.name)}</strong>${p.isDemo ? ' <span class="badge-demo">Dato fittizio</span>' : ""}
              <div class="zz-pop-sub">Immobile${p.city ? ` · ${esc(p.city)}` : ""}</div>
              <div class="zz-pop-score" style="color:${scoreBandColor(mean)}">
                ${mean == null ? "Nessuna recensione" : `${fmt1(mean)}/10 · ${p.n} ${p.n === 1 ? "recensione" : "recensioni"}`}
              </div>
              <a href="#/scheda/${esc(p.id)}" class="zz-pop-link">Apri la scheda</a>
            </div>`)
          .addTo(map);
      });
      // popup del comune (livello comunale): il punteggio segue l'indicatore
      // attivo (la feature porta l'id della zona, i valori si leggono dai
      // dati vivi, non stantii). I comuni FUORI catalogo — la maggior parte
      // della suddivisione — invitano a scrivere la prima recensione.
      // Nel ridisegno a pieno schermo (explorer) il click su un comune del
      // catalogo NON apre popup: apre la scheda zona in basso.
      map.on("click", "zz-comuni-fill", e => {
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as { id?: string; nome: string; prov?: string; entityId: string | null };
        const z = live.current.data?.zones.find(zz => zz.id === p.id);
        if (z && live.current.variant === "explorer" && live.current.onZonePick) {
          live.current.onZonePick(z.id);
          return;
        }
        if (!z) {
          new maplibregl.Popup({ className: "zz-popup", closeButton: true, maxWidth: "280px" })
            .setLngLat(e.lngLat)
            .setHTML(
              `<div class="zz-pop">
              <strong>${esc(p.nome)}</strong>
              <div class="zz-pop-sub">Comune${p.prov ? ` · ${esc(p.prov)}` : ""}</div>
              <div class="zz-pop-score" style="color:${scoreBandColor(null)}">Nessuna recensione pubblicata</div>
              <a href="#/recensione" class="zz-pop-link">Aggiungi questo comune e scrivi la prima recensione</a>
            </div>`)
            .addTo(map);
          return;
        }
        const sel = effKey() ? [effKey()!] : [];
        const selDefs = (live.current.data?.criteriaList || []).filter(c => sel.includes(c.key));
        let sub = "Comune · reputazione del territorio";
        let scoreHtml = "n. d.";
        let meanNum: number | null = z?.place?.mean ?? null;
        if (sel.length && z) {
          const v = critAggregate(z.place?.criteria, sel);
          // etichetta completa del criterio selezionato
          const lab = selDefs.length === 1 ? selDefs[0].label : selDefs.map(c => criterionShortLabel(c.key, c.label)).join(" + ");
          sub = `Comune · ${lab}`;
          meanNum = v ? v.mean : null;
          scoreHtml = v
            ? `${fmt1(v.mean)}/10 · ${v.n} ${v.n === 1 ? "recensione" : "recensioni"}`
            : "Nessun voto per il criterio selezionato";
        } else if (z?.place) {
          scoreHtml = `${fmt1(z.place.mean)}/10 · ${z.place.n} ${z.place.n === 1 ? "recensione" : "recensioni"}`;
        }
        new maplibregl.Popup({ className: "zz-popup", closeButton: true, maxWidth: "280px" })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="zz-pop">
              <strong>${esc(p.nome)}</strong>
              <div class="zz-pop-sub">${esc(sub)}</div>
              <div class="zz-pop-score" style="color:${scoreBandColor(meanNum)}">${scoreHtml}</div>
              ${p.entityId ? `<a href="#/zona/${esc(p.entityId)}" class="zz-pop-link">Apri la scheda della città</a>` : ""}
            </div>`)
          .addTo(map);
      });
      // popup di REGIONE e PROVINCIA (solo mappa a pieno schermo): leggere
      // l'aggregato del territorio a vista Italia senza aprire schede
      map.on("click", "zz-regioni-fill", e => {
        if (live.current.variant !== "explorer") return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as { nome?: string; n?: string };
        const d = live.current.data;
        const row = (d?.admin.regions || []).find(r => normName(regionCanonical(r.name) || "") === String(p.n || ""));
        const k = effKey();
        const lab = k ? (d?.criteriaList.find(c => c.key === k)?.label || "criterio") : "reputazione del territorio";
        let html = "Nessuna recensione pubblicata";
        let meanNum: number | null = null;
        if (row) {
          const v = k ? critAggregate(row.criteria, [k]) : (row.mean != null ? { mean: row.mean, n: row.n, multi: false } : null);
          if (v) { meanNum = v.mean; html = `${fmt1(v.mean)}/10 · ${v.n} ${v.n === 1 ? "recensione" : "recensioni"}`; }
        }
        new maplibregl.Popup({ className: "zz-popup", closeButton: true, maxWidth: "280px" })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="zz-pop">
              <strong>${esc(p.nome || "Regione")}</strong>
              <div class="zz-pop-sub">Regione · ${esc(lab)}</div>
              <div class="zz-pop-score" style="color:${scoreBandColor(meanNum)}">${html}</div>
            </div>`)
          .addTo(map);
      });
      map.on("click", "zz-province-fill", e => {
        if (live.current.variant !== "explorer") return;
        const f = e.features?.[0];
        if (!f) return;
        const p = f.properties as { name?: string };
        const d = live.current.data;
        const row = (d?.admin.provinces || []).find(r => tilerProvinceOf(r.name) === String(p.name || ""));
        const k = effKey();
        const lab = k ? (d?.criteriaList.find(c => c.key === k)?.label || "criterio") : "reputazione del territorio";
        let html = "Nessuna recensione pubblicata";
        let meanNum: number | null = null;
        if (row) {
          const v = k ? critAggregate(row.criteria, [k]) : (row.mean != null ? { mean: row.mean, n: row.n, multi: false } : null);
          if (v) { meanNum = v.mean; html = `${fmt1(v.mean)}/10 · ${v.n} ${v.n === 1 ? "recensione" : "recensioni"}`; }
        }
        new maplibregl.Popup({ className: "zz-popup", closeButton: true, maxWidth: "280px" })
          .setLngLat(e.lngLat)
          .setHTML(
            `<div class="zz-pop">
              <strong>${esc(row?.name || p.name || "Provincia")}</strong>
              <div class="zz-pop-sub">Provincia · ${esc(lab)}</div>
              <div class="zz-pop-score" style="color:${scoreBandColor(meanNum)}">${html}</div>
            </div>`)
          .addTo(map);
      });
      for (const layerId of ["zz-props", "zz-comuni-fill", "zz-regioni-fill", "zz-province-fill"]) {
        map.on("mouseenter", layerId, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", layerId, () => { map.getCanvas().style.cursor = ""; });
      }

      installLayers();
      redraw();
      void fetchComuni();
      void fetchVisiblePoints(); // i punti dell'area iniziale, senza attendere lo spostamento
      // tiene la mappa allineata quando il contenitore cambia dimensione
      ro = new ResizeObserver(() => map.resize());
      ro.observe(holder);
    })();
    return () => {
      disposed = true;
      ro?.disconnect();
      roFit?.disconnect();
      styleReadyRef.current = false;
      if (pointsTimerRef.current) clearTimeout(pointsTimerRef.current);
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
      MLRef.current = null;
      comuniAskedRef.current = new Set();
      comuniBundledRef.current = new Map();
      comuniFallbackRef.current = new Map();
      comuniRegionsRef.current = new Set();
      regioniBboxRef.current = null;
      pointsRef.current = new Map();
      pointsBoxRef.current = null;
    };
  }, [data]);

  // ridisegno quando cambiano dati, modalità, zona attiva, città di
  // riferimento o FILTRO PER CRITERIO: i tre coropleti vengono ripitturati
  // (installLayers aggiorna le espressioni colore), pin/aree ricostruiti e
  // la sorgente comuni riaccoppiata al catalogo (id/entityId dei popup)
  useEffect(() => {
    live.current = { data, mode, activeZone, myZone, critSel, indicator, variant, filters, onZonePick };
    const map = mapRef.current;
    if (!map) return;
    if (styleReadyRef.current) {
      installLayers();
      redraw();
      pushComuni();
    }
  }, [data, mode, activeZone, myZone, critSel, indicator, variant, filters, onZonePick, installLayers, redraw, pushComuni]);

  const focusZone = useCallback((zoneId: string, animate = true) => {
    const map = mapRef.current;
    const z = live.current.data?.zones.find(zz => zz.id === zoneId);
    if (!map || !z) return;
    if (animate) map.flyTo({ center: [z.lng, z.lat], zoom: 12, duration: 0.9 });
    else map.jumpTo({ center: [z.lng, z.lat], zoom: 12 });
  }, []);
  const italyView = useCallback(() => {
    mapRef.current?.fitBounds(ITALY, { padding: 14 });
  }, []);
  const flyTo = useCallback((lat: number, lng: number, zoom = 11.5) => {
    mapRef.current?.flyTo({ center: [lng, lat], zoom, duration: 0.9 });
  }, []);

  const useGps = () => {
    if (!navigator.geolocation || !data) {
      toast("Geolocalizzazione non disponibile in questo browser: scegli la città dall'elenco.", "err");
      return;
    }
    toast("Rilevo la posizione… le coordinate servono solo al momento e non vengono salvate.");
    navigator.geolocation.getCurrentPosition(
      pos => {
        // città coperta più vicina (distanza locale approssimata)
        const R = 6371, rad = Math.PI / 180;
        const m = Math.cos(pos.coords.latitude * rad);
        let best: MapData["zones"][number] | null = null, bd = Infinity;
        for (const z of data.zones) {
          const dLat = (z.lat - pos.coords.latitude) * rad;
          const dLng = (z.lng - pos.coords.longitude) * rad;
          const d = R * Math.sqrt(dLat * dLat + (dLng * m) * (dLng * m));
          if (d < bd) { bd = d; best = z; }
        }
        if (best) {
          setMyZone(best.id);
          focusZone(best.id, true);
          toast(`Città di riferimento: ${best.name}. Coordinate scartate.`);
        }
      },
      err => {
        const why = err.code === 1 ? "autorizzazione negata" : err.code === 2 ? "posizione non disponibile" : "tempo scaduto";
        toast(`GPS non utilizzabile (${why}): scegli la città dall'elenco.`, "err");
      },
      { timeout: 8000, maximumAge: 600000, enableHighAccuracy: false }
    );
  };

  // comandi esposti al contenitore (variante explorer): sempre aggiornati,
  // così il bottone «vicino a me» del pannello usa i dati e i toast vivi
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = { focusZone, italyView, locate: useGps, flyTo };
    return () => { apiRef.current = null; };
  });

  if (!data) {
    return (
      <div className="map-viewport" role="application" aria-label="Mappa in caricamento">
        <p className="map-loading">Caricamento della mappa…</p>
      </div>
    );
  }

  return (
    <div className={`map-viewport${variant === "explorer" ? " mapx-full" : ""}`} role="application"
      aria-label="Mappa delle reputazioni del territorio italiano (cartografia MapTiler/OpenStreetMap). Trascina per esplorare, usa la rotella o i pulsanti per lo zoom. A livello nazionale le regioni sono colorate per reputazione; zoomando passano le province e poi la suddivisione in tutti i comuni d'Italia (confini ISTAT), colorati dove ci sono recensioni. I chip dell'indicatore colorano il territorio in base al singolo criterio di valutazione delle zone. I punti immobile aprono una scheda sintetica.">
      <div className="map-holder" ref={holderRef}></div>
      {/* pannello ricerca città + pulsanti Criterio IMPILATI in una colonna:
          solo nella variante embed — nella mappa ridisegnata i controlli
          stanno nella colonna/pannello del contenitore, non sulla mappa */}
      {variant !== "explorer" ? (
      <div className="map-topleft">
      <div className="map-loc">
        <span aria-hidden="true">◎</span>
        <select className="map-zone-select" aria-label="La tua città di riferimento"
          value={myZone || ""}
          onChange={e => {
            const zid = e.target.value || null;
            setMyZone(zid);
            if (zid) {
              focusZone(zid, true);
              toast("Città di riferimento: " + (data.zones.find(z => z.id === zid)?.name || "") + ". Preferenza salvata solo su questo dispositivo.");
            } else {
              italyView();
              toast("Città di riferimento rimossa.");
            }
          }}>
          <option value="">La tua città…</option>
          {data.zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
        </select>
        <button className="btn btn-ghost btn-xs" onClick={useGps}
          title="Usa la mia posizione: le coordinate servono solo al momento e non vengono salvate">GPS</button>
      </div>
      <div className="map-crit" role="group"
        aria-label="Colora la mappa in base ai criteri di valutazione delle zone">
        <span className="map-crit-lab" aria-hidden="true">Criterio:</span>
        <button type="button" className={`map-crit-chip${critSel.length ? "" : " on"}`}
          aria-pressed={critSel.length === 0}
          title="Reputazione complessiva: media di tutte le recensioni delle schede del territorio"
          onClick={() => setCritSel([])}>Complessiva</button>
        {(data.criteriaList || []).map(c => {
          const on = critSel[0] === c.key;
          return (
            <button type="button" key={c.key} className={`map-crit-chip${on ? " on" : ""}`}
              aria-pressed={on} title={`Colora per: ${c.label} (secondo clic per tornare alla reputazione complessiva)`}
              onClick={() => setCritSel(s => (s[0] === c.key ? [] : [c.key]))}>
              {criterionShortLabel(c.key, c.label)}
            </button>
          );
        })}
      </div>
      </div>
      ) : null}
      {variant !== "explorer" ? (
      <div className="map-italy-btn">
        <button type="button" onClick={italyView} title="Torna alla vista dell'Italia intera: regioni colorate per reputazione">Vista Italia</button>
      </div>
      ) : null}
    </div>
  );
}

export function MapLegend() {
  return (
    <div className="map-legend">
      <span className="leg-grad" aria-hidden="true">
        <span style={{ background: MAP_SCALE.low }}></span>
        <span style={{ background: MAP_SCALE.midLow }}></span>
        <span style={{ background: MAP_SCALE.midHigh }}></span>
        <span style={{ background: MAP_SCALE.high }}></span>
      </span>
      Qualità bassa → alta
      <span className="leg-few" aria-hidden="true" style={{ background: MAP_SCALE.few }}></span> Pochi dati
      <span className="small muted">Vista Italia: regioni colorate per reputazione · zoomando: province e poi la suddivisione in tutti i comuni d&apos;Italia, colorati dove ci sono recensioni (confini comunali: dati ISTAT) · i chip dell&apos;indicatore colorano per Servizi, Trasporti, Sicurezza, Verde e aria, Costi · fuori dall&apos;Italia oscurato · Cartografia © MapTiler, © OpenStreetMap contributors</span>
    </div>
  );
}
