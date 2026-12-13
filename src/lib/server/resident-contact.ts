// ZoomZoom — «Chiedi a chi ci ha vissuto»: chi cerca casa pone una domanda
// agli ex residenti che si sono resi disponibili (recensione pubblicata
// sulla scheda + opt-in). Tutto il blocco sta dietro l'impostazione
// residentContactEnabled (default SPENTA): le rotte rispondono 404 quando
// è spenta.
//
// PRIVACY STRUTTURALE:
//   - chi chiede non vede MAI quanti destinatari ci sono in ciascuna fascia
//     (e nessuna API li espone);
//   - chi risponde non vede chi ha chiesto; chi ha chiesto non vede chi ha
//     ricevuto né chi ha risposto (solo l'etichetta del ruolo);
//   - il legame risposta-utente resta lato server e non compare in nessuna
//     API; lo staff vi accede solo per moderazione, con audit.
// Le regole pure (fasce, consegna, rimborsi) stanno in resident-rules.ts.
import { db } from "@/lib/db";
import { getSettings } from "./settings";
import { sendMail } from "./mailer";
import { creditBalance, creditHistory, refundCreditForQuestion } from "./credits";
import { screenContactText, SCREEN_BLOCK_MESSAGE } from "./text-screen";
import {
  ANSWER_MAX_CHARS, QUESTION_MAX_CHARS, RESPOND_WINDOW_DAYS, sanitizeBand, parseExperienceEndYear,
  inResidentBand, deliveryModeFor, answerRoleFor, groupedNotifyAt, cooldownActive, shouldRefund,
} from "./resident-rules";

export const SITE_BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "";

/* ----------Registro delle residenze ---------- */

/** Ex residenti disponibili su una scheda: utenti con recensione
 *  pubblicata + opt-in. Ritorna per ciascuno l'anno dell'esperienza
 *  (per le fasce), se l'esperienza è verificata e il tipo dichiarato
 *  (per l'etichetta di ruolo). Esclude asker e chi lo ha bloccato. */
async function availableRecipients(entityId: string, band: number, excludeUserId: string | null, excludeBlockedBy: string | null) {
  const optedIn = await db.residentAvailability.findMany({
    where: { entityId, optIn: true },
    select: { userId: true },
  });
  const ids = [...new Set(optedIn.map(o => o.userId))];
  if (!ids.length) return [] as Array<{ userId: string; verified: boolean; endYear: number | null; kind: string | null; authorCategory: string | null }>;
  const [reviews, blockers] = await Promise.all([
    db.review.findMany({
      where: { entityId, status: "published", userId: { in: ids } },
      select: { userId: true, verified: true, authorCategory: true, experience: { select: { period: true, kind: true } } },
    }),
    excludeBlockedBy
      ? db.residentBlock.findMany({ where: { blockedUserId: excludeBlockedBy }, select: { userId: true } })
      : Promise.resolve([] as Array<{ userId: string }>),
  ]);
  const blocked = new Set(blockers.map(b => b.userId));
  // una riga per utente: preferisce l'esperienza verificata
  const byUser = new Map<string, { userId: string; verified: boolean; endYear: number | null; kind: string | null; authorCategory: string | null }>();
  for (const r of reviews) {
    if (r.userId === excludeUserId || blocked.has(r.userId)) continue;
    const endYear = parseExperienceEndYear(r.experience?.period ?? null);
    const prev = byUser.get(r.userId);
    if (!prev || (r.verified && !prev.verified)) {
      byUser.set(r.userId, { userId: r.userId, verified: r.verified, endYear, kind: r.experience?.kind ?? null, authorCategory: r.authorCategory });
    }
  }
  const currentYear = new Date().getUTCFullYear();
  return [...byUser.values()].filter(r => inResidentBand(r.endYear, band, currentYear));
}

/** Ruoli collegati all'edificio che impediscono di fare domande su di esso:
 *  proprietario della scheda, soggetto verificato della scheda, chi
 *  amministra (titolare della scheda amministratore collegata) e chi ha
 *  scritto un'indagine su questo edificio dichiarando il ruolo di
 *  proprietario, agenzia o amministratore. */
