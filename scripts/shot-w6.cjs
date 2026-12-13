// W6 — solo lo shot «home con query digitata» (variante minimale di shot-w5.cjs):
//   home-search-1280.png  ricerca "Milano" nella hero, suggerimenti aperti,
//   1280x900. Sovrascrive il file esistente in scripts/shots/.
// Uso: dev server attivo su :3000 → node scripts/shot-w6.cjs (o bun)
const { chromium } = require("playwright-core");

const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const BASE = "http://localhost:3000";
const OUT = "/home/z/my-project/scripts/shots";

(async () => {
  const fs = require("fs");
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME });
  const CONSENT = { name: "zz_consent", value: encodeURIComponent(JSON.stringify({ technical: true, statistics: true, marketing: false, v: 1 })), url: BASE };
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await desk.addCookies([CONSENT]);
  const page = await desk.newPage();
  await page.goto(`${BASE}/#/`, { waitUntil: "networkidle" });
  await page.waitForSelector(".hero-search input", { timeout: 15000 });
  await page.type(".hero-search input", "Milano", { delay: 90 });
  await page.waitForTimeout(1500); // suggerimenti
  await page.screenshot({ path: `${OUT}/home-search-1280.png`, type: "jpeg", quality: 75 });
  console.log("scattata home-search-1280.png");
  await browser.close();
})();
