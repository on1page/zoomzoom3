"use client";
// ZoomZoom — recensione in 4 passi (v4, grafica dai file di riferimento):
//   1 Dove        — un solo campo: indirizzo o scheda, poi il rapporto
//                  con il luogo. Niente schermata «cosa vuoi recensire»:
//                  lo decide la ricerca.
//   2 Esperienza  — voto 1–5 e al massimo 3 motivi (tap, zero testi).
//   3 Racconta    — due righe guidate dai motivi scelti, più il lato che
//                  funziona (lo chiede il server: almeno un pro).
//   4 Quasi fatto — riepilogo, extra facoltativi in carta (amministratore
//                  del condominio, zona) e pubblicazione.
// Il server resta l'autorità: una recensione per scheda per utente (offerta
// di rettifica), testo >= 100 caratteri, almeno un aspetto positivo,
// honeypot, budget giornaliero, Premium per ogni contributo pubblicato.
// Le persone fisiche restano dietro invito/verifica documentale.
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp, type CategoryInfo } from "@/lib/client/store";
import { api } from "@/lib/client/api";
import { normUnit, dispAddress } from "@/lib/address-norm";
import { Alert, ChipCat, Stars } from "../ui-kit";
import { CheckSvg, iconSvg } from "../icons";
import { PhotoInput } from "../photo-input";

/* ---------- tipi ---------- */

type SelEntity = { id: string; name: string; categoryId: string };

type SearchRow = {
  entity: { id: string; name: string; categoryId: string; subtitle: string | null; address: string | null; streetNumber?: string | null; zoneId: string | null; isDemo: boolean };
  n: number; mean: number | null; sufficient: boolean;
};

type GeoRow = {
  label: string; name: string; lat: number; lng: number; kind: string;
  zoneName: string | null; province: string | null; region: string | null;
  road?: string | null; houseNumber?: string | null;
};

type ZonePick = { name: string; province: string | null; region: string | null; lat: number; lng: number; localId?: string };

type PubZone = { id: string; name: string; lat: number; lng: number; entityId: string | null };

// indirizzo scelto dalla mappa: la scheda nasce alla «Continua» del passo 1
type Draft = { zone: ZonePick | null; address: string; civico: string; unit: string; geo: { lat: number; lng: number } | null };

type NearbyRow = { id: string; name: string; address: string | null; zoneId: string | null; distM: number };
type BuildingRow = { id: string; name: string; address: string; unit: string | null; unitNorm: string };

// cosa è già noto della scheda scelta (conteggio indagini, amministratore
// collegato, nome della zona): alimenta il box grigio e le carte del passo 4
type PickMeta = { n: number; adminName: string | null; zoneId: string | null };

/* ---------- i «motivi»: tap al posto dei testi (max 3) ---------- */

type MotiviSet = { bad: string[]; good: string[] };
const GENERICI: MotiviSet = {
  bad: ["Professionalità", "Costi", "Tempi", "Comunicazione", "Assistenza"],
  good: ["Professionalità", "Costi onesti", "Tempi rapidi", "Comunicazione", "Assistenza"],
};
const MOTIVI: Record<string, MotiviSet> = {
  immobile: {
    bad: ["Rumore", "Manutenzione", "Costi condominiali", "Vicini", "Umidità o muffa", "Riscaldamento", "Parti comuni"],
    good: ["Posizione", "Spazi e luce", "Silenzio", "Impianti efficienti", "Vicini rispettosi", "Rapporto qualità-prezzo"],
  },
  zona: {
    bad: ["Servizi", "Trasporti", "Sicurezza", "Verde e aria", "Costi della vita", "Rumore"],
    good: ["Servizi vicini", "Trasporti efficienti", "Sicurezza", "Verde e aria", "Costi onesti"],
  },
  agenzia: {
    bad: ["Trasparenza dei costi", "Gestione della pratica", "Informazioni imprecise", "Tempi", "Assistenza dopo il servizio"],
    good: ["Professionalità", "Trasparenza", "Tempi rapidi", "Supporto", "Informazioni oneste"],
  },
  amministratore: {
    bad: ["Conti poco chiari", "Comunicazione", "Parti comuni", "Assemblee", "Interventi lenti", "Compenso"],
    good: ["Conti chiari", "Comunicazione", "Parti comuni curate", "Interventi rapidi", "Compenso onesto"],
  },
  ditta: {
    bad: ["Qualità del lavoro", "Tempi", "Preventivo non rispettato", "Professionalità", "Assistenza post-intervento"],
    good: ["Qualità del lavoro", "Tempi rispettati", "Preventivo chiaro", "Professionalità", "Assistenza"],
  },
};

const linee = (arr: string[]) => arr.join("\n");
const half = (v: number) => Math.round(v * 2) / 2;

/* ---------- struttura del wizard ---------- */

