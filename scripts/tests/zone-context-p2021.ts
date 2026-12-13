// Collaudo del fix zone-context: riproduce l'ambiente dell'utente
// (tabella ZoneCoverage ASSENTE dal database) e confronta il comportamento
// del vecchio zone-context.ts (pacchetto «mappa-contesto-reale», quello
// presente nel repo dell'utente) con quello nuovo (degradazione onesta).
// Uso: cd /home/z/my-project && bun scripts/tests/zone-context-p2021.ts
// (il server dev su :3000 deve essere in esecuzione)
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://localhost:3000";
const ZONES = ["laveno-mombello", "serramanna"];
const FILE = "src/lib/server/zone-context.ts";
const NEW_SRC = "/tmp/zone-context-NUOVO.ts";
const OLD_SRC = "/tmp/zone-context-VECCHIO.ts";

function curlStatus(zone: string): { status: number; body: string } {
  const out = execSync(
    `curl -s -o /tmp/zc-body.json -w "%{http_code}" --max-time 60 "${BASE}/api/public/zone-context?zone=${zone}"`,
    { encoding: "utf8" },
  ).trim();
  const body = execSync("cat /tmp/zc-body.json", { encoding: "utf8" }).slice(0, 400);
  return { status: Number(out), body };
}

async function main() {
  console.log("== preparazione: backup del database e rimozione della tabella ZoneCoverage ==");
  execSync("cp db/custom.db db/custom.db.zonefix-backup");
  await db.$executeRawUnsafe('DROP TABLE IF EXISTS "ZoneCoverage"');
  console.log("   tabella ZoneCoverage rimossa (ambiente dell'utente ricreato)\n");

  // salva la versione NUOVA e prepara la VECCHIA (quella del pacchetto mappa)
  execSync(`cp ${FILE} ${NEW_SRC}`);
  execSync(`git show b21028a:src/lib/server/zone-context.ts > ${OLD_SRC}`);

  console.log("== VECCHIO codice (quello nel repo dell'utente): deve riprodurre il 500 ==");
  execSync(`cp ${OLD_SRC} ${FILE}`);
  for (const z of ZONES) {
    const r = curlStatus(z); // il primo giro ricompila la route
    const r2 = curlStatus(z);
    console.log(`   ${z}: HTTP ${r2.status}${r2.status === 500 ? "  <-- BUG RIPRODOTTO" : ""}`);
    if (r2.status === 500) console.log(`      body: ${r2.body}`);
  }

  console.log("\n== NUOVO codice (fix): stesso database SENZA tabella, mai un 500 ==");
  execSync(`cp ${NEW_SRC} ${FILE}`);
  for (const z of ZONES) {
    const r = curlStatus(z); // ricompila
    const r2 = curlStatus(z);
    const ok200 = r2.status === 200;
    const hasNote = r2.body.includes("importazione non riuscita");
    console.log(`   ${z}: HTTP ${r2.status}${ok200 ? " (degradazione onesta)" : "  <-- ANCORA KO"}${ok200 && hasNote ? ", nota «importazione non riuscita» presente" : ""}`);
    if (!ok200) { console.log(`      body: ${r2.body}`); process.exitCode = 1; }
  }

  console.log("\n== ripristino: tabella ricreata e database originale ==");
  execSync("cp db/custom.db.zonefix-backup db/custom.db");
  execSync("rm -f db/custom.db.zonefix-backup");
  console.log("   database ripristinato, tabella ZoneCoverage di nuovo presente");
}

main()
  .catch(e => { console.error("ERRORE:", e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
