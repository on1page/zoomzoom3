// ZoomZoom — impostazioni applicative modificabili dal back office.
import { db } from "@/lib/db";

export type PremiumPlan = {
  slug: string;      // silver | gold | platinum
  name: string;      // nome pubblico
  days: number;      // giorni Premium concessi
  priceCents: number; // importo in centesimi
};

export type AppSettings = {
  siteName: string;              // nome configurabile (verificare disponibilità marchio)
  adsEnabled: boolean;
  adsClient: string;             // ID client AdSense (vuoto = non attivo)
  minReviews: number;            // soglia dati sufficienti / peso m della formula
  rettificaDays: number;         // finestra rettifica autonoma
  inviteDailyCap: number;        // inviti/giorno per soggetto
  inviteApprovalAbove: number;   // oltre N inviti/giorno serve approvazione
  inviteExpiryDays: number;      // scadenza token invito
  heroTitle: string;
  heroSub: string;
  globalNotice: string;          // mostrata solo in demo (vedi demoMode)
  proofRetentionDays: number;    // retention documenti di verifica
  mapMinAggregate: number;       // soglia minima aggregati zona sulla mappa
  premiumEnabled: boolean;       // Membership Premium: gating recensioni integrali
  premiumDaysPerReview: number;  // giorni Premium per recensione verificata pubblicata
  premiumMaxDays: number;        // cap di accumulo: premiumUntil mai oltre now+questo
  openReviewsEnabled: boolean;   // contributo aperto: recensioni su immobili/zone senza invito
  openReviewsPerDay: number;     // limite anti-abuso: recensioni aperte e nuove schede per utente al giorno
  photosEnabled: boolean;        // foto allegate alle recensioni
  votesEnabled: boolean;         // voti di utilità (pollice su/giù) riservati ai Premium
  // riconoscimento di utilità: punti, badge e ricorsi (ricalcolo periodico)
  utilityEnabled: boolean;
  consulentiEnabled: boolean;    // Consulenti tecnici: iscrizioni e richieste di perizia
  // percorso ② del modello D11: vendita di piani di abbonamento Premium
  // (bonifico tracciato con causale-codice, registrazione staff — K8)
  premiumPlansEnabled: boolean; // acquisto piani attivo
  premiumPlans: PremiumPlan[];  // piani in vendita (modificabili dal back office)
  // percorso ③ del modello D11: indagine professionale dalla ricerca
  periziaBachecaEnabled: boolean; // bacheca di zona per le richieste senza consulente
  bachecaExpiryDays: number;      // giorni prima che una richiesta in bacheca scada
  periziaDeadlineDays: number;   // giorni solari per consegnare la relazione (dal pagamento)
  // K9 (decisione del modello D11, modificabile): il nickname del richiedente
  // resta NASCOSTO al consulente finché non accetta l'incarico
  periziaHideRequesterUntilAccept: boolean;
  platformIban: string;          // IBAN della piattaforma per i pagamenti delle perizie (vuoto = istruzioni generiche)
  paymentInstructions: string;   // istruzioni mostrate all'utente per saldare una richiesta accettata
  // «Chiedi a chi ci ha vissuto»: SPENTO di default, attivabile dal back
  // office. Con l'impostazione spenta il blocco non compare sulla scheda e
  // le API dedicate rispondono 404.
  residentContactEnabled: boolean;
  // retention delle domande/risposte ex residenti (giorni): 0 = illimitata
  residentContactRetentionDays: number;
  // timeline della scheda immobile: la frase «voto medio prima X → dopo Y»
  // compare solo se ogni lato ha almeno N recensioni (default 3)
  timelineMinReviews: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  siteName: "ZoomZoom",
  adsEnabled: false,
  adsClient: "",
  minReviews: 3,
  rettificaDays: 30,
  inviteDailyCap: 5,
  inviteApprovalAbove: 10,
  inviteExpiryDays: 7,
  heroTitle: "Indagini della community su case, zone e servizi della casa",
  // Fase 1 del modello «indagini della community» (D11): il sito non chiede
  // recensioni, offre indagini sugli immobili grazie alla community.
  // «Indagine della community» = nome pubblico del contributo; «recensione»
  // resta il termine delle regole, della moderazione e del percorso invito.
  heroSub: "Un portale indipendente, niente annunci né compravendita: indagini sugli immobili grazie alla community, contributi verificati, prezzi dichiarati e avvertenze esplicite, per scegliere casa senza sorprese.",
  globalNotice: "Istanza dimostrativa: tutti i contenuti di questa istanza sono dati fittizi, eliminabili dal super amministratore.",
  proofRetentionDays: 30,
  mapMinAggregate: 3,
  premiumEnabled: true,
  // 7 giorni dal 26/11/2026 (prima era 30): calibrato sul piano Gold
  // (7 giorni a 5 €) della proposta "indagini della community" — D11/K2.
  premiumDaysPerReview: 7,
  premiumMaxDays: 365,
  openReviewsEnabled: true,
  openReviewsPerDay: 5,
  photosEnabled: true,
  votesEnabled: true,
  // riconoscimento di utilità: premia quanto un contributo aiuta a decidere
  // (mai le stelle, mai il volume); vedi src/lib/server/utility.ts
  utilityEnabled: true,
  consulentiEnabled: true,
  // percorso ② del modello D11 — chi non contribuisce, paga: piani calibrati
  // sul premio per recensione (7 gg = Gold a 5 €, K2)
  premiumPlansEnabled: true,
  premiumPlans: [
    { slug: "silver", name: "Silver", days: 1, priceCents: 100 },
    { slug: "gold", name: "Gold", days: 7, priceCents: 500 },
    { slug: "platinum", name: "Platinum", days: 30, priceCents: 2000 },
  ],
  // percorso ③ del modello D11 — indagine professionale dalla ricerca
  periziaBachecaEnabled: true,
  bachecaExpiryDays: 14,
  periziaDeadlineDays: 7,
  // K9 del modello D11: privacy by default per il richiedente
  periziaHideRequesterUntilAccept: true,
  platformIban: "",
  paymentInstructions: "",
  // «Chiedi a chi ci ha vissuto»: default SPENTO (spec: attivabile dal back office)
  residentContactEnabled: false,
  residentContactRetentionDays: 365,
  timelineMinReviews: 3,
};

