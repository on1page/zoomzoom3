"use client";
// ZoomZoom — area personale: panoramica, inviti, impostazioni con 2FA
// (attivazione con segreto mostrato una sola volta, codici di backup).
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/client/store";
import { api, fmt1, fmtMonthYear } from "@/lib/client/api";
import { Alert, Modal, VerifBadge } from "../ui-kit";
import { navigate } from "@/lib/client/router";
import { AvatarInput } from "../avatar-input";
import { OwnReviewActions } from "../own-review-actions";
import { ResidentContactProfileCard } from "./resident-contact";

// opzioni del combo categoria d'appartenenza (stessi slug validati dal server)
const SUBJECT_OPTIONS = [
  { id: "proprietario", label: "Proprietario di immobili", person: true },
  { id: "affittuario", label: "Affittuario", person: true },
  { id: "amministratore", label: "Amministratore di condominio", person: false },
  { id: "agenzia", label: "Agenzia immobiliare", person: false },
  { id: "ditta", label: "Ditta / professionista della casa", person: false },
  { id: "consulente", label: "Consulente tecnico", person: false },
];
const AUTHOR_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(SUBJECT_OPTIONS.map(c => [c.id, c.label]));

function ProfileTabs({ active }: { active: string }) {
  const tabs = [
    ["#/profilo", "Panoramica"],
    ["#/profilo-inviti", "Inviti"],
    ["#/profilo-impostazioni", "Impostazioni e privacy"],
  ];
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([href, label]) => (
        <a key={href} role="tab" aria-selected={href === active} href={href}>{label}</a>
      ))}
    </div>
  );
}

type Overview = {
  premium: {
    enabled: boolean; active: boolean; until: string | null; daysPerReview: number;
    grants: Array<{ id: string; days: number; origin: string; grantedAt: string; expiresAt: string; revokedAt: string | null; revokedReason: string | null; reviewEntityName: string | null }>;
    orders: Array<{ id: string; planSlug: string; planName: string; days: number; priceCents: number; code: string; status: string; paymentRef: string | null; createdAt: string; paidAt: string | null }>;
    plansEnabled: boolean;
    payment: { iban: string; instructions: string };
  };
  experiences: Array<{
    id: string; entity: { id: string; name: string; categoryId: string }; kind: string; period: string | null;
    origin: string; status: string; note: string | null; createdAt: string;
    review: { id: string; score: number; status: string } | null;
  }>;
  reviews: Array<{
    id: string; entity: { id: string; name: string }; score: number; status: string; createdAt: string; updatedAt: string | null; updateReason: string | null;
    utility: { points: number; validVotes: number; anomalousVotes: number; confirmed: boolean } | null;
  }>;
  reports: Array<{ id: string; reason: string; status: string; createdAt: string; targetId: string }>;
  utility: {
    enabled: boolean; points: number; windowDays: number;
    badges: Array<{ code: string; label: string; description: string; points: number; categories: number; awardedAt: string; expiresAt: string; active: boolean }>;
    appeals: Array<{ id: string; entityName: string | null; reason: string; status: string; answer: string | null; createdAt: string; resolvedAt: string | null }>;
  };
};

function RequireLogin() {
  const { user, boot } = useApp();
  if (boot && !user) {
    return (
      <div className="container section" style={{ maxWidth: 560 }}>
        <Alert kind="info">Questa area richiede l&apos;accesso. <a href="#/accedi">Accedi</a> o <a href="#/registrati">registrati</a>: la consultazione pubblica resta libera.</Alert>
      </div>
    );
  }
  return null;
}

