"use client";
// ZoomZoom — scheda zona del ridisegno della mappa.
//
// MOBILE: scheda a scorrimento in basso con TRE STATI (ridotta, metà, piena),
// trascinabile con il dito e usabile da tastiera (frecce su/giù sull'handle,
// Home/End, Escape per ridurre). Il colore non è mai l'unico segnale: accanto
// a ogni barra c'è il valore numerico, e la didascalia dichiara i ruoli
// (blu = copertura entro 500 m, arancio = qualità percepita).
//
// DESKTOP: lo stesso contenuto in versione «pannello» sta in fondo alla
// colonna sinistra (380 px), senza handle: scorre dentro la colonna.
//
// REGOLE DEI DATI (applicate qui, dati reali dall'endpoint del contesto zona):
//  - il voto del riquadro è l'aggregato del COMUNE (zone.place), con la
//    soglia di soppressione: sotto soglia «Poche esperienze», mai zero;
//  - «N esperienze · M verificate» = recensioni pubblicate nel comune e
//    loro verificate (conteggi aggregati, soppressi sotto soglia);
//  - per ogni indicatore: barra ARANCIO = qualità percepita (voti dei
//    criteri, stessa soglia), barra BLU = copertura dei servizi entro
//    500 m dal centro, DATO REALE OpenStreetMap dall'endpoint
//    /api/public/zone-context (importazione Overpass con cache nel DB);
//    il badge «dato dimostrativo» compare solo per i valori marcati isDemo;
//    Sicurezza e Costi non hanno copertura per scelta: si mostra solo la
//    qualità percepita;
//  - null mostra «dato non disponibile», MAI una barra a zero;
//  - fonte, data e licenza della copertura sono sempre dichiarati;
//  - niente dati OMI: solo il bottone che apre il servizio ufficiale
//    dell'Agenzia delle Entrate in una nuova scheda.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmt1, fmtMonthYear } from "@/lib/client/api";
import { criterionShortLabel, mapQualityColor, MAP_SCALE, type ZoneCoveragePayload } from "@/lib/map-criteria";
import type { ZoneRow } from "./map";

export const OMI_URL = "https://www.agenziaentrate.gov.it/portale/schede/fabbricatiterreni/omi/banche-dati/quotazioni-immobiliari";

export type SheetState = "collapsed" | "half" | "full";

/** Contesto zona (copertura reale dei servizi) — risposta dell'endpoint. */
type ZoneCtx = { coverage: Record<string, ZoneCoveragePayload>; imported: boolean };
// contesto già scaricato in questa sessione: si mostra senza rifare la
// richiesta finché la scheda resta aperta (cache di sessione per zona)
const ctxCache = new Map<string, ZoneCtx>();

// altezze dei tre stati come frazione dell'altezza della finestra
const STATE_H: Record<SheetState, number> = { collapsed: 0.17, half: 0.5, full: 0.92 };
const ORDER: SheetState[] = ["collapsed", "half", "full"];

/** Altezza (vh) di uno stato della scheda mobile: serve al contenitore per
 *  agganciare legenda e attribuzione sempre SOPRA la scheda. */
export function sheetVh(state: SheetState): string {
  return `${STATE_H[state] * 100}vh`;
}

type Props = {
  zone: ZoneRow;
  criteriaList: Array<{ key: string; label: string }>;
  thresholds: { mapMinAggregate: number };
  indicatorKey: string | null;
  onIndicatorChange: (k: string | null) => void;
  /** layout mobile: scheda flottante con handle e tre stati */
  layout?: "sheet" | "panel";
  state?: SheetState;
  onStateChange?: (s: SheetState) => void;
  onClose?: () => void;
  /** riga di chip dentro la scheda (mobile); su desktop i chip stanno in colonna */
  showChips?: boolean;
};