export function WriteReviewOpenView({ presetEntityId }: { presetEntityId?: string }) {
  const { boot, user, toast, refreshBoot } = useApp();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  // soggetto dell'indagine: scheda esistente…
  const [pick, setPick] = useState<SelEntity | null>(null);
  const [meta, setMeta] = useState<PickMeta | null>(null);
  // …oppure indirizzo/località dalla mappa (la scheda nasce dopo)
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftZone, setDraftZone] = useState<ZonePick | null>(null);
  const [schedaNote, setSchedaNote] = useState<{ created: boolean; reused: boolean } | null>(null);
  const [rapport, setRapport] = useState("");
  // dedup al volo nel passo 1
  const [nearbyRows, setNearbyRows] = useState<NearbyRow[] | null>(null);
  const [buildingRows, setBuildingRows] = useState<BuildingRow[] | null>(null);
  const [busyScheda, setBusyScheda] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // passo 2–4
  const [rating, setRating] = useState(0);
  const [motivi, setMotivi] = useState<string[]>([]);
  const [altro, setAltro] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [honesty, setHonesty] = useState(false);
  const [showIdentity, setShowIdentity] = useState(false);
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  // extra facoltativi del passo 4
  const [pubZones, setPubZones] = useState<PubZone[] | null>(null);
  const [adminMini, setAdminMini] = useState<{ open: boolean; name: string; score: number; pros: string[]; text: string }>({ open: false, name: "", score: 0, pros: [], text: "" });
  const [zonaMini, setZonaMini] = useState<{ open: boolean; servizi: number; trasporti: number; verde: number; pros: string[]; text: string }>({ open: false, servizi: 0, trasporti: 0, verde: 0, pros: [], text: "" });
  // esiti
  const [dupMine, setDupMine] = useState(false);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [done, setDone] = useState<{ entityId: string; premiumDays: number; extras: string[] } | null>(null);

  // zone con scheda attiva: servono alla ricerca del passo 1 e alla carta
  // «Com'è la zona?» del passo 4 (una chiamata sola per tutto il flusso)
  useEffect(() => {
    if (!boot) return;
    void (async () => {
      const res = await api<{ zones: PubZone[] }>("/api/public/map");
      setPubZones(res.ok ? res.zones : []);
    })();
  }, [boot]);

  // preselezione dalla scheda (#/recensione?entity=…): si parte dal passo 1
  // con la scheda già nel box grigio, pronta per il rapporto
  useEffect(() => {
    if (!presetEntityId || !boot) return;
    void (async () => {
      const res = await api<{ entity: { id: string; name: string; categoryId: string }; myReviewCount?: number; links?: { administrator: { name: string } | null } }>(`/api/public/entity/${presetEntityId}`);
      if (!res.ok || !res.entity) { setPresetError("La scheda indicata non è raggiungibile."); return; }
      const cat = boot.categories.find(c => c.id === res.entity.categoryId);
      if (!cat) { setPresetError("Categoria non disponibile."); return; }
      if (cat.isPerson) { setPresetError("Per recensire una persona serve l'invito del soggetto o la verifica documentale dell'esperienza."); return; }
      setPick({ id: res.entity.id, name: res.entity.name, categoryId: res.entity.categoryId });
      setMeta({ n: 0, adminName: res.links?.administrator?.name || null, zoneId: null });
      if ((res.myReviewCount ?? 0) > 0) setDupMine(true);
    })();
  }, [presetEntityId, boot]);

  if (!boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;

  if (!user) {
    return (
      <div className="container rw" style={{ maxWidth: 560 }}>
        <div className="rw-top"><div className="rw-bar"><span style={{ width: "0%" }} /></div></div>
        <h1 className="rw-title">Scrivi la tua recensione</h1>
        <p className="rw-sub">Serve <a href="#/accedi">accedere</a> o <a href="#/registrati">creare un account</a>: due minuti, e ogni recensione pubblicata attiva <b>+{boot.settings.premiumDaysPerReview} giorni Premium</b>.</p>
      </div>
    );
  }

  if (presetError) {
    return (
      <div className="container rw" style={{ maxWidth: 560 }}>
        <Alert kind="danger">
          <h1 style={{ margin: "0 0 8px", fontSize: "1.3rem" }}>Non si può procedere</h1>
          {presetError}{" "}
          <a href="#/verifica-esperienza">Verifica la tua esperienza</a> · <a href="#/cerca">Torna alla ricerca</a>
        </Alert>
      </div>
    );
  }

  if (!boot.site.openReviewsEnabled) {
    return (
      <div className="container rw" style={{ maxWidth: 560 }}>
        <Alert kind="warn">
          <h1 style={{ margin: "0 0 8px", fontSize: "1.3rem" }}>Contributo sospeso</h1>
          Le recensioni aperte sono temporaneamente disattivate: usa l&apos;invito ricevuto via email oppure la <a href="#/verifica-esperienza">verifica documentale</a>.
        </Alert>
      </div>
    );
  }

  const cats = boot.categories;
  const catOf = (id: string | null | undefined) => cats.find(c => c.id === id) || null;
  const activeCat = catOf(pick?.categoryId) || (draft ? catOf("immobile") : draftZone ? catOf("zona") : null);
  const gated = !user.emailVerified;

  // zone name per la carta «Com'è la zona?»
  const zoneNameOf = (): string => {
    if (draftZone) return draftZone.name;
    if (draft?.zone) return draft.zone.name;
    if (meta?.zoneId) return boot.zones.find(z => z.id === meta.zoneId)?.name || pubZones?.find(z => z.id === meta.zoneId)?.name || "";
    return "";
  };
  const zoneEntityResolvable = !!zoneNameOf() && !!(draft?.zone || draftZone || pubZones?.find(z => z.id === meta?.zoneId));

  /* ---------- pubblica: indagine + extra facoltativi, in sequenza ---------- */
  const pubblica = async () => {
    if (!pick || busy) return;
    setBusy(true); setErr(null);
    const badRating = rating <= 3;
    const extras: string[] = [];
    let premiumDays = 0;

    // 1) l'indagine principale
    const res = await api<{ reviewId: string; entityId: string; premium: { grantedDays: number } | null }>("/api/reviews", {
      body: {
        entityId: pick.id, experienceKind: rapport,
        score: (rating - 1) * 2.5,
        pros: linee(badRating ? altro : motivi),
        cons: linee(badRating ? motivi : altro),
        text, honesty, hp, photos, showIdentity,
      },
    });
    if (!res.ok) {
      setBusy(false);
      if (/già scritto|già scritta/.test(res.error || "")) setDupMine(true);
      else setErr(res.error);
      return;
    }
    premiumDays += res.premium?.grantedDays || 0;

    // 2) extra: l'amministratore del condominio (nasce verificata, collegata)
    const adminCat = catOf("amministratore");
    const am = adminMini;
    const adminOk = am.open && am.score > 0 && am.pros.length > 0 && am.text.trim().length >= 100
      && (meta?.adminName || am.name.trim().length >= 3);
    if (pick.categoryId === "immobile" && adminOk && adminCat) {
      const r2 = await api<{ alreadyReviewed?: boolean; premium: { grantedDays: number } | null }>("/api/reviews/linked", {
        body: {
          parentReviewId: res.reviewId, adminName: meta?.adminName || am.name.trim(),
          experienceKind: adminCat.experienceKinds[0],
          score: am.score * 2, pros: linee(am.pros), cons: "", text: am.text, honesty: true, hp: "",
        },
      });
      if (r2.ok) {
        premiumDays += r2.premium?.grantedDays || 0;
        extras.push("amministratore");
      } else toast(r2.error, "err");
    }

    // 3) extra: la zona (3 tap: servizi, trasporti, verde)
    const zonaCat = catOf("zona");
    const zm = zonaMini;
    const zonaOk = zm.open && zm.servizi > 0 && zm.trasporti > 0 && zm.verde > 0 && zm.pros.length > 0 && zm.text.trim().length >= 100;
    if (pick.categoryId === "immobile" && zonaOk && zonaCat && zoneEntityResolvable) {
      // contesto zona: dalla mappa (draft) o dal catalogo (zoneId della
      // scheda scelta) — serve nome + coordinate per attivare la scheda zona
      const byId = pubZones?.find(pz => pz.id === meta?.zoneId) || null;
      const z = draftZone || draft?.zone || (byId ? { name: byId.name, province: null as string | null, region: null as string | null, lat: byId.lat, lng: byId.lng, localId: byId.id } : null);
      let zoneEntityId = byId?.entityId
        || (z ? pubZones?.find(pz => pz.name.toLowerCase() === z.name.toLowerCase() && pz.entityId)?.entityId || "" : "");
      if (!zoneEntityId && z) {
        const rz = await api<{ entityId: string }>("/api/zones", {
          body: { name: z.name, province: z.province, region: z.region, lat: z.lat, lng: z.lng },
        });
        if (rz.ok && (rz as { entityId?: string }).entityId) zoneEntityId = (rz as { entityId: string }).entityId;
      }
      if (zoneEntityId) {
        const crit = { servizi: zm.servizi * 2, trasporti: zm.trasporti * 2, verde: zm.verde * 2 };
        const r3 = await api<{ premium: { grantedDays: number } | null }>("/api/reviews", {
          body: {
            entityId: zoneEntityId, experienceKind: zonaCat.experienceKinds[0],
            score: half((crit.servizi + crit.trasporti + crit.verde) / 3),
            crit, pros: linee(zm.pros), cons: "", text: zm.text, honesty: true, hp: "",
          },
        });
        if (r3.ok) {
          premiumDays += r3.premium?.grantedDays || 0;
          extras.push("zona");
        } else if (!/già scritto|già scritta/.test(r3.error || "")) toast(r3.error, "err");
      }
    }

    await refreshBoot();
    setBusy(false);
    if (premiumDays > 0) toast(`Pubblicata: Premium attivo per ${premiumDays} giorni.`);
    else toast("Recensione pubblicata: grazie.");
    setDone({ entityId: pick.id, premiumDays, extras });
  };

  /* ---------- schermate di esito ---------- */

  if (dupMine && pick) {
    return (
      <div className="container rw" style={{ maxWidth: 560 }}>
        <Alert kind="info">
          <h1 style={{ margin: "0 0 8px", fontSize: "1.3rem" }}>Hai già scritto qui</h1>
          Su <b>{pick.name}</b> c&apos;è già la tua recensione: una per scheda. Puoi aggiornarla con una <b>rettifica motivata</b> (entro {boot.settings.rettificaDays} giorni).
        </Alert>
        <div className="row mt2">
          <a className="btn btn-primary" href={`#/scheda/${pick.id}`}>Vai alla scheda e rettifica</a>
          <a className="btn btn-ghost" href="#/cerca">Cerca un&apos;altra scheda</a>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="container rw" style={{ maxWidth: 560 }}>
        <div className="card" style={{ textAlign: "center", padding: "34px 24px" }}>
          <div style={{ width: 54, height: 54, borderRadius: "50%", background: "var(--ok-pale)", color: "var(--ok)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <CheckSvg size={26} />
          </div>
          <h1 style={{ margin: "14px 0 6px" }}>Recensione pubblicata</h1>
          <p className="muted" style={{ margin: 0 }}>
            {done.extras.length
              ? <>Grazie! Hai pubblicato anche {done.extras.length === 1 ? (done.extras[0] === "zona" ? "la valutazione della zona" : "la valutazione dell'amministratore") : "le valutazioni extra"}. </>
              : <>Grazie! </>}
            {done.premiumDays > 0 ? <>Premium attivo per <b>{done.premiumDays} giorni</b>.</> : null}
          </p>
          <div className="row mt2" style={{ justifyContent: "center" }}>
            <a className="btn btn-primary" href={`#/scheda/${done.entityId}`}>Vai alla scheda</a>
            <a className="btn btn-ghost" href="#/">Torna alla home</a>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- i quattro passi ---------- */

  const back = () => {
    setErr(null);
    if (step === 2) { setStep(1); return; }
    if (step === 3) { setStep(2); return; }
    if (step === 4) { setStep(3); return; }
  };

  return (
    <div className="container rw">
      <RwHeader step={step} onBack={step > 1 ? back : undefined} />

      {step === 1 ? (
        <StepDove
          boot={boot} pubZones={pubZones} pick={pick} meta={meta} draft={draft} draftZone={draftZone}
          rapport={rapport} gated={gated} nearbyRows={nearbyRows} buildingRows={buildingRows}
          busyScheda={busyScheda} err={err}
          onDup={() => setDupMine(true)}
          setPick={(p, m) => { setPick(p); setMeta(m); setDraft(null); setDraftZone(null); setNearbyRows(null); setBuildingRows(null); setErr(null); }}
          clearPick={() => { setPick(null); setMeta(null); setDraft(null); setDraftZone(null); setNearbyRows(null); setBuildingRows(null); setErr(null); }}
          setDraft={(d) => { setDraft(d); setDraftZone(null); setPick(null); setMeta(null); setNearbyRows(null); setBuildingRows(null); setErr(null); setRapport(""); }}
          setDraftZone={(z) => { setDraftZone(z); setDraft(null); setPick(null); setMeta(null); setNearbyRows(null); setBuildingRows(null); setErr(null); setRapport(""); }}
          onRapport={setRapport}
          onNearby={setNearbyRows} onBuilding={setBuildingRows}
          onUseScheda={(ent, note) => { setPick(ent); setSchedaNote(note); setNearbyRows(null); setBuildingRows(null); setStep(2); }}
          onForward={async () => {
            // valida e prepara la scheda, poi passo 2
            if (gated) return;
            if (pick) { setSchedaNote(n => n || { created: false, reused: true }); setStep(2); return; }
            setErr(null); setBusyScheda(true);
            if (draftZone) {
              const res = await api<{ entityId: string; created: boolean }>("/api/zones", {
                body: { name: draftZone.name, province: draftZone.province, region: draftZone.region, lat: draftZone.lat, lng: draftZone.lng },
              });
              setBusyScheda(false);
              const zres = res as { entityId?: string; error?: string };
              if (res.ok && zres.entityId) {
                setSchedaNote({ created: res.created, reused: !res.created });
                setPick({ id: zres.entityId, name: draftZone.name, categoryId: "zona" });
                setMeta({ n: 0, adminName: null, zoneId: null });
                setStep(2);
              } else setErr(zres.error || "Non riesco ad attivare la scheda della zona: riprova tra poco.");
              return;
            }
            if (draft) {
              const via = draft.address.trim(), civico = draft.civico.trim();
              if (via.length < 3 || !civico || (!draft.zone && !draft.geo)) { setBusyScheda(false); return; }
              // dedup 1: pin vicino (la zona filter è facoltativa: il pin basta)
              if (draft.geo && !nearbyRows) {
                const nr = await api<{ rows: NearbyRow[] }>(`/api/public/nearby?lat=${draft.geo.lat}&lng=${draft.geo.lng}${draft.zone?.localId ? `&zona=${draft.zone.localId}` : ""}`);
                if (nr.ok && nr.rows?.length) { setNearbyRows(nr.rows); setBusyScheda(false); return; }
              }
              // dedup 2: stesso via+civico (condominio)
              if (draft.zone?.localId && !buildingRows) {
                const br = await api<{ rows: BuildingRow[] }>(`/api/public/building?zona=${encodeURIComponent(draft.zone.localId)}&via=${encodeURIComponent(via)}&civico=${encodeURIComponent(civico)}`);
                if (br.ok && br.rows?.length) { setBuildingRows(br.rows); setBusyScheda(false); return; }
              }
              // «[]» = dedup già visto, non riscattare al riprova
              setNearbyRows([]); setBuildingRows([]);
              const res = await api<{ entity: { id: string; name: string }; existingId?: string }>("/api/entities", {
                body: {
                  address: via, streetNumber: civico, unit: draft.unit.trim() || undefined,
                  zoneId: draft.zone?.localId,
                  zone: draft.zone && !draft.zone.localId
                    ? { name: draft.zone.name, province: draft.zone.province, region: draft.zone.region, lat: draft.zone.lat, lng: draft.zone.lng }
                    : undefined,
                  geo: draft.geo ?? undefined,
                },
              });
              setBusyScheda(false);
              if (res.ok && res.entity) {
                setSchedaNote({ created: true, reused: false });
                setPick({ id: res.entity.id, name: res.entity.name, categoryId: "immobile" });
                setMeta({ n: 0, adminName: null, zoneId: null });
                setStep(2);
              } else if (res.existingId) {
                const disp = dispAddress(via, civico) + (draft.unit.trim() ? `, ${draft.unit.trim()}` : "");
                setSchedaNote({ created: false, reused: true });
                setPick({ id: String(res.existingId), name: disp, categoryId: "immobile" });
                setMeta({ n: 0, adminName: null, zoneId: null });
                setStep(2);
              } else setErr((res as { error?: string }).error || "Non riesco a preparare la scheda: riprova tra poco.");
            }
          }}
        />
      ) : step === 2 ? (
        <StepEsperienza
          pick={pick} activeCat={activeCat} rating={rating} motivi={motivi}
          onRating={r => { setRating(r); setMotivi([]); }}
          onMotivi={m => setMotivi(m)}
          onForward={() => setStep(3)}
        />
      ) : step === 3 ? (
        <StepRacconta
          rating={rating} motivi={motivi} altro={altro} text={text}
          activeCat={activeCat}
          onAltro={setAltro} onText={setText}
          onForward={() => setStep(4)}
        />
      ) : (
        <StepFine
          boot={boot} pick={pick!} schedaNote={schedaNote} rating={rating} motivi={motivi}
          photos={photos} setPhotos={setPhotos} honesty={honesty} setHonesty={setHonesty}
          showIdentity={showIdentity} setShowIdentity={setShowIdentity}
          adminMini={adminMini} setAdminMini={setAdminMini} adminName={meta?.adminName || null}
          zonaMini={zonaMini} setZonaMini={setZonaMini} zoneName={zoneNameOf()} zonaOk={zoneEntityResolvable}
          busy={busy} err={err} gated={gated}
          onPublish={() => void pubblica()}
        />
      )}

      <div className="hp-field"><label htmlFor="rw-hp">Non compilare</label><input id="rw-hp" tabIndex={-1} autoComplete="off" value={hp} onChange={e => setHp(e.target.value)} /></div>
    </div>
  );
}

/* ---------- intestazione: freccia, «Passo X di 4», barra ---------- */
function RwHeader({ step, onBack }: { step: number; onBack?: () => void }) {
  return (
    <div className="rw-top">
      <div className="rw-top-row">
        {onBack ? (
          <button type="button" className="rw-back" aria-label="Torna al passo precedente" onClick={onBack}>←</button>
        ) : <span className="rw-back" aria-hidden="true" style={{ visibility: "hidden" }}>←</span>}
        <span className="rw-step-label">Passo {step} di 4</span>
      </div>
      <div className="rw-bar" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={4}>
        <span style={{ width: `${(step / 4) * 100}%` }} />
      </div>
    </div>
  );
}

/* ---------- Passo 1: Dove hai abitato? ---------- */
function StepDove({
  boot, pubZones, pick, meta, draft, draftZone, rapport, gated,
  nearbyRows, buildingRows, busyScheda, err,
  setPick, clearPick, setDraft, setDraftZone, onRapport, onNearby, onBuilding, onUseScheda, onForward, onDup,
}: {
  boot: ReturnType<typeof useApp>["boot"];
  pubZones: PubZone[] | null;
  pick: SelEntity | null; meta: PickMeta | null; draft: Draft | null; draftZone: ZonePick | null;
  rapport: string; gated: boolean;
  nearbyRows: NearbyRow[] | null; buildingRows: BuildingRow[] | null; busyScheda: boolean; err: string | null;
  setPick: (p: SelEntity, m: PickMeta) => void;
  clearPick: () => void;
  setDraft: (d: Draft) => void;
  setDraftZone: (z: ZonePick) => void;
  onRapport: (k: string) => void;
  onNearby: (r: NearbyRow[] | null) => void;
  onBuilding: (r: BuildingRow[] | null) => void;
  onUseScheda: (ent: SelEntity, note: { created: boolean; reused: boolean }) => void;
  onForward: () => Promise<void>;
  onDup: () => void;
}) {
  const { toast } = useApp();
  const [q, setQ] = useState("");
  const [internal, setInternal] = useState<SearchRow[] | null>(null);
  const [geo, setGeo] = useState<GeoRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [throttled, setThrottled] = useState(false);
  const [showProposal, setShowProposal] = useState(false);
  const seq = useRef(0);

  const isPlace = !pick || pick.categoryId === "immobile" || pick.categoryId === "zona" || draft || draftZone;
  const activeCat = boot!.categories.find(c => c.id === (pick?.categoryId || (draft ? "immobile" : draftZone ? "zona" : "")));
  const kinds = activeCat?.experienceKinds || [];
  const via = draft?.address.trim() || "";
  const civicoOk = !!draft?.civico.trim();

  // ricerca unica: schede interne + città già sul catalogo + cartografia
  const runSearch = useCallback(async (query: string) => {
    const my = ++seq.current;
    setBusy(true);
    const [rInt, rGeo] = await Promise.all([
      api<{ rows: SearchRow[] }>(`/api/public/search?q=${encodeURIComponent(query)}`),
      query.length >= 3
        ? api<{ results: GeoRow[]; throttled?: boolean }>(`/api/public/geocode?q=${encodeURIComponent(query)}`)
        : Promise.resolve(null),
    ]);
    if (my !== seq.current) return;
    setInternal(rInt.ok ? rInt.rows : []);
    if (rGeo) {
      setThrottled(!!(rGeo as { throttled?: boolean }).throttled);
      setGeo(rGeo.ok ? rGeo.results : []);
    } else { setGeo(null); setThrottled(false); }
    setBusy(false);
  }, []);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) { setInternal(null); setGeo(null); setThrottled(false); return; }
    const t = setTimeout(() => { void runSearch(query); }, 420);
    return () => clearTimeout(t);
  }, [q, runSearch]);

  // GPS: chi è sul posto riempie l'indirizzo senza digitare
  const useGps = () => {
    if (!navigator.geolocation) { toast("Questo browser non espone la posizione: scrivi l'indirizzo.", "err"); return; }
    void (async () => {
      const pos = await new Promise<GeolocationPosition | null>(res => navigator.geolocation.getCurrentPosition(p => res(p), () => res(null), { timeout: 9000 }));
      if (!pos) { toast("Posizione non disponibile: consenti l'accesso oppure cerca a mano.", "err"); return; }
      const lat = Math.round(pos.coords.latitude * 1e6) / 1e6, lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
      const res = await api<{ found: boolean; address: { road: string | null; houseNumber: string | null; zoneName: string | null; province: string | null; region: string | null } | null }>(`/api/public/geocode/reverse?lat=${lat}&lng=${lng}`);
      if (res.ok && res.found && res.address) {
        const a = res.address;
        if (a.road) {
          setDraft({
            address: a.road, civico: a.houseNumber || "", unit: "",
            zone: a.zoneName ? { name: a.zoneName, province: a.province, region: a.region, lat, lng } : null,
            geo: { lat, lng },
          });
        } else if (a.zoneName) {
          setDraftZone({ name: a.zoneName, province: a.province, region: a.region, lat, lng });
        } else toast("Posizione rilevata ma indirizzo non mappato: scrivilo qui.", "err");
      } else toast("Posizione rilevata, indirizzo non mappato: scrivilo qui.", "err");
    })();
  };

  // scheda interna scelta: controllo «già recensita» + amministratore collegato
  const pickInternal = async (r: SearchRow) => {
    const cat = boot!.categories.find(c => c.id === r.entity.categoryId);
    if (cat?.isPerson) { toast("Le persone fisiche si recensiscono solo con invito o verifica documentale.", "err"); return; }
    const res = await api<{ myReviewCount?: number; links?: { administrator: { id: string; name: string } | null } }>(`/api/public/entity/${r.entity.id}`);
    const er = res as { myReviewCount?: number; links?: { administrator: { id: string; name: string } | null } };
    setPick({ id: r.entity.id, name: r.entity.name, categoryId: r.entity.categoryId }, {
      n: r.n,
      adminName: er.links?.administrator?.name || null,
      zoneId: r.entity.zoneId,
    });
    if ((er.myReviewCount ?? 0) > 0) onDup();
  };

  const zoneRows = q.trim().length >= 2
    ? (pubZones || []).filter(z => z.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 3)
    : [];
  const geoRows = (geo || []).slice(0, 5);
  const hasResults = !!(internal?.length || zoneRows.length || geoRows.length);
  // per l'immobile nuovo bastano via + civico: la zona può arrivare anche
  // dal pin (la risolve il server), ma almeno una traccia deve esserci
  const canGo = !!rapport && !gated && (pick || draftZone || (draft && via.length >= 3 && civicoOk && (draft.zone || draft.geo)));

  const title = isPlace ? "Dove hai abitato?" : "Che esperienza vuoi raccontare?";
  const sub = isPlace ? "Scrivi l'indirizzo: al resto pensiamo noi." : `Hai scelto ${pick?.name}. Conferma il rapporto e continua.`;

  return (
    <>
      <h1 className="rw-title">{title}</h1>
      <p className="rw-sub">{sub}</p>

      {/* il campo unico: schede, città, indirizzi */}
      {gated ? (
        <Alert kind="warn">
          <span className="pill pill-amber">Email da confermare</span>{" "}
          Conferma l&apos;indirizzo dal <a href="#/profilo">collegamento ricevuto via email</a> per pubblicare: intanto puoi preparare tutto.
        </Alert>
      ) : null}
      {!pick && !draft && !draftZone ? (
        <>
          <div className="rw-search">
            <input
              type="search" value={q} autoFocus
              placeholder="Via Esempio 12, Bologna"
              aria-label="Cerca indirizzo o scheda"
              onChange={e => setQ(e.target.value)}
            />
            {q ? <button type="button" className="rw-x" aria-label="Cancella ricerca" onClick={() => setQ("")}>×</button> : null}
          </div>
          <button type="button" className="link small" style={{ margin: "6px 0 0" }} onClick={useGps}>Usa la mia posizione</button>

          {busy ? <p className="small muted mt2 mb0">Cerco…</p> : null}

          {hasResults ? (
            <div className="rw-results">
              {(internal || []).slice(0, 4).map(r => {
                const cat = boot!.categories.find(c => c.id === r.entity.categoryId);
                return (
                  <button type="button" key={r.entity.id} className="pick-card" onClick={() => void pickInternal(r)}>
                    <span className="pick-ico" style={{ background: cat?.hexColor || "#33658A" }}>{iconSvg(cat?.icon || "immobile", 17)}</span>
                    <span className="pick-body">
                      <span className="pick-title">{r.entity.name}</span>
                      <span className="pick-sub">
                        {r.entity.address ? dispAddress(r.entity.address, r.entity.streetNumber) || r.entity.subtitle || "" : (r.entity.subtitle || "")}
                        {r.n > 0 ? ` · ${r.n} ${r.n === 1 ? "recensione" : "recensioni"}` : ""}
                      </span>
                    </span>
                    <span className="pick-tags">
                      {r.n > 0 ? <Stars score={r.mean} size={12} /> : <span className="pill pill-green">Prima recensione</span>}
                    </span>
                  </button>
                );
              })}
              {zoneRows.map(z => (
                <button type="button" key={z.id} className="pick-card" onClick={() => setDraftZone({ name: z.name, province: null, region: null, lat: z.lat, lng: z.lng, localId: z.id })}>
                  <span className="pick-ico" style={{ background: "var(--cat-zona)" }}>{iconSvg("zona", 17)}</span>
                  <span className="pick-body">
                    <span className="pick-title">{z.name}</span>
                    <span className="pick-sub">Zona · {z.entityId ? "scheda attiva" : "attivala con la tua recensione"}</span>
                  </span>
                  <span className="pick-tags"><span className="pill pill-gray">Zona</span></span>
                </button>
              ))}
              {geoRows.length ? <p className="pick-sect">Dalla mappa</p> : null}
              {geoRows.map((g, i) => {
                const street = [g.road, g.houseNumber].filter(Boolean).join(" ");
                return (
                  <button type="button" key={i} className="pick-card"
                    onClick={() => {
                      if (street) {
                        setDraft({
                          address: g.road || "", civico: g.houseNumber || "", unit: "",
                          zone: g.zoneName ? { name: g.zoneName, province: g.province, region: g.region, lat: g.lat, lng: g.lng } : null,
                          geo: { lat: g.lat, lng: g.lng },
                        });
                      } else if (g.zoneName) {
                        setDraftZone({ name: g.zoneName, province: g.province, region: g.region, lat: g.lat, lng: g.lng });
                      }
                    }}>
                    <span className="pick-ico" style={{ background: street ? "var(--cat-immobile)" : "var(--cat-zona)" }}>{iconSvg(street ? "immobile" : "zona", 17)}</span>
                    <span className="pick-body">
                      <span className="pick-title">{street || g.zoneName || g.name}</span>
                      <span className="pick-sub">{street ? [g.zoneName, g.province].filter(Boolean).join(" · ") : `${g.kind}${g.province ? ` · ${g.province}` : ""}`}</span>
                    </span>
                    <span className="pick-tags"><span className="pill pill-gray">{street ? "Indirizzo" : "Località"}</span></span>
                  </button>
                );
              })}
            </div>
          ) : q.trim().length >= 2 && !busy ? (
            <div className="rw-none">
              <p className="small muted mb1">Nessun risultato per «{q.trim()}»{throttled ? " — troppe ricerche di fila, attendi qualche secondo" : ""}.</p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowProposal(true)}>Non la trovi? Proponila</button>
            </div>
          ) : null}

          {showProposal ? <SubjectProposal /> : null}
        </>
      ) : (
        <>
          {/* il box grigio di conferma (grafica del file di riferimento) */}
          <div className="rw-info">
            <span className="rw-info-ico">{iconSvg(pick ? (pick.categoryId === "zona" ? "zona" : (boot!.categories.find(c => c.id === pick.categoryId)?.icon || "immobile")) : draft ? "immobile" : "zona", 20)}</span>
            <span className="rw-info-body">
              {pick ? (
                <>
                  <span className="t">{pick.name}</span>
                  <span className="s">
                    {meta && meta.n > 0
                      ? `Altri hanno scritto ${meta.n} ${meta.n === 1 ? "recensione" : "recensioni"}`
                      : schedaLabel(pick.categoryId)}
                  </span>
                </>
              ) : draft ? (
                <>
                  <span className="t">{dispAddress(draft.address.trim(), draft.civico.trim())}{draft.zone ? ` · ${draft.zone.name}` : ""}</span>
                  <span className="s">{draft.civico.trim() ? "Nuova scheda per questo indirizzo" : "Manca il numero civico"}</span>
                  {!draft.civico.trim() ? (
                    <input className="rw-civico" type="text" inputMode="numeric" autoComplete="off" placeholder="N. civico — es. 12"
                      value={draft.civico} onChange={e => setDraftWith(setDraft, draft, d => ({ ...d, civico: e.target.value.slice(0, 10) }))} />
                  ) : null}
                  <input className="rw-civico" type="text" autoComplete="off" placeholder="Interno o scala (facoltativo)"
                    value={draft.unit} onChange={e => setDraftWith(setDraft, draft, d => ({ ...d, unit: e.target.value.slice(0, 40) }))} />
                </>
              ) : draftZone ? (
                <>
                  <span className="t">{draftZone.name}</span>
                  <span className="s">Nuova scheda zona: si attiva ora</span>
                </>
              ) : null}
            </span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={clearPick}>Cambia</button>
          </div>

          {/* proposta di riuso: scheda vicina (pin entro 50 m) */}
          {nearbyRows && nearbyRows.length ? (
            <div className="rw-dedup">
              <p className="small mb1">C&apos;è già una scheda qui vicino:</p>
              {nearbyRows.map(nb => (
                <button type="button" key={nb.id} className="pick-card" onClick={() => onUseScheda({ id: nb.id, name: nb.name, categoryId: "immobile" }, { created: false, reused: true })}>
                  <span className="pick-ico" style={{ background: "var(--cat-immobile)" }}>{iconSvg("immobile", 17)}</span>
                  <span className="pick-body"><span className="pick-title">{nb.address || nb.name}</span><span className="pick-sub">a {nb.distM} m</span></span>
                  <span className="pick-tags"><span className="pill pill-green">Usa questa</span></span>
                </button>
              ))}
              <button type="button" className="link small" onClick={() => { onNearby([]); onBuilding(null); }}>No, è un&apos;altra scheda — prosegui</button>
            </div>
          ) : null}

          {/* stesso via+civico: le schede del condominio */}
          {buildingRows && buildingRows.length ? (
            <div className="rw-dedup">
              <p className="small mb1">A {dispAddress(via, draft?.civico.trim() || "")} c&apos;è già una scheda:</p>
              {buildingRows.map(b => {
                const mine = !!draft?.unit.trim() && normUnit(draft.unit) === b.unitNorm;
                return (
                  <button type="button" key={b.id} className="pick-card" onClick={() => onUseScheda({ id: b.id, name: b.name, categoryId: "immobile" }, { created: false, reused: true })}>
                    <span className="pick-ico" style={{ background: "var(--cat-immobile)" }}>{iconSvg("immobile", 17)}</span>
                    <span className="pick-body"><span className="pick-title">{b.name}</span><span className="pick-sub">{b.unit || "Edificio intero"}</span></span>
                    <span className="pick-tags">{mine ? <span className="pill pill-green">Stesso interno</span> : <span className="pill pill-gray">Unità diversa</span>}</span>
                  </button>
                );
              })}
              <button type="button" className="link small" onClick={() => { onBuilding([]); }}>
                {draft?.unit.trim() ? `Il mio interno (${draft.unit.trim()}) è un altro — crea la scheda` : "Recensisco l&apos;edificio — crea la scheda"}
              </button>
            </div>
          ) : null}

          {/* il rapporto con il luogo (grafica del file di riferimento) */}
          {kinds.length ? (
            <>
              <p className="rw-q">Che rapporto hai con questo posto?</p>
              <div className="rw-radios">
                {kinds.map(k => (
                  <button type="button" key={k} className={`rw-radio${rapport === k ? " on" : ""}`} onClick={() => onRapport(k)}>{k}</button>
                ))}
              </div>
            </>
          ) : null}
        </>
      )}

      {err ? <p className="error-msg" style={{ display: "block" }}>{err}</p> : null}

      <div className="rw-actions">
        <button className="btn btn-primary btn-block btn-lg" disabled={!canGo || busyScheda} onClick={() => void onForward()}>
          {busyScheda ? "Preparo la scheda…" : "Continua"}
        </button>
        <p className="rw-note">Ti servono circa 2 minuti</p>
      </div>
    </>
  );
}

