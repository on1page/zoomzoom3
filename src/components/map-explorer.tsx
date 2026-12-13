"use client";
// ZoomZoom — mappa ridisegnata a pieno schermo (esploratore del territorio).
//
// DESKTOP (> 768 px): colonna sinistra di 380 px — logo, ricerca a pillola,
// «Colora la mappa per» con i chip degli indicatori, «Altri filtri» a
// comparsa con il conteggio degli attivi, elenco zone sincronizzato e scheda
// zona in fondo. La mappa occupa tutto il resto; zoom in alto a destra
// (MapLibre), legenda in basso a sinistra, attribuzione sempre visibile.
//
// MOBILE (fino a 768 px): mappa a tutto schermo. In alto SOLO la pillola di
// ricerca (48 px) e il pulsante Filtri (44 px) con il numero di filtri
// attivi. Il pannello dei filtri si apre a scorrimento laterale e inizia
// con la scelta dell'INDICATORE della zona (Servizi, Sicurezza, Trasporti,
// Verde, Costi): ricolora mappa, pin, elenco zone e scheda; seguono natura
// dell'esperienza, tipologia, punteggio minimo, numero minimo di indagini,
// solo verificate. La scheda zona sta in basso con i suoi tre stati; legenda
// piccola e pulsante posizione sopra la scheda; safe area di iPhone
// rispettate (env(safe-area-inset-*)).
//
// Accessibilità: elenco zone sincronizzato con la mappa (bottone → volo +
// scheda), tutto raggiungibile da tastiera, aria-label sui pulsanti con
// sola icona, bersagli di almeno 44 px, il colore non è mai l'unico segnale
// (accanto a ogni barra e chip c'è il valore, la legenda dichiara i ruoli).
// Privacy invariata: solo immobili come punti, aggregati con soglia e
// soppressione, nessuna persona geolocalizzata; i filtri agiscono sui
// punti immobile, mai sugli aggregati.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmt1 } from "@/lib/client/api";
import { useApp } from "@/lib/client/store";
import { PlaceSearch, type Place } from "./place-search";
import { MapViewport, type MapData, type MapPointFilters, type MapViewportApi } from "./map";
import { ZoneSheet, sheetVh, type SheetState } from "./zone-sheet";
import { criterionShortLabel, mapQualityColor, MAP_SCALE } from "@/lib/map-criteria";