export function ZoneSheet({
  zone, criteriaList, thresholds, indicatorKey, onIndicatorChange,
  layout = "sheet", state = "half", onStateChange, onClose, showChips = true,
}: Props) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  /* ---- contesto zona: copertura reale dei servizi dall'endpoint pubblico
     (importazione OpenStreetMap con cache nel DB), con cache di sessione
     per non ripetere la richiesta a ogni apertura della stessa zona ---- */
  const [ctx, setCtx] = useState<ZoneCtx | null>(ctxCache.get(zone.id) ?? null);
  const [ctxLoading, setCtxLoading] = useState(!ctxCache.has(zone.id));
  useEffect(() => {
    let alive = true;
    const cached = ctxCache.get(zone.id);
    if (cached) { setCtx(cached); setCtxLoading(false); return; }
    setCtxLoading(true);
    void api<ZoneCtx>(`/api/public/zone-context?zone=${encodeURIComponent(zone.id)}`).then(res => {
      if (!alive) return;
      setCtxLoading(false);
      if (!res.ok) return; // la copertura resta «dato non disponibile", MAI inventata
      const val: ZoneCtx = {
        coverage: ((res as { coverage?: Record<string, ZoneCoveragePayload> }).coverage) ?? {},
        imported: !!(res as { imported?: boolean }).imported,
      };
      ctxCache.set(zone.id, val);
      setCtx(val);
    });
    return () => { alive = false; };
  }, [zone.id]);

  const setH = useCallback((s: SheetState) => onStateChange?.(s), [onStateChange]);

  /* ---- trascinamento (pointer events: mouse, penna, dito) ---- */
  const onPointerDown = (e: React.PointerEvent) => {
    if (layout !== "sheet") return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { startY: e.clientY, startH: window.innerHeight * STATE_H[state] };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const el = sheetRef.current;
    if (!d || !el) return;
    const h = Math.min(window.innerHeight * 0.95, Math.max(64, d.startH + (d.startY - e.clientY)));
    el.style.transition = "none";
    el.style.height = `${h}px`;
  };
  const endDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const el = sheetRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!d || !el) return;
    const h = el.getBoundingClientRect().height;
    el.style.transition = "";
    el.style.height = "";
    // scatto allo stato più vicino
    const target = ORDER.reduce((best, s) =>
      Math.abs(window.innerHeight * STATE_H[s] - h) < Math.abs(window.innerHeight * STATE_H[best] - h) ? s : best, "half" as SheetState);
    setH(target);
    e.preventDefault();
  };
  const onHandleKey = (e: React.KeyboardEvent) => {
    if (layout !== "sheet") return;
    const i = ORDER.indexOf(state);
    if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); setH(ORDER[Math.min(2, i + 1)]); }
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); setH(ORDER[Math.max(0, i - 1)]); }
    else if (e.key === "Home") { e.preventDefault(); setH("collapsed"); }
    else if (e.key === "End") { e.preventDefault(); setH("full"); }
    else if (e.key === "Escape") { e.preventDefault(); onClose?.(); }
  };

  useEffect(() => {
    document.body.style.overflow = layout === "sheet" && state === "full" ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [layout, state]);

  /* ---- dati della zona (aggregati, con le soglie del server) ---- */
  const place = zone.place;
  const hasData = !!place;
  const verif = zone.verifiedN || 0;
  const color = hasData ? mapQualityColor(place!.mean) : MAP_SCALE.few;
  const ink = color === MAP_SCALE.high || color === MAP_SCALE.low ? "#FFFFFF" : "#14212E";
  const rows = criteriaList.map(c => {
    const q = place?.criteria?.[c.key] as [number, number] | undefined;
    const cov = ctx?.coverage?.[c.key] ?? null;
    return { key: c.key, label: criterionShortLabel(c.key, c.label), full: c.label, quality: q ?? null, cov };
  });

  // riga della fonte della copertura: raggio, fonte, data e licenza sempre
  // dichiarate — tutte le coperture della zona condividono fonte, licenza e
  // data perché arrivano dalla stessa importazione OpenStreetMap
  const covSample = ctx
    ? Object.values(ctx.coverage).find(c => c && c.license !== "—") ?? null
    : null;
  const covSourceRow = covSample
    ? `Copertura dei servizi entro ${covSample.radiusM} m dal centro · ${covSample.source}${covSample.date ? ` · aggiornata ${fmtMonthYear(covSample.date)}` : ""} · ${covSample.license}`
    : null;
  // nota esplicita dell'endpoint (es. «importazione non riuscita»): dichiarata,
  // MAI un valore di fantasia al posto del dato mancante
  const ctxNote = ctx ? (Object.values(ctx.coverage).find(c => c?.note)?.note ?? null) : null;

  return (
    <div
      className={`mapx-sheet mapx-sheet-${layout} mapx-sheet-${state}${dragging ? " mapx-dragging" : ""}`}
      ref={sheetRef}
      style={layout === "sheet" ? { height: `${STATE_H[state] * 100}vh` } : undefined}
      role="region"
      aria-label={`Scheda della zona ${zone.name}`}>
      {layout === "sheet" ? (
        <div
          className="mapx-handle"
          role="button"
          tabIndex={0}
          aria-label={`Scheda della zona ${zone.name}: trascina l'impugnatura per alzarla o abbassarla, oppure usa le frecce su e giù. Stato attuale: ${state === "collapsed" ? "ridotta" : state === "half" ? "metà" : "piena"}.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onHandleKey}>
          <span className="mapx-handle-bar" aria-hidden="true"></span>
        </div>
      ) : null}

      <div className="mapx-sheet-body">
        {/* intestazione: nome zona, voto nel riquadro, conteggi */}
        <div className="mapx-sheet-head">
          <div className="mapx-sheet-title">
            <h2>{zone.name}</h2>
            {hasData ? (
              <p className="mapx-sheet-sub">
                {place!.n} {place!.n === 1 ? "esperienza" : "esperienze"}
                {" · "}
                {verif} {verif === 1 ? "verificata" : "verificate"}
              </p>
            ) : (
              <p className="mapx-sheet-sub">Comune nel catalogo ZoomZoom</p>
            )}
          </div>
          {hasData ? (
            <div className="mapx-score-box" style={{ background: color, color: ink }} aria-label={`Voto medio della zona: ${fmt1(place!.mean)} su 10`}>
              <b>{fmt1(place!.mean)}</b>
              <small>/10</small>
            </div>
          ) : (
            <div className="mapx-score-box mapx-score-few" aria-label="Voto non pubblicato: poche esperienze">
              <b>—</b>
              <small>/10</small>
            </div>
          )}
        </div>

        {!hasData ? (
          <div className="mapx-few">
            <p><b>Poche esperienze.</b> Gli aggregati di questa zona non sono ancora pubblicati: servono almeno {thresholds.mapMinAggregate} indagini, per non risalire a chi ha contribuito.</p>
            <div className="mapx-sheet-links">
              {zone.entityId ? <a className="btn btn-ghost btn-sm" href={`#/zona/${zone.entityId}`}>Apri la scheda della città</a> : null}
              <a className="btn btn-primary btn-sm" href="#/recensione">Aggiungi la tua indagine</a>
            </div>
          </div>
        ) : (
          <>
            {/* riga di chip scorrevole: colora la mappa per indicatore */}
            {showChips ? (
              <div className="mapx-chips" role="group" aria-label="Colora la mappa per indicatore">
                <button type="button" className={`mapx-chip${indicatorKey == null ? " on" : ""}`}
                  aria-pressed={indicatorKey == null}
                  onClick={() => onIndicatorChange(null)}>Tutti</button>
                {criteriaList.map(c => (
                  <button type="button" key={c.key} className={`mapx-chip${indicatorKey === c.key ? " on" : ""}`}
                    aria-pressed={indicatorKey === c.key} title={c.label}
                    onClick={() => onIndicatorChange(indicatorKey === c.key ? null : c.key)}>
                    {criterionShortLabel(c.key, c.label)}
                  </button>
                ))}
              </div>
            ) : null}

            {/* confronto per indicatore: due colonne affiancate — valore
                sopra, barra sotto — così ciascun numero sta sopra la SUA
                barra (blu = copertura, arancio = qualità percepita) */}
            <ul className="mapx-rows">
              {rows.map(r => {
                const covVal = r.cov?.value ?? null;
                const covDemo = !!r.cov?.isDemo;
                const covNote = covVal == null && ctxLoading
                  ? "copertura in arrivo…"
                  : "dato non disponibile";
                return (
                <li key={r.key} className="mapx-row">
                  <span className="mapx-row-lab" title={r.full}>{r.label}</span>
                  {r.quality == null && covVal == null ? (
                    <span className="mapx-row-none">{covNote}</span>
                  ) : (
                    <span className="mapx-bars">
                      <span className="mapx-barcol">
                        {covVal == null ? (
                          <span className="mapx-val-none">{covNote}</span>
                        ) : (
                          <span className="mapx-val-top">
                            <span className="mapx-val-cov">{covVal}%</span>
                            {covDemo ? <span className="badge-demo">dato dimostrativo</span> : null}
                          </span>
                        )}
                        {covVal == null ? null : (
                          <span className="mapx-bar mapx-bar-cov" role="img"
                            aria-label={`Copertura ${r.label} entro ${r.cov!.radiusM} metri: ${covVal} per cento${covDemo ? " (dato dimostrativo)" : ""}`}>
                            <span style={{ width: `${covVal}%` }}></span>
                          </span>
                        )}
                      </span>
                      <span className="mapx-barcol">
                        {r.quality == null ? (
                          <span className="mapx-val-none">Poche esperienze</span>
                        ) : (
                          <span className="mapx-val-top"><span className="mapx-val-qua">{fmt1(r.quality[0])}<small>/10</small></span></span>
                        )}
                        {r.quality == null ? null : (
                          <span className="mapx-bar mapx-bar-qua" role="img"
                            aria-label={`Qualità percepita ${r.label} nel quartiere: ${fmt1(r.quality[0])} su 10, ${r.quality[1]} voti`}>
                            <span style={{ width: `${r.quality[0] * 10}%` }}></span>
                          </span>
                        )}
                      </span>
                    </span>
                  )}
                </li>
                );
              })}
            </ul>
            <p className="mapx-caption">Copertura entro 500 m (blu) · Qualità percepita nel quartiere (arancio)</p>
            {/* fonte, data e licenza della copertura: sempre dichiarate — è
                il contratto dell'endpoint del contesto zona */}
            {ctx && covSourceRow ? (
              <p className="mapx-cov-src">{covSourceRow}{ctxNote ? ` — ${ctxNote}` : ""}</p>
            ) : null}

            <div className="mapx-sheet-links">
              {zone.entityId ? <a className="btn btn-ghost btn-sm" href={`#/zona/${zone.entityId}`}>Apri la scheda della città</a> : null}
              <a className="btn btn-ghost btn-sm" href={zone.entityId ? `#/recensione?entity=${zone.entityId}` : "#/recensione"}>Indaga questa zona</a>
            </div>
          </>
        )}

        {/* quota ufficiale: SOLO il servizio dell'Agenzia delle Entrate, in
            una nuova scheda. Nessun dato OMI importato o mostrato. */}
        <a className="mapx-omi" href={OMI_URL} target="_blank" rel="noopener noreferrer">
          Controlla la quotazione OMI ufficiale di questa zona
          <span aria-hidden="true"> ↗</span>
        </a>
      </div>
    </div>
  );
}