// helper: aggiorna il draft mantenendo il riferimento alla funzione setter
function setDraftWith(setDraft: (d: Draft) => void, cur: Draft, fn: (d: Draft) => Draft) {
  setDraft(fn(cur));
}

function schedaLabel(categoryId: string) {
  switch (categoryId) {
    case "immobile": return "Immobile · scrivi la prima recensione";
    case "zona": return "Zona · scrivi la prima recensione";
    case "amministratore": return "Amministratore di condominio";
    case "agenzia": return "Agenzia immobiliare";
    case "ditta": return "Ditta o professionista della casa";
    case "consulente": return "Consulente tecnico";
    default: return "Scheda ZoomZoom";
  }
}

/* ---------- Passo 2: Com'è stata la tua esperienza? ---------- */
function StepEsperienza({ pick, activeCat, rating, motivi, onRating, onMotivi, onForward }: {
  pick: SelEntity | null;
  activeCat: CategoryInfo | null;
  rating: number; motivi: string[];
  onRating: (r: number) => void; onMotivi: (m: string[]) => void; onForward: () => void;
}) {
  const badRating = rating > 0 && rating <= 3;
  const set = activeCat ? (MOTIVI[activeCat.id] || GENERICI) : GENERICI;
  const lista = rating > 0 ? (badRating ? set.bad : set.good) : [];
  const needOne = rating >= 4;
  const canGo = rating > 0 && (!needOne || motivi.length >= 1);

  const toggle = (m: string) => {
    if (motivi.includes(m)) onMotivi(motivi.filter(x => x !== m));
    else if (motivi.length < 3) onMotivi([...motivi, m]);
  };

  return (
    <>
      <h1 className="rw-title">Com&apos;è stata la tua esperienza?</h1>
      {pick ? (
        <p className="rw-sub" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <ChipCat cat={activeCat!} href={false} /> <b>{pick.name}</b>
        </p>
      ) : null}

      <div className="rw-rate" role="radiogroup" aria-label="Valutazione da 1 a 5">
        {[1, 2, 3, 4, 5].map(v => (
          <button type="button" key={v} className={rating === v ? "on" : ""} aria-checked={rating === v} role="radio" onClick={() => onRating(v)}>{v}</button>
        ))}
      </div>
      <div className="rw-rate-lbl"><span>Pessima</span><span>Ottima</span></div>

      {rating > 0 ? (
        <>
          <p className="rw-q">{badRating ? "Cosa non ha funzionato?" : "Cosa ha funzionato meglio?"}</p>
          <p className="rw-hint">Scegli fino a 3 motivi{needOne ? " — almeno uno" : ""}. Dopo ti faremo solo le domande utili in base a quello che scegli.</p>
          <div className="rw-chips">
            {lista.map(m => (
              <button type="button" key={m} className={`rw-chip${motivi.includes(m) ? " on" : ""}`} aria-pressed={motivi.includes(m)} onClick={() => toggle(m)}>{m}</button>
            ))}
          </div>
        </>
      ) : null}

      <div className="rw-actions">
        <button className="btn btn-primary btn-block btn-lg" disabled={!canGo} onClick={onForward}>Continua</button>
        {rating >= 4 && !motivi.length ? <p className="rw-note">Scegli almeno un motivo per continuare</p> : null}
      </div>
    </>
  );
}

