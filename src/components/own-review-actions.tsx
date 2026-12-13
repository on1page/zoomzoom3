"use client";
// ZoomZoom — gestione delle proprie indagini: pulsanti Modifica / Elimina
// visibili direttamente dove l'utente vede la sua recensione (nella scheda
// e nel profilo). L'eliminazione è in due passi (conferma esplicita in
// modale) e dichiara la conseguenza onesta: i giorni Premium guadagnati
// con quel contributo vengono revocati. La finestra di rettifica è la
// stessa della modifica; oltre quella, l'azione passa dalla moderazione
// (lo stato "windowOver" mostra il collegamento ai contatti).
import { useEffect, useState } from "react";
import { useApp } from "@/lib/client/store";
import { api } from "@/lib/client/api";
import { Modal } from "./ui-kit";

export function withinRettificaWindow(createdAt: string | Date, rettificaDays: number): boolean {
  const t = typeof createdAt === "string" ? new Date(createdAt).getTime() : createdAt.getTime();
  return (Date.now() - t) / 86400000 <= rettificaDays;
}

/** Azioni sulla propria recensione: rettifica (link) ed eliminazione
 *  (modale di conferma). Mostrate solo quando l'azione è davvero possibile.
 *  showEdit={false} dove il collegamento di rettifica esiste già (profilo). */
export function OwnReviewActions({ reviewId, createdAt, onDeleted, compact, showEdit = true }: {
  reviewId: string;
  createdAt: string | Date;
  /** ricarica i dati della pagina dopo l'eliminazione */
  onDeleted?: () => void;
  /** nella scheda: pulsanti piccoli in fondo alla recensione */
  compact?: boolean;
  /** mostra anche il collegamento di rettifica (dov'è già presente, si omette) */
  showEdit?: boolean;
}) {
  const { boot, toast } = useApp();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { setErr(null); setBusy(false); }, [confirmOpen]);
  if (!boot) return null;

  // fuori dalla finestra di rettifica l'azione passa dalla moderazione:
  // niente pulsanti volanti qui (il server li respingerebbe comunque)
  if (!withinRettificaWindow(createdAt, boot.settings.rettificaDays)) return null;

  const doDelete = async () => {
    if (busy) return;
    setBusy(true);
    const res = await api(`/api/reviews/${reviewId}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) {
      setConfirmOpen(false);
      toast("Indagine eliminata.");
      onDeleted?.();
    } else {
      setErr(res.error);
    }
  };

  return (
    <>
      <span className={`own-actions${compact ? " own-actions-compact" : ""}`}>
        {showEdit ? <a className="btn btn-ghost btn-xs" href={`#/rettifica/${reviewId}`}>Modifica</a> : null}
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => setConfirmOpen(true)}>Elimina</button>
      </span>
      {confirmOpen ? (
        <Modal label="Elimina la tua indagine" onClose={() => setConfirmOpen(false)}>
          <div className="modal-head">
            <h2>Elimina la tua indagine</h2>
            <button className="modal-close" onClick={() => setConfirmOpen(false)} aria-label="Chiudi">×</button>
          </div>
          <p className="small">L&apos;eliminazione è <b>permanente</b>: testo, voti per criterio, punti di forza e criticità, foto e segnalazioni vengono rimossi dalla scheda.</p>
          <p className="small">I <b>giorni Premium</b> guadagnati con questo contributo vengono revocati: il Premium si guadagna contribuendo, e il contributo se ne va.</p>
          {err ? <p className="error-msg" style={{ display: "block" }}>{err}</p> : null}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmOpen(false)}>Annulla</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void doDelete()}>
              {busy ? "Elimino…" : "Elimina definitivamente"}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
