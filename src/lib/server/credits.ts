// ZoomZoom — registro dei crediti per le domande agli ex residenti.
// Nessuna integrazione di pagamento in questa fase: concessione (staff),
// consumo (una domanda = un credito) e rimborso automatico. Il saldo è la
// somma dei movimenti; ogni movimento ha un riferimento tracciato.
import { db } from "@/lib/db";

/** Saldo crediti di un utente (somma dei movimenti). */
export async function creditBalance(userId: string): Promise<number> {
  const agg = await db.creditEntry.aggregate({
    where: { userId },
    _sum: { amount: true },
  });
  return agg._sum.amount ?? 0;
}

/** Concessione dal back office (o da script demo): +N crediti con nota. */
export async function grantCredits(p: { userId: string; amount: number; note: string; refType?: string; refId?: string }): Promise<number> {
  const amount = Math.min(1000, Math.max(1, Math.trunc(p.amount)));
  await db.creditEntry.create({
    data: { userId: p.userId, kind: "grant", amount, note: p.note.slice(0, 200), refType: p.refType || "admin", refId: p.refId ?? null },
  });
  return creditBalance(p.userId);
}

/** Consumo di un credito per una domanda (1 credito). Atomi con la
 *  domanda: si chiama dentro la transazione di creazione. */
export async function consumeCreditForQuestion(p: { userId: string; questionId: string; createdAt: Date }): Promise<boolean> {
  const balance = await creditBalance(p.userId);
  if (balance < 1) return false;
  await db.creditEntry.create({
    data: { userId: p.userId, kind: "consume", amount: -1, refType: "resident-question", refId: p.questionId, note: "Domanda a chi ci ha vissuto", createdAt: p.createdAt },
  });
  return true;
}

/** Rimborso automatico del credito di una domanda scaduta senza risposte.
 *  Idempotente: se esiste già il movimento di rimborso per la domanda, non
 *  fa nulla e restituisce false. */
export async function refundCreditForQuestion(p: { userId: string; questionId: string }): Promise<boolean> {
  const already = await db.creditEntry.findFirst({
    where: { refType: "resident-question", refId: p.questionId, kind: "refund" },
    select: { id: true },
  });
  if (already) return false;
  await db.creditEntry.create({
    data: { userId: p.userId, kind: "refund", amount: 1, refType: "resident-question", refId: p.questionId, note: "Nessuna risposta entro 7 giorni: credito restituito" },
  });
  return true;
}

/** Ultimi movimenti del registro per un utente (area personale e back office). */
export async function creditHistory(userId: string, take = 20) {
  return db.creditEntry.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take,
  });
}
