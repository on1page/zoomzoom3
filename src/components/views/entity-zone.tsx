"use client";
// ZoomZoom — scheda entità e scheda zona.
// Contributo aperto: chi non ha il Premium vede le ultime 3 recensioni in
// anteprima offuscata (il testo integrale non lascia mai il server), le foto
// restano riservate ai Premium e a chi ha contribuito con una foto, i voti
// di utilità (utile per decidere) sono conteggi pubblici ma li esprimono i
// Premium. Le recensioni senza invito mostrano il badge "dichiarata".
// Riconoscimento di utilità: le indagini che aiutano davvero a decidere
// ricevono l'etichetta «utilità confermata»; i contributi che hanno
// attivato giorni Premium per l'autore sono etichettati «incentivato».
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/client/store";
import { api, fmt1, fmtInt, fmtMonthYear } from "@/lib/client/api";
import { Alert, ChipCat, Crumbs, CriteriaBars, DemoChip, insuffChip, MethodNoteBox, Modal, ScoreLine, Stars, VerifBadge } from "../ui-kit";
import { MapLegend, MapViewport } from "../map";
import { OMI_URL } from "../zone-sheet";
import { AdSlot } from "../chrome";
import { iconSvg } from "../icons";
import { OwnReviewActions } from "../own-review-actions";
import { EntityMiniMap } from "../entity-mini-map";
import { criterionShortLabel, mapQualityColor, type ZoneCoveragePayload } from "@/lib/map-criteria";
import { timelineStats, timelineAriaLabel } from "@/lib/server/timeline";
import { ConsultantCard } from "./consulente";
import { ResidentContactCard } from "./resident-contact";

type ReviewItem = {
  id: string;
  // null quando l'autore non ha attivato il flag: in quel caso il server
  // non invia MAI il nickname e sulla recensione compare la sola categoria
  author: string | null;
  authorCategory: string | null; // categoria d'appartenenza dichiarata (snapshot alla pubblicazione)
  showIdentity: boolean;
  mine?: boolean; // una propria recensione: riconoscibile dall'autore anche se anonima
  avatarUrl?: string | null;
  score: number; criteria: Record<string, number>;
  criteriaLabels: Record<string, string> | null;
  pros: string[]; cons: string[];
  price: { amount: number; unit: string; kind: string } | null;
  text: string; verified: boolean;
  createdAt: string; updatedAt: string | null; updateReason: string | null; isDemo: boolean;
  photos: Array<{ id: string; width: number; height: number }>;
  votes: { up: number; down: number };
  myVote: number | null;
  // riconoscimento di utilità: «confirmed» = la community l'ha trovata utile
  // nel tempo (ricalcolo periodico su finestra di 30 giorni)
  utility?: { enabled: boolean; confirmed: boolean };
  // trasparenza: il contributo ha attivato giorni Premium per l'autore
  incentivized?: boolean;
  // riconoscimenti di utilità attivi dell'autore (segnale di qualità)
  authorBadges?: string[];
  teaser?: boolean;
};

// etichetta singolare della categoria d'appartenenza del recensore
// (le categorie del catalogo hanno nomi plurali: qui serve la persona)
const AUTHOR_CATEGORY_LABELS: Record<string, string> = {
  proprietario: "Proprietario",
  affittuario: "Affittuario",
  amministratore: "Amministratore di condominio",
  agenzia: "Agenzia immobiliare",
  ditta: "Ditta / professionista",
  consulente: "Consulente tecnico",
};

type EntityPayload = {
  entity: {
    id: string; categoryId: string; name: string; subtitle: string | null; address: string | null; streetNumber?: string | null; unit?: string | null;
    zoneId: string | null; geo: { lat: number; lng: number } | null; initialsOnly: boolean;
    verifiedBusiness: boolean; isDemo: boolean;
    stats: { n: number; mean: number | null; crit: Record<string, number | null>; sufficient: boolean };
    priceStats: { unit: string; min: number; max: number; median: number; n: number } | null;
  };
  category: { id: string; name: string; shortName: string; hexColor: string; icon: string; isPerson: boolean; isMapped: boolean; criteria: { key: string; label: string }[] } | null;
  consultant: {
    id: string; firstName: string; lastName: string; profession: string; title: string;
    bio: string | null; zoneName: string; province: string | null; region: string | null;
    radiusKm: number; feeCents: number; vatNumber: string | null; hasPhoto: boolean; twoFactor: boolean;
    reliability: { completati: number; mancati: number } | null;
  } | null;
  // indagine professionale certificata collegata a questa scheda (K7: la
  // relazione consegnata crea o aggiorna la scheda dell'indirizzo)
  certified: {
    id: string; kind: string; title: string; summary: string | null;
    deliveredAt: string; consultantName: string; consultantProfession: string;
  } | null;
  // collegamenti tra schede: per un immobile chi lo amministra, per un
  // amministratore i condomini che amministra (nascono dalle indagini)
  links?: {
    administrator: { id: string; name: string; mean: number | null; n: number } | null;
    buildings: { id: string; name: string; mean: number | null; n: number }[];
  };
  // contesto della zona della scheda (aggregati della scheda città):
  // media complessiva, numero di indagini e voto per indicatore. Null per
  // le schede città stesse e per chi non sta in nessuna zona del catalogo.
  zoneStats?: {
    zoneId: string; name: string | null; entityId: string | null;
    n: number; mean: number | null; sufficient: boolean;
    crit: Record<string, number | null>;
  } | null;
  // numero di esperienze verificate (intestazione della scheda edificio)
  verifiedCount?: number;
  // scheda tecnica degli edifici: anno di costruzione e ultimo intervento,
  // con stato (Dichiarato · N conferme | Verificato) e fonte. Nessun dato
  // personale: chi ha dichiarato resta lato server.
  technical?: {
    construction: FactPublic | null;
    lastIntervention: FactPublic | null;
    myContributed: { construction: boolean; lastIntervention: boolean };
  } | null;
  // «Recensioni nel tempo»: un punto {year, score} per indagine, all'anno
  // dell'esperienza (mai la data esatta); soglia del back office per la
  // frase «voto medio prima X → dopo Y»
  timeline?: {
    points: Array<{ year: number; score: number }>;
    lastInterventionYear: number | null;
    minPerSide: number;
  } | null;
  // blocco «Chiedi a chi ci ha vissuto»: null con l'impostazione spenta
  // (default) o per le categorie diverse da immobile
  residentContact?: {
    availableCount: number | null; // visibile solo se almeno 3
    someAvailable: boolean;
    verifiedCount: number | null;
    publishedAnswers: Array<{ id: string; role: string; text: string }>;
    myCredits: number | null;
    myReviewCount: number;
    myOptIn: boolean;
    askHint: { roleBlocked: boolean; cooldown: boolean; lowCredits: boolean };
  } | null;
  reviews: ReviewItem[];
  teasers: ReviewItem[];
  hiddenCount: number;
  publishedCount: number;
  premium: {
    enabled: boolean; daysPerReview: number; locked: boolean;
    activeUntil: string | null; lockedCount: number;
  };
  photos: { enabled: boolean; canView: boolean; viaContribution: boolean };
  votes: { enabled: boolean; canVote: boolean };
  utility: { enabled: boolean };
  settings: { minReviews: number; rettificaDays: number; timelineMinReviews?: number };
};

type FactPublic = {
  year: number; label: string | null;
  status: "dichiarato" | "verificato";
  confirms: number; source: string | null;
};

// Scheda riservata agli utenti Premium: aggregati pubblici, testi integrali
// sbloccati contribuendo. È il cartello mostrato sopra l'anteprima offuscata
// quando l'utente non ha l'accesso (il server non invia i testi in alcun caso).
function PremiumLockedBox({ lockedCount, daysPerReview, logged }: { lockedCount: number; daysPerReview: number; logged: boolean }) {
  return (
    <div className="premium-locked" role="note" aria-label="Indagini integrali riservate agli utenti Premium">
      <div className="premium-locked-head">
        <span className="premium-lock" aria-hidden="true">🔒</span>
        <div>
          <h3 style={{ margin: 0 }}>{lockedCount > 0 ? `${lockedCount} ${lockedCount === 1 ? "indagine riservata" : "indagini riservate"}` : "Indagini riservate"}</h3>
          <p className="small mb0">Medie, criteri e conteggi restano pubblici; qui sotto le ultime tre in <b>anteprima offuscata</b>. Il testo integrale si sblocca con la Membership Premium.</p>
        </div>
      </div>
      <p className="small mb1">Il Premium non si compra: si guadagna contribuendo. Ogni indagine che pubblichi attiva <b>{daysPerReview} giorni di Premium</b> (accumulabili), che ti lascia leggere tutte le indagini del sito. Allegiando una foto sblocchi anche le foto degli altri.</p>
      <div className="row">
        {logged ? (
          <a className="btn btn-primary btn-sm" href="#/recensione">Scrivi la tua indagine</a>
        ) : (
          <a className="btn btn-primary btn-sm" href="#/accedi">Accedi per iniziare</a>
        )}{" "}
        <a className="btn btn-ghost btn-sm" href="#/premium">Come funziona il Premium</a>
      </div>
      <p className="small muted mb0">Le tue indagini restano sempre visibili a te. La moderazione può revocare il Premium ottenuto con contributi fraudolenti.</p>
    </div>
  );
}

