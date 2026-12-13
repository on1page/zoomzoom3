// Fix zone-context + avatar — anteprime automatiche + controllo console.
// Scatta:
//   01-scheda-immobile-zona-copertura-1280.jpg  (scheda Palazzo delle Rondini:
//        card «La zona» con copertura onesta + recensioni, niente 404 avatar)
//   02-mappa-scheda-zona-1280.jpg               (#/mappa, elenco zone → Milano,
//        ZoneSheet con «dato non disponibile» invece dell'errore 500)
// E verifica che durante il caricamento NON compaiano errori console né
// richieste fallite (>= 400) verso /api/public/*: il log finisce in
// scripts/shots/console-fix.log (incluso nel pacchetto come prova).
// Uso: dev server attivo su :3000 → node scripts/shot-fix.cjs (o bun)
const { chromium } = require("playwright-core");

const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const BASE = "http://localhost:3000";
const OUT = "/home/z/my-project/scripts/shots";
const LOG = `${OUT}/console-fix.log`;

(async () => {
  const fs = require("fs");
  fs.mkdirSync(OUT, { recursive: true });
  const log = fs.createWriteStream(LOG);
  const say = line => { console.log(line); log.write(line + "\n"); };
  const browser = await chromium.launch({ executablePath: CHROME });
  const CONSENT = { name: "zz_consent", value: encodeURIComponent(JSON.stringify({ technical: true, statistics: true, marketing: false, v: 1 })), url: BASE };

  const watch = page => {
    const problems = [];
    page.on("console", m => { if (m.type() === "error") problems.push(`console.error: ${m.text()}`); });
    page.on("response", r => {
      if (r.status() >= 400 && r.url().includes("/api/")) problems.push(`HTTP ${r.status()} su ${r.url()}`);
    });
    return problems;
  };

  // ————— 1. scheda immobile (card zona + copertura + recensioni) —————
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx1.addCookies([CONSENT]);
  const p1 = await ctx1.newPage();
  const pr1 = watch(p1);
  await p1.goto(`${BASE}/#/scheda/ent_i_rondini`, { waitUntil: "networkidle", timeout: 30000 });
  await p1.waitForTimeout(1200); // card copertura + recensioni
  await p1.screenshot({ path: `${OUT}/01-scheda-immobile-zona-copertura-1280.jpg`, type: "jpeg", quality: 75 });
  say("[1] scheda immobile scattata");
  say(`[1] problemi console/rete: ${pr1.length ? pr1.join(" | ") : "NESSUNO"}`);
  await ctx1.close();

  // ————— 2. mappa: elenco zone → Milano → ZoneSheet —————
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx2.addCookies([CONSENT]);
  const p2 = await ctx2.newPage();
  const pr2 = watch(p2);
  await p2.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle", timeout: 45000 });
  await p2.locator(".mapx-zlist-name", { hasText: "Milano" }).first().click({ timeout: 20000 });
  await p2.waitForSelector(".mapx-sheet-panel, .mapx-col-sheet .mapx-sheet", { timeout: 20000 });
  await p2.waitForTimeout(1500); // richiesta zone-context + render
  await p2.screenshot({ path: `${OUT}/02-mappa-scheda-zona-1280.jpg`, type: "jpeg", quality: 75 });
  say("[2] mappa + scheda zona scattata");
  say(`[2] problemi console/rete: ${pr2.length ? pr2.join(" | ") : "NESSUNO"}`);
  await ctx2.close();

  log.end();
  await browser.close();
  console.log(`log scritto in ${LOG}`);
})();
