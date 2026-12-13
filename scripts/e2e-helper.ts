// W5 — helper Prisma per il collaudo e2e (account buttati via via, mai dati reali).
// Uso: bun scripts/e2e-helper.ts <comando> [argomenti…]
//   verify <email…>                 → emailVerified = true
//   owner <entityId> <email>        → entity.ownerUserId = utente (per email)
//   make-admin <email>              → role superadmin + emailVerified + 2FA TOTP
//                                     (stampa il segreto base32 dell'account di test)
//   delivery <entityId> <email>     → consegna residentDelivery del destinatario
//   cleanup <e1> <e2> <email…>      → cancella le schede e gli utenti di test, stampa i conteggi
import { PrismaClient } from "@prisma/client";
import { generateTotpSecret, encryptTotpSecret } from "../src/lib/server/totp";

const db = new PrismaClient();
const cmd = process.argv[2];

async function main() {
  switch (cmd) {
    case "verify": {
      const emails = process.argv.slice(3).map(e => e.trim().toLowerCase()).filter(Boolean);
      const r = await db.user.updateMany({ where: { email: { in: emails } }, data: { emailVerified: true } });
      console.log(`verified: ${r.count}`);
      break;
    }
    case "owner": {
      const [entityId, email] = [process.argv[3], process.argv[4].toLowerCase()];
      const u = await db.user.findUnique({ where: { email } });
      if (!u) throw new Error("utente non trovato: " + email);
      await db.entity.update({ where: { id: entityId }, data: { ownerUserId: u.id } });
      console.log(`owner set: entity=${entityId} user=${u.id}`);
      break;
    }
    case "make-admin": {
      const email = process.argv[3].toLowerCase();
      const secret = generateTotpSecret();
      const u = await db.user.update({
        where: { email },
        data: {
          role: "superadmin",
          emailVerified: true,
          totpEnabled: true,
          totpSecretEnc: encryptTotpSecret(secret),
          firstTotpLoginAt: new Date(),
        },
      });
      if (!u) throw new Error("utente non trovato: " + email);
      console.log(secret); // segreto base32 dell'account di collaudo buttato via
      break;
    }
    case "delivery": {
      const [entityId, email] = [process.argv[3], process.argv[4].toLowerCase()];
      const u = await db.user.findUnique({ where: { email } });
      if (!u) throw new Error("utente non trovato: " + email);
      const rows = await db.residentDelivery.findMany({
        where: { recipientId: u.id, question: { entityId } },
        include: { question: { select: { id: true, addressee: true, status: true } } },
      });
      for (const d of rows) {
        console.log(JSON.stringify({
          id: d.id, recipientId: d.recipientId, status: d.status, mode: d.mode,
          notifiedAt: d.notifiedAt?.toISOString() ?? null,
          notifiedEmailAt: d.notifiedEmailAt?.toISOString() ?? null,
          questionId: d.question.id, addressee: d.question.addressee,
        }));
      }
      if (!rows.length) console.log("NONE");
      break;
    }
    case "cleanup": {
      const entityIds = process.argv.slice(3).filter(a => a && !a.includes("@"));
      const emails = process.argv.slice(3).filter(a => a.includes("@")).map(e => e.toLowerCase());
      const ents = await db.entity.deleteMany({ where: { id: { in: entityIds } } });
      const mails = await db.emailLog.deleteMany({ where: { to: { in: emails } } });
      const users = await db.user.deleteMany({ where: { email: { in: emails } } });
      const leftoverQ = await db.residentQuestion.count({
        where: { OR: [{ entity: { id: { in: entityIds } } }, { asker: { email: { in: emails } } }] },
      });
      const leftoverO = await db.creditOrder.count({ where: { user: { email: { in: emails } } } });
      console.log(JSON.stringify({
        entitiesDeleted: ents.count, usersDeleted: users.count, emailsDeleted: mails.count,
        leftoverQuestions: leftoverQ, leftoverOrders: leftoverO,
      }));
      break;
    }
    default:
      throw new Error("comando sconosciuto: " + cmd);
  }
}

main().catch(e => { console.error("HELPER-ERROR:", (e as Error).message); process.exit(1); }).finally(() => db.$disconnect());