export async function hasRoleOnEntity(userId: string, entityId: string): Promise<boolean> {
  const [ent, links, myReviews] = await Promise.all([
    db.entity.findUnique({ where: { id: entityId }, select: { ownerUserId: true, status: true } }),
    db.entityLink.findMany({
      where: { fromEntityId: entityId, kind: "amministra" },
      include: { toEntity: { select: { ownerUserId: true, status: true } } },
      take: 20,
    }),
    db.review.findMany({ where: { entityId, userId }, select: { authorCategory: true, status: true }, take: 5 }),
  ]);
  if (!ent || ent.status !== "published") return true; // scheda non valida: nessuna domanda
  if (ent.ownerUserId === userId) return true;
  const user = await db.user.findUnique({ where: { id: userId }, select: { subjectEntityId: true } });
  if (user?.subjectEntityId === entityId) return true;
  if (links.some(l => l.toEntity.status === "published" && l.toEntity.ownerUserId === userId)) return true;
  if (myReviews.some(r => r.status === "published" && ["proprietario", "agenzia", "amministratore"].includes(r.authorCategory || ""))) return true;
  return false;
}

/* ---------- Riepilogo pubblico per il blocco sulla scheda ---------- */

export type ResidentSummary = {
  availableCount: number | null; // visibile solo se almeno 3
  someAvailable: boolean;
  verifiedCount: number | null;  // visibile solo con il conteggio
  publishedAnswers: Array<{ id: string; role: string; text: string }>;
  myCredits: number | null;
  myReviewCount: number;
  myOptIn: boolean;
  askHint: { roleBlocked: boolean; cooldown: boolean; lowCredits: boolean };
};

/** Riepilogo del blocco sulla scheda immobile. null quando la funzione è
 *  spenta o la scheda non è un immobile (il blocco non compare). */
export async function residentSummaryForEntity(
  entityId: string,
  userId: string | null,
): Promise<ResidentSummary | null> {
  const settings = await getSettings();
  if (!settings.residentContactEnabled) return null;
  const ent = await db.entity.findUnique({ where: { id: entityId }, select: { categoryId: true, status: true } });
  if (!ent || ent.status !== "published" || ent.categoryId !== "immobile") return null;

  const recipients = await availableRecipients(entityId, 0, null, null);
  const availableCount = recipients.length;
  const verifiedCount = recipients.filter(r => r.verified).length;

  const publishedAnswers = await db.residentAnswer.findMany({
    where: { question: { entityId, hiddenAt: null }, publishOnCard: true, hiddenAt: null },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { id: true, role: true, text: true },
  });

  let myCredits: number | null = null;
  let myReviewCount = 0;
  let myOptIn = false;
  let askHint = { roleBlocked: false, cooldown: false, lowCredits: false };
  if (userId) {
    const [balance, myReviews, lastMine] = await Promise.all([
      creditBalance(userId),
      db.review.count({ where: { entityId, userId, status: "published" } }),
      db.residentQuestion.findFirst({
        where: { entityId, askerId: userId },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }),
    ]);
    myCredits = balance;
    myReviewCount = myReviews;
    if (myReviewCount > 0) {
      const avail = await db.residentAvailability.findUnique({
        where: { userId_entityId: { userId, entityId } },
        select: { optIn: true },
      });
      myOptIn = !!avail?.optIn;
    }
    // la scheda è pubblica: il controllo ruolo costa poco e non espone nulla
    const [roleBlocked, cooldown] = await Promise.all([
      hasRoleOnEntity(userId, entityId),
      Promise.resolve(cooldownActive(lastMine?.createdAt ?? null)),
    ]);
    askHint = { roleBlocked, cooldown, lowCredits: balance < 1 };
  }

  return {
    availableCount: availableCount >= 3 ? availableCount : null,
    someAvailable: availableCount > 0,
    verifiedCount: availableCount >= 3 ? verifiedCount : null,
    publishedAnswers,
    myCredits,
    myReviewCount,
    myOptIn,
    askHint,
  };
}

/* ---------- Creazione della domanda ---------- */

export type CreateQuestionResult =
  | { ok: true; credits: number }
  | { ok: false; error: string; code?: number };

