"use client";
// ZoomZoom — «Chiedi a chi ci ha vissuto»: blocco sulla scheda immobile e
// area personale delle domande. Tutto il blocco sta dietro l'impostazione
// residentContactEnabled (default SPENTA): il blocco non compare sulla
// scheda e le API rispondono 404.
//
// PRIVACY (spec):
//   - chi chiede non vede quanti destinatari ci sono in ciascuna fascia;
//   - fasce temporali fisse (ultimi 3, 5, 10 anni, tutti), mai date libere;
//   - con 1 o 2 destinatari la domanda è una PROPOSTA che vale solo se il
//     destinatario accetta, con l'avviso esplicito sull'identità intuibile;
//   - chi risponde compare solo come «ex inquilino» o «ex residente
//     proprietario», mai con il nome;
//   - una domanda per edificio per chiedente ogni 30 giorni, massimo 500
//     caratteri, controllo automatico anti-contatto, pulsante di segnalazione;
//   - una domanda consuma un credito: se entro 7 giorni nessuno risponde o
//     accetta, il credito viene restituito automaticamente.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/client/store";
import { api, fmtDateTime } from "@/lib/client/api";
import { Alert, Modal } from "../ui-kit";

export type RcSummary = {
  availableCount: number | null; // visibile solo se almeno 3
  someAvailable: boolean;
  verifiedCount: number | null;
  publishedAnswers: Array<{ id: string; role: string; text: string }>;
  myCredits: number | null;
  myReviewCount: number;
  myOptIn: boolean;
  askHint: { roleBlocked: boolean; cooldown: boolean; lowCredits: boolean };
};

const ROLE_LABELS: Record<string, string> = {
  "ex-inquilino": "ex inquilino",
  "ex-residente-proprietario": "ex residente proprietario",
};
export const roleLabel = (r: string) => ROLE_LABELS[r] || r;

const BANDS: Array<{ v: 3 | 5 | 10 | 0; label: string }> = [
  { v: 3, label: "Ultimi 3 anni" },
  { v: 5, label: "Ultimi 5 anni" },
  { v: 10, label: "Ultimi 10 anni" },
  { v: 0, label: "Tutti" },
];
const bandText = (v: number) => BANDS.find(b => b.v === v)?.label ?? `Ultimi ${v} anni`;

const LockSvg = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 4 }}>
    <rect x="5" y="11" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="2" />
    <path d="M8 11V7a4 4 0 018 0v4" stroke="currentColor" strokeWidth="2" />
  </svg>
);

/* ---------- Blocco sulla scheda immobile ---------- */

