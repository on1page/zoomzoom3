"use client";
// ZoomZoom — mini-mappa della scheda: mostra l'immobile sulla cartografia
// reale. Stessa base della mappa principale (MapTiler OMT con ripiego sui
// tile pubblici OpenStreetMap), pin statico sull'indirizzo pubblico della
// scheda: qui si guarda, non si sceglie (il piazzamento sta nel modulo di
// aggiunta). Nessun dato lascia il browser: la posizione è quella già
// pubblica della scheda, mai quella dell'utente.
// Lo zoom con la rotella è spento per non inghiottire lo scorrimento della
// pagina; lo zoom resta disponibile dai controlli e col doppio tap.
import { useEffect, useRef } from "react";
import type * as MapLibreNS from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// chiave e stile MapTiler (OMT minimale), come nella mappa principale:
// senza chiave si usano i tile raster pubblici di OpenStreetMap
const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY || "";
const MAPTILER_STYLE = process.env.NEXT_PUBLIC_MAPTILER_STYLE || "backdrop-light";
const MAPTILER_STYLE_URL = `https://api.maptiler.com/maps/${MAPTILER_STYLE}/style.json?key=${MAPTILER_KEY}`;

// worker di MapLibre servito dal progetto (vedi mappa principale)
const MAPLIBRE_WORKER_URL = "/maplibre-gl-worker.mjs";
function setupMapLibre(ML: typeof MapLibreNS): void {
  try { ML.setWorkerUrl(MAPLIBRE_WORKER_URL); } catch { /* già impostato */ }
}

function osmRasterStyle(): MapLibreNS.StyleSpecification {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  };
}

export function EntityMiniMap({ geo, label }: { geo: { lat: number; lng: number }; label: string }) {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreNS.Map | null>(null);
  const markerRef = useRef<MapLibreNS.Marker | null>(null);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    let disposed = false;
    let ro: ResizeObserver | null = null;
    void (async () => {
      const maplibregl = await import("maplibre-gl");
      if (disposed || !holderRef.current) return;
      const ML = maplibregl as unknown as typeof MapLibreNS;
      setupMapLibre(ML);

      // base: MapTiler se c'è la chiave (verificata), altrimenti OSM raster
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
          // ripiego silenzioso sui tile pubblici
        }
      }

      const map = new maplibregl.Map({
        container: holder,
        style,
        attributionControl: false,
        center: [geo.lng, geo.lat],
        zoom: 16,
        maxZoom: 19,
        minZoom: 3.6,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }), "top-right");
      map.addControl(new maplibregl.AttributionControl({
        compact: true,
        customAttribution: MAPTILER_KEY
          ? '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
          : undefined,
      }));
      // la mappa sta dentro una pagina che scorre: la rotella scorre la
      // pagina, non la mappa
      map.scrollZoom.disable();

      // pin statico sull'indirizzo pubblico della scheda (non trascinabile)
      const el = document.createElement("div");
      el.className = "zz-loc-pin-wrap";
      el.innerHTML = '<div class="zz-loc-pin"><span class="zz-loc-dot"></span></div>';
      el.title = "Posizione indicativa dell'immobile";
      markerRef.current = new ML.Marker({ element: el, anchor: "center" })
        .setLngLat([geo.lng, geo.lat])
        .addTo(map);

      ro = new ResizeObserver(() => map.resize());
      ro.observe(holder);
    })();
    return () => {
      disposed = true;
      ro?.disconnect();
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // la posizione di una scheda non cambia durante la vita della pagina
  }, []);

  return (
    <div className="mini-map-box">
      <div className="mini-map" ref={holderRef} role="application"
        aria-label={`Mappa con la posizione indicativa di ${label}`}></div>
    </div>
  );
}