/* ---------- Passo 3: Racconta ---------- */
function StepRacconta({ rating, motivi, altro, text, activeCat, onAltro, onText, onForward }: {
  rating: number; motivi: string[]; altro: string[]; text: string;
  activeCat: CategoryInfo | null;
  onAltro: (a: string[]) => void; onText: (t: string) => void; onForward: () => void;
}) {
  const badRating = rating <= 3;
  const set = activeCat ? (MOTIVI[activeCat.id] || GENERICI) : GENERICI;
  const needPro = badRating; // il server chiede almeno un aspetto positivo
  const maxAltro = badRating ? 3 : 2;
  const textOk = text.trim().length >= 100;
  const canGo = textOk && (!needPro || altro.length >= 1);

  const toggle = (m: string) => {
    if (altro.includes(m)) onAltro(altro.filter(x => x !== m));
    else if (altro.length < maxAltro) onAltro([...altro, m]);
  };

  return (
    <>
      <h1 className="rw-title">Racconta la tua esperienza</h1>
      <p className="rw-sub">
        {motivi.length ? <>Parti da ciò che hai scelto: <b>{motivi.join(", ")}</b>.</> : <>Cosa è successo, con quali tempi, quali esiti.</>}
        {" "}Niente dati personali di terzi.
      </p>

      <textarea className="rw-text" rows={6} value={text} placeholder={motivi.length ? `Es. ${motivi[0].toLowerCase()}: cosa è successo, con quali tempi…` : "Es. i vicini, la manutenzione, i costi…"}
        aria-label="Descrizione dell'esperienza" onChange={e => onText(e.target.value)} />
      <p className="rw-countrow">
        <span className={`zz-count ${textOk ? "ok" : "todo"}`}>{text.trim().length}/100 caratteri</span>
      </p>

      <p className="rw-q">{needPro ? "Cosa ha funzionato comunque?" : "Da migliorare?"}</p>
      <p className="rw-hint">{needPro ? "Almeno uno: serve all'indagine." : "Facoltativo."}</p>
      <div className="rw-chips">
        {(needPro ? set.good : set.bad).map(m => (
          <button type="button" key={m} className={`rw-chip${altro.includes(m) ? " on" : ""}`} aria-pressed={altro.includes(m)} onClick={() => toggle(m)}>{m}</button>
        ))}
      </div>

      <div className="rw-actions">
        <button className="btn btn-primary btn-block btn-lg" disabled={!canGo} onClick={onForward}>Continua</button>
        {needPro && !altro.length ? <p className="rw-note">Scegli almeno un aspetto che ha funzionato</p> : null}
      </div>
    </>
  );
}