// Testo in anteprima: l'estratto iniziale è leggibile, la maschera di punti
// (calcolata dal server) viene resa sfocata: effetto "offuscato" senza mai
// ricevere il testo integrale.
function TeaserText({ text }: { text: string }) {
  const i = text.indexOf("•");
  if (i === -1) return <p className="review-body mb0">{text}</p>;
  return (
    <p className="review-body mb0">
      {text.slice(0, i)}
      <span className="rev-mask" aria-hidden="true">{text.slice(i)}</span>
    </p>
  );
}

function PhotosStrip({ r, canView, hintContribution }: { r: ReviewItem; canView: boolean; hintContribution: boolean }) {
  if (!r.photos.length) return null;
  if (canView) {
    return (
      <div className="photo-grid">
        {r.photos.map(p => (
          <a key={p.id} href={`/api/public/photo/${p.id}`} target="_blank" rel="noopener noreferrer" title="Apri la foto in dimensione originale">
            <img src={`/api/public/photo/${p.id}`} alt="Foto dell'immobile allegata a un'indagine della community" loading="lazy" />
          </a>
        ))}
      </div>
    );
  }
  return (
    <div className="photo-grid">
      {r.photos.map((p, i) => (
        <div key={p.id} className="photo-tile-locked" title="Foto riservata: si sblocca con il Premium o contribuendo con una foto">
          <span aria-hidden="true">🔒</span>
          <span>Foto {i + 1}</span>
        </div>
      ))}
      {hintContribution ? <p className="small muted mb0" style={{ gridColumn: "1 / -1" }}>Le foto si sbloccano con la Membership Premium oppure allegando una foto a una tua indagine.</p> : null}
    </div>
  );
}

const UTILITY_BADGE_LABELS: Record<string, string> = {
  "contributo-utile": "Contributo utile",
  "voce-affidabile": "Voce affidabile",
  "guida-community": "Guida della community",
};

function VoteBar({ r, canVote, enabled }: { r: ReviewItem; canVote: boolean; enabled: boolean }) {
  const { user } = useApp();
  const [v, setV] = useState({ up: r.votes.up, down: r.votes.down, mine: r.myVote });
  const [busy, setBusy] = useState(false);
  if (!enabled) return null;
  const vote = async (value: number) => {
    if (busy) return;
    setBusy(true);
    const next = v.mine === value ? 0 : value; // clic di nuovo = ritira il voto
    const res = await api<{ up: number; down: number; mine: number | null }>(`/api/reviews/${r.id}/vote`, { body: { value: next } });
    setBusy(false);
    if (res.ok) setV({ up: res.up, down: res.down, mine: res.mine });
  };
  return (
    <div className="vote-bar">
      <span className="small muted">Ti è stata utile per decidere?</span>
      <button type="button" className={`vote-btn up${v.mine === 1 ? " on" : ""}`} disabled={!canVote || busy}
        onClick={() => void vote(1)}
        title={canVote ? "Questa indagine mi ha aiutato a decidere: la segnalo come utile" : "Il voto è riservato agli utenti Premium: si ottiene pubblicando un'indagine"}
        aria-label="Voto utile: questa indagine mi ha aiutato a decidere">👍 <span className="vote-n">{v.up}</span></button>
      <button type="button" className={`vote-btn down${v.mine === -1 ? " on" : ""}`} disabled={!canVote || busy}
        onClick={() => void vote(-1)}
        title={canVote ? "Questa indagine non mi ha aiutato a decidere" : "Il voto è riservato agli utenti Premium: si ottiene pubblicando un'indagine"}
        aria-label="Non mi è stata utile per decidere">👎 <span className="vote-n">{v.down}</span></button>
      {!canVote ? <span className="small muted">{user ? "votano gli utenti Premium" : <a href="#/accedi">accedi per votare</a>}</span> : null}
    </div>
  );
}

// Chip di trasparenza e riconoscimento sotto una indagine: utilità confermata
// nel tempo, contributo incentivato (giorni Premium all'autore), riconoscimenti
// dell'autore. Pesi/voti anomali mai esposti: la formula è pubblica nella pagina
// «Come funziona».
function UtilityChips({ r }: { r: ReviewItem }) {
  if (!r.utility?.enabled && !r.incentivized) return null;
  const badges = (r.authorBadges || []).filter(b => UTILITY_BADGE_LABELS[b]);
  if (!r.utility?.confirmed && !r.incentivized && !badges.length) return null;
  return (
    <div className="utility-chips">
      {r.utility?.confirmed ? (
        <span className="pill pill-green" title="La community ha trovato utile questa indagine: voti validi nella finestra di 30 giorni, dopo i controlli anti-abuso">Utilità confermata</span>
      ) : null}
      {badges.map(b => (
        <span key={b} className="pill pill-amber" title="Riconoscimento di utilità dell'autore: quanto le sue indagini aiutano a decidere (mai le stelle, mai il volume)">{UTILITY_BADGE_LABELS[b]}</span>
      ))}
      {r.incentivized ? (
        <span className="pill pill-gray" title="Trasparenza: l'autore ha ricevuto giorni di Membership Premium per questo contributo">Contenuto incentivato</span>
      ) : null}
    </div>
  );
}

/* ---------- Mappa e contesto della zona (schede immobili) ---------- */

// copertura dei servizi già scaricata in questa sessione per zona: stesso
// contratto della scheda zona della mappa (cache di sessione per zona),
// così chi arriva dalla mappa non rifà la richiesta
const zoneCtxCache = new Map<string, { coverage: Record<string, ZoneCoveragePayload>; imported: boolean }>();

/** L'immobile sulla mappa e, sotto, gli indicatori della zona: la mappa dà
 *  il contesto visivo, gli indicatori danno quello numerico — qualità
 *  percepita (voti della community) e copertura reale dei servizi entro
 *  500 m (OpenStreetMap, dall'endpoint del contesto zona). Null quando la
 *  scheda non sta in nessuna zona del catalogo. compact=true: nella colonna
 *  di destra della scheda edificio i titoli non servono (il contenuto è
 *  autoesplicativo) e le note di metodo restano nella scheda zona. */
