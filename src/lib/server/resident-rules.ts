// ZoomZoom — regole PURE del blocco «Chiedi a chi ci ha vissuto»:
// fasce temporali fisse, regole di consegna (3+ normale, 1-2 proposta),
// etichette di ruolo, scadenze e rimborsi. Nessuna dipendenza dal
// database: la logica applicativa sta qui ed è verificata dai test.

/** Fasce temporali FISSE: mai date libere. 0 = tutti gli anni. */
export const RESIDENT_BANDS = [3, 5, 10, 0] as const;
export type ResidentBand = (typeof RESIDENT_BANDS)[number];

export const QUESTION_MAX_CHARS = 500;
export const ANSWER_MAX_CHARS = 2000;
/** finestra di risposta della domanda (spec: 7 giorni) */
export const RESPOND_WINDOW_DAYS = 7;
/** pausa tra domande dello stesso utente sulla stessa scheda (spec: 30 giorni) */
export const QUESTION_COOLDOWN_DAYS = 30;
/** da quanti destinatari la consegna è «normale» (3 o più) */
export const NORMAL_DELIVERY_MIN = 3;
/** ritardo delle notifiche ai destinatari: casuale, 1-24 ore, raggruppato */
export const NOTIFY_DELAY_MIN_H = 1;
export const NOTIFY_DELAY_MAX_H = 24;

export const ANSWER_ROLE_LABELS: Record<string, string> = {
  "ex-inquilino": "ex inquilino",
  "ex-residente-proprietario": "ex residente proprietario",
};

/** Anno (fine) dell'esperienza dal campo period: è un anno («2021») ma
 *  per robustezza accetta anche intervalli («2018-2021»), prendendo
 *  l'anno PIÙ RECENTE. Null se non c'è nessun anno plausibile. */
export function parseExperienceEndYear(period: string | null | undefined): number | null {
  if (!period) return null;
  const matches = String(period).match(/\b(19|20)\d{2}\b/g);
  if (!matches || !matches.length) return null;
  const years = matches.map(Number).filter(y => y >= 1950 && y <= 2100);
  if (!years.length) return null;
  return Math.max(...years);
}

/** Un ex residente entra nella fascia? Fascia 0 = tutti (anche chi non ha
 *  dichiarato il periodo). Dall'anno dell'esperienza in poi si intende:
 *  «ultimi N anni» = anni da currentYear - N + 1 a oggi. */
export function inResidentBand(endYear: number | null, band: number, currentYear: number): boolean {
  if (band === 0) return true;
  if (endYear == null) return false;
  const cutoff = currentYear - band + 1;
  return endYear >= cutoff && endYear <= currentYear + 1;
}

/** Fasce valide sanificate dall'input: 3 | 5 | 10 | 0, altrimenti null. */
export function sanitizeBand(v: unknown): ResidentBand | null {
  const n = Number(v);
  return (RESIDENT_BANDS as readonly number[]).includes(n) ? (n as ResidentBand) : null;
}

/** Regola di consegna: 3+ destinatari → invio normale; 1 o 2 → proposta
 *  individuale che vale solo se accettata; 0 → nessuna consegna (la
 *  domanda resta valida e scade con rimborso: chi chiede non vede mai
 *  quanti destinatari ci sono in ciascuna fascia). */
export function deliveryModeFor(recipients: number): "normal" | "proposal" | "none" {
  if (recipients >= NORMAL_DELIVERY_MIN) return "normal";
  if (recipients >= 1) return "proposal";
  return "none";
}

/** Etichetta pubblica di chi risponde: dall'esperienza dichiarata nella
 *  recensione (o dalla categoria d'appartenenza), MAI il nome.
 *  «Abitazione di proprietà» → ex residente proprietario; il resto →
 *  ex inquilino. */
export function answerRoleFor(kind: string | null | undefined, authorCategory?: string | null): "ex-inquilino" | "ex-residente-proprietario" {
  const k = String(kind || "").toLowerCase();
  if (k.includes("propriet")) return "ex-residente-proprietario";
  const c = String(authorCategory || "").toLowerCase();
  if (c === "proprietario") return "ex-residente-proprietario";
  return "ex-inquilino";
}

/** Il credito va restituito? Sì quando la finestra di 7 giorni è passata
 *  e nessuno ha risposto (nessuna risposta = nessuna accettazione utile:
 *  «se entro 7 giorni nessuno risponde o nessuno accetta, il credito viene
 *  restituito automaticamente»). Idempotente per stato: solo status open. */
export function shouldRefund(q: { status: string; answersCount: number; expiresAt: Date }, now: Date = new Date()): boolean {
  return q.status === "open" && q.answersCount === 0 && q.expiresAt.getTime() <= now.getTime();
}

/** Pausa di 30 giorni tra domande dello stesso utente sulla stessa scheda. */
export function cooldownActive(lastQuestionAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!lastQuestionAt) return false;
  return (now.getTime() - lastQuestionAt.getTime()) / 86400000 < QUESTION_COOLDOWN_DAYS;
}

/** Ritardo raggruppato delle notifiche ai destinatari: casuale 1-24 ore
 *  (tutte le consegne di una domanda condividono lo stesso orario, così
 *  nessuno può risalire a quando gli altri l'hanno ricevuta). */
export function groupedNotifyAt(from: Date = new Date()): Date {
  const hours = NOTIFY_DELAY_MIN_H + Math.random() * (NOTIFY_DELAY_MAX_H - NOTIFY_DELAY_MIN_H);
  return new Date(from.getTime() + Math.round(hours * 3600 * 1000));
}

/** Testo della fascia per le etichette utente. */
export function bandLabel(band: number): string {
  if (band === 0) return "Tutti gli anni";
  return `Ultimi ${band} anni`;
}