/* ---------- Passo 4: Quasi fatto ---------- */
function StepFine({
  boot, pick, schedaNote, rating, motivi,
  photos, setPhotos, honesty, setHonesty, showIdentity, setShowIdentity,
  adminMini, setAdminMini, adminName, zonaMini, setZonaMini, zoneName, zonaOk,
  busy, err, gated, onPublish,
}: {
  boot: NonNullable<ReturnType<typeof useApp>["boot"]>;
  pick: SelEntity;
  schedaNote: { created: boolean; reused: boolean } | null;
  rating: number; motivi: string[];
  photos: string[]; setPhotos: (p: string[]) => void;
  honesty: boolean; setHonesty: (v: boolean) => void;
  showIdentity: boolean; setShowIdentity: (v: boolean) => void;
  adminMini: { open: boolean; name: string; score: number; pros: string[]; text: string };
  setAdminMini: (fn: (m: { open: boolean; name: string; score: number; pros: string[]; text: string }) => { open: boolean; name: string; score: number; pros: string[]; text: string }) => void;
  adminName: string | null;
  zonaMini: { open: boolean; servizi: number; trasporti: number; verde: number; pros: string[]; text: string };
  setZonaMini: (fn: (m: { open: boolean; servizi: number; trasporti: number; verde: number; pros: string[]; text: string }) => { open: boolean; servizi: number; trasporti: number; verde: number; pros: string[]; text: string }) => void;
  zoneName: string; zonaOk: boolean;
  busy: boolean; err: string | null; gated: boolean;
  onPublish: () => void;
}) {
  const cat = boot.categories.find(c => c.id === pick.categoryId) || null;
  const isImmobile = pick.categoryId === "immobile";
  const giorni = boot.settings.premiumDaysPerReview;
  const adminCat = boot.categories.find(c => c.id === "amministratore");
  const zonaCat = boot.categories.find(c => c.id === "zona");
  const am = adminMini;
  const zm = zonaMini;

  const adminValid = !am.open || (am.score > 0 && am.pros.length > 0 && am.text.trim().length >= 100 && (adminName || am.name.trim().length >= 3));
  const zonaValid = !zm.open || (zm.servizi > 0 && zm.trasporti > 0 && zm.verde > 0 && zm.pros.length > 0 && zm.text.trim().length >= 100);
  const canPublish = honesty && !gated && !busy && adminValid && zonaValid;

  const adminChips = (adminCat ? (MOTIVI.amministratore || GENERICI).good : GENERICI.good);
  const zonaChips = (MOTIVI.zona || GENERICI).good;

  const toggleChip = (chip: string, max: number, cur: string[]) => {
    if (cur.includes(chip)) return cur.filter(x => x !== chip);
    if (cur.length < max) return [...cur, chip];
    return cur;
  };

  return (
    <>
      <h1 className="rw-title">Quasi fatto</h1>

      {/* riepilogo (grafica del file di riferimento) */}
      <div className="rw-sum">
        <span className="rw-info-ico">{iconSvg(cat?.icon || "immobile", 20)}</span>
        <span className="rw-sum-txt">
          <span className="t">{pick.name}</span>
          <span className="s">Valutazione {rating}/5{motivi.length ? ` · ${motivi.length} motivi aggiunti` : ""}</span>
        </span>
        {schedaNote?.created ? <span className="pill pill-green">Nuova scheda</span> : schedaNote?.reused ? <span className="pill pill-blue">Scheda esistente</span> : null}
      </div>

      {/* suggerimenti facoltativi (solo per gli immobili) */}
      {isImmobile && boot.site.premiumEnabled ? (
        <>
          {adminCat ? (
            <div className={`rw-suggest${am.open ? " open" : ""}`}>
              {!am.open ? (
                <div className="rw-suggest-head">
                  <span className="rw-info-ico" style={{ background: "var(--cat-amministratore)" }}>{iconSvg("amministratore", 18)}</span>
                  <span className="rw-suggest-txt">
                    <span className="t">Valuta anche chi gestisce il condominio</span>
                    <span className="s">{adminName || "Amministratore"} · 4 domande · circa 1 minuto</span>
                  </span>
                  <span className="rw-suggest-side">
                    <span className="rw-badge">+{giorni} giorni Premium</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdminMini(m => ({ ...m, open: true }))}>Aggiungi</button>
                  </span>
                </div>
              ) : (
                <div className="rw-suggest-body">
                  <div className="rw-suggest-head">
                    <span className="t" style={{ fontWeight: 700 }}>L&apos;amministratore del condominio</span>
                    <button type="button" className="link small" onClick={() => setAdminMini(m => ({ ...m, open: false }))}>Rimuovi</button>
                  </div>
                  {!adminName ? (
                    <div className="field">
                      <label htmlFor="am-name">Chi amministra il condominio?</label>
                      <input id="am-name" maxLength={80} value={am.name} placeholder="Es. Studio Amministrazioni Rossi"
                        onChange={e => setAdminMini(m => ({ ...m, name: e.target.value }))} />
                    </div>
                  ) : null}
                  <RateRow label="Com'è?" value={am.score} onChange={v => setAdminMini(m => ({ ...m, score: v }))} />
                  <p className="rw-hint" style={{ marginTop: 10 }}>Cosa funziona? <span className="muted">Almeno uno.</span></p>
                  <div className="rw-chips">
                    {adminChips.map(c => (
                      <button type="button" key={c} className={`rw-chip${am.pros.includes(c) ? " on" : ""}`} aria-pressed={am.pros.includes(c)}
                        onClick={() => setAdminMini(m => ({ ...m, pros: toggleChip(c, 3, m.pros) }))}>{c}</button>
                    ))}
                  </div>
                  <div className="field" style={{ marginTop: 12 }}>
                    <label htmlFor="am-text">Due righe <span className="muted">(min 100)</span></label>
                    <textarea id="am-text" rows={3} value={am.text} placeholder="Es. conti, assemblee, interventi sulle parti comuni…"
                      onChange={e => setAdminMini(m => ({ ...m, text: e.target.value }))} />
                    <span className={`zz-count ${am.text.trim().length >= 100 ? "ok" : "todo"}`} style={{ marginTop: 6 }}>{am.text.trim().length}/100 caratteri</span>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {zonaOk && zonaCat ? (
            <div className={`rw-suggest${zm.open ? " open" : ""}`}>
              {!zm.open ? (
                <div className="rw-suggest-head">
                  <span className="rw-info-ico" style={{ background: "var(--cat-zona)" }}>{iconSvg("zona", 18)}</span>
                  <span className="rw-suggest-txt">
                    <span className="t">Com&apos;è la zona?</span>
                    <span className="s">{zoneName} · 3 domande su servizi, trasporti e verde</span>
                  </span>
                  <span className="rw-suggest-side">
                    <span className="rw-badge">+{giorni} giorni Premium</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setZonaMini(m => ({ ...m, open: true }))}>Rispondi</button>
                  </span>
                </div>
              ) : (
                <div className="rw-suggest-body">
                  <div className="rw-suggest-head">
                    <span className="t" style={{ fontWeight: 700 }}>{zoneName}</span>
                    <button type="button" className="link small" onClick={() => setZonaMini(m => ({ ...m, open: false }))}>Rimuovi</button>
                  </div>
                  <RateRow label="Servizi" value={zm.servizi} onChange={v => setZonaMini(m => ({ ...m, servizi: v }))} />
                  <RateRow label="Trasporti" value={zm.trasporti} onChange={v => setZonaMini(m => ({ ...m, trasporti: v }))} />
                  <RateRow label="Verde e aria" value={zm.verde} onChange={v => setZonaMini(m => ({ ...m, verde: v }))} />
                  <p className="rw-hint" style={{ marginTop: 10 }}>Cosa salveresti della zona? <span className="muted">Almeno uno.</span></p>
                  <div className="rw-chips">
                    {zonaChips.map(c => (
                      <button type="button" key={c} className={`rw-chip${zm.pros.includes(c) ? " on" : ""}`} aria-pressed={zm.pros.includes(c)}
                        onClick={() => setZonaMini(m => ({ ...m, pros: toggleChip(c, 3, m.pros) }))}>{c}</button>
                    ))}
                  </div>
                  <div className="field" style={{ marginTop: 12 }}>
                    <label htmlFor="zn-text">Due righe sulla zona <span className="muted">(min 100)</span></label>
                    <textarea id="zn-text" rows={3} value={zm.text} placeholder="Es. servizi vicini, bus, verde, aria…"
                      onChange={e => setZonaMini(m => ({ ...m, text: e.target.value }))} />
                    <span className={`zz-count ${zm.text.trim().length >= 100 ? "ok" : "todo"}`} style={{ marginTop: 6 }}>{zm.text.trim().length}/100 caratteri</span>
                  </div>
                </div>
              )}
            </div>
          ) : null}
          <p className="rw-note" style={{ margin: "10px 0 0" }}>Le recensioni extra sono facoltative.</p>
        </>
      ) : null}

      {/* foto facoltative */}
      {boot.site.photosEnabled ? (
        <div className="rw-photos">
          <PhotoInput photos={photos} onChange={setPhotos} />
        </div>
      ) : null}

      {/* dichiarazione e pubblicazione */}
      <label className="checkline" style={{ marginTop: 16 }}>
        <input type="checkbox" checked={honesty} onChange={e => setHonesty(e.target.checked)} />
        <span><b>Dichiaro</b> che l&apos;esperienza è personale e rispetto le <a href="#/regole-recensioni">regole</a>: niente dati di terzi, niente finalità promozionali.</span>
      </label>
      <label className="checkline" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={showIdentity} onChange={e => setShowIdentity(e.target.checked)} />
        <span>Firma anche con pseudonimo <span className="muted">(facoltativo: di default resta anonima)</span></span>
      </label>

      {err ? <p className="error-msg" style={{ display: "block" }}>{err}</p> : null}

      <div className="rw-actions">
        <button className="btn btn-primary btn-block btn-lg" disabled={!canPublish} onClick={onPublish}>
          {busy ? "Pubblico…" : "Pubblica la recensione"}
        </button>
        <p className="rw-note">
          {gated ? <>Conferma l&apos;email dal <a href="#/profilo">profilo</a> per pubblicare.</>
            : !honesty ? "Spunta la dichiarazione per pubblicare."
            : boot.site.premiumEnabled ? <>Ogni recensione pubblicata attiva <b>+{giorni} giorni Premium</b>.</>
            : "Grazie per il contributo."}
        </p>
      </div>
    </>
  );
}

/* ---------- riga di voto 1–5 compatta (per le carte extra) ---------- */
function RateRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="rw-raterow">
      <span className="rw-raterow-l">{label}</span>
      <span className="rw-rate s">
        {[1, 2, 3, 4, 5].map(v => (
          <button type="button" key={v} className={value === v ? "on" : ""} aria-label={`${label}: ${v}`} onClick={() => onChange(v)}>{v}</button>
        ))}
      </span>
    </div>
  );
}

