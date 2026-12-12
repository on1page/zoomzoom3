// Screenshot della mappa ridisegnata (veste grafica): mobile 375×812 e
// desktop 1280×720, come da riferimenti allegati.
// Uso: node work/mappa-ridisegnata/scripts/shot-mappa-ridisegnata.cjs
const { chromium } = require("playwright-core");
const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const fs = require("fs");

const BASE = "http://localhost:3000";
const OUT = "/home/z/my-project/work/mappa-ridisegnata/anteprime";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME });

  const refuseCookies = async (page) => {
    const refuse = page.locator("button", { hasText: /Rifiuta i non essenziali/i });
    if (await refuse.count()) { await refuse.first().click().catch(() => {}); await page.waitForTimeout(400); }
  };

  /* ---- MOBILE 375×812 ---- */
  const mob = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
  let page = await mob.newPage();
  await page.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle" });
  await refuseCookies(page);
  await page.waitForSelector(".mapx .maplibregl-canvas", { timeout: 20000 });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/01-mobile-base.png` });

  // pannello filtri aperto
  await page.locator(".mapx-filters-btn").click();
  await page.waitForSelector(".mapx-filters-panel");
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/02-mobile-filtri.png` });
  await page.locator(".mapx-filters-close").click();

  // scheda zona a metà
  await page.locator(".mapx-filters-btn").click();
  await page.waitForSelector(".mapx-filters-panel");
  await page.locator(".mapx-filters-panel .mapx-zlist button").first().click();
  await page.waitForSelector(".mapx-sheet");
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/03-mobile-scheda-meta.png` });

  // scheda piena
  const handle = page.locator(".mapx-handle");
  await handle.focus();
  await handle.press("End");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/04-mobile-scheda-piena.png` });

  // scheda ridotta
  await handle.press("Home");
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/05-mobile-scheda-ridotta.png` });
  await mob.close();

  /* ---- DESKTOP 1280×720 ---- */
  const desk = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page = await desk.newPage();
  await page.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle" });
  await refuseCookies(page);
  await page.waitForSelector(".mapx .maplibregl-canvas", { timeout: 20000 });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/06-desktop-base.png` });

  // filtri a comparsa + zona selezionata dalla colonna (attesa più lunga:
  // i confini comunali ISTAT della regione si scaricano dopo il volo)
  await page.locator(".mapx-col .mapx-more summary").click();
  await page.waitForSelector(".mapx-col .mapx-more-body", { timeout: 4000 });
  await page.locator(".mapx-col .mapx-zlist button").first().click();
  await page.waitForSelector(".mapx-col-sheet .mapx-sheet");
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${OUT}/07-desktop-scheda-filtri.png` });

  // chip indicatore attivo (Trasporti)
  await page.locator(".mapx-col .mapx-chip", { hasText: "Trasporti" }).click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/08-desktop-indicatore-trasporti.png` });

  await desk.close();
  await browser.close();
  console.log("Screenshot scritti in", OUT);
})().catch(e => { console.error("ERRORE:", e); process.exit(1); });