function ZoneContextCard({ ent, zoneStats, isMapped, compact }: {
  ent: EntityPayload["entity"];
  zoneStats: NonNullable<EntityPayload["zoneStats"]>;
  isMapped: boolean;
  compact?: boolean;
}) {
  const { boot } = useApp();
  const cached = zoneCtxCache.get(zoneStats.zoneId) ?? null;
  const [ctx, setCtx] = useState<{ coverage: Record<string, ZoneCoveragePayload>; imported: boolean } | null>(cached);
  const [ctxLoading, setCtxLoading] = useState(!cached);

  useEffect(() => {
    let alive = true;
    const hit = zoneCtxCache.get(zoneStats.zoneId);
    if (hit) { setCtx(hit); setCtxLoading(false); return; }
    setCtxLoading(true);
    void api<{ coverage?: Record<string, ZoneCoveragePayload>; imported?: boolean }>(`/api/public/zone-context?zone=${encodeURIComponent(zoneStats.zoneId)}`).then(res => {
      if (!alive) return;
      setCtxLoading(false);
      if (!res.ok) return; // la copertura resta «dato non disponibile», MAI inventata
      const val = { coverage: res.coverage ?? {}, imported: !!res.imported };
      zoneCtxCache.set(zoneStats.zoneId, val);
      setCtx(val);
    });
    return () => { alive = false; };
  }, [zoneStats.zoneId]);

  if (!boot) return null;
  const zoneCrit = boot.categories.find(c => c.id === "zona")?.criteria ?? [];
  const showMap = isMapped && !!ent.geo;
  if (!showMap && !zoneCrit.length) return null;

  const covSample = ctx ? Object.values(ctx.coverage).find(c => c && c.license !== "—") ?? null : null;
  const covSourceRow = covSample
    ? `Copertura dei servizi entro ${covSample.radiusM} m dal centro · ${covSample.source}${covSample.date ? ` · aggiornata ${fmtMonthYear(covSample.date)}` : ""} · ${covSample.license}`
    : null;

  return (
    <section className={`card mb2 zone-ctx-card${compact ? " zone-ctx-compact" : ""}`}>
      {showMap ? (
        <>
          {compact ? null : (
            <h2 style={{ marginTop: 0, fontSize: "1.1rem" }}>Dov&apos;è e com&apos;è la zona</h2>
          )}
          <EntityMiniMap geo={ent.geo!} label={ent.name} />
          {compact ? null : (
            <p className="small muted" style={{ margin: "6px 0 0" }}>
              Punto indicativo sull&apos;indirizzo pubblico della scheda. Dalla posizione non si risale ad alcuna informazione sui recensori.
            </p>
          )}
        </>
      ) : null}
      {zoneCrit.length ? (
        <>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6, marginTop: showMap ? (compact ? 10 : 14) : 0 }}>
            {compact ? null : (
              <h3 style={{ margin: 0, fontSize: "1.02rem" }}>
                La zona{zoneStats.name ? <>: <a href={zoneStats.entityId ? `#/zona/${zoneStats.entityId}` : "#/mappa"}>{zoneStats.name}</a></> : ""}
              </h3>
            )}
            <span className="pill pill-gray" title="Indagini pubblicate sulla scheda della zona: medie e conteggi, mai dati personali">
              {compact && zoneStats.name ? <>{zoneStats.name}: </> : null}
              {zoneStats.n} {zoneStats.n === 1 ? "esperienza" : "esperienze"} nella zona{zoneStats.mean != null ? ` · ${fmt1(zoneStats.mean)}/10` : ""}
            </span>
          </div>
          <ul className="mapx-rows">
            {zoneCrit.map(c => {
              const q = zoneStats.crit?.[c.key] ?? null;
              const cov = ctx?.coverage?.[c.key] ?? null;
              const covVal = cov?.value ?? null;
              const noneTxt = ctxLoading && !ctx ? "copertura in arrivo…" : "dato non disponibile";
              return (
                <li key={c.key} className="mapx-row">
                  <span className="mapx-row-lab" title={c.label}>{criterionShortLabel(c.key, c.label)}</span>
                  {q == null && covVal == null ? (
                    <span className="mapx-row-none">{noneTxt}</span>
                  ) : (
                    <span className="mapx-bars">
                      <span className="mapx-barcol">
                        {covVal == null ? (
                          <span className="mapx-val-none">{noneTxt}</span>
                        ) : (
                          <>
                            <span className="mapx-val-top"><span className="mapx-val-cov">{covVal}%</span>{cov?.isDemo ? <span className="badge-demo">dato dimostrativo</span> : null}</span>
                            <span className="mapx-bar mapx-bar-cov" role="img"
                              aria-label={`Copertura ${c.label} entro ${cov!.radiusM} metri: ${covVal} per cento`}>
                              <span style={{ width: `${covVal}%` }}></span>
                            </span>
                          </>
                        )}
                      </span>
                      <span className="mapx-barcol">
                        {q == null ? (
                          <span className="mapx-val-none">poche esperienze</span>
                        ) : (
                          <>
                            <span className="mapx-val-top"><span className="mapx-val-qua">{fmt1(q)}<small>/10</small></span></span>
                            <span className="mapx-bar mapx-bar-qua" role="img"
                              aria-label={`Qualità percepita ${c.label} nella zona: ${fmt1(q)} su 10`}>
                              <span style={{ width: `${q * 10}%` }}></span>
                            </span>
                          </>
                        )}
                      </span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mapx-caption">Copertura dei servizi entro 500 m (blu) · Qualità percepita nella zona (arancio)</p>
          {ctx && covSourceRow ? <p className="mapx-cov-src">{covSourceRow}</p> : null}
          {zoneStats.n > 0 && !zoneStats.sufficient && !compact ? (
            <p className="small muted mb0">Voti ancora pochi: le medie della zona sono indicative.</p>
          ) : null}
          {compact ? null : (
            <div className="row mt1">
              {zoneStats.entityId ? <a className="btn btn-ghost btn-sm" href={`#/zona/${zoneStats.entityId}`}>Scheda della zona</a> : null}
              <a className="btn btn-ghost btn-sm" href="#/mappa">Vedi sulla mappa</a>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

// Identità dell'autore — privacy by default:
//   - flag OFF: cerchio con l'icona della categoria + etichetta della
//     categoria + badge «Anonima» (il nickname non è mai arrivato al client);
//   - flag ON: foto profilo + pseudonimo. Le iniziali restano sotto la
//     foto: se l'immagine manca o non carica, restano visibili come riserva.
/* ============================================================
   RIDISEGNO DELLA SCHEDA DI EDIFICI E CONDOMINI (mobile-first
   390 px, una colonna; desktop due colonne). I componenti qui
   sotto servono solo alla categoria «immobile»: le altre schede
   mantengono l'impaginazione di prima.
   ============================================================ */

/** Pulsante indietro: torna alla pagina precedente, con un piano
 *  di riserva quando la cronologia è vuota (link diretto). */
function BackButton({ fallback }: { fallback: string }) {
  return (
    <button type="button" className="scheda-back" aria-label="Torna indietro"
      onClick={() => {
        if (typeof window !== "undefined" && window.history.length > 1) window.history.back();
        else window.location.hash = fallback;
      }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Scheda tecnica: anno di costruzione e ultimo intervento (con tipo),
 *  ciascuno con l'etichetta di stato («Dichiarato · N conferme» oppure
 *  «Verificato») e la fonte. Dato mancante → invito a contribuire
 *  («Aggiungi l'anno di costruzione»). Lo staff vede «Verifica» (con fonte),
 *  la community «Confermo»: una conferma per utente, verificata lato server. */
function TechnicalSheet({ ent, technical, isStaff, reload }: {
  ent: EntityPayload["entity"];
  technical: NonNullable<NonNullable<EntityPayload["technical"]>>;
  isStaff: boolean;
  reload: () => void | Promise<void>;
}) {
  const { user, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ mode: "declare" | "verify" | null; kind: "construction-year" | "last-intervention" }>({ mode: null, kind: "construction-year" });
  const [year, setYear] = useState("");
  const [label, setLabel] = useState("");
  const [source, setSource] = useState("");
  const currentYear = new Date().getFullYear();

  const openDeclare = (kind: "construction-year" | "last-intervention") => {
    setForm({ mode: "declare", kind });
    setYear("");
    setLabel("");
    setSource("");
  };
  const openVerify = (kind: "construction-year" | "last-intervention", fact: FactPublic | null) => {
    setForm({ mode: "verify", kind });
    setYear(fact ? String(fact.year) : "");
    setLabel(fact?.label ?? "");
    setSource(fact?.source ?? "");
  };

  const send = async () => {
    if (busy || !form.mode) return;
    setBusy(true);
    const res = await api<{ fact: FactPublic }>("/api/entity/technical", {
      body: {
        action: form.mode,
        entityId: ent.id,
        kind: form.kind,
        year: Number(year),
        label,
        source,
      },
    });
    setBusy(false);
    if (res.ok) {
      setForm({ mode: null, kind: "construction-year" });
      toast(form.mode === "verify" ? "Dato verificato." : form.kind === "construction-year" ? "Anno di costruzione salvato." : "Ultimo intervento salvato.");
      void reload();
    } else {
      toast(res.error, "err");
    }
  };

  const confirmFact = async (kind: "construction-year" | "last-intervention", fact: FactPublic) => {
    if (busy) return;
    setBusy(true);
    const res = await api("/api/entity/technical", {
      body: { action: "declare", entityId: ent.id, kind, year: fact.year, label: fact.label ?? undefined },
    });
    setBusy(false);
    if (res.ok) { toast("Conferma registrata."); void reload(); }
    else toast(res.error, "err");
  };

  const factRow = (kind: "construction-year" | "last-intervention", fact: FactPublic | null, myContributed: boolean) => {
    const name = kind === "construction-year" ? "Costruito nel" : "Ultimo intervento";
    return (
      <div className="tech-row" key={kind}>
        <span className="tech-name">{name}</span>
        {fact ? (
          <>
            <b className="tech-val">
              {fact.year}
              {fact.label ? <span className="tech-label"> — {fact.label}</span> : null}
            </b>
            <span className={`pill ${fact.status === "verificato" ? "pill-green" : "pill-amber"}`}>
              {fact.status === "verificato" ? "Verificato" : `Dichiarato${fact.confirms ? ` · ${fact.confirms} ${fact.confirms === 1 ? "conferma" : "conferme"}` : ""}`}
            </span>
            {fact.status === "verificato" && fact.source ? <span className="tech-src">Fonte: {fact.source}</span> : null}
          </>
        ) : (
          <span className="tech-missing">dato mancante</span>
        )}
        <span className="tech-actions">
          {!fact && user ? (
            <button type="button" className="btn btn-primary btn-xs" onClick={() => openDeclare(kind)}>
              {kind === "construction-year" ? "Aggiungi l'anno di costruzione" : "Aggiungi l'ultimo intervento"}
            </button>
          ) : null}
          {fact && user && !myContributed && fact.status !== "verificato" ? (
            <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={() => void confirmFact(kind, fact)}>Confermo</button>
          ) : null}
          {fact && isStaff ? (
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => openVerify(kind, fact)}>Verifica</button>
          ) : null}
        </span>
      </div>
    );
  };

  const t = technical;
  return (
    <section className="card mb2 tech-sheet" aria-label="Scheda tecnica">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
        <h2 className="tech-title">Scheda tecnica</h2>
        {!user ? <span className="small muted">accedi per aggiungere o confermare i dati</span> : null}
      </div>
      {factRow("construction-year", t.construction, t.myContributed.construction)}
      {factRow("last-intervention", t.lastIntervention, t.myContributed.lastIntervention)}
      {ent.priceStats ? (
        <div className="tech-row tech-row-price">
          <span className="tech-name">Prezzi dichiarati</span>
          <b className="tech-val">{fmtInt(ent.priceStats.median)} <small>{ent.priceStats.unit}</small></b>
          <span className="tech-src">mediana · {ent.priceStats.n} {ent.priceStats.n === 1 ? "dichiarazione" : "dichiarazioni"} · dato dichiarato, non verificato</span>
        </div>
      ) : null}
      {!user && !t.construction ? (
        <p className="small muted mb0" style={{ marginTop: 8 }}>L&apos;anno di costruzione ancora non c&apos;è: chi ha vissuto qui può aggiungerlo.</p>
      ) : null}

      {form.mode ? (
        <Modal label={form.mode === "verify" ? "Verifica il dato tecnico" : "Aggiungi il dato tecnico"} onClose={() => setForm({ mode: null, kind: form.kind })}>
          <div className="modal-head">
            <h2>{form.mode === "verify" ? "Verifica il dato tecnico" : form.kind === "construction-year" ? "Aggiungi l'anno di costruzione" : "Aggiungi l'ultimo intervento"}</h2>
            <button className="modal-close" onClick={() => setForm({ mode: null, kind: form.kind })} aria-label="Chiudi">×</button>
          </div>
          <p className="small muted">
            {form.mode === "verify"
              ? "Il dato viene marcato «Verificato» con la fonte che indichi (es. visura catastale, atto, documentazione di archivio)."
              : "Il dato nasce «Dichiarato»: gli altri utenti potranno confermarlo e lo staff potrà verificarlo con una fonte."}
          </p>
          <form onSubmit={e => { e.preventDefault(); void send(); }}>
            <div className="field">
              <label htmlFor="tf-year">Anno (1200–{currentYear + 1})</label>
              <input id="tf-year" type="number" min={1200} max={currentYear + 1} required value={year}
                onChange={e => setYear(e.target.value)} placeholder="1998" />
            </div>
            {form.kind === "last-intervention" ? (
              <div className="field">
                <label htmlFor="tf-label">Tipo di intervento</label>
                <input id="tf-label" required minLength={3} maxLength={80} value={label}
                  onChange={e => setLabel(e.target.value)} placeholder="Impianti idraulici e serramenti" />
                <span className="hint">Breve: es. «Impianti idraulici e serramenti», «facciata», «tetto».</span>
              </div>
            ) : null}
            {form.mode === "verify" ? (
              <div className="field">
                <label htmlFor="tf-source">Fonte della verifica</label>
                <input id="tf-source" maxLength={120} value={source}
                  onChange={e => setSource(e.target.value)} placeholder="Visura catastale" />
                <span className="hint">Mostrata nella scheda tecnica accanto a «Verificato».</span>
              </div>
            ) : null}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-ghost" onClick={() => setForm({ mode: null, kind: form.kind })}>Annulla</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Salvo…" : "Salva"}</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}

/** «Recensioni nel tempo»: linea del tempo in SVG, un punto per ogni
 *  indagine, posizionato per ANNO dell'esperienza (mai la data esatta) e
 *  sfalsato in verticale quando più punti cadono sullo stesso anno. Colori
 *  blu-arancio come la mappa. Segno tratteggiato sull'anno dell'ultimo
 *  intervento, filtri «Tutte / Prima del / Dal» con i conteggi e la frase
 *  «voto medio prima X → dopo Y» solo se ogni lato raggiunge la soglia
 *  configurata dal back office. Accessibilità: aria-label di sintesi e
 *  elenco nascosto equivalente. */
function ReviewsTimeline({ timeline }: { timeline: NonNullable<NonNullable<EntityPayload["timeline"]>> }) {
  const [filter, setFilter] = useState<"all" | "before" | "after">("all");
  const { points, lastInterventionYear, minPerSide } = timeline;
  const stats = timelineStats(points, lastInterventionYear, minPerSide);
  const ariaLabel = timelineAriaLabel(points, lastInterventionYear);

  // geometria dell'SVG (viewBox 560×130): asse del tempo proporzionale
  const W = 560, H = 130, PAD_X = 26, AXIS_Y = 96;
  const years = points.map(p => p.year);
  const minY = Math.min(...years), maxY = Math.max(...years);
  const span = Math.max(1, maxY - minY);
  const xOf = (year: number) => PAD_X + ((year - minY) / span) * (W - 2 * PAD_X);
  // sfalsamento verticale per i punti dello stesso anno (fino a 4 corsie)
  const laneOf = new Map<string, number>();
  const yOf = (year: number) => {
    const k = String(year);
    const lane = laneOf.get(k) ?? 0;
    laneOf.set(k, (lane + 1) % 4);
    return 18 + lane * 17;
  };
  // etichette degli anni: massimo 6, spaziate
  const labelYears: number[] = [];
  const step = Math.max(1, Math.ceil(span / 5));
  for (let y = minY; y <= maxY; y += step) labelYears.push(y);
  if (labelYears[labelYears.length - 1] !== maxY) labelYears.push(maxY);

  const visible = points.filter(p =>
    filter === "all" ? true : filter === "before" ? p.year < (lastInterventionYear ?? 0) : p.year >= (lastInterventionYear ?? 0),
  );

  if (!points.length) return null;
  return (
    <section className="card mb2 tl-card" aria-label="Recensioni nel tempo">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
        <h2 className="tech-title">Recensioni nel tempo</h2>
        <span className="pill pill-gray">{points.length} {points.length === 1 ? "esperienza" : "esperienze"}</span>
      </div>
      <svg className="tl-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
        <line className="tl-axis" x1={PAD_X - 10} y1={AXIS_Y} x2={W - PAD_X + 10} y2={AXIS_Y} />
        {labelYears.map(y => (
          <g key={y} className="tl-tick">
            <line x1={xOf(y)} y1={AXIS_Y - 4} x2={xOf(y)} y2={AXIS_Y + 4} />
            <text x={xOf(y)} y={AXIS_Y + 17} textAnchor="middle">{y}</text>
          </g>
        ))}
        {lastInterventionYear != null && lastInterventionYear >= minY && lastInterventionYear <= maxY ? (
          <g className="tl-int">
            <line x1={xOf(lastInterventionYear)} y1={10} x2={xOf(lastInterventionYear)} y2={AXIS_Y} />
            <text x={xOf(lastInterventionYear)} y={9} textAnchor={xOf(lastInterventionYear) > W - 90 ? "end" : "middle"}>
              Intervento {lastInterventionYear}
            </text>
          </g>
        ) : null}
        {laneOf.clear()}
        {visible.map((p, i) => (
          <circle key={i} className="tl-dot" cx={xOf(p.year)} cy={yOf(p.year)} r={6}
            fill={mapQualityColor(p.score)}>
            <title>{p.year}: {fmt1(p.score)}/10</title>
          </circle>
        ))}
      </svg>
      {/* elenco equivalente nascosto per screen reader */}
      <ul className="sr-only">
        {points.map((p, i) => <li key={i}>Anno {p.year}: voto {fmt1(p.score)} su 10</li>)}
      </ul>
      {lastInterventionYear != null ? (
        <div className="row tl-filters" role="group" aria-label="Filtra le esperienze per periodo">
          <button type="button" className={`chip chip-filter${filter === "all" ? " on" : ""}`} onClick={() => setFilter("all")}>
            Tutte ({stats.counts.all})
          </button>
          <button type="button" className={`chip chip-filter${filter === "before" ? " on" : ""}`} onClick={() => setFilter("before")}>
            Prima del {lastInterventionYear} ({stats.counts.before})
          </button>
          <button type="button" className={`chip chip-filter${filter === "after" ? " on" : ""}`} onClick={() => setFilter("after")}>
            Dal {lastInterventionYear} ({stats.counts.after})
          </button>
        </div>
      ) : null}
      {stats.showSplit ? (
        <p className="tl-split">
          Voto medio prima del {lastInterventionYear}: <b>{fmt1(stats.beforeAvg)}</b> → dopo: <b>{fmt1(stats.afterAvg)}</b>
        </p>
      ) : null}
      <p className="small muted mb0">Un punto per esperienza, posizionato sull&apos;anno in cui è stata vissuta. Voti bassi arancio, alti blu, come sulla mappa.</p>
    </section>
  );
}

/** Blocco delle indagini (con il gating Premium attuale): condiviso dalla
 *  scheda edificio e dalle altre categorie. */
function ReviewsBlock({ data, cat, ent, user, sortMode, setSortMode, onReport, load }: {
  data: EntityPayload;
  cat: { id: string; shortName: string };
  ent: EntityPayload["entity"];
  user: { id: string } | null;
  sortMode: "recent" | "useful";
  setSortMode: (m: "recent" | "useful") => void;
  onReport: (id: string) => void;
  load: () => void | Promise<void>;
}) {
  const sortedReviews = sortMode === "useful" && data.utility.enabled
    ? [...data.reviews].sort((a, b) => {
        const conf = (a.utility?.confirmed ? 1 : 0) - (b.utility?.confirmed ? 1 : 0);
        if (conf !== 0) return -conf;
        const ups = a.votes.up - b.votes.up;
        if (ups !== 0) return -ups;
        return b.createdAt.localeCompare(a.createdAt);
      })
    : data.reviews;
  return (
    <>
      <AdSlot position="scheda-mid" />
      <div className="section-head mt3">
        <h2>{cat.isPerson ? "Recensioni verificate" : "Indagini della community"}</h2>
        <span className="pill pill-gray">
          {data.premium.locked ? data.publishedCount : data.reviews.length} pubblicate{data.hiddenCount ? ` · ${data.hiddenCount} nascoste dalla moderazione` : ""}
        </span>
        {data.utility.enabled && data.reviews.length > 1 ? (
          <label className="small muted" htmlFor="ordina-indagini" style={{ whiteSpace: "nowrap" }}>
            Ordina per{" "}
            <select id="ordina-indagini" value={sortMode} onChange={e => setSortMode(e.target.value === "useful" ? "useful" : "recent")}
              title="«Più utili» ordina per utilità confermata e voti ricevuti, mai per le stelle">
              <option value="recent">Più recenti</option>
              <option value="useful">Più utili per la community</option>
            </select>
          </label>
        ) : null}
      </div>
      {data.premium.locked ? (
        <PremiumLockedBox lockedCount={data.premium.lockedCount} daysPerReview={data.premium.daysPerReview} logged={!!user} />
      ) : null}
      {data.premium.locked && data.teasers.length ? (
        <div className="grid">
          <p className="small muted" style={{ marginTop: 10 }}>Anteprima: ultime {data.teasers.length} indagini, testo offuscato. Il resto è riservato.</p>
          {data.teasers.map(r => <ReviewCard key={r.id} r={r} photos={data.photos} votes={data.votes} />)}
        </div>
      ) : null}
      <div className="grid">
        {data.premium.locked && data.reviews.length ? (
          <p className="small muted" style={{ marginTop: 10 }}>Queste sono le tue indagini su questa scheda (sempre visibili a te):</p>
        ) : null}
        {sortedReviews.map(r => (
          <ReviewCard key={r.id} r={r} photos={data.photos} votes={data.votes} onReport={onReport} onOwnDeleted={load} />
        ))}
        {!data.reviews.length && !data.teasers.length ? (
          <p className="small muted">{cat.isPerson ? "Nessuna recensione pubblica al momento." : "Nessuna indagine: quella giusta potrebbe essere la tua."}</p>
        ) : null}
        {data.hiddenCount ? (
          <div className="hidden-note">
            {data.hiddenCount} {data.hiddenCount === 1 ? "indagine è stata nascosta" : "indagini sono state nascoste"} dopo una decisione di moderazione documentata (vedi <a href="#/moderazione">criteri e appello</a>).
          </div>
        ) : null}
      </div>
    </>
  );
}

function AuthorIdentity({ r }: { r: ReviewItem }) {
  const { boot } = useApp();
  const cat = boot?.categories.find(c => c.id === r.authorCategory) || null;
  const label = AUTHOR_CATEGORY_LABELS[r.authorCategory || ""] || "Utente";
  const signed = r.showIdentity && !!r.author;
  return (
    <div className="review-author">
      {signed ? (
        r.avatarUrl ? (
          <span className="avatar avatar-img" aria-hidden="true">
            <img src={r.avatarUrl} alt="" loading="lazy"
              onError={e => { const el = e.currentTarget; el.style.display = "none"; }} />
            <span className="avatar-fallback">{r.author!.slice(0, 2).toUpperCase()}</span>
          </span>
        ) : (
          <span className="avatar" aria-hidden="true">{r.author!.slice(0, 2).toUpperCase()}</span>
        )
      ) : (
        <span className="avatar" style={{ background: cat?.hexColor || "#5B6770" }} aria-hidden="true" title={`Categoria dell'autore: ${label}`}>
          {iconSvg(cat?.icon || "proprietario", 15, { color: "#fff" })}
        </span>
      )}
      <div>
        {signed ? <b>{r.author}</b> : <b>{label}</b>}{" "}
        {!signed ? (
          <span className="pill pill-gray" title="Per privacy sull'indagine compare solo la categoria dell'autore: né pseudonimo né foto, a meno che non li abbia autorizzati lui stesso per questa indagine.">Anonima</span>
        ) : null}
        {r.mine ? <span className="pill pill-blue" title="Una delle tue indagini: per te è sempre riconoscibile.">La tua</span> : null}
        {r.verified
          ? <VerifBadge />
          : <span className="pill pill-amber" title="Indagine scritta senza invito: l'esperienza è dichiarata dall'autore, soggetta a moderazione">Dichiarata</span>}
        <div className="review-meta">
          Pubblicata: {fmtMonthYear(r.createdAt)}{r.updatedAt ? ` · aggiornata ${fmtMonthYear(r.updatedAt)}` : ""}
        </div>
      </div>
    </div>
  );
}

function ReviewCard({ r, photos, votes, onReport, onOwnDeleted }: {
  r: ReviewItem;
  photos: EntityPayload["photos"];
  votes: EntityPayload["votes"];
  onReport?: (id: string) => void;
  /** ricarica la scheda dopo l'eliminazione di una propria indagine */
  onOwnDeleted?: () => void;
}) {
  const { user } = useApp();
  return (
    <article className="review" id={`rev-${r.id}`}>
      <div className="review-head">
        <AuthorIdentity r={r} />
        <div className="score-line">
          <Stars score={r.score} />
          <span className="score-num">{fmt1(r.score)} <small>/10</small></span>
        </div>
      </div>
      {r.price ? (
        <p className="review-meta mb1" style={{ marginTop: 2 }}>
          <b>Prezzo {r.price.kind.toLowerCase()}: </b> {fmtInt(r.price.amount)} {r.price.unit}{" "}
          <span className="muted">(dato dichiarato dal recensore, non verificato)</span>
        </p>
      ) : null}
      {!r.teaser && (r.pros.length || r.cons.length) ? (
        <div className="pc-grid">
          <div className="pc-box pc-pros">
            <h4>Punti di forza</h4>
            <ul>{r.pros.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
          <div className="pc-box pc-cons">
            <h4>Criticità</h4>
            <ul>{r.cons.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
        </div>
      ) : null}
      {r.teaser ? <TeaserText text={r.text} /> : <p className="review-body mb0">{r.text}</p>}
      {photos.enabled ? <PhotosStrip r={r} canView={photos.canView} hintContribution={!!user && !photos.canView} /> : null}
      {r.updateReason ? <p className="updated-note">Motivo dell&apos;aggiornamento: {r.updateReason}</p> : null}
      <VoteBar r={r} canVote={votes.canVote} enabled={votes.enabled} />
      <UtilityChips r={r} />
      <div className="review-foot">
        {r.isDemo ? <DemoChip /> : null}
        <span className="spacer"></span>
        {r.mine && !r.teaser ? (
          <OwnReviewActions reviewId={r.id} createdAt={r.createdAt} onDeleted={onOwnDeleted} compact />
        ) : null}
        {user && onReport ? (
          <button className="btn btn-ghost btn-xs" onClick={() => onReport(r.id)}>Segnala</button>
        ) : null}
      </div>
    </article>
  );
}

/** Carte della colonna destra condivise dalle due impaginazioni. */
function ContributeCard({ cat, ent, boot, sticky }: {
  cat: { isPerson: boolean };
  ent: EntityPayload["entity"];
  boot: { settings: { premiumDaysPerReview: number; rettificaDays: number } };
  sticky?: boolean;
}) {
  return (
    <div className={`card mb2${sticky ? " aside-sticky" : ""}`}>
      {cat.isPerson ? (
        <>
          <h3 style={{ marginTop: 0 }}>Vuoi recensire questa persona?</h3>
          <p className="small">Servono due condizioni: un account verificato e un&apos;<b>esperienza registrata</b> su ZoomZoom, che arriva dall&apos;invito email di un soggetto verificato oppure dalla verifica documentale della tua esperienza.</p>
          <a className="btn btn-primary btn-block" href="#/verifica-esperienza">Verifica la tua esperienza</a>
        </>
      ) : (
        <>
          <h3 style={{ marginTop: 0 }}>Hai vissuto questo posto?</h3>
          <p className="small">Per immobili e zone <b>non serve nessun invito</b>: dichiara la tua esperienza e pubblica. Ogni indagine vale <b>{boot.settings.premiumDaysPerReview} giorni di Premium</b>; con una foto alleghi anche la prova e sblocchi le foto di tutti.</p>
          <a className="btn btn-primary btn-block" href={`#/recensione?entity=${ent.id}`}>Scrivi la tua indagine</a>
          {ent.categoryId === "immobile" ? <p className="small muted mt1 mb0" style={{ textAlign: "center" }}>oppure <a href="#/recensione">cerca / aggiungi un altro immobile</a></p> : null}
        </>
      )}
      <p className="small muted mt2 mb0">Una sola indagine per esperienza; aggiornabile con rettifica motivata entro {boot.settings.rettificaDays} giorni.</p>
    </div>
  );
}

function SchedaProblemsCard({ onDispute }: { onDispute: () => void }) {
  return (
    <div className="card mb2">
      <h3 style={{ marginTop: 0 }}>Problemi con la scheda?</h3>
      <p className="small mb1">Errori di associazione, contenuti illeciti o dati personali non autorizzati si possono segnalare o contestare: ogni richiesta è tracciata.</p>
      <button className="btn btn-ghost btn-block mb1" onClick={onDispute}>Contesta l&apos;associazione</button>
      <p className="small muted mb0">Le indagini si segnalano dal pulsante &quot;Segnala&quot; presente su ciascuna (serve un account). <a href="#/moderazione">Come funziona la moderazione</a>.</p>
    </div>
  );
}

export function EntityView({ id }: { id: string }) {
  const { boot, user, toast } = useApp();
  const [data, setData] = useState<EntityPayload | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reportFor, setReportFor] = useState<string | null>(null);
  // ordinamento delle indagini: recenti oppure «più utili» (utilità confermata
  // e voti, mai le stelle) — vantaggio leggero per chi contribuisce bene
  const [sortMode, setSortMode] = useState<"recent" | "useful">("recent");

  const load = useCallback(async () => {
    const res = await api<EntityPayload>(`/api/public/entity/${id}`);
    if (res.ok) setData(res);
    else setNotFound(true);
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (notFound) {
    return <div className="container section"><h1>Pagina non trovata</h1><p>Il collegamento non corrisponde a nessuna pagina. <a href="#/">Torna alla home</a>.</p></div>;
  }
  if (!data || !boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;
  const cat = boot.categories.find(c => c.id === data.entity.categoryId);
  if (!cat) return null;
  const ent = data.entity;
  const zoneName = ent.zoneId ? boot.zones.find(z => z.id === ent.zoneId)?.name : null;
  const st = ent.stats;
  const isBuilding = cat.id === "immobile";
  const isStaff = !!user && ["moderator", "admin", "superadmin"].includes(user.role);

  /* ---- RIDISEGNO: scheda di edifici e condomini (mobile-first 390 px,
     una sola colonna; desktop due colonne con i contenuti a sinistra e a
     destra mappa + criteri + l'invito a contribuire, come nello schema
     concordato). Le altre categorie mantengono l'impaginazione di prima. ---- */
  if (isBuilding) {
    const verifiedCount = data.verifiedCount ?? 0;
    return (
      <>
        <div className="container scheda-building">
          {/* 1) Intestazione: indietro, nome, indirizzo e quartiere, numero di
              esperienze e di verificate, voto in un riquadro */}
          <header className="scheda-head">
            <BackButton fallback={`#/categoria/${cat.id}`} />
            <div className="scheda-head-txt">
              <h1>{ent.name}{" "}
                <span style={{ whiteSpace: "nowrap" }}>
                  {ent.isDemo ? <DemoChip /> : null}
                  {ent.verifiedBusiness ? <span className="pill pill-blue">Soggetto verificato</span> : null}
                </span>
              </h1>
              <p className="scheda-sub">
                {ent.address ? [ent.address, ent.streetNumber].filter(Boolean).join(" ") : ent.subtitle}
                {zoneName ? <> · <a href={`#/zona/ent_z_${ent.zoneId}`}>{zoneName}</a></> : null}
                {data.links?.administrator ? (
                  <> · Amministrato da <a href={`#/scheda/${data.links.administrator.id}`}><b>{data.links.administrator.name}</b></a></>
                ) : null}
              </p>
              <p className="scheda-counts">
                {st.n === 1 ? "1 esperienza" : `${st.n} esperienze`}{verifiedCount ? ` · ${verifiedCount} ${verifiedCount === 1 ? "verificata" : "verificate"}` : ""}
              </p>
            </div>
            <div className={`scheda-score${st.mean == null ? " na" : ""}`} role="img"
              aria-label={st.mean == null ? "Nessun voto" : `Voto medio ${fmt1(st.mean)} su 10`}>
              <b>{st.mean == null ? "—" : fmt1(st.mean)}</b><span>/10</span>
            </div>
          </header>

          <div className="grid grid-entity">
            <div>
              {/* 2) Scheda tecnica: anno di costruzione e ultimo intervento */}
              {data.technical ? (
                <TechnicalSheet ent={ent} technical={data.technical} isStaff={isStaff} reload={load} />
              ) : null}
              {/* 3) Recensioni nel tempo: timeline SVG per anno dell'esperienza */}
              {data.timeline && data.timeline.points.length ? (
                <ReviewsTimeline timeline={data.timeline} />
              ) : null}
              {/* 5) posto riservato al blocco «Chiedi a chi ci ha vissuto»:
                  il componente si carica solo con residentContactEnabled attiva
                  (default spenta), altrimenti qui non compare nulla */}
              {data.residentContact ? (
                <ResidentContactCard rc={data.residentContact} entityId={ent.id} reload={load} />
              ) : null}
              {data.certified ? (
                <section className="card mb2" style={{ borderLeft: "4px solid var(--ok, #059669)" }}>
                  <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Indagine professionale certificata</h2>
                    <span className="pill pill-green">relazione consegnata</span>
                  </div>
                  <p className="small" style={{ marginTop: 6, marginBottom: 0 }}>
                    <b>{data.certified.title}</b> · {data.certified.kind} di <b>{data.certified.consultantName}</b> ({data.certified.consultantProfession}), consegnata il {new Date(data.certified.deliveredAt).toLocaleDateString("it-IT")}.
                  </p>
                  {data.certified.summary ? (
                    <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}><b>Sintesi dell&apos;esito:</b> {data.certified.summary}</p>
                  ) : null}
                </section>
              ) : null}
              {st.n === 0 ? (
                <Alert kind="info">Ancora nessuna indagine: questa scheda non ha medie o classifiche. Puoi essere il primo a contribuire.</Alert>
              ) : null}
              {/* 4) le sezioni esistenti: recensioni con il gating attuale */}
              <ReviewsBlock data={data} cat={cat} ent={ent} user={user} sortMode={sortMode} setSortMode={setSortMode} onReport={setReportFor} load={load} />
            </div>
            <aside>
              {/* mappa dell'immobile e indicatori della zona: titoli tolti,
                  il contenuto è autoesplicativo */}
              {data.zoneStats ? (
                <ZoneContextCard ent={ent} zoneStats={data.zoneStats} isMapped={cat.isMapped} compact />
              ) : cat.isMapped && ent.geo ? (
                <section className="card mb2 zone-ctx-card zone-ctx-compact">
                  <EntityMiniMap geo={ent.geo} label={ent.name} />
                </section>
              ) : null}
              {/* criteri della categoria: senza titolo, le etichette sono le righe */}
              {st.n > 0 ? (
                <section className="card mb2 criteria-aside" aria-label="Criteri specifici di questa categoria">
                  <CriteriaBars criteria={cat.criteria} stats={st} />
                </section>
              ) : null}
              {/* quota ufficiale: SOLO il servizio dell'Agenzia delle Entrate */}
              <p style={{ margin: "0 0 14px" }}>
                <a className="mapx-omi" href={OMI_URL} target="_blank" rel="noopener noreferrer">Controlla la quotazione OMI ufficiale di questa zona<span aria-hidden="true"> ↗</span></a>
              </p>
              {/* scheda fissa con l'invito a contribuire */}
              <ContributeCard cat={cat} ent={ent} boot={boot} sticky />
              <SchedaProblemsCard onDispute={() => setDisputeOpen(true)} />
            </aside>
          </div>
        </div>
        {disputeOpen ? <DisputeModal entityId={ent.id} onClose={() => setDisputeOpen(false)} /> : null}
        {reportFor ? <ReportModal reviewId={reportFor} onClose={() => setReportFor(null)} onDone={() => { setReportFor(null); toast("Segnalazione inviata: stato consultabile dal tuo profilo."); }} /> : null}
      </>
    );
  }

  /* ---- impaginazione delle altre categorie (invariata) ---- */
  return (
    <>
      <Crumbs items={[{ label: "Home", href: "#/" }, { label: cat.shortName, href: `#/categoria/${cat.id}` }, { label: ent.name }]} />
      <div className="container">
        <div className="section-head" style={{ paddingTop: 22, alignItems: "flex-start" }}>
          <div>
            <div className="row">
              <h1 style={{ margin: 0 }}>{ent.name}{" "}
                <span style={{ whiteSpace: "nowrap" }}>
                  {ent.isDemo ? <DemoChip /> : null}
                  {ent.verifiedBusiness ? <span className="pill pill-blue">Soggetto verificato</span> : null}
                </span>
              </h1>
            </div>
            <p className="sub" style={{ margin: "6px 0 0" }}>
              <ChipCat cat={cat} />{" "}
              {ent.address ? <span>· {[ent.address, ent.streetNumber].filter(Boolean).join(" ")}</span> : null}
              {ent.categoryId !== "zona" && zoneName ? <> · <a href={`#/zona/ent_z_${ent.zoneId}`}>{zoneName}</a></> : null}
              {ent.subtitle && !ent.address ? <> · {ent.subtitle}</> : null}
              {ent.categoryId === "immobile" && data.links?.administrator ? (
                <> · Amministrato da <a href={`#/scheda/${data.links.administrator.id}`} title="Scheda dell'amministratore: tutti i condomini che amministra."><b>{data.links.administrator.name}</b></a>{data.links.administrator.n > 0 ? <> ({fmt1(data.links.administrator.mean ?? 0)}/10 · {data.links.administrator.n})</> : null}</>
              ) : null}
            </p>
          </div>
        </div>
        {cat.isPerson ? (
          <Alert kind="warn">
            <b>Persona fisica.</b> Per tutelare la privacy la scheda usa iniziali e zona, senza indirizzo né mappa. Chi scrive ha confermato un&apos;esperienza diretta verificata; le affermazioni restano opinioni personali sottoposte a moderazione.{" "}
            <button className="link" onClick={() => setDisputeOpen(true)}>Contesta l&apos;associazione della scheda</button>.
          </Alert>
        ) : null}
        <div className="grid grid-entity">
          <div>
            <div className="score-hero mb2">
              <div>
                <div className="big">{st.mean == null ? "—" : fmt1(st.mean)} <small>/ 10</small></div>
                <div className="muted small">media complessiva</div>
              </div>
              <div>
                <div><Stars score={st.mean} size={24} /></div>
                <div className="score-n">{st.n === 1 ? "1 indagine" : `${st.n} indagini`}</div>
                {st.n > 0 && !st.sufficient ? <div className="mt1">{insuffChip(st.n)} la media non è ancora statisticamente solida</div> : null}
              </div>
              {ent.priceStats ? (
                <div>
                  <div className="big" style={{ fontSize: "1.7rem" }}>{fmtInt(ent.priceStats.median)} <small>{ent.priceStats.unit}</small></div>
                  <div className="muted small">mediana dei prezzi dichiarati ({ent.priceStats.n})</div>
                  <div className="small muted">intervallo {fmtInt(ent.priceStats.min)}–{fmtInt(ent.priceStats.max)} · dato dichiarato, non verificato</div>
                </div>
              ) : null}
            </div>
            {/* quota ufficiale: SOLO il servizio dell'Agenzia delle Entrate,
                in una nuova scheda. Nessun dato OMI importato o mostrato. */}
            {ent.categoryId === "immobile" ? (
              <p style={{ margin: "10px 0 14px" }}>
                <a className="mapx-omi" href={OMI_URL} target="_blank" rel="noopener noreferrer">Controlla la quotazione OMI ufficiale di questa zona<span aria-hidden="true"> ↗</span></a>
              </p>
            ) : null}
            {/* mappa dell'immobile + indicatori della zona: il contesto si
                vede prima delle recensioni, senza dover cambiare pagina */}
            {data.zoneStats ? (
              <ZoneContextCard ent={ent} zoneStats={data.zoneStats} isMapped={cat.isMapped} />
            ) : null}
            {data.consultant ? <ConsultantCard c={data.consultant} entityId={ent.id} /> : null}
            {/* condomini che amministra: il cerchio si chiude — la scheda
                dell'amministratore raggruppa i condomini dichiarati da chi
                ci vive, ognuno con le sue indagini */}
            {ent.categoryId === "amministratore" && data.links?.buildings?.length ? (
              <section className="card mb2">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
                  <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Condomini che amministra</h2>
                  <span className="pill pill-gray" title="Il collegamento nasce dalle indagini di chi vive nell'edificio: in ogni scheda immobile compare chi lo amministra.">
                    {data.links.buildings.length} {data.links.buildings.length === 1 ? "scheda collegata" : "schede collegate"}
                  </span>
                </div>
                <div className="pick-list">
                  {data.links.buildings.map(b => (
                    <a key={b.id} className="pick-card" href={`#/scheda/${b.id}`} title="Scheda del condominio: indagini e medie.">
                      <span className="pick-ico" style={{ background: "#33658A" }}>{iconSvg("immobile", 17)}</span>
                      <span className="pick-body">
                        <span className="pick-title">{b.name}</span>
                        <span className="pick-sub">{b.n > 0 ? `${fmt1(b.mean ?? 0)}/10 · ${b.n} ${b.n === 1 ? "indagine" : "indagini"}` : "Nessuna indagine ancora"}</span>
                      </span>
                      <span className="pick-tags"><Stars score={b.mean} size={12} /></span>
                    </a>
                  ))}
                </div>
                <p className="small muted mb0" style={{ marginTop: 8 }}>L&apos;elenco nasce dalle indagini di chi vive negli edifici: nella scheda di ogni condominio compare chi lo amministra. Medie e conteggi restano pubblici; i testi integrali seguono le regole Premium.</p>
              </section>
            ) : null}
            {data.certified ? (
              <section className="card mb2" style={{ borderLeft: "4px solid var(--ok, #059669)" }}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
                  <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Indagine professionale certificata</h2>
                  <span className="pill pill-green">relazione consegnata</span>
                </div>
                <p className="small" style={{ marginTop: 6, marginBottom: 0 }}>
                  <b>{data.certified.title}</b> · {data.certified.kind} di <b>{data.certified.consultantName}</b> ({data.certified.consultantProfession}), consegnata il {new Date(data.certified.deliveredAt).toLocaleDateString("it-IT")}.
                </p>
                {data.certified.summary ? (
                  <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}><b>Sintesi dell&apos;esito:</b> {data.certified.summary}</p>
                ) : (
                  <p className="small muted" style={{ marginTop: 6 }}>La sintesi pubblica dell&apos;esito non è stata pubblicata dal consulente: la relazione integrale resta del richiedente, che l&apos;ha pagata.</p>
                )}
                <p className="small muted mb0" style={{ marginTop: 6 }}>Questa scheda nasce o si aggiorna con l&apos;indagine certificata: la relazione pagata alimenta il catalogo di tutti. Le indagini della community qui sotto restano dichiarate e soggette ai controlli di sempre.</p>
              </section>
            ) : null}
            {st.n > 0 ? (
              <>
                <h2>Criteri specifici di questa categoria</h2>
                <CriteriaBars criteria={cat.criteria} stats={st} />
              </>
            ) : (
              <Alert kind="info">Ancora nessuna indagine: questa scheda non ha medie o classifiche. {cat.isPerson ? "" : "Puoi essere il primo a contribuire."}</Alert>
            )}
            <MethodNoteBox />
            <ReviewsBlock data={data} cat={cat} ent={ent} user={user} sortMode={sortMode} setSortMode={setSortMode} onReport={setReportFor} load={load} />
          </div>
          <aside>
            <ContributeCard cat={cat} ent={ent} boot={boot} />
            <SchedaProblemsCard onDispute={() => setDisputeOpen(true)} />
          </aside>
        </div>
      </div>
      {disputeOpen ? <DisputeModal entityId={ent.id} onClose={() => setDisputeOpen(false)} /> : null}
      {reportFor ? <ReportModal reviewId={reportFor} onClose={() => setReportFor(null)} onDone={() => { setReportFor(null); toast("Segnalazione inviata: stato consultabile dal tuo profilo."); }} /> : null}
    </>
  );
}

/* ---------- Modale segnalazione ---------- */
export function ReportModal({ reviewId, onClose, onDone }: { reviewId: string; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const reasons = [
    { id: "minacce", label: "Minacce, insulti o contenuto diffamatorio" },
    { id: "dati-personali", label: "Dati personali pubblicati senza autorizzazione" },
    { id: "discriminazione", label: "Contenuti discriminatori" },
    { id: "falsita", label: "Falsità manifeste" },
    { id: "spam", label: "Spam o finalità promozionali" },
    { id: "non-pertinente", label: "Non riguarda un'esperienza pertinente" },
    { id: "conflitto", label: "Conflitto di interessi sospetto" },
    { id: "altro", label: "Altro (specificare nei dettagli)" },
  ];
  return (
    <Modal label="Segnala l'indagine" onClose={onClose}>
      <div className="modal-head">
        <h2>Segnala l'indagine</h2>
        <button className="modal-close" onClick={onClose} aria-label="Chiudi">×</button>
      </div>
      <form onSubmit={async e => {
        e.preventDefault();
        setErr(null);
        const res = await api("/api/reports", { body: { reviewId, reason, details } });
        if (res.ok) onDone();
        else { setErr(res.error); toast(res.error, "err"); }
      }}>
        <div className="field">
          <label htmlFor="rep-reason">Motivo</label>
          <select id="rep-reason" required value={reason} onChange={e => setReason(e.target.value)}>
            <option value="">— Seleziona un motivo —</option>
            {reasons.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rep-details">Dettagli (almeno 20 caratteri)</label>
          <textarea id="rep-details" required minLength={20} value={details}
            onChange={e => setDetails(e.target.value)}
            placeholder="Spiega il problema: aiuta la moderazione a decidere."></textarea>
          <span className="hint">La segnalazione è visibile solo alla moderazione; non è pubblica.</span>
        </div>
        {err ? <p className="error-msg" style={{ display: "block" }}>{err}</p> : null}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annulla</button>
          <button className="btn btn-danger" type="submit">Invia segnalazione</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Modale contestazione associazione ---------- */
export function DisputeModal({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const { user, toast } = useApp();
  const [email, setEmail] = useState(user?.email || "");
  const [claim, setClaim] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal label="Contesta associazione" onClose={onClose}>
      <div className="modal-head">
        <h2>Contesta l&apos;associazione della scheda</h2>
        <button className="modal-close" onClick={onClose} aria-label="Chiudi">×</button>
      </div>
      <p className="small muted">Per le persone fisiche e i soggetti che ritengono errata l&apos;associazione tra la scheda e la propria persona o attività. La richiesta passa alla moderazione: nessuna cancellazione automatica, decisione motivata e possibilità di appello.</p>
      <form onSubmit={async e => {
        e.preventDefault();
        setErr(null);
        const res = await api("/api/disputes", { body: { entityId, email, claim } });
        if (res.ok) { onClose(); toast("Contestazione ricevuta: riceverai l'esito via email."); }
        else setErr(res.error);
      }}>
        <div className="field">
          <label htmlFor="dis-email">La tua email di contatto</label>
          <input id="dis-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="nome@esempio.it" />
          <span className="hint">Usata solo per comunicarti l&apos;esito: non viene pubblicata.</span>
        </div>
        <div className="field">
          <label htmlFor="dis-claim">Motivo della contestazione (almeno 30 caratteri)</label>
          <textarea id="dis-claim" required minLength={30} value={claim} onChange={e => setClaim(e.target.value)}
            placeholder="Es.: la scheda si riferisce a una persona omonima, non a me."></textarea>
        </div>
        {err ? <p className="error-msg" style={{ display: "block" }}>{err}</p> : null}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annulla</button>
          <button className="btn btn-primary" type="submit">Invia contestazione</button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Scheda zona ---------- */
export function ZoneView({ entityId }: { entityId: string }) {
  const { boot, user } = useApp();
  const [data, setData] = useState<EntityPayload | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [filterCat, setFilterCat] = useState("");
  const [sections, setSections] = useState<Array<{ category: { id: string; shortName: string; hexColor: string; icon: string }; rows: Array<{ entityId: string; name: string; zoneId: string | null; isDemo: boolean; n: number; mean: number | null; sufficient: boolean }> }>>([]);

  const loadZ = useCallback(async () => {
    const res = await api<EntityPayload>(`/api/public/entity/${entityId}`);
    if (res.ok) setData(res); else setNotFound(true);
  }, [entityId]);
  useEffect(() => {
    // Reset dello stato per il nuovo id: senza questo, una scheda non
    // trovata restava "Pagina non trovata" anche dopo aver cambiato zona.
    setNotFound(false);
    setData(null);
    void loadZ();
  }, [entityId, loadZ]);

  const zoneId = data?.entity.zoneId;
  useEffect(() => {
    if (!zoneId) return;
    void (async () => {
      const acc: typeof sections = [];
      for (const c of boot?.categories.filter(c => c.id !== "zona") || []) {
        const res = await api<{ sections: { category: { id: string }; rows: typeof sections[0]["rows"] }[] }>(`/api/public/rankings?cat=${c.id}&zona=${zoneId}`);
        if (res.ok && res.sections[0]) {
          acc.push({ category: { id: c.id, shortName: c.shortName, hexColor: c.hexColor, icon: c.icon }, rows: res.sections[0].rows.filter(x => x.n > 0).slice(0, 3) });
        }
      }
      setSections(acc);
    })();
  }, [zoneId, boot]);

  if (notFound) {
    return <div className="container section"><h1>Pagina non trovata</h1><p><a href="#/">Torna alla home</a>.</p></div>;
  }
  if (!data || !boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;
  const zoneName = boot.zones.find(z => z.id === zoneId)?.name || "";
  const st = data.entity.stats;
  const cat = boot.categories.find(c => c.id === "zona")!;
  const sum = sections.filter(s => s.rows.length && (!filterCat || s.category.id === filterCat));

  return (
    <>
      <Crumbs items={[{ label: "Home", href: "#/" }, { label: "Zone", href: "#/mappa" }, { label: zoneName }]} />
      <div className="container">
        <div className="section-head" style={{ paddingTop: 22 }}>
          <div>
            <h1>Zona {zoneName} {data.entity.isDemo ? <DemoChip /> : null}</h1>
            <p className="sub">Sintesi aggregata della zona: valutazioni della zona stessa e migliori 3 soggetti per ogni categoria, filtrabili.</p>
          </div>
        </div>
        <div className="grid grid-zone">
          <div>
            <div className="score-hero mb2">
              <div>
                <div className="big">{st.mean == null ? "—" : fmt1(st.mean)} <small>/ 10</small></div>
                <div className="muted small">voto medio della zona</div>
              </div>
              <div>
                <div><Stars score={st.mean} size={22} /></div>
                <div className="score-n">{st.n} indagini della zona</div>
                {st.n > 0 && !st.sufficient ? <div className="mt1">{insuffChip(st.n)}</div> : null}
              </div>
            </div>
            {st.n > 0 ? <CriteriaBars criteria={cat.criteria} stats={st} /> : <Alert kind="info">Nessuna indagine diretta della zona, ma le schede sottostanti hanno dati aggregati.</Alert>}
            <div className="section-head mt3"><h2>Migliori 3 per categoria in questa zona</h2></div>
            <div className="row mb2">
              <button className={`chip chip-filter${!filterCat ? " on" : ""}`} onClick={() => setFilterCat("")}>Tutte</button>
              {boot.categories.filter(c => c.id !== "zona").map(c => (
                <button key={c.id} className={`chip chip-filter${filterCat === c.id ? " on" : ""}`} onClick={() => setFilterCat(c.id)}>{c.shortName}</button>
              ))}
            </div>
            {sum.map(s => {
              const c = boot.categories.find(c => c.id === s.category.id)!;
              return (
                <div className="mb3" key={s.category.id}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="chip chip-cat" style={{ ["--c" as string]: s.category.hexColor }}>{s.category.shortName}</span>
                  </div>
                  <div className="grid grid-3 mt1">
                    {s.rows.map((x, i) => (
                      <article className="card card-click ent-card" key={x.entityId}>
                        <div className="ent-card-head">
                          <h3>
                            <span className={`rank-num${i === 1 ? " r2" : i === 2 ? " r3" : ""}`}>{i + 1}</span>{" "}
                            <a href={`#/scheda/${x.entityId}`}>{x.name}</a> {x.isDemo ? <DemoChip /> : null}
                          </h3>
                        </div>
                        <ScoreLine stats={{ n: x.n, mean: x.mean, sufficient: x.sufficient }} />
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
            {!sum.length ? <Alert kind="info">Nessun soggetto con indagini in questa zona{filterCat ? " per la categoria selezionata" : ""}.</Alert> : null}
            <MethodNoteBox />
            <div className="section-head mt3"><h2>Indagini della zona</h2></div>
            {data.premium.locked ? (
              <>
                <PremiumLockedBox lockedCount={data.premium.lockedCount} daysPerReview={data.premium.daysPerReview} logged={!!user} />
                {data.teasers.length ? (
                  <div className="grid">
                    {data.teasers.slice(0, 3).map(r => <ReviewCard key={r.id} r={r} photos={data.photos} votes={data.votes} />)}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="grid">
                {data.reviews.slice(0, 3).map(r => <ReviewCard key={r.id} r={r} photos={data.photos} votes={data.votes} onOwnDeleted={loadZ} />)}
              </div>
            )}
            <div className="mt2">
              <a className="btn btn-ghost" href={`#/scheda/${entityId}`}>Tutte le indagini e i criteri della zona</a>{" "}
              <a className="btn btn-primary" href={`#/recensione?entity=${entityId}`}>Indaga questa zona</a>
            </div>
            <p style={{ margin: "12px 0 0" }}>
              <a className="mapx-omi" href={OMI_URL} target="_blank" rel="noopener noreferrer">Controlla la quotazione OMI ufficiale di questa zona<span aria-hidden="true"> ↗</span></a>
            </p>
          </div>
          <aside>
            <div className="map-wrap mb2">
              <MapViewport mode="zone" activeZone={zoneId || undefined} />
              <MapLegend />
            </div>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Dati aggregati, privacy tutelata</h3>
              <p className="small mb1">Le valutazioni di zona sono mostrate solo in forma aggregata: medie, conteggi e classifiche.</p>
              <p className="small mb0">Dalla mappa e dai riepiloghi non è possibile risalire a chi ha contribuito a un'indagine né a quando è stata scritta. Le persone fisiche non compaiono sulle mappe pubbliche. Se i dati sono troppo pochi, gli aggregati vengono soppressi.</p>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