export function ResidentContactCard({ rc, entityId, reload }: {
  rc: RcSummary;
  entityId: string;
  reload?: () => void | Promise<void>;
}) {
  const { user, toast } = useApp();
  const [band, setBand] = useState<3 | 5 | 10 | 0>(0);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [optIn, setOptIn] = useState(rc.myOptIn);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    const res = await api<{ credits: number }>("/api/resident-contact", {
      body: { action: "question", entityId, band, text },
    });
    setBusy(false);
    if (res.ok) {
      toast("Domanda inviata: la risposta arriva nella tua area personale. Se nessuno risponde entro 7 giorni, il credito torna.");
      setText("");
      void reload?.();
    } else toast(res.error, "err");
  };

  const toggleAvailability = async () => {
    if (busy) return;
    setBusy(true);
    const res = await api("/api/resident-contact", {
      body: { action: "availability", entityId, optIn: !optIn },
    });
    setBusy(false);
    if (res.ok) {
      setOptIn(!optIn);
      toast(!optIn ? "Sei disponibile: riceverai le domande su questo edificio." : "Non sei più disponibile per questo edificio.");
    } else toast(res.error, "err");
  };

  const hint = rc.askHint;
  return (
    <section className="card mb2 rc-card" aria-label="Chiedi a chi ci ha vissuto">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
        <h2 className="tech-title">Chiedi a chi ci ha vissuto</h2>
        {rc.myCredits != null ? <span className="pill pill-gray" title="Una domanda consuma un credito: se entro 7 giorni nessuno risponde o accetta, il credito viene restituito automaticamente">{rc.myCredits} {rc.myCredits === 1 ? "credito" : "crediti"}</span> : null}
      </div>
      <p className="small rc-avail">
        {rc.availableCount != null
          ? <><b>{rc.availableCount} {rc.availableCount === 1 ? "ex residente disponibile" : "ex residenti disponibili"}</b>{rc.verifiedCount ? <> · {rc.verifiedCount} {rc.verifiedCount === 1 ? "con esperienza verificata" : "con esperienze verificate"}</> : null}</>
          : <b>Ci sono ex residenti disponibili</b>}
      </p>

      {!user ? (
        <p className="small mb0"><a href="#/accedi">Accedi</a> per porre la domanda: nessuno vede il tuo nome, le risposte arrivano private nella tua area personale.</p>
      ) : hint.roleBlocked ? (
        <p className="small muted mb0">Hai un ruolo collegato a questo edificio (proprietario, agenzia, amministratore o soggetto verificato): non puoi fare domande su di esso.</p>
      ) : hint.cooldown ? (
        <p className="small muted mb0">Hai già fatto una domanda su questo edificio: la prossima sarà possibile dopo 30 giorni.</p>
      ) : (
        <>
          <div className="field rc-bands">
            <label className="small" id="rc-bands-label">Periodo di cui chiedere</label>
            <div className="row" role="radiogroup" aria-labelledby="rc-bands-label">
              {BANDS.map(b => (
                <button key={b.v} type="button" role="radio" aria-checked={band === b.v}
                  className={`chip chip-filter${band === b.v ? " on" : ""}`}
                  onClick={() => setBand(b.v)}>{b.label}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor={`rc-text-${entityId}`}>La tua domanda (massimo 500 caratteri)</label>
            <textarea id={`rc-text-${entityId}`} rows={3} maxLength={500} value={text}
              onChange={e => setText(e.target.value)}
              placeholder="Es. Come sono l'isolamento acustica e il riscaldamento in inverno? Conviene il posto per una famiglia?"></textarea>
            <span className="hint">{500 - text.length} caratteri rimasti · vietato chiedere contatti, identità o dati personali di terzi: il controllo è automatico</span>
          </div>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <button type="button" className="btn btn-primary" disabled={busy || text.trim().length < 20 || !!hint.lowCredits} onClick={() => void send()}>
              <LockSvg />Invia la domanda · 1 credito
            </button>
            {hint.lowCredits ? <span className="small muted">Crediti insufficienti: li assegna l&apos;amministrazione della piattaforma.</span> : null}
          </div>
          <p className="small muted mb0">La domanda è privata: nessuno vede il tuo nome. Chi risponde compare solo come «ex inquilino» o «ex residente proprietario». Se entro 7 giorni nessuno risponde, il credito torna.</p>
        </>
      )}

      {rc.myReviewCount > 0 ? (
        <div className="rc-optin">
          <button type="button" className={`btn btn-sm ${optIn ? "btn-ghost" : "btn-primary"}`} disabled={!user || busy} onClick={() => void toggleAvailability()}>
            {optIn ? "Disponibile a rispondere — disattiva" : "Vivi o vivevi qui? Renditi disponibile a rispondere"}
          </button>
          {optIn ? <span className="small muted">Ricevi le domande di chi valuta questo edificio. Il tuo nome resta privato: compare solo «ex inquilino» o «ex residente proprietario».</span> : null}
        </div>
      ) : null}

      {rc.publishedAnswers.length ? (
        <div className="rc-answers">
          <h3 className="small" style={{ marginBottom: 6 }}>Risposte pubbliche di ex residenti</h3>
          {rc.publishedAnswers.map(a => (
            <blockquote key={a.id} className="rc-answer">
              <p className="mb0">{a.text}</p>
              <footer className="small muted">— {roleLabel(a.role)}</footer>
            </blockquote>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/* ---------- Carta riassuntiva per il profilo ---------- */

type MinePayload = {
  questions: Array<{
    id: string; entity: { id: string; name: string }; band: number; text: string;
    status: string; createdAt: string; expiresAt: string; refundedAt: string | null;
    answers: Array<{ id: string; role: string; text: string; publishOnCard: boolean; createdAt: string; reported: boolean }>;
  }>;
  credits: number;
  receivedPending: number;
  history: Array<{ id: string; kind: string; amount: number; note: string | null; createdAt: string }>;
};

export function ResidentContactProfileCard() {
  const [data, setData] = useState<MinePayload | null>(null);
  useEffect(() => {
    void api<MinePayload>("/api/resident-contact/mine").then(res => { if (res.ok) setData(res); });
  }, []);
  if (!data) return null;
  return (
    <div className="card mb2 rc-profile">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
        <h2 style={{ fontSize: "1.05rem", marginTop: 0 }}>Domande agli ex residenti</h2>
        <span className="pill pill-gray">{data.credits} {data.credits === 1 ? "credito" : "crediti"}</span>
      </div>
      <p className="small mb1">
        Puoi chiedere com&apos;era vivere in un edificio direttamente a chi ci ha vissuto: una domanda consuma un credito, la risposta è privata e resta visibile qui.
        {data.receivedPending ? <> <b>{data.receivedPending} {data.receivedPending === 1 ? "domanda ti aspetta" : "domande ti aspettano"}</b></> : null}
      </p>
      <a className="btn btn-primary btn-sm" href="#/domande-residenti">Apri le domande {data.receivedPending ? <span className="pill pill-amber" style={{ marginLeft: 6 }}>{data.receivedPending}</span> : null}</a>
    </div>
  );
}

/* ---------- Pagina «Domande degli ex residenti» ---------- */

type InboxPayload = {
  deliveries: Array<{
    id: string; mode: string; status: string;
    question: {
      id: string; text: string; band: number; status: string; expiresAt: string;
      myAnswers: Array<{ id: string; text: string; publishOnCard: boolean; createdAt: string }>;
    };
  }>;
  availability: Array<{ entityId: string; name: string; optIn: boolean }>;
};

export function ResidentContactPage() {
  const { user, toast } = useApp();
  const [tab, setTab] = useState<"ricevute" | "inviate" | "disponibilita">("ricevute");
  const [inbox, setInbox] = useState<InboxPayload | null>(null);
  const [mine, setMine] = useState<MinePayload | null>(null);
  const [off, setOff] = useState(false);

  const load = useCallback(async () => {
    const [i, m] = await Promise.all([
      api<InboxPayload>("/api/resident-contact/inbox"),
      api<MinePayload>("/api/resident-contact/mine"),
    ]);
    if (i.ok) setInbox(i);
    if (m.ok) setMine(m);
    if (!i.ok && String((i as { error?: string }).error || "").includes("non attiva")) setOff(true);
    else if (!i.ok && (i as { error?: string }).error?.includes("Autenticazione")) setOff(false);
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  if (!user) {
    return (
      <div className="container section" style={{ maxWidth: 640 }}>
        <h1>Domande degli ex residenti</h1>
        <Alert kind="info">Questa area richiede l&apos;accesso. <a href="#/accedi">Accedi</a> o <a href="#/registrati">registrati</a>.</Alert>
      </div>
    );
  }
  if (off) {
    return (
      <div className="container section" style={{ maxWidth: 640 }}>
        <h1>Domande degli ex residenti</h1>
        <Alert kind="info">La funzione «Chiedi a chi ci ha vissuto» non è attiva su questa piattaforma.</Alert>
      </div>
    );
  }
  return (
    <div className="container" style={{ maxWidth: 760, paddingTop: 26, paddingBottom: 30 }}>
      <div className="section-head">
        <div>
          <h1 style={{ margin: 0 }}>Domande agli ex residenti</h1>
          <p className="sub">Private per chi chiede e per chi risponde: le identità non si incrociano mai.</p>
        </div>
        {mine ? <span className="pill pill-gray">{mine.credits} {mine.credits === 1 ? "credito" : "crediti"}</span> : null}
      </div>
      <div className="tabs" role="tablist">
        <a role="tab" aria-selected={tab === "ricevute"} href="#domande-ricevute" onClick={e => { e.preventDefault(); setTab("ricevute"); }}>
          Ricevute{inbox?.deliveries.filter(d => d.status === "pending").length ? ` (${inbox.deliveries.filter(d => d.status === "pending").length})` : ""}
        </a>
        <a role="tab" aria-selected={tab === "inviate"} href="#domande-inviate" onClick={e => { e.preventDefault(); setTab("inviate"); }}>Inviate</a>
        <a role="tab" aria-selected={tab === "disponibilita"} href="#domande-disponibilita" onClick={e => { e.preventDefault(); setTab("disponibilita"); }}>Disponibilità</a>
      </div>

      {tab === "ricevute" ? <ReceivedTab inbox={inbox} reload={load} /> : null}
      {tab === "inviate" ? <SentTab mine={mine} reload={load} /> : null}
      {tab === "disponibilita" ? <AvailabilityTab inbox={inbox} reload={load} toast={toast} /> : null}
    </div>
  );
}

/* ---------- Scheda ricevute ---------- */

function ReceivedTab({ inbox, reload }: { inbox: InboxPayload | null; reload: () => Promise<void> }) {
  const { toast } = useApp();
  const [answerFor, setAnswerFor] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState("");
  const [publish, setPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");

  const act = async (action: string, deliveryId: string, extra: Record<string, unknown> = {}) => {
    if (busy) return;
    setBusy(true);
    const res = await api("/api/resident-contact", { body: { action, deliveryId, ...extra } });
    setBusy(false);
    if (res.ok) { toast("Fatto."); void reload(); setAnswerFor(null); setReportFor(null); setAnswerText(""); setPublish(false); }
    else toast(res.error, "err");
  };

  if (!inbox) return <p className="muted">Caricamento…</p>;
  if (!inbox.deliveries.length) return <Alert kind="info">Nessuna domanda ricevuta finora. Chi ha pubblicato un&apos;indagine su un edificio e si è reso disponibile riceve qui le domande di chi sta valutando quella casa.</Alert>;
  return (
    <>
      {inbox.deliveries.map(d => {
        const q = d.question;
        const expired = new Date(q.expiresAt).getTime() < Date.now();
        const answered = q.myAnswers.length > 0;
        return (
          <article key={d.id} className="card mb2 rc-delivery">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
              <span className="pill pill-gray">{bandText(q.band)}</span>
              <span className="small muted">{expired ? "scaduta" : `scade il ${new Date(q.expiresAt).toLocaleDateString("it-IT")}`}</span>
            </div>
            <p className="rc-q">{q.text}</p>
            {d.mode === "proposal" && d.status === "pending" ? (
              <Alert kind="warn">
                Questa domanda ti è stata proposta direttamente perché i destinatari disponibili in questa fascia sono pochissimi: <b>chi chiede non vede il tuo nome, ma potrebbe intuire chi sei</b>. Vale solo se accetti questa singola richiesta; puoi anche rifiutarla o ignorarla.
              </Alert>
            ) : null}
            {answered ? (
              <>
                <h3 className="small" style={{ margin: "10px 0 4px" }}>La tua risposta</h3>
                {q.myAnswers.map(a => (
                  <blockquote key={a.id} className="rc-answer">
                    <p className="mb0">{a.text}</p>
                    <footer className="small muted">{a.publishOnCard ? "pubblicata anche sulla scheda · " : ""}{fmtDateTime(a.createdAt)}</footer>
                  </blockquote>
                ))}
              </>
            ) : null}
            <div className="row" style={{ flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              {d.status === "pending" && d.mode === "proposal" && !answered ? <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void act("accept", d.id)}>Accetto questa richiesta</button> : null}
              {d.status !== "refused" && !answered && !expired ? (
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setAnswerFor(d.id); setAnswerText(""); }}>Rispondi</button>
              ) : null}
              {d.status !== "refused" && !answered ? <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act("refuse", d.id)}>Rifiuta</button> : null}
              {d.status === "pending" && !answered ? <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act("ignore", d.id)}>Ignora</button> : null}
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { setReportFor(d.id); setReportReason(""); }}>Segnala</button>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act("block", d.id)}>Blocca chi chiede</button>
            </div>
            <p className="small muted mb0" style={{ marginTop: 8 }}>La tua identità resta privata: chi legge vede solo «ex inquilino» o «ex residente proprietario». Il blocco impedisce a questo utente di consegnarti altre domande.</p>

            {answerFor === d.id ? (
              <Modal label="Rispondi alla domanda" onClose={() => setAnswerFor(null)}>
                <div className="modal-head">
                  <h2>Rispondi alla domanda</h2>
                  <button className="modal-close" onClick={() => setAnswerFor(null)} aria-label="Chiudi">×</button>
                </div>
                <p className="small muted">La risposta è privata: la vede solo chi ha chiesto. Vietato includere contatti o identità: il controllo è automatico.</p>
                <form onSubmit={e => { e.preventDefault(); void act("answer", d.id, { text: answerText, publishOnCard: publish }); }}>
                  <div className="field">
                    <label htmlFor="rc-answer">La tua risposta</label>
                    <textarea id="rc-answer" rows={5} maxLength={2000} required value={answerText}
                      onChange={e => setAnswerText(e.target.value)} placeholder="Racconta la tua esperienza: rumori, riscaldamento, condominio, quartiere…"></textarea>
                    <span className="hint">Comparirai come «{`ex inquilino`}» o «ex residente proprietario», mai con il nome.</span>
                  </div>
                  <div className="field">
                    <label>
                      <input type="checkbox" checked={publish} onChange={e => setPublish(e.target.checked)} />{" "}
                      Pubblica la risposta anche sulla scheda dell&apos;edificio (anonima, con la sola etichetta di ruolo)
                    </label>
                  </div>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn btn-ghost" onClick={() => setAnswerFor(null)}>Annulla</button>
                    <button type="submit" className="btn btn-primary" disabled={busy || answerText.trim().length < 10}>Invia la risposta</button>
                  </div>
                </form>
              </Modal>
            ) : null}
            {reportFor === d.id ? (
              <Modal label="Segnala la domanda" onClose={() => setReportFor(null)}>
                <div className="modal-head">
                  <h2>Segnala la domanda</h2>
                  <button className="modal-close" onClick={() => setReportFor(null)} aria-label="Chiudi">×</button>
                </div>
                <form onSubmit={e => { e.preventDefault(); void act("report-question", d.id, { reason: reportReason }); }}>
                  <div className="field">
                    <label htmlFor="rc-report">Perché segnali questa domanda</label>
                    <textarea id="rc-report" rows={3} required minLength={10} value={reportReason}
                      onChange={e => setReportReason(e.target.value)} placeholder="Es. chiede contatti o dati personali, contenuto offensivo…"></textarea>
                    <span className="hint">La segnalazione arriva alla moderazione: resta privata.</span>
                  </div>
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    <button type="button" className="btn btn-ghost" onClick={() => setReportFor(null)}>Annulla</button>
                    <button type="submit" className="btn btn-danger">Invia segnalazione</button>
                  </div>
                </form>
              </Modal>
            ) : null}
          </article>
        );
      })}
    </>
  );
}

/* ---------- Scheda inviate ---------- */

function SentTab({ mine, reload }: { mine: MinePayload | null; reload: () => Promise<void> }) {
  const { toast } = useApp();
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [busy, setBusy] = useState(false);

  const report = async () => {
    if (!reportFor || busy) return;
    setBusy(true);
    const res = await api("/api/resident-contact", { body: { action: "report-answer", answerId: reportFor, reason: reportReason } });
    setBusy(false);
    if (res.ok) { toast("Segnalazione inviata alla moderazione."); setReportFor(null); setReportReason(""); void reload(); }
    else toast(res.error, "err");
  };

  if (!mine) return <p className="muted">Caricamento…</p>;
  if (!mine.questions.length) {
    return (
      <Alert kind="info">
        Nessuna domanda inviata. Dalla scheda di un edificio puoi chiedere a chi ci ha vissuto: una domanda per edificio ogni 30 giorni, un credito a domanda (se nessuno risponde entro 7 giorni, il credito torna).
      </Alert>
    );
  }
  return (
    <>
      {mine.questions.map(q => (
        <article key={q.id} className="card mb2 rc-question">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
            <span className="small"><a href={`#/scheda/${q.entity.id}`}><b>{q.entity.name}</b></a> · {bandText(q.band)}</span>
            <span className="small muted">{fmtDateTime(q.createdAt)}</span>
          </div>
          <p className="rc-q">{q.text}</p>
          <p className="mb0">
            {q.status === "open" ? <span className="pill pill-amber">In attesa · scade {new Date(q.expiresAt).toLocaleDateString("it-IT")}</span>
              : q.status === "answered" ? <span className="pill pill-green">Risposta ricevuta</span>
              : q.status === "refunded" ? <span className="pill pill-blue">Scaduta · credito restituito</span>
              : q.status === "closed" ? <span className="pill pill-red">Chiusa dalla moderazione</span>
              : <span className="pill pill-gray">Scaduta</span>}
          </p>
          {q.answers.length ? (
            <div className="mt1">
              {q.answers.map(a => (
                <blockquote key={a.id} className="rc-answer">
                  <p className="mb0">{a.text}</p>
                  <footer className="small muted">
                    — {roleLabel(a.role)}{a.publishOnCard ? " · pubblicata anche sulla scheda" : ""} · {fmtDateTime(a.createdAt)}{" "}
                    {!a.reported ? (
                      <button className="btn btn-ghost btn-xs" onClick={() => { setReportFor(a.id); setReportReason(""); }}>Segnala risposta</button>
                    ) : <span className="pill pill-gray">segnalata</span>}
                  </footer>
                </blockquote>
              ))}
            </div>
          ) : q.status === "open" ? (
            <p className="small muted mb0">Le risposte arrivano qui: private, con la sola etichetta di ruolo. Nessun destinatario ti viene mai mostrato.</p>
          ) : null}
        </article>
      ))}
      {mine.history.length ? (
        <details className="card card-pad-s">
          <summary className="small">Registro crediti ({mine.history.length})</summary>
          <ul className="small mb0">
            {mine.history.map(h => (
              <li key={h.id}>
                {fmtDateTime(h.createdAt)} · {h.kind === "grant" ? "concessione" : h.kind === "consume" ? "consumo" : "rimborso"} <b>{h.amount > 0 ? `+${h.amount}` : h.amount}</b>{h.note ? ` · ${h.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {reportFor ? (
        <Modal label="Segnala la risposta" onClose={() => setReportFor(null)}>
          <div className="modal-head">
            <h2>Segnala la risposta</h2>
            <button className="modal-close" onClick={() => setReportFor(null)} aria-label="Chiudi">×</button>
          </div>
          <form onSubmit={e => { e.preventDefault(); void report(); }}>
            <div className="field">
              <label htmlFor="rc-report-a">Perché segnali questa risposta</label>
              <textarea id="rc-report-a" rows={3} required minLength={10} value={reportReason}
                onChange={e => setReportReason(e.target.value)}></textarea>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-ghost" onClick={() => setReportFor(null)}>Annulla</button>
              <button type="submit" className="btn btn-danger">Invia segnalazione</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}

/* ---------- Scheda disponibilità (registro delle residenze) ---------- */

function AvailabilityTab({ inbox, reload, toast }: {
  inbox: InboxPayload | null;
  reload: () => Promise<void>;
  toast: (msg: string, kind?: "ok" | "err") => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!inbox) return <p className="muted">Caricamento…</p>;
  if (!inbox.availability.length) {
    return <Alert kind="info">Puoi dichiararti disponibile sugli edifici dove hai pubblicato un&apos;indagine: pubblica la prima dalla scheda dell&apos;immobile.</Alert>;
  }
  const toggle = async (entityId: string, optIn: boolean) => {
    if (busy) return;
    setBusy(entityId);
    const res = await api("/api/resident-contact", { body: { action: "availability", entityId, optIn } });
    setBusy(null);
    if (res.ok) { toast(optIn ? "Disponibilità attiva." : "Disponibilità tolta."); void reload(); }
    else toast(res.error, "err");
  };
  return (
    <>
      <p className="small muted mb1">Il registro delle residenze: edifici dove hai pubblicato un&apos;indagine. Attivando la disponibilità ricevi le domande di chi sta valutando la casa; il tuo nome resta sempre privato.</p>
      {inbox.availability.map(a => (
        <div key={a.entityId} className="card mb2" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <a href={`#/scheda/${a.entityId}`}><b>{a.name}</b></a>
          <button type="button" className={`btn btn-sm ${a.optIn ? "btn-ghost" : "btn-primary"}`} disabled={busy === a.entityId}
            onClick={() => void toggle(a.entityId, !a.optIn)}>
            {a.optIn ? "Disponibile — disattiva" : "Renditi disponibile"}
          </button>
        </div>
      ))}
    </>
  );
}