// sanifica i piani arrivati dal database (JSON): i valori corrotti o fuori
// limiti vengono scartati; nessun piano valido → si usano i default
export function sanitizePlans(v: unknown): PremiumPlan[] {
  const DEFAULT_PLANS = DEFAULT_SETTINGS.premiumPlans;
  if (!Array.isArray(v)) return DEFAULT_PLANS;
  const out: PremiumPlan[] = [];
  for (const p of v) {
    const slug = String((p as PremiumPlan)?.slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20);
    const name = String((p as PremiumPlan)?.name || "").trim().slice(0, 40);
    const days = Math.round(Number((p as PremiumPlan)?.days));
    const priceCents = Math.round(Number((p as PremiumPlan)?.priceCents));
    if (!slug || !name || !Number.isFinite(days) || days < 1 || days > 3650
      || !Number.isFinite(priceCents) || priceCents < 100 || priceCents > 100_000_00) continue;
    if (out.some(x => x.slug === slug)) continue;
    out.push({ slug, name, days, priceCents });
  }
  return out.length ? out : DEFAULT_PLANS;
}

const SETTINGS_KEY = "app";

let cache: { value: AppSettings; at: number } | null = null;
const TTL = 5000;

export async function getSettings(): Promise<AppSettings> {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  const row = await db.setting.findUnique({ where: { key: SETTINGS_KEY } });
  let value = DEFAULT_SETTINGS;
  if (row) {
    try {
      const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(row.value) as Partial<AppSettings> };
      // i piani sono un array nel JSON: sanificati a ogni lettura (mai valori
      // corrotti o vuoti nel back office o nella vetrina pubblica)
      parsed.premiumPlans = sanitizePlans(parsed.premiumPlans);
      value = parsed;
    } catch { /* valore corrotto: si usano i default */ }
  }
  cache = { value, at: Date.now() };
  return value;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const next: AppSettings = { ...current, ...patch };
  await db.setting.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  });
  cache = { value: next, at: Date.now() };
  return next;
}

export function invalidateSettingsCache() {
  cache = null;
}
