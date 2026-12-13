// ZoomZoom — controllo automatico del testo delle domande agli ex residenti
// (e delle risposte). Funzione PURA, senza dipendenze: usata dalle API e
// verificata dai test.
//
// COSA BLOCCA (spec: «controllo automatico che blocca contatti, richieste
// di identità e dati personali di terzi»):
//   1. recapiti: email, indirizzi web, numeri di telefono italiani,
//      handle dei social, app di messaggistica;
//   2. richieste di identità: chiedere nome/cognome/chi sei;
//   3. dati personali di terzi: chiedere il nome di proprietari, inquilini,
//      amministratori, vicini; codici fiscali.
// Il controllo è volutamente prudente: un falso positivo si risolve
// riformulando la domanda; un contatto sfuggito no.

export type ScreenResult = { ok: true } | { ok: false; reason: string };

type Rule = { re: RegExp; reason: string };

const RULES: Rule[] = [
  // ---- recapiti diretti ----
  { re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i, reason: "indirizzo email" },
  { re: /\b(?:https?:\/\/|www\.)\S+/i, reason: "indirizzo web" },
  { re: /(?:^|\s)@[a-z0-9_.]{3,}/i, reason: "profilo social (@…)" },
  { re: /\+39[\s.-]?\d{2,4}[\s.-]?\d{5,8}|\b0039[\s.-]?\d{8,11}\b/, reason: "numero di telefono" },
  { re: /\b3\d{2}[\s.-]?\d{3}[\s.-]?\d{3,4}\b/, reason: "numero di telefono" },
  { re: /\b0\d{1,3}[\s.-]?\d{5,8}\b/, reason: "numero di telefono" },
  { re: /\b(?:whatsapp|telegram|signal|instagram|facebook|tiktok|snapchat|messenger)\b/i, reason: "app di messaggistica o social" },
  // ---- richieste di identità ----
  { re: /\bcome ti chiami\b|\bqual(?:e| è) il tuo nome\b|\bil tuo nome\b|\btuo nome (?:e|ed) cognome\b|\bmi dici (?:come )?ti chiami\b/i, reason: "richiesta di identità" },
  { re: /\bnome (?:e|ed) cognome\b|\bil cognome\b|\bche cognome\b|\bcome ti chiami\b|\bchi sei (?:tu|davvero)\b/i, reason: "richiesta di identità" },
  { re: /\brecapito\b|\btelefon(?:o|are|ami)\b|\bcellular(?:e|e di)\b|\bnumero (?:di telefono|privato)\b/i, reason: "richiesta di recapito" },
  { re: /\bcontattami\b|\bcontattarmi\b|\b scrivimi (?:in )?privato\b|\bin privato\b|\bci sentiamo\b|\bci vediamo\b|\bincontriamoci\b|\bdove abiti\b/i, reason: "invito al contatto diretto" },
  // ---- dati personali di terzi ----
  { re: /\bchi (?:è|e') il proprietario\b|\bil nome del proprietario\b|\bcome si chiama il proprietario\b|\bnome (?:e|ed) cognome del proprietario\b/i, reason: "dato personale di terzi" },
  { re: /\bchi (?:è|e') l['’]amministratore\b|\bil nome dell['’]amministratore\b|\bcome si chiama l['’]amministratore\b|\bil nome dell['’]agenzia\b|\bchi (?:è|e') l['’]agenzia\b/i, reason: "dato personale di terzi" },
  { re: /\bil nome degli? (?:inquilin|vicin|affittuar|resident)i\b|\bnome (?:e|ed) cognome degli? (?:inquilin|vicin|affittuar|resident)i\b|\bchi sono i (?:vicini|inquilini)\b/i, reason: "dato personale di terzi" },
  { re: /\bcodice fiscale\b|\bpartita iva\b/i, reason: "dato identificativo" },
];

/** Analizza il testo: ok false con il motivo del blocco, o ok true.
 *  Mai eccezioni: input qualsiasi → stringa analizzata. */
export function screenContactText(raw: unknown): ScreenResult {
  const text = String(raw ?? "");
  for (const r of RULES) {
    if (r.re.test(text)) return { ok: false, reason: r.reason };
  }
  return { ok: true };
}

/** Messaggio utente uniforme per il blocco, senza rivelare la regola
 *  precisa che ha scattato il controllo. */
export function SCREEN_BLOCK_MESSAGE(reason: string): string {
  return `La domanda non può essere inviata: contiene un elemento bloccato (${reason}). Non si possono chiedere contatti, identità o dati personali di terzi.`;
}