/* ---------- Riconoscimento di utilità della community ---------- */
// Punti, badge e ricorsi: premia quanto le proprie indagini AIUTANO gli altri
// a decidere (voti «utile» nella finestra mobile), mai le stelle né il volume.
function UtilityRecognitionCard({ data, reload }: { data: Overview; reload: () => void }) {
  const { toast } = useApp();
  const u = data.utility;
  const own = data.reviews.filter(r => r.status === "published");
  const [appealFor, setAppealFor] = useState("");
  const [appealReason, setAppealReason] = useState("");
  const [busy, setBusy] = useState(false);
  const sendAppeal = async () => {
    if (busy) return;
    setBusy(true);
    const res = await api<{ message?: string }>("/api/utility/appeal", {
      body: { reviewId: appealFor || undefined, reason: appealReason },
    });
    setBusy(false);
    if (res.ok) {
      toast(res.message || "Ricorso presentato.");
      setAppealReason("");
      setAppealFor("");
      reload();
    } else toast(res.error, "err");
  };
  return (
    <div className="card mb2">
      <div className="premium-card-head">
        <h2 style={{ fontSize: "1.05rem", margin: 0 }}>Riconoscimenti della community</h2>
        {u.badges.some(b => b.active) ? (
          <span className="pill pill-green">{u.badges.filter(b => b.active).length} attiv{u.badges.filter(b => b.active).length === 1 ? "o" : "i"}</span>
        ) : <span className="pill pill-gray">Nessuno per ora</span>}
      </div>
      <p className="small mb1">
        La community segnala quali indagini l&apos;hanno aiutata a decidere: qui vedi i tuoi <b>punti di utilità</b> nella finestra mobile di {u.windowDays} giorni (ricalcolo quotidiano).
        Non premiamo le stelle né il numero di contributi: <a href="#/come-funziona">come funziona il riconoscimento</a>.
      </p>
      <p className="small mb1"><b>{fmt1(u.points)}</b> punti di utilità · {own.filter(r => r.utility?.confirmed).length} indagini a utilità confermata</p>
      {u.badges.length ? (
        <ul className="small mb1" style={{ marginBottom: 10 }}>
          {u.badges.map(b => (
            <li key={b.code} style={{ marginBottom: 6 }}>
              <span className={`pill ${b.active ? "pill-amber" : "pill-gray"}`}>{b.label}</span>
              {b.active
                ? <> · riconfermato finché la soglia resta raggiunta (scadenza {new Date(b.expiresAt).toLocaleDateString("it-IT")})</>
                : <> · scaduto: la soglia non è più raggiunta nella finestra</>}
              <br /><span className="muted">{b.description}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <details>
        <summary className="small">Contesta una penalizzazione (ricorso)</summary>
        <p className="small muted mb1">Se ritieni che voti validi sulle tue indagini siano stati esclusi come «anomali» (scambi reciproci o raffiche), puoi presentare un ricorso: lo staff risponde qui sotto con una decisione motivata. Se è accolto, i voti esclusi tornano a contare dal ricalcolo successivo.</p>
        <div className="field">
          <label htmlFor="ap-review">Indagine coingente</label>
          <select id="ap-review" value={appealFor} onChange={e => setAppealFor(e.target.value)}>
            <option value="">Ricorso generale (nessuna indagine specifica)</option>
            {own.map(r => (
              <option key={r.id} value={r.id}>
                {r.entity.name} · {r.utility ? `${fmt1(r.utility.points)} punti` : "senza punteggio"}{r.utility?.anomalousVotes ? ` · ${r.utility.anomalousVotes} voti esclusi` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ap-reason">Perché contesti (almeno 20 caratteri)</label>
          <textarea id="ap-reason" rows={3} value={appealReason} onChange={e => setAppealReason(e.target.value)} placeholder="Es. i voti esclusi arrivano da utenti che non conosco: ritengo siano letture genuine."></textarea>
        </div>
        <button className="btn btn-primary btn-sm" disabled={busy || appealReason.trim().length < 20} onClick={() => void sendAppeal()}>
          Presenta il ricorso
        </button>
      </details>
      {u.appeals.length ? (
        <details className="mt1">
          <summary className="small">Storico ricorsi ({u.appeals.length})</summary>
          <ul className="small mb0">
            {u.appeals.map(a => (
              <li key={a.id} style={{ marginBottom: 8 }}>
                {new Date(a.createdAt).toLocaleDateString("it-IT")} · {a.entityName || "ricorso generale"} ·{" "}
                {a.status === "open" ? <span className="pill pill-amber">in valutazione</span>
                  : a.status === "accepted" ? <span className="pill pill-green">accolto</span>
                  : <span className="pill pill-red">respinto</span>}
                <br /><span className="muted">{a.reason.slice(0, 160)}{a.reason.length > 160 ? "…" : ""}</span>
                {a.answer ? <><br />Risposta dello staff: {a.answer.slice(0, 200)}{a.answer.length > 200 ? "…" : ""}</> : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

export function ProfileView() {
  const { user, boot } = useApp();
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    if (user) void api<Overview>("/api/me/overview").then(res => { if (res.ok) setData(res); });
  }, [user]);
  const reload = useCallback(() => {
    if (user) void api<Overview>("/api/me/overview").then(res => { if (res.ok) setData(res); });
  }, [user]);
  const guard = RequireLogin();
  if (guard) return guard;
  if (!user || !data || !boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;

  return (
    <div className="container" style={{ maxWidth: 760, paddingTop: 26, paddingBottom: 30 }}>
      <div className="section-head">
        <div>
          <h1 style={{ margin: 0 }}>Ciao, {user.nickname}</h1>
          <p className="sub">Email verificata: <b>{user.email}</b>{user.createdAt ? <> · Account dal {fmtMonthYear(user.createdAt.toISOString ? user.createdAt.toISOString() : String(user.createdAt))}</> : null}</p>
        </div>
      </div>
      <ProfileTabs active="#/profilo" />
      {data.premium.enabled ? (
        <div className={`card mb2 premium-card${data.premium.active ? " on" : ""}`}>
          <div className="premium-card-head">
            <h2 style={{ fontSize: "1.05rem", margin: 0 }}>Membership Premium</h2>
            {data.premium.active ? (
              <span className="pill pill-amber" title={data.premium.until ? `Attivo fino al ${new Date(data.premium.until).toLocaleDateString("it-IT")}` : ""}>
                Attivo{data.premium.until ? ` fino al ${new Date(data.premium.until).toLocaleDateString("it-IT")}` : ""}
              </span>
            ) : <span className="pill pill-gray">Non attivo</span>}
          </div>
          <p className="small mb1">Il Premium si guadagna contribuendo: ogni indagine pubblicata attiva <b>{data.premium.daysPerReview} giorni</b> (accumulabili), con cui leggere le indagini integrali di tutte le schede. Le medie e i conteggi restano pubblici per tutti.{data.premium.plansEnabled ? <> Se preferisci, puoi anche <a href="#/abbonamento">acquistare un abbonamento</a> (Silver, Gold o Platinum).</> : null}</p>
          {!data.premium.active ? (
            <p className="small mb1">Per iniziare: <a href="#/verifica-esperienza">verifica un&apos;esperienza</a> e pubblica la tua prima indagine.</p>
          ) : null}
          {data.premium.grants.length ? (
            <details>
              <summary className="small">Storico concessioni ({data.premium.grants.length})</summary>
              <ul className="small premium-grants">
                {data.premium.grants.map(g => (
                  <li key={g.id}>
                    {g.origin === "admin" ? "Concessione dello staff" : g.origin === "acquisto" ? "Abbonamento acquistato" : g.origin === "seed" ? "Dato dimostrativo" : "Indagine"}
                    {g.reviewEntityName ? ` · ${g.reviewEntityName}` : ""}: <b>+{g.days} giorni</b>
                    {g.revokedAt ? <> · <span className="pill pill-red">revocata</span>{g.revokedReason ? ` (${g.revokedReason})` : ""}</> : ` · valida fino al ${new Date(g.expiresAt).toLocaleDateString("it-IT")}`}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {data.premium.orders && data.premium.orders.length ? (
            <details>
              <summary className="small">I tuoi abbonamenti ({data.premium.orders.length})</summary>
              <ul className="small premium-grants">
                {data.premium.orders.map(o => (
                  <li key={o.id}>
                    Piano <b>{o.planName}</b> ({o.days} {o.days === 1 ? "giorno" : "giorni"} · € {(o.priceCents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2 })})
                    {o.status === "pending" ? <> · <span className="pill pill-amber">in attesa del bonifico</span> causale <span className="mono">ZoomZoom Premium {o.code}</span></>
                      : o.status === "paid" ? <> · <span className="pill pill-green">pagato{o.paidAt ? ` il ${new Date(o.paidAt).toLocaleDateString("it-IT")}` : ""}</span></>
                      : <> · <span className="pill pill-gray">annullato</span></>}
                  </li>
                ))}
              </ul>
              <p className="small muted mb0">{data.premium.plansEnabled ? <>Piani e istruzioni di pagamento nella <a href="#/abbonamento">pagina abbonamento</a>.</> : "La vendita di abbonamenti è sospesa."}</p>
            </details>
          ) : null}
          <p className="small muted mb0"><a href="#/premium">Come funziona il Premium</a> · incluso nella <a href="#/profilo-impostazioni">esportazione dati</a></p>
        </div>
      ) : null}
      {data.utility.enabled ? <UtilityRecognitionCard data={data} reload={reload} /> : null}
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Le tue esperienze verificate</h2>
        {data.experiences.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Scheda</th><th scope="col">Tipo</th><th scope="col">Stato</th><th scope="col">Recensione</th></tr></thead>
              <tbody>
                {data.experiences.map(e => (
                  <tr key={e.id}>
                    <td><a href={`#/scheda/${e.entity.id}`}>{e.entity.name}</a></td>
                    <td className="small">{e.kind}{e.period ? ` · ${e.period}` : ""}</td>
                    <td>{e.status === "active" ? <span className="pill pill-green">Attiva</span> : e.status === "pending" ? <span className="pill pill-amber">In verifica</span> : <span className="pill pill-red">Rifiutata</span>}</td>
                    <td>
                      {e.review ? (
                        e.review.status === "published"
                          ? <a href={`#/scheda/${e.entity.id}`} className="small">Pubblicata · {fmt1(e.review.score)}/10</a>
                          : <span className="pill pill-red">Nascosta</span>
                      ) : e.status === "active"
                        ? <a className="btn btn-ghost btn-xs" href={`#/scrivi/${e.id}`}>Scrivi la recensione</a>
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="small muted mb0">Nessuna esperienza registrata: puoi <a href="#/verifica-esperienza">richiedere la verifica documentale</a> oppure attendere un invito email da un soggetto verificato.</p>
        )}
      </div>
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Le tue indagini</h2>
        {data.reviews.length ? (
          <ul className="mb0">
            {data.reviews.map(r => (
              <li key={r.id} className="small" style={{ marginBottom: 8 }}>
                <a href={`#/scheda/${r.entity.id}`}>{r.entity.name}</a> · {fmt1(r.score)}/10 · {fmtMonthYear(r.createdAt)}
                {r.updatedAt ? ` · aggiornata ${fmtMonthYear(r.updatedAt)}` : ""}
                {r.utility ? (
                  <> · <span className="pill pill-green" title="Punti di utilità nella finestra mobile di 30 giorni">{fmt1(r.utility.points)} punti di utilità</span>{r.utility.confirmed ? " · utilità confermata" : ""}{r.utility.anomalousVotes ? ` · ${r.utility.anomalousVotes} ${r.utility.anomalousVotes === 1 ? "voto escluso" : "voti esclusi"} dai controlli anti-abuso` : ""}</>
                ) : null}
                {" "}{r.status === "published"
                  ? <><a className="btn btn-ghost btn-xs" href={`#/rettifica/${r.id}`}>Aggiorna / rettifica</a>{" "}
                    <OwnReviewActions reviewId={r.id} createdAt={r.createdAt} onDeleted={reload} compact showEdit={false} /></>
                  : <span className="pill pill-red">Nascosta dalla moderazione</span>}
              </li>
            ))}
          </ul>
        ) : <p className="small muted mb0">Non hai ancora pubblicato indagini.</p>}
      </div>
      <div className="card">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Le tue segnalazioni</h2>
        {data.reports.length ? (
          <ul className="small mb0">
            {data.reports.map(r => (
              <li key={r.id}>{new Date(r.createdAt).toLocaleDateString("it-IT")} · motivo: {r.reason} · stato: {r.status}</li>
            ))}
          </ul>
        ) : <p className="small muted mb0">Nessuna segnalazione presentata.</p>}
      </div>
      {/* «Chiedi a chi ci ha vissuto»: la carta compare solo con la funzione
          attiva (altrimenti l'API risponde 404 e il componente resta vuoto) */}
      <ResidentContactProfileCard />
      {/* Consulente Tecnico: in fondo e chiuso — per chi non è un
          professionista è rumore in primo piano; chi cerca lo apre in un
          clic. Il richiamo stabile sta nel piè di pagina. */}
      <div className="card mb2">
        <details>
          <summary className="small" title="Scheda professionale nel catalogo, richieste di perizie e valutazioni con relazione in PDF.">
            <b>Consulente Tecnico</b> — geometri, ingegneri, periti, tecnici, agenti: <span className="muted">iscrizione, richieste e compenso a consegna</span>
          </summary>
          <p className="small mt2 mb1">Iscriviti come <b>Consulente Tecnico</b>: scheda professionale nel catalogo, richieste di perizie e valutazioni con relazione in PDF e compenso accreditato a consegna avvenuta. Iscrizione con approvazione dello staff e 2FA obbligatoria.</p>
          <p className="small muted mb1">Hai già richiesto una perizia? Trovi lo stato e i PDF nelle <a href="#/consulente-richieste">tue richieste</a>.</p>
          <a className="btn btn-primary btn-sm" href="#/consulente">Iscriviti o consulta lo stato</a>
        </details>
      </div>
    </div>
  );
}

export function ProfileInvitesView() {
  const { user, boot } = useApp();
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    if (user) void api<Overview>("/api/me/overview").then(res => { if (res.ok) setData(res); });
  }, [user]);
  const guard = RequireLogin();
  if (guard) return guard;
  if (!user || !data || !boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;
  return (
    <div className="container" style={{ maxWidth: 760, paddingTop: 26, paddingBottom: 30 }}>
      <div className="section-head">
        <div>
          <h1 style={{ margin: 0 }}>Inviti ricevuti</h1>
          <p className="sub">Gli inviti collegati al tuo indirizzo email <b>{user.email}</b>. Ogni invito è a uso singolo, con scadenza di {boot.settings.inviteExpiryDays} giorni.</p>
        </div>
      </div>
      <ProfileTabs active="#/profilo-inviti" />
      <Alert kind="info">
        Gli inviti arrivano per email all&apos;indirizzo con cui ti sei registrato: aprili dal messaggio ricevuto. {boot.site.demoMode ? "In questa istanza demo i messaggi sono visibili nella casella demo (collegamento nella barra superiore)." : ""}
      </Alert>
      <div className="card">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Esperienze collegate al tuo indirizzo</h2>
        {data.experiences.length ? (
          <ul className="small mb0">
            {data.experiences.filter(e => e.origin === "business").map(e => (
              <li key={e.id} style={{ marginBottom: 6 }}>
                {e.entity.name} · {e.kind} · {e.status === "active" ? "invito attivo o già riscattato" : "in approvazione"}
                {e.review ? " · recensita" : ""}
              </li>
            ))}
            {!data.experiences.filter(e => e.origin === "business").length ? <li>Nessun invito da soggetti verificati registrato.</li> : null}
          </ul>
        ) : <p className="small muted mb0">Nessuna esperienza.</p>}
      </div>
    </div>
  );
}

export function ProfileSettingsView() {
  const { user, boot, toast, refreshBoot } = useApp();
  const [nick, setNick] = useState(user?.nickname || "");
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [totpStep, setTotpStep] = useState<"idle" | "pending" | "done">("idle");
  const [totpSecret, setTotpSecret] = useState("");
  const [otpauth, setOtpauth] = useState("");
  const [totpQr, setTotpQr] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disableCode, setDisableCode] = useState("");
  const [delOpen, setDelOpen] = useState(false);
  // identità pubblica: foto profilo e categoria di appartenenza
  const [avatar, setAvatar] = useState<string | null>(null);
  const [avatarDirty, setAvatarDirty] = useState(false);
  // il browser cachia l'avatar per un giorno: dopo un salvataggio riuscito si
  // forza il ricaricamento dell'anteprima con un parametro di versione
  const [avatarV, setAvatarV] = useState(0);
  const [catId, setCatId] = useState(user?.categoryId || "");
  const [sheetName, setSheetName] = useState("");
  const [idBusy, setIdBusy] = useState(false);
  const selCat = SUBJECT_OPTIONS.find(c => c.id === catId);

  const guard = RequireLogin();
  if (guard) return guard;
  if (!user || !boot) return null;

  const saveIdentity = async () => {
    setIdBusy(true);
    const res = await api<{ categoryId: string | null; hasAvatar: boolean; sheet: { name: string; created: boolean } | null }>("/api/me/profile", {
      body: {
        avatar: avatarDirty ? avatar : undefined,
        categoryId: catId,
        sheetName: selCat && !selCat.person ? sheetName : "",
      },
    });
    setIdBusy(false);
    if (res.ok) {
      setAvatarDirty(false);
      setAvatarV(v => v + 1);
      toast(res.sheet?.created ? `Scheda «${res.sheet.name}» attivata nel catalogo.` : "Identità pubblica aggiornata.");
      await refreshBoot();
    } else toast(res.error, "err");
  };

  return (
    <div className="container" style={{ maxWidth: 760, paddingTop: 26, paddingBottom: 30 }}>
      <div className="section-head">
        <div>
          <h1 style={{ margin: 0 }}>Impostazioni e privacy</h1>
          <p className="sub">Pseudonimo, password, doppia autenticazione e controllo dei tuoi dati.</p>
        </div>
      </div>
      <ProfileTabs active="#/profilo-impostazioni" />
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Identità pubblica</h2>
        <p className="small muted">
          Nelle tue indagini compare di default <b>solo la categoria</b>:{" "}
          {user.categoryId
            ? <>«{AUTHOR_CATEGORY_LABELS[user.categoryId] || user.categoryId}»</>
            : "al momento «Utente» (nessuna categoria dichiarata)"}
          . Pseudonimo e foto compaiono soltanto quando attivi l&apos;apposita opzione, per ogni singola indagine.
        </p>
        <div className="row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 18 }}>
          <div className="field mb0">
            <label htmlFor="s-avatar">Foto profilo</label>
            {user.hasAvatar && !avatarDirty ? (
              <div className="avatar-preview-big" style={{ width: 72, height: 72 }}>
                <img src={`/api/public/avatar/${encodeURIComponent(user.nickname)}?v=${avatarV}`} alt="La tua foto profilo" />
                <button type="button" className="photo-remove" aria-label="Rimuovi la foto profilo"
                  onClick={() => void (async () => {
                    const res = await api("/api/me/profile", { body: { avatar: null } });
                    if (res.ok) { toast("Foto rimossa."); await refreshBoot(); } else toast(res.error, "err");
                  })()}>×</button>
                <button type="button" className="btn btn-ghost btn-xs" style={{ position: "absolute", bottom: -30, left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap" }}
                  onClick={() => { setAvatar(null); setAvatarDirty(true); }}>Cambia</button>
              </div>
            ) : (
              <AvatarInput value={avatar} onChange={v => { setAvatar(v); setAvatarDirty(true); }} />
            )}
            <span className="hint">Ricompresa senza metadati (posizione EXIF inclusa).</span>
          </div>
          <div style={{ flex: 1, minWidth: 240 }}>
            <div className="field">
              <label htmlFor="s-cat">Categoria di appartenenza</label>
              <select id="s-cat" value={catId} onChange={e => { setCatId(e.target.value); setSheetName(""); }}>
                <option value="">Utente — scrivo recensioni</option>
                {SUBJECT_OPTIONS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <span className="hint">
                {selCat
                  ? <span className="pill pill-green" title="La scheda ad hoc della categoria è pubblica e recensibile.">Scheda attiva</span>
                  : "Nessuna scheda pubblica: resti un recensore anonimo di default."}
                {" "}{user.subjectEntityId ? <>· <a href={`#/scheda/${user.subjectEntityId}`}>vedi la tua scheda</a></> : null}
              </span>
            </div>
            {selCat && !selCat.person ? (
              <div className="field">
                <label htmlFor="s-sheet">Nome sulla scheda <span className="muted">(per una nuova scheda)</span></label>
                <input id="s-sheet" value={sheetName} onChange={e => setSheetName(e.target.value)} maxLength={80} placeholder="Es. Immobiliare Rossi — vuoto: pseudonimo" />
                <span className="hint">Usato solo se la scheda non esiste ancora: una scheda esistente non viene rinominata da qui.</span>
              </div>
            ) : null}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn btn-ghost" type="button" disabled={idBusy} onClick={() => void saveIdentity()}>Salva identità</button>
            </div>
          </div>
        </div>
      </div>
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Dati principali</h2>
        <p className="small muted">Email (privata, verificata): <b>{user.email}</b>{user.createdAt ? <> · Account dal {fmtMonthYear(String(user.createdAt))}</> : null}</p>
        <form onSubmit={async e => {
          e.preventDefault();
          const res = await api<{ nickname: string }>("/api/me/nickname", { body: { nickname: nick } });
          if (res.ok) { toast("Pseudonimo aggiornato."); await refreshBoot(); }
          else toast(res.error, "err");
        }}>
          <div className="row">
            <div className="field mb0" style={{ flex: 1 }}>
              <label htmlFor="s-nick">Pseudonimo pubblico</label>
              <input id="s-nick" value={nick} minLength={3} required onChange={e => setNick(e.target.value)} />
            </div>
            <button className="btn btn-ghost" type="submit" style={{ alignSelf: "flex-end" }}>Salva</button>
          </div>
        </form>
      </div>
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Password</h2>
        <form onSubmit={async e => {
          e.preventDefault();
          const res = await api("/api/auth/change-password", { body: { oldPassword: oldPw, newPassword: newPw } });
          if (res.ok) { toast("Password aggiornata."); setOldPw(""); setNewPw(""); (e.target as HTMLFormElement).reset(); }
          else toast(res.error, "err");
        }}>
          <div className="row">
            <div className="field mb0">
              <label htmlFor="s-old">Attuale</label>
              <input id="s-old" type="password" required value={oldPw} onChange={e => setOldPw(e.target.value)} />
            </div>
            <div className="field mb0">
              <label htmlFor="s-new">Nuova (min 10)</label>
              <input id="s-new" type="password" minLength={10} required value={newPw} onChange={e => setNewPw(e.target.value)} />
            </div>
            <button className="btn btn-ghost" type="submit" style={{ alignSelf: "flex-end" }}>Cambia</button>
          </div>
        </form>
        <p className="small muted mb0">Le password sono conservate solo come hash (scrypt con sale per utente): nessuno può leggerle, nemmeno gli amministratori.</p>
      </div>
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Autenticazione a due fattori (TOTP)</h2>
        {user.totpEnabled ? (
          <>
            <Alert kind="ok">2FA attiva: l&apos;accesso richiede anche il codice temporaneo dalla tua app.</Alert>
            <form onSubmit={async e => {
              e.preventDefault();
              const res = await api("/api/auth/2fa/disable", { body: { code: disableCode } });
              if (res.ok) { toast("2FA disattivata."); await refreshBoot(); }
              else toast(res.error, "err");
            }}>
              <div className="field">
                <label htmlFor="t-off-code">Codice per disattivare</label>
                <input id="t-off-code" inputMode="numeric" maxLength={6} required value={disableCode}
                  onChange={e => setDisableCode(e.target.value)} style={{ letterSpacing: "3px", textAlign: "center" }} />
              </div>
              <button className="btn btn-ghost" type="submit">Disattiva la 2FA</button>
            </form>
          </>
        ) : totpStep === "pending" ? (
          <>
            <Alert kind="info"><b>Passaggio 2 di 2.</b> Aggiungi la chiave alla tua app (Google Authenticator, Aegis, 1Password…) e inserisci il codice generato.</Alert>
            <div className="card card-pad-s mb2" style={{ textAlign: "center" }}>
              {totpQr ? (
                <img src={totpQr} alt="QR code da inquadrare con l'app di autenticazione per aggiungere l'account" width={200} height={200} style={{ display: "block", margin: "0 auto 8px" }} />
              ) : null}
              <p className="small mb1"><b>Chiave segreta (inserimento manuale):</b></p>
              <p className="mono" style={{ wordBreak: "break-all", background: "var(--paper)", padding: 8, borderRadius: 6 }}>{totpSecret}</p>
              <p className="small mb1 mt2"><b>URI per le app (alternativa testuale al QR):</b></p>
              <p className="mono small" style={{ wordBreak: "break-all", background: "var(--paper)", padding: 8, borderRadius: 6 }}>{otpauth}</p>
            </div>
            <form onSubmit={async e => {
              e.preventDefault();
              const res = await api<{ backupCodes: string[] }>("/api/auth/2fa/enable", { body: { code: totpCode } });
              if (res.ok) {
                setTotpStep("done");
                setBackupCodes(res.backupCodes);
                await refreshBoot();
                toast("2FA attivata: da ora l'accesso chiederà anche il codice temporaneo.");
              } else toast(res.error, "err");
            }}>
              <div className="field">
                <label htmlFor="t-on-code">Codice a 6 cifre</label>
                <input id="t-on-code" inputMode="numeric" maxLength={6} required value={totpCode}
                  onChange={e => setTotpCode(e.target.value)}
                  style={{ letterSpacing: "3px", fontSize: "1.15rem", textAlign: "center" }} />
              </div>
              <div className="row">
                <button className="btn btn-primary" type="submit">Verifica e attiva</button>
                <button className="btn btn-ghost" type="button" onClick={() => setTotpStep("idle")}>Annulla</button>
              </div>
            </form>
          </>
        ) : totpStep === "done" && backupCodes ? (
          <>
            <Alert kind="warn"><b>Codici di backup.</b> Conservali in luogo sicuro: ognuno è monouso e permette l&apos;accesso se perdi l&apos;app. Non verranno mostrati di nuovo.</Alert>
            <div className="card card-pad-s mb2" style={{ columns: 2 }}>
              {backupCodes.map(c => <code key={c} style={{ display: "block", padding: "2px 0" }}>{c}</code>)}
            </div>
            <button className="btn btn-primary" onClick={() => { setTotpStep("idle"); setBackupCodes(null); }}>Ho salvato i codici</button>
          </>
        ) : (
          <>
            <Alert kind="warn"><b>2FA non attiva.</b> Aggiungi un secondo fattore con un&apos;app di codici temporanei (TOTP): rende molto più difficile l&apos;uso indebito del tuo account.</Alert>
            <button className="btn btn-primary" onClick={async () => {
              const res = await api<{ secret: string; otpauth: string; qr?: string }>("/api/auth/2fa/start", { body: {} });
              if (res.ok) { setTotpSecret(res.secret); setOtpauth(res.otpauth); setTotpQr(res.qr || ""); setTotpStep("pending"); }
              else toast(res.error, "err");
            }}>Attiva la 2FA (app di autenticazione)</button>
          </>
        )}
      </div>
      <div className="card mb2">
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>I tuoi dati</h2>
        <p className="small">Puoi esportare in qualsiasi momento tutti i dati collegati al tuo account in formato leggibile (esperienze, recensioni, segnalazioni).</p>
        <a className="btn btn-ghost" href="/api/me/export">Esporta i miei dati (JSON)</a>
      </div>
      <div className="card" style={{ borderColor: "#EBC6C0" }}>
        <h2 style={{ fontSize: "1.05rem", marginTop: 0, color: "var(--danger)" }}>Cancellazione account</h2>
        <p className="small">La richiesta avvia la procedura di cancellazione dei dati (soggetta agli obblighi di conservazione previsti dalla legge applicabile). L&apos;esito è comunicato via email entro i termini.</p>
        <button className="btn btn-danger" onClick={() => setDelOpen(true)}>Richiedi la cancellazione</button>
      </div>
      {delOpen ? (
        <Modal label="Richiesta di cancellazione" onClose={() => setDelOpen(false)}>
          <div className="modal-head">
            <h2>Richiedere la cancellazione dell&apos;account?</h2>
            <button className="modal-close" onClick={() => setDelOpen(false)} aria-label="Chiudi">×</button>
          </div>
          <p className="mb2">La richiesta verrà presa in carico (con verifica degli eventuali obblighi di conservazione). Riceverai conferma via email.</p>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={() => setDelOpen(false)}>Annulla</button>
            <button className="btn btn-danger" onClick={async () => {
              setDelOpen(false);
              const res = await api("/api/me/delete-request", { body: {} });
              toast(res.ok ? "Richiesta registrata: riceverai conferma via email." : res.error, res.ok ? "ok" : "err");
            }}>Invia richiesta</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