/** breakpoint del ridisegno: fino a 768 px si usa l'impaginazione mobile */
function useMaxWidth(px: number): boolean {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${px}px)`);
    const on = () => setYes(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [px]);
  return yes;
}

type FiltersState = MapPointFilters;

export function MapExplorer() {
  const { boot } = useApp();
  const [data, setData] = useState<MapData | null>(null);
  const [indicatorKey, setIndicatorKey] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheetState, setSheetState] = useState<SheetState>("half");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<FiltersState>({ minScore: null, minN: null, verifOnly: false, kinds: [], tipos: [] });
  const apiRef = useRef<MapViewportApi | null>(null);
  const filtersBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelCloseRef = useRef<HTMLButtonElement | null>(null);
  const colSheetRef = useRef<HTMLDivElement | null>(null);
  const isMobile = useMaxWidth(768);

  useEffect(() => {
    void api<MapData>("/api/public/map").then(res => { if (res.ok) setData(res); });
  }, []);

  const zone = useMemo(() => data?.zones.find(z => z.id === selectedId) ?? null, [data, selectedId]);
  const criteriaList = data?.criteriaList ?? [];
  const thresholds = data?.thresholds ?? { mapMinAggregate: 3, minReviews: 3 };
  // nature di esperienza: etichette dal catalogo (DB), mai scritte nel codice
  const immoKinds = boot?.categories.find(c => c.id === "immobile")?.experienceKinds ?? [];
  // tipologie dichiarate degli immobili presenti: dall'ENDPOINT (distinct
  // sul catalogo), così il pannello filtri non dipende dai punti già
  // caricati per area visibile; per retrocompatibilità si deriva dai punti
  const tipos = useMemo(
    () => data?.tipos ?? [...new Set((data?.markers ?? []).map(m => m.subtitle).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b)),
    [data],
  );
  // elenco sincronizzato: le zone del catalogo con aggregati pubblicati
  const zoneList = useMemo(
    () => (data?.zones ?? []).filter(z => z.place).sort((a, b) => b.place!.n - a.place!.n),
    [data],
  );

  const activeFilters = ([
    filters.kinds.length > 0,
    filters.tipos.length > 0,
    filters.minScore != null && filters.minScore > 0,
    filters.minN != null && filters.minN > 0,
    filters.verifOnly,
  ] as boolean[]).filter(Boolean).length;
  // nel pulsante mobile «Filtri» conta anche l'indicatore attivo: per chi
  // cerca dal telefono è un filtro a tutti gli effetti (ricolora mappa,
  // pin e elenco zone)
  const mobileFiltersCount = activeFilters + (indicatorKey != null ? 1 : 0);

  const pickZone = (id: string, fly: boolean) => {
    setSelectedId(id);
    setSheetState("half");
    if (fly) apiRef.current?.focusZone(id, true);
  };

  const onSearchPick = (p: Place) => {
    if (p.localId) pickZone(p.localId, true);
    else if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) apiRef.current?.flyTo(p.lat, p.lng, 12);
  };

  const closeFilters = () => {
    setFiltersOpen(false);
    filtersBtnRef.current?.focus();
  };
  // il pannello mobile apre con il focus sul pulsante di chiusura
  useEffect(() => {
    if (filtersOpen && isMobile) panelCloseRef.current?.focus();
  }, [filtersOpen, isMobile]);

  // desktop: quando si sceglie una zona, la scheda in fondo alla colonna
  // viene portata in vista (la colonna scorre come un unico flusso)
  useEffect(() => {
    if (selectedId && !isMobile) colSheetRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [selectedId, isMobile]);

  const toggleList = (arr: string[], v: string) => (arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v]);
  const resetFilters = () => setFilters({ minScore: null, minN: null, verifOnly: false, kinds: [], tipos: [] });
  // dal pannello mobile «Filtri» si azzera tutto: anche l'indicatore attivo
  const resetFiltersMobile = () => {
    resetFilters();
    setIndicatorKey(null);
  };

  if (!boot) return null;

  const searchBox = (
    <div className="mapx-search">
      <PlaceSearch localZones={boot.zones} onPick={onSearchPick}
        placeholder="Cerca indirizzo o quartiere" id="mapx-q" />
    </div>
  );

  const chips = (
    <div className="mapx-chips" role="group" aria-label="Colora la mappa per indicatore">
      <button type="button" className={`mapx-chip${indicatorKey == null ? " on" : ""}`}
        aria-pressed={indicatorKey == null}
        title="Reputazione complessiva: media di tutte le indagini del territorio"
        onClick={() => setIndicatorKey(null)}>Tutti</button>
      {criteriaList.map(c => (
        <button type="button" key={c.key} className={`mapx-chip${indicatorKey === c.key ? " on" : ""}`}
          aria-pressed={indicatorKey === c.key} title={c.label}
          onClick={() => setIndicatorKey(indicatorKey === c.key ? null : c.key)}>
          {criterionShortLabel(c.key, c.label)}
        </button>
      ))}
    </div>
  );

  // selezione dell'indicatore per il pannello filtri MOBILE (Servizi,
  // Sicurezza, Trasporti, Verde, Costi): su desktop la stessa scelta sta
  // nella sezione «Colora la mappa per» della colonna sinistra
  const indicatorPanel = criteriaList.length ? (
    <fieldset className="mapx-fgroup">
      <legend>Indicatore della zona</legend>
      <div className="mapx-fopts" role="group" aria-label="Indicatore della zona: ricolora mappa, pin ed elenco">
        <button type="button" className={`mapx-chip${indicatorKey == null ? " on" : ""}`}
          aria-pressed={indicatorKey == null}
          title="Reputazione complessiva: media di tutte le indagini del territorio"
          onClick={() => setIndicatorKey(null)}>Tutti</button>
        {criteriaList.map(c => (
          <button type="button" key={c.key} className={`mapx-chip${indicatorKey === c.key ? " on" : ""}`}
            aria-pressed={indicatorKey === c.key} title={c.label}
            onClick={() => setIndicatorKey(indicatorKey === c.key ? null : c.key)}>
            {criterionShortLabel(c.key, c.label)}
          </button>
        ))}
      </div>
    </fieldset>
  ) : null;

  const filtersBody = (
    <>
      {immoKinds.length ? (
        <fieldset className="mapx-fgroup">
          <legend>Natura dell&apos;esperienza</legend>
          <div className="mapx-fopts" role="group" aria-label="Natura dell'esperienza">
            {immoKinds.map(k => (
              <button type="button" key={k} className={`mapx-chip${filters.kinds.includes(k) ? " on" : ""}`}
                aria-pressed={filters.kinds.includes(k)}
                onClick={() => setFilters(f => ({ ...f, kinds: toggleList(f.kinds, k) }))}>{k}</button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {tipos.length ? (
        <fieldset className="mapx-fgroup">
          <legend>Tipologia</legend>
          <div className="mapx-fopts" role="group" aria-label="Tipologia dichiarata della scheda">
            {tipos.map(t => (
              <button type="button" key={t} className={`mapx-chip${filters.tipos.includes(t) ? " on" : ""}`}
                aria-pressed={filters.tipos.includes(t)}
                onClick={() => setFilters(f => ({ ...f, tipos: toggleList(f.tipos, t) }))}>{t}</button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="mapx-fgroup">
        <h3 className="mapx-flab">Punteggio minimo</h3>
        <div className="mapx-stepper" role="group" aria-label="Punteggio minimo delle schede">
          <button type="button" aria-label="Riduci il punteggio minimo"
            onClick={() => setFilters(f => ({ ...f, minScore: Math.max(0, (f.minScore ?? 0) - 0.5) }))}>−</button>
          <span>{filters.minScore == null || filters.minScore === 0 ? "qualsiasi" : `${fmt1(filters.minScore)} o più`}</span>
          <button type="button" aria-label="Aumenta il punteggio minimo"
            onClick={() => setFilters(f => ({ ...f, minScore: Math.min(10, (f.minScore ?? 0) + 0.5) }))}>+</button>
        </div>
      </div>
      <div className="mapx-fgroup">
        <h3 className="mapx-flab">Indagini almeno</h3>
        <div className="mapx-stepper" role="group" aria-label="Numero minimo di indagini">
          <button type="button" aria-label="Riduci il numero minimo di indagini"
            onClick={() => setFilters(f => ({ ...f, minN: Math.max(0, (f.minN ?? 0) - 1) }))}>−</button>
          <span>{filters.minN == null || filters.minN === 0 ? "qualsiasi" : `${filters.minN} o più`}</span>
          <button type="button" aria-label="Aumenta il numero minimo di indagini"
            onClick={() => setFilters(f => ({ ...f, minN: Math.min(50, (f.minN ?? 0) + 1) }))}>+</button>
        </div>
      </div>
      <div className="mapx-fgroup">
        <button type="button" className={`mapx-chip mapx-chip-big${filters.verifOnly ? " on" : ""}`}
          aria-pressed={filters.verifOnly}
          onClick={() => setFilters(f => ({ ...f, verifOnly: !f.verifOnly }))}>Solo verificate</button>
      </div>
      {activeFilters ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={isMobile ? resetFiltersMobile : resetFilters}>Azzera filtri ({isMobile ? mobileFiltersCount : activeFilters})</button>
      ) : null}
    </>
  );

  // valore mostrato per una zona dell'elenco: la media complessiva oppure,
  // con un indicatore attivo, il voto di quell'indicatore (niente dati →
  // «n.d.», mai il valore complessivo spacciato per indicatore)
  const zoneRowValue = (z: (typeof zoneList)[number]): number | null =>
    indicatorKey == null
      ? z.place!.mean
      : ((z.place!.criteria?.[indicatorKey] as [number, number] | undefined)?.[0] ?? null);
  const zList = indicatorKey == null
    ? zoneList
    : [...zoneList].sort((a, b) => (zoneRowValue(b) ?? -1) - (zoneRowValue(a) ?? -1));

  const zoneListBody = (
    <div className="mapx-fgroup">
      <h3 className="mapx-flab">Elenco zone</h3>
      <ul className="mapx-zlist">
        {zList.map(z => {
          const v = zoneRowValue(z);
          const color = v == null ? MAP_SCALE.few : mapQualityColor(v);
          const ink = color === MAP_SCALE.high || color === MAP_SCALE.low ? "#fff" : "#14212E";
          return (
            <li key={z.id}>
              <button type="button" onClick={() => { pickZone(z.id, true); if (isMobile) closeFilters(); }}
                aria-label={v == null
                  ? `Apri la scheda della zona ${z.name}: voto ${indicatorKey == null ? "non pubblicato" : "di questo indicatore non disponibile"}`
                  : `Apri la scheda della zona ${z.name}: voto ${fmt1(v)} su 10`}>
                <span className="mapx-zlist-name">{z.name}</span>
                <span className="mapx-zlist-score" style={{ background: color, color: ink }} aria-hidden="true">
                  {v == null ? "n.d." : fmt1(v)}
                </span>
              </button>
            </li>
          );
        })}
        {!zoneList.length ? <li className="small muted">Nessuna zona con aggregati pubblicati: scrivi la prima indagine.</li> : null}
      </ul>
      <p className="mapx-note">Dalla mappa non si risale a chi ha contribuito a un&apos;indagine né a quando: solo aggregati con soglia e soppressione. Le persone fisiche non compaiono mai tra i punti.</p>
      {boot.site.demoMode ? <p className="mapx-note"><b>Istanza dimostrativa:</b> i contenuti sono inventati e marcati «dato fittizio» / «dato dimostrativo».</p> : null}
    </div>
  );

  // la scheda mobile sposta l'ancora di legenda e attribuzione
  const sheetH = isMobile && zone ? `calc(${sheetVh(sheetState)} + 16px)` : "12px";

  return (
    <div className={`mapx${isMobile ? " mapx-mobile" : " mapx-desktop"}`} style={{ ["--sheet-h" as string]: sheetH }}>
      <h1 className="sr-only">Mappa delle reputazioni del territorio italiano</h1>

      {/* ————— colonna sinistra (solo desktop) ————— */}
      {!isMobile ? (
        <aside className="mapx-col" aria-label="Comandi della mappa">
          <div className="mapx-brand">
            <a href="#/" className="mapx-logo" title="Torna alla home di ZoomZoom">{boot.site.name}</a>
            <p className="mapx-tagline">La reputazione del territorio, a colpo d&apos;occhio.</p>
          </div>
          {searchBox}
          <div className="mapx-col-scroll">
            <section className="mapx-group">
              <h2 className="mapx-group-h">Colora la mappa per</h2>
              {chips}
            </section>
            <section className="mapx-group">
              <details className="mapx-more" open={activeFilters > 0 || undefined}>
                <summary>Altri filtri{activeFilters ? <span className="mapx-more-n"> · {activeFilters} attiv{activeFilters === 1 ? "o" : "i"}</span> : null}</summary>
                <div className="mapx-more-body">
                  {filtersBody}
                </div>
              </details>
            </section>
            {zoneListBody}
          </div>
          <div className="mapx-col-sheet" ref={colSheetRef}>
            {zone ? (
              <ZoneSheet zone={zone} criteriaList={criteriaList} thresholds={thresholds}
                indicatorKey={indicatorKey} onIndicatorChange={setIndicatorKey}
                layout="panel" showChips={false} />
            ) : (
              <p className="mapx-hint">Tocca un comune colorato, cerca un indirizzo o scegli una zona dall&apos;elenco: la sua reputazione compare qui, con il confronto per indicatore.</p>
            )}
          </div>
        </aside>
      ) : null}

      {/* ————— mappa ————— */}
      <div className="mapx-map">
        <MapViewport variant="explorer" mode="immobili"
          activeZone={selectedId ?? undefined}
          indicator={indicatorKey} onIndicatorChange={setIndicatorKey}
          filters={filters} onZonePick={id => pickZone(id, false)}
          apiRef={apiRef} data={data} />

        {/* mobile: in alto SOLO ricerca e Filtri */}
        {isMobile ? (
          <div className="mapx-topbar">
            {searchBox}
            <button type="button" ref={filtersBtnRef} className="mapx-filters-btn"
              aria-expanded={filtersOpen} aria-controls="mapx-filters-panel"
              onClick={() => setFiltersOpen(o => !o)}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18M3 12h12M3 18h6" /><circle cx="17.5" cy="16" r="2.5" /><circle cx="19" cy="8" r="2" /></svg>
              <span>Filtri</span>
              {mobileFiltersCount ? <span className="mapx-filters-n" aria-label={`${mobileFiltersCount} filtri attivi`}>{mobileFiltersCount}</span> : null}
            </button>
          </div>
        ) : null}

        {/* pannello filtri a scorrimento (mobile) */}
        {isMobile && filtersOpen ? (
          <>
            <div className="mapx-backdrop" onClick={closeFilters} aria-hidden="true"></div>
            <aside className="mapx-filters-panel" id="mapx-filters-panel" role="dialog" aria-modal="false"
              aria-label="Filtri della mappa" onKeyDown={e => { if (e.key === "Escape") closeFilters(); }}>
              <header className="mapx-filters-head">
                <h2>Filtri</h2>
                <button type="button" ref={panelCloseRef} className="mapx-filters-close" aria-label="Chiudi il pannello dei filtri" onClick={closeFilters}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19" /></svg>
                </button>
              </header>
              {/* l'indicatore della zona viene prima dei filtri dei punti:
                  è la domanda che il telefono fa per primo — com'è la zona? */}
              {indicatorPanel}
              {filtersBody}
              {zoneListBody}
            </aside>
          </>
        ) : null}

        {/* legenda piccola: mobile sopra la scheda, desktop in basso a sinistra */}
        <div className="mapx-legend" role="img"
          aria-label="Legenda: la qualità va da bassa (arancio scuro) a alta (blu); il grigio segnala poche esperienze, sotto la soglia di pubblicazione.">
          <span className="leg-grad" aria-hidden="true">
            <span style={{ background: MAP_SCALE.low }}></span>
            <span style={{ background: MAP_SCALE.midLow }}></span>
            <span style={{ background: MAP_SCALE.midHigh }}></span>
            <span style={{ background: MAP_SCALE.high }}></span>
          </span>
          <span className="mapx-legend-t">Qualità bassa → alta</span>
          <span className="leg-few" aria-hidden="true" style={{ background: MAP_SCALE.few }}></span>
          <span className="mapx-legend-t">Pochi dati</span>
        </div>

        {/* comandi a destra: vista Italia (desktop) e posizione (sempre) */}
        <div className="mapx-cmds">
          {!isMobile ? (
            <button type="button" className="mapx-cmd" onClick={() => apiRef.current?.italyView()}
              title="Torna alla vista dell'Italia intera">Vista Italia</button>
          ) : null}
          <button type="button" className="mapx-cmd mapx-cmd-icon" onClick={() => apiRef.current?.locate()}
            aria-label="Vai alla zona coperta più vicina alla mia posizione: le coordinate servono solo al momento e non vengono salvate"
            title="Vai alla zona coperta più vicina alla mia posizione: le coordinate servono solo al momento e non vengono salvate">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" /></svg>
          </button>
        </div>

        {/* scheda zona a scorrimento (solo mobile) */}
        {isMobile && zone ? (
          <ZoneSheet zone={zone} criteriaList={criteriaList} thresholds={thresholds}
            indicatorKey={indicatorKey} onIndicatorChange={setIndicatorKey}
            layout="sheet" showChips state={sheetState} onStateChange={setSheetState}
            onClose={() => setSelectedId(null)} />
        ) : null}
      </div>
    </div>
  );
}