export async function createQuestion(p: {
  userId: string;
  entityId: string;
  band: unknown;
  text: unknown;
}): Promise<CreateQuestionResult> {
  const settings = await getSettings();
  if (!settings.residentContactEnabled) return { ok: false, error: "Funzione non attiva su questa piattaforma.", code: 404 };

  const band = sanitizeBand(p.band);
  if (band == null) return { ok: false, error: "Scegli una fascia temporale (ultimi 3, 5, 10 anni oppure tutti)." };

  const text = String(p.text || "").trim();
  if (text.length < 20) return { ok: false, error: `La domanda è troppo breve: scrivi almeno 20 caratteri (max ${QUESTION_MAX_CHARS}).` };
  if (text.length > QUESTION_MAX_CHARS) return { ok: false, error: `La domanda supera il limite di ${QUESTION_MAX_CHARS} caratteri.` };
  const screen = screenContactText(text);
  if (!screen.ok) return { ok: false, error: SCREEN_BLOCK_MESSAGE(screen.reason) };

  const ent = await db.entity.findUnique({ where: { id: p.entityId }, select: { id: true, status: true, categoryId: true } });
  if (!ent || ent.status !== "published" || ent.categoryId !== "immobile") {
    return { ok: false, error: "Scheda non trovata.", code: 404 };
  }

  if (await hasRoleOnEntity(p.userId, p.entityId)) {
    return { ok: false, error: "Hai un ruolo collegato a questo edificio (proprietario, agenzia, amministratore o soggetto verificato): non puoi fare domande su di esso.", code: 403 };
  }

  const lastMine = await db.residentQuestion.findFirst({
    where: { entityId: p.entityId, askerId: p.userId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (cooldownActive(lastMine?.createdAt ?? null)) {
    return { ok: false, error: "Hai già fatto una domanda su questo edificio: la prossima sarà possibile dopo 30 giorni.", code: 429 };
  }

  const balance = await creditBalance(p.userId);
  if (balance < 1) {
    return { ok: false, error: "Non hai crediti disponibili: la domanda consuma un credito. I crediti sono assegnati dall'amministrazione della piattaforma.", code: 402 };
  }

  const recipients = await availableRecipients(p.entityId, band, p.userId, p.userId);
  const mode = deliveryModeFor(recipients.length);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + RESPOND_WINDOW_DAYS * 86400000);
  const notifyAt = groupedNotifyAt(createdAt);

  // atomica: domanda + consegne + consumo del credito
  const question = await db.$transaction(async (tx) => {
    const q = await tx.residentQuestion.create({
      data: { entityId: p.entityId, askerId: p.userId, bandYears: band, text, status: "open", expiresAt, createdAt },
    });
    if (recipients.length) {
      await tx.residentDelivery.createMany({
        data: recipients.map(r => ({
          questionId: q.id, recipientId: r.userId, mode, status: "pending", notifiedAt: notifyAt, createdAt,
        })),
      });
    }
    await tx.creditEntry.create({
      data: { userId: p.userId, kind: "consume", amount: -1, refType: "resident-question", refId: q.id, note: "Domanda a chi ci ha vissuto", createdAt },
    });
    return q;
  });

  // il conteggio dei destinatari NON viene mai comunicato a chi chiede
  const credits = await creditBalance(p.userId);
  return { ok: true, credits };
}

/* ---------- Disponibilità a rispondere (registro con opt-in) ---------- */

export async function setAvailability(p: { userId: string; entityId: string; optIn: boolean }): Promise<{ ok: boolean; error?: string }> {
  const ent = await db.entity.findUnique({ where: { id: p.entityId }, select: { id: true, categoryId: true, status: true } });
  if (!ent || ent.status !== "published" || ent.categoryId !== "immobile") return { ok: false, error: "Scheda non trovata." };
  const myReview = await db.review.findFirst({
    where: { entityId: p.entityId, userId: p.userId, status: "published" },
    select: { id: true },
  });
  if (!myReview) return { ok: false, error: "Puoi dichiararti disponibile solo sulle schede dove hai pubblicato un'indagine." };
  await db.residentAvailability.upsert({
    where: { userId_entityId: { userId: p.userId, entityId: p.entityId } },
    create: { userId: p.userId, entityId: p.entityId, optIn: !!p.optIn },
    update: { optIn: !!p.optIn },
  });
  return { ok: true };
}

/* ---------- Lato destinatario: casella ---------- */

export async function inboxForUser(userId: string) {
  await sweepExpiredQuestions();
  await sweepDueNotifications(userId);
  const now = new Date();
  const deliveries = await db.residentDelivery.findMany({
    where: { recipientId: userId, notifiedAt: { lte: now }, question: { hiddenAt: null } },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      question: {
        select: {
          id: true, text: true, bandYears: true, status: true, expiresAt: true,
          answers: { where: { responderId: userId, hiddenAt: null }, select: { id: true, text: true, publishOnCard: true, createdAt: true } },
        },
      },
    },
  });
  // registro delle residenze: le schede immobile con una mia indagine e lo
  // stato di disponibilità a rispondere
  const myReviews = await db.review.findMany({
    where: { userId, status: "published", entity: { categoryId: "immobile", status: "published" } },
    orderBy: { createdAt: "desc" },
    select: { entity: { select: { id: true, name: true } } },
    take: 40,
  });
  const entityIds = [...new Set(myReviews.map(r => r.entity.id))];
  const availability = await db.residentAvailability.findMany({
    where: { userId, entityId: { in: entityIds } },
    select: { entityId: true, optIn: true },
  });
  const optInByEntity = new Map(availability.map(a => [a.entityId, a.optIn]));
  return {
    deliveries: deliveries.map(d => ({
      id: d.id,
      mode: d.mode,
      status: d.status,
      question: {
        id: d.question.id,
        text: d.question.text,
        band: d.question.bandYears,
        status: d.question.status,
        expiresAt: d.question.expiresAt.toISOString(),
        myAnswers: d.question.answers.map(a => ({ id: a.id, text: a.text, publishOnCard: a.publishOnCard, createdAt: a.createdAt.toISOString() })),
      },
    })),
    availability: myReviews
      .filter((r, i, arr) => arr.findIndex(x => x.entity.id === r.entity.id) === i)
      .map(r => ({ entityId: r.entity.id, name: r.entity.name, optIn: !!optInByEntity.get(r.entity.id) })),
  };
}

/* ---------- Lato chiedente: le mie domande ---------- */

export async function mineForUser(userId: string) {
  await sweepExpiredQuestions();
  const now = new Date();
  const [questions, credits, history, receivedPending] = await Promise.all([
    db.residentQuestion.findMany({
      where: { askerId: userId },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        entity: { select: { id: true, name: true } },
        answers: { where: { hiddenAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, role: true, text: true, publishOnCard: true, createdAt: true, reportedAt: true } },
      },
    }),
    creditBalance(userId),
    creditHistory(userId, 12),
    // domande ricevute in attesa (visibili: ritardo maturato) — per il badge
    // del profilo, senza toccare la casella
    db.residentDelivery.count({ where: { recipientId: userId, status: "pending", notifiedAt: { lte: now } } }),
  ]);
  return {
    questions: questions.map(q => ({
      id: q.id,
      entity: q.entity,
      band: q.bandYears,
      text: q.text,
      status: q.status,
      createdAt: q.createdAt.toISOString(),
      expiresAt: q.expiresAt.toISOString(),
      refundedAt: q.refundedAt?.toISOString() ?? null,
      answers: q.answers.map(a => ({
        id: a.id, role: a.role, text: a.text, publishOnCard: a.publishOnCard,
        createdAt: a.createdAt.toISOString(), reported: !!a.reportedAt,
      })),
    })),
    credits,
    receivedPending,
    history: history.map(h => ({ id: h.id, kind: h.kind, amount: h.amount, note: h.note, createdAt: h.createdAt.toISOString() })),
  };
}

