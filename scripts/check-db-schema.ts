// Verifica del database: controlla che le tabelle e le colonne richieste
// dalle ultime ondate esistano davvero, e per ogni mancanza stampa LA CURA
// (db:push in sviluppo SQLite, SQL preciso in produzione Postgres/Supabase).
// Nato dal difetto reale: nel DB locale mancava ZoneCoverage e
// /api/public/zone-context rispondeva 500 (Prisma P2021).
// Uso: bun scripts/check-db-schema.ts
// (usa il DATABASE_URL già configurato: sviluppo SQLite o Postgres, cambia nulla)
import { PrismaClient, Prisma } from "@prisma/client";

const db = new PrismaClient();
let missing = 0;

function remedy(kind: "table" | "column", name: string): string {
  return kind === "table"
    ? `sviluppo SQLite → «bun run db:push»; produzione Postgres/Supabase → crea la tabella ${name} (guarda prisma/migrations-manuali/ o esegui «bunx prisma db push» sul DATABASE_URL di produzione)`
    : `sviluppo SQLite → «bun run db:push»; produzione Postgres/Supabase → ALTER TABLE con la colonna ${name} (script SQL in prisma/migrations-manuali/)`;
}

async function checkTable(label: string, run: () => Promise<unknown>, hint: string) {
  try {
    await run();
    console.log(`OK    tabella ${label}`);
  } catch (e) {
    missing++;
    const err = e as Prisma.PrismaClientKnownRequestError;
    console.log(`MANCA tabella ${label} — ${hint}`);
    console.log(`      errore Prisma: ${err.code ?? "?"} ${err.message.split("\n")[0]}`);
    console.log(`      cura: ${remedy("table", label)}`);
  }
}

async function checkColumn(label: string, table: string, run: () => Promise<unknown>) {
  try {
    await run();
    console.log(`OK    colonna ${label}`);
  } catch (e) {
    missing++;
    const err = e as Prisma.PrismaClientKnownRequestError;
    console.log(`MANCA colonna ${table}.${label} (l'app la usa e va in errore)`);
    console.log(`      errore Prisma: ${err.code ?? "?"} ${err.message.split("\n")[0]}`);
    console.log(`      cura: ${remedy("column", `${table}.${label}`)}`);
  }
}

async function main() {
  const url = process.env.DATABASE_URL || "(da .env)";
  console.log(`Verifica schema sul database: ${url.split("@").pop()?.slice(0, 60) || url}\n`);

  // --- tabelle introdotte dalle ultime ondate ---
  await checkTable("ZoneCoverage", () => db.zoneCoverage.count(),
    "cache delle coperture dei servizi entro 500 m: senza questa tabella la scheda zona/immobile mostra «dato non disponibile» e prima del fix l'endpoint rispondeva 500");
  await checkTable("CreditOrder", () => db.creditOrder.count(),
    "ordini di acquisto dei pacchetti di crediti: senza questa tabella la pagina #/crediti e l'apertura degli ordini vanno in errore");
  await checkTable("BuildingFact", () => db.buildingFact.count(),
    "scheda tecnica («Costruito nel», «Ultimo intervento»): senza questa tabella la scheda tecnica non può né leggere né salvare i dati");
  await checkTable("ResidentDelivery", () => db.residentDelivery.count(),
    "consegne delle domande a chi ci ha vissuto e al proprietario: senza questa tabella le domande non arrivano ai destinatari");
  await checkTable("SubscriptionOrder", () => db.subscriptionOrder.count(),
    "ordini degli abbonamenti Premium (bonifico tracciato)");

  // --- colonne aggiunte nel tempo (P2022 se mancano) ---
  await checkColumn("addressee", "ResidentQuestion",
    () => db.residentQuestion.findFirst({ select: { addressee: true } }));
  await checkColumn("ownerUserId", "Entity",
    () => db.entity.findFirst({ select: { ownerUserId: true } }));
  await checkColumn("totpSecretEnc", "User",
    () => db.user.findFirst({ select: { totpSecretEnc: true } }));

  console.log(missing === 0
    ? "\nTutto a posto: lo schema del database contiene tabelle e colonne richieste."
    : `\n${missing} ${missing === 1 ? "elemento mancante" : "elementi mancanti"}: applica la cura indicata e riesegui questo controllo.`);
}

main()
  .catch(e => { console.error("ERRORE:", (e as Error).message); process.exitCode = 1; })
  .finally(() => db.$disconnect());