/* ---------- «Non la trovi? Proponila» (revisione staff) ---------- */
function SubjectProposal() {
  const { boot, toast } = useApp();
  const [catId, setCatId] = useState("agenzia");
  const [name, setName] = useState("");
  const [why, setWhy] = useState("");
  const [hp, setHp] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const subjectCats = (boot?.categories || []).filter(c => c.id !== "immobile" && c.id !== "zona");
  const canSend = name.trim().length >= 3 && why.trim().length >= 20 && !busy;

  if (sent) {
    return (
      <div className="card mt2">
        <p className="small mb1"><span className="pill pill-amber">In revisione</span></p>
        <p className="small mb0">Proposta inviata: <b>{name}</b>. Riceverai l&apos;esito via email.</p>
      </div>
    );
  }

  return (
    <div className="card mt2">
      <form onSubmit={async e => {
        e.preventDefault();
        if (!canSend) return;
        setBusy(true); setErr(null);
        const res = await api("/api/proposals", { body: { categoryId: catId, name: name.trim(), justification: why.trim(), hp } });
        setBusy(false);
        if (res.ok) { setSent(true); toast("Proposta inviata: in revisione allo staff."); }
        else setErr(res.error);
      }}>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field mb0" style={{ flex: 1, minWidth: 150 }}>
            <label htmlFor="sp-cat">Categoria</label>
            <select id="sp-cat" value={catId} onChange={e => setCatId(e.target.value)}>
              {subjectCats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="field mb0" style={{ flex: 2, minWidth: 170 }}>
            <label htmlFor="sp-name">Nome del soggetto</label>
            <input id="sp-name" value={name} onChange={e => setName(e.target.value)} required minLength={3} placeholder="Es. Studio Tecnico Rossi" />
          </div>
        </div>
        <div className="field">
          <label htmlFor="sp-why">Perché è utile una scheda? <span className="muted">(min 20)</span></label>
          <textarea id="sp-why" rows={2} value={why} onChange={e => setWhy(e.target.value)} required
            placeholder="Es. ho ricevuto un servizio e voglio condividere l'esperienza" />
        </div>
        <div className="hp-field"><label htmlFor="sp-hp">Non compilare</label><input id="sp-hp" tabIndex={-1} autoComplete="off" value={hp} onChange={e => setHp(e.target.value)} /></div>
        {err ? <p className="error-msg" style={{ display: "block" }}>{err}</p> : null}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-primary btn-sm" type="submit" disabled={!canSend}>{busy ? "Invio…" : "Invia proposta"}</button>
        </div>
      </form>
    </div>
  );
}