/* ---------- Azioni del destinatario ---------- */

async function deliveryForRecipient(deliveryId: string, userId: string) {
  const d = await db.residentDelivery.findUnique({
    where: { id: deliveryId },
    include: { question: { select: { id: true, status: true, hiddenAt: true, askerId: true, entityId: true } } },
  });
  if (!d || d.recipientId !== userId) return null;
  return d;
}

/** Accettazione della proposta (1-2 destinatari): vale solo per quella
 *  singola richiesta. In modalità normale non serve. */
export async function acceptDelivery(userId: string, deliveryId: string): Promise<{ ok: boolean; error?: string }> {
  const d = await deliveryForRecipient(deliveryId, userId);
  if (!d) return { ok: false, error: "Domanda non trovata." };
  if (d.status === "refused" || d.status === "ignored") return { ok: false, error: "La domanda è già stata gestita." };
  if (d.mode !== "proposal") return { ok: true };
  if (d.status === "accepted") return { ok: true };
  if (d.question.hiddenAt) return { ok: false, error: "La domanda non è più disponibile." };
  await db.residentDelivery.update({ where: { id: d.id }, data: { status: "accepted", acceptedAt: new Date() } });
  return { ok: true };
}

export async function refuseDelivery(userId: string, deliveryId: string): Promise<{ ok: boolean; error?: string }> {
  const d = await deliveryForRecipient(deliveryId, userId);
  if (!d) return { ok: false, error: "Domanda non trovata." };
  if (d.status === "refused") return { ok: true };
  await db.residentDelivery.update({ where: { id: d.id }, data: { status: "refused", refusedAt: new Date() } });
  return { ok: true };
}

