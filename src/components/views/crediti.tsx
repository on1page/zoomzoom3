"use client";
// ZoomZoom — Acquisto dei crediti per le domande («a chi ci ha vissuto» e
// «al proprietario»). Stessa onestà dichiarata degli abbonamenti: nessun
// circuito di pagamento automatico, bonifico tracciato con causale-codice
// CRE-XXXXXX e registrazione dello staff; i crediti si accreditano alla
// registrazione del pagamento. Il rimborso automatico resta: domanda senza
// risposta entro 7 giorni = credito restituito.
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/client/store";
import { api, fmtDateTime } from "@/lib/client/api";
import { Alert } from "../ui-kit";

const fmtEuro = (cents: number) =>
  (cents / 100).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type CreditOrderRow = {
  id: string; packSlug: string; packName: string; credits: number; priceCents: number;
  code: string; status: string; paymentRef: string | null;
  createdAt: string; creditedAt: string | null;
};

type CreditsPayload = {
  balance: number;
  packsEnabled: boolean;
  packs: Array<{ slug: string; name: string; credits: number; priceCents: number }>;
  payment: { iban: string; instructions: string };
  history: Array<{ id: string; kind: string; amount: number; note: string | null; createdAt: string }>;
  orders: CreditOrderRow[];
};

export function CreditiView() {
  const { boot, user, toast } = useApp();
  const [data, setData] = useState<CreditsPayload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<{ packName: string; credits: number; code: string; priceCents: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const res = await api<CreditsPayload>("/api/me/credits");
    if (res.ok) setData(res);
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const order = async (slug: string) => {
    setErr(null); setBusy(slug);
    const res = await api<{ order: { packName: string; credits: number; code: string; priceCents: number } }>("/api/me/credits", { body: { packSlug: slug } });
    setBusy(null);
    if (res.ok) {
      setLastOrder(res.order);
      toast("Ordine aperto: paga con la causale indicata.");
      void load();
    } else setErr(res.error);
  };

  const cancel = async (id: string) => {
    const res = await api(`/api/me/credits/${id}/action`, { body: { action: "cancel" } });
    if (res.ok) { toast("Ordine annullato."); void load(); }
    else toast(res.error, "err");
  };

  if (!boot) return <div className="container section"><p className="muted">Caricamento…</p></div>;

  const packs = data?.packs ?? boot.settings.creditPacks ?? [];

  return (
    <div className="container section" style={{ maxWidth: 880 }}>
      <h1>Crediti per le domande</h1>
      <p className="sub">Una domanda — a chi ci ha vissuto oppure al proprietario — consuma <b>un credito</b>. Se entro 7 giorni nessuno risponde, il credito torna automaticamente.</p>
      {user && data ? (
        <Alert kind="info">Il tuo saldo: <b>{data.balance}</b> {data.balance === 1 ? "credito" : "crediti"}.</Alert>
      ) : !user ? (
        <Alert kind="info">Serve <a href="#/accedi">accedere</a> o <a href="#/registrati">registrarsi</a> per acquistare e usare i crediti. Intanto i pacchetti e i prezzi sono quelli dichiarati qui sotto.</Alert>
      ) : null}

      {user && data && !data.packsEnabled ? (
        <Alert kind="warn">La vendita di pacchetti di crediti è temporaneamente sospesa: i crediti restano assegnabili dall&apos;amministrazione della piattaforma.</Alert>
      ) : null}

      <div className="grid" style={{ gap: 14 }}>
        {packs.map(p => (
          <div key={p.slug} className="card card-pad-s" style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ minWidth: 200, flex: 1 }}>
              <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{p.name}</h2>
              <p className="small mb0" style={{ marginTop: 4 }}>
                <b>{p.credits} {p.credits === 1 ? "credito" : "crediti"}</b> per le domande a chi ci ha vissuto e al proprietario
              </p>
            </div>
            <div style={{ textAlign: "right" }}>
              <p style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>{fmtEuro(p.priceCents)} €</p>
              <p className="small muted" style={{ margin: 0 }}>{fmtEuro(Math.round(p.priceCents / p.credits))} € / credito</p>
            </div>
            {!user ? (
              <a className="btn btn-primary" href="#/accedi">Accedi per ordinare</a>
            ) : !user.emailVerified ? (
              <span className="pill pill-amber">Conferma prima l&apos;email</span>
            ) : (
              <button className="btn btn-primary" disabled={!!busy || data?.packsEnabled === false} onClick={() => void order(p.slug)}>
                {busy === p.slug ? "Apertura…" : "Ordina"}
              </button>
            )}
          </div>
        ))}
      </div>

      {err ? <p className="error-msg" style={{ display: "block", marginTop: 10 }}>{err}</p> : null}

      {lastOrder ? (
        <div className="card" style={{ marginTop: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: "1.05rem" }}>Ordine aperto: {lastOrder.packName}</h2>
          <p className="small">Per ricevere <b>{lastOrder.credits} {lastOrder.credits === 1 ? "credito" : "crediti"}</b> salda <b>{fmtEuro(lastOrder.priceCents)} €</b> con bonifico usando <b>esattamente</b> questa causale:</p>
          <p className="mono" style={{ background: "var(--paper)", padding: 10, borderRadius: 8, fontSize: "1.05rem", wordBreak: "break-all" }}>
            ZoomZoom Crediti {lastOrder.code}
          </p>
          {data?.payment.iban ? <p className="small">IBAN della piattaforma: <b className="mono">{data.payment.iban}</b></p> : null}
          {data?.payment.instructions ? (
            <p className="small" style={{ whiteSpace: "pre-wrap" }}>{data.payment.instructions}</p>
          ) : (
            <p className="small muted">Le istruzioni complete (IBAN e intestatario) sono indicate dal gestore della piattaforma; in mancanza, chiedile dal <a href="#/contatti">modulo contatti</a>.</p>
          )}
          <p className="small muted mb0">I crediti si accreditano quando lo staff registra il pagamento (di solito entro un giorno lavorativo). La causale-codice serve ad abbinare il bonifico al tuo ordine: senza, l&apos;accredito slitta.</p>
        </div>
      ) : null}

      <h2 style={{ marginTop: 26 }}>Come funziona l&apos;acquisto (dichiarato prima di comprare)</h2>
      <ul className="small" style={{ paddingLeft: 20 }}>
        <li><b>Bonifico tracciato con causale-codice.</b> Ogni ordine ha un codice univoco (es. CRE-4K7F2Q): lo riporti nella causale e il pagamento resta tracciato per entrambi;</li>
        <li><b>Accredito dopo registrazione.</b> Lo staff registra l&apos;incasso e i crediti si accreditano sul tuo saldo; di solito entro un giorno lavorativo;</li>
        <li><b>Nessun rinnovo automatico.</b> Nessun circuito di pagamento, nessun dato di carta;</li>
        <li><b>Annullamento libero.</b> Finché il bonifico non è registrato puoi annullare l&apos;ordine;</li>
        <li><b>Rimborso delle domande.</b> Se una tua domanda non riceve risposta entro 7 giorni, il credito torna automaticamente: non si compra nulla di inutile.</li>
      </ul>

      {user && data ? (
        <>
          <h2 style={{ marginTop: 26 }}>I tuoi ordini</h2>
          {data.orders.length ? data.orders.map(o => (
            <article key={o.id} className="card card-pad-s mb2" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ minWidth: 220, flex: 1 }}>
                <div className="row" style={{ gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <b>{o.packName}</b> <span className="small muted">{o.credits} {o.credits === 1 ? "credito" : "crediti"} · {fmtEuro(o.priceCents)} €</span>
                  {o.status === "pending" ? <span className="mono small" style={{ background: "var(--paper)", padding: "2px 8px", borderRadius: 6 }}>causale: ZoomZoom Crediti {o.code}</span> : null}
                </div>
                <p className="small muted mb0" style={{ marginTop: 4 }}>
                  Aperto il {fmtDateTime(o.createdAt)}{o.creditedAt ? ` · accreditato il ${fmtDateTime(o.creditedAt)}` : ""}{o.paymentRef ? ` · rif. ${o.paymentRef}` : ""}
                </p>
              </div>
              <div className="row">
                {o.status === "pending" ? <span className="pill pill-amber">In attesa del bonifico</span> : o.status === "paid" ? <span className="pill pill-green">Pagato — crediti accreditati</span> : <span className="pill pill-gray">Annullato</span>}
                {o.status === "pending" ? <button className="btn btn-ghost btn-sm" onClick={() => void cancel(o.id)}>Annulla</button> : null}
              </div>
            </article>
          )) : <p className="small muted">Nessun ordine: quando ne apri uno, qui trovi la causale e lo stato.</p>}
          {data.history.length ? (
            <details className="card card-pad-s">
              <summary className="small">Registro crediti ({data.history.length})</summary>
              <ul className="small mb0">
                {data.history.map(h => (
                  <li key={h.id}>
                    {fmtDateTime(h.createdAt)} · {h.kind === "grant" ? "concessione" : h.kind === "purchase" ? "acquisto" : h.kind === "consume" ? "consumo" : "rimborso"} <b>{h.amount > 0 ? `+${h.amount}` : h.amount}</b>{h.note ? ` · ${h.note}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