export async function ignoreDelivery(userId: string, deliveryId: string): Promise<{ ok: boolean; error?: string }> {
  const d = await deliveryForRecipient(deliveryId, userId);
  if (!d) return { ok: false, error: "Domanda non trovata." };
  if (d.status === "ignored") return { ok: true };
  await db.residentDelivery.update({ where: { id: d.id }, data: { status: "ignored", ignoredAt: new Date() } });
  return { ok: true };
}

/** Blocca chi ha chiesto: le domande future di quell'utente non vengono
 *  più consegnate. Rifiuta anche la consegna corrente. */
export async function blockAskerFromQuestion(userId: string, deliveryId: string): Promise<{ ok: boolean; error?: string }> {
  const d = await deliveryForRecipient(deliveryId, userId);
  if (!d) return { ok: false, error: "Domanda non trovata." };
  if (d.question.askerId !== userId) {
    await db.residentBlock.upsert({
      where: { userId_blockedUserId: { userId, blockedUserId: d.question.askerId } },
      create: { userId, blockedUserId: d.question.askerId },
      update: {},
    });
  }
  if (d.status !== "refused") {
    await db.residentDelivery.update({ where: { id: d.id }, data: { status: "refused", refusedAt: new Date() } });
  }
  return { ok: true };
}

/** Risposta privata: visibile solo a chi ha chiesto, con l'etichetta del
 *  ruolo. Il rispondente può scegliere di pubblicarla anche sulla scheda. */
export async function answerQuestion(p: {
  userId: string;
  deliveryId: string;
  text: unknown;
  publishOnCard: unknown;
}): Promise<{ ok: boolean; error?: string }> {
  const d = await deliveryForRecipient(p.deliveryId, p.userId);
  if (!d) return { ok: false, error: "Domanda non trovata." };
  if (d.question.hiddenAt) return { ok: false, error: "La domanda non è più disponibile." };
  if (d.question.status === "closed") return { ok: false, error: "La domanda è stata chiusa dalla moderazione." };
  if (d.status === "refused" || d.status === "ignored") return { ok: false, error: "Hai già gestito questa domanda." };
  if (d.mode === "proposal" && d.status !== "accepted") {
    return { ok: false, error: "Prima accetta la domanda: vale solo per questa tua singola richiesta." };
  }
  const text = String(p.text || "").trim();
  if (text.length < 10) return { ok: false, error: `La risposta è troppo breve (minimo 10 caratteri, massimo ${ANSWER_MAX_CHARS}).` };
  if (text.length > ANSWER_MAX_CHARS) return { ok: false, error: `La risposta supera il limite di ${ANSWER_MAX_CHARS} caratteri.` };
  const screen = screenContactText(text);
  if (!screen.ok) return { ok: false, error: SCREEN_BLOCK_MESSAGE(screen.reason) };

  const myReview = await db.review.findFirst({
    where: { entityId: d.question.entityId, userId: p.userId, status: "published" },
    orderBy: { createdAt: "desc" },
    select: { authorCategory: true, experience: { select: { kind: true } } },
  });
  const role = answerRoleFor(myReview?.experience?.kind ?? null, myReview?.authorCategory ?? null);

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.residentAnswer.create({
      data: { questionId: d.question.id, responderId: p.userId, role, text, publishOnCard: !!p.publishOnCard, createdAt: now },
    });
    await tx.residentQuestion.update({
      where: { id: d.question.id },
      data: { status: "answered", answersCount: { increment: 1 } },
    });
  });

  // notifica a chi ha chiesto: solo l'avviso, la risposta resta nell'area
  // personale (privata, l'etichetta del ruolo è l'unica identità esposta)
  const asker = await db.user.findUnique({ where: { id: d.question.askerId }, select: { email: true } });
  if (asker) {
    void sendMail(
      asker.email,
      "Hai ricevuto una risposta alla tua domanda",
      "Un ex residente ha risposto alla tua domanda: leggila nella tua area personale, sezione «Domande agli ex residenti».",
      SITE_BASE_URL ? [{ label: "Apri le tue domande", href: `${SITE_BASE_URL}/#/domande-residenti` }] : [],
    ).catch(() => {});
  }
  return { ok: true };
}

/* ---------- Segnalazioni (pulsante di segnalazione) ---------- */

export async function reportQuestion(userId: string, deliveryId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const d = await deliveryForRecipient(deliveryId, userId);
  if (!d) return { ok: false, error: "Domanda non trovata." };
  const clean = String(reason || "").trim().slice(0, 300);
  if (clean.length < 10) return { ok: false, error: "Descrivi il problema (almeno 10 caratteri)." };
  await db.residentQuestion.update({
    where: { id: d.question.id },
    data: { reportedReason: clean, reportedAt: new Date() },
  });
  return { ok: true };
}

export async function reportAnswer(userId: string, answerId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const a = await db.residentAnswer.findUnique({
    where: { id: answerId },
    include: { question: { select: { askerId: true, hiddenAt: true } } },
  });
  if (!a || a.question.askerId !== userId) return { ok: false, error: "Risposta non trovata." };
  const clean = String(reason || "").trim().slice(0, 300);
  if (clean.length < 10) return { ok: false, error: "Descrivi il problema (almeno 10 caratteri)." };
  await db.residentAnswer.update({ where: { id: a.id }, data: { reportedReason: clean, reportedAt: new Date() } });
  return { ok: true };
}

/* ---------- Scope periodiche (pigre e da cron) ---------- */

/** Scadenze: le domande aperte oltre i 7 giorni senza risposte diventano
 *  «refunded» e il credito torna a chi ha chiesto (idempotente). */
export async function sweepExpiredQuestions(): Promise<number> {
  const now = new Date();
  const rows = await db.residentQuestion.findMany({
    where: { status: "open", expiresAt: { lte: now } },
    select: { id: true, askerId: true, answersCount: true, expiresAt: true },
    take: 200,
  });
  let refunded = 0;
  for (const q of rows) {
    if (!shouldRefund({ status: "open", answersCount: q.answersCount, expiresAt: q.expiresAt }, now)) continue;
    const ok = await refundCreditForQuestion({ userId: q.askerId, questionId: q.id });
    await db.residentQuestion.update({ where: { id: q.id }, data: { status: "refunded", refundedAt: now } });
    if (ok) {
      refunded++;
      const asker = await db.user.findUnique({ where: { id: q.askerId }, select: { email: true } });
      if (asker) {
        void sendMail(
          asker.email,
          "Domanda scaduta: credito restituito",
          "Nessuna risposta entro 7 giorni: il credito della tua domanda è stato restituito automaticamente.",
        ).catch(() => {});
      }
    }
  }
  return refunded;
}

/** Notifiche con ritardo casuale: quando l'orario raggruppato è arrivato,
 *  invia l'email (una sola volta per consegna). */
export async function sweepDueNotifications(userId?: string): Promise<number> {
  const now = new Date();
  const due = await db.residentDelivery.findMany({
    where: {
      notifiedEmailAt: null,
      notifiedAt: { lte: now },
      ...(userId ? { recipientId: userId } : {}),
      question: { hiddenAt: null },
    },
    include: { recipient: { select: { id: true, email: true } } },
    take: 100,
  });
  let sent = 0;
  for (const d of due) {
    const res = await sendMail(
      d.recipient.email,
      "Qualcuno ti chiede com'era vivere lì",
      "Hai ricevuto una domanda da chi sta valutando una casa dove hai vissuto. Rispondi dall'area personale, sezione «Domande degli ex residenti»: la tua identità resta privata, compare solo l'etichetta «ex inquilino» o «ex residente proprietario».",
      SITE_BASE_URL ? [{ label: "Apri le domande ricevute", href: `${SITE_BASE_URL}/#/domande-residenti` }] : [],
    );
    await db.residentDelivery.update({ where: { id: d.id }, data: { notifiedEmailAt: now } });
    if (res !== "failed") sent++;
  }
  return sent;
}

/** Retention configurabile (0 = illimitata): le conversazioni scadute da
 *  più di N giorni vengono eliminate (risposte incluse, a cascata). */
export async function applyRetention(now = new Date()): Promise<number> {
  const settings = await getSettings();
  const days = Math.max(0, Math.trunc(settings.residentContactRetentionDays));
  if (!days) return 0;
  const cutoff = new Date(now.getTime() - days * 86400000);
  const res = await db.residentQuestion.deleteMany({ where: { expiresAt: { lt: cutoff } } });
  return res.count;
}
