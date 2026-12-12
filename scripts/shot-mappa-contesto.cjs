// Collaudo della mappa: maschera grigio scuro fuori Italia, punti per area
// visibile, scheda zona con copertura reale dall'endpoint del contesto.
// Uso: node work/mappa-contesto-reale/scripts/shot-mappa-contesto.cjs
// (con il dev server attivo su http://localhost:3000)
const { chromium } = require("playwright-core");
const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const fs = require("fs");

const BASE = "http://localhost:3000";
const OUT = "/home/z/my-project/work/mappa-contesto-reale/anteprime";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME });

  const refuseCookies = async (page) => {
    const refuse = page.locator("button", { hasText: /Rifiuta i non essenziali/i });
    if (await refuse.count()) { await refuse.first().click().catch(() => {}); await page.waitForTimeout(400); }
  };

  /* ---- DESKTOP 1280×720 ---- */
  const desk = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  let page = await desk.newPage();
  await page.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle" });
  await refuseCookies(page);
  await page.waitForSelector(".mapx .maplibregl-canvas", { timeout: 20000 });
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/01-desktop-vista-italia.png` });

  // volo su Milano dall'elenco zone (la prima con aggregati): zoom 12 con
  // i confini comunali ISTAT e i PUNTI IMMOBILE caricati per area visibile
  await page.locator(".mapx-col .mapx-zlist button").first().click();
  await page.waitForSelector(".mapx-col-sheet .mapx-sheet", { timeout: 8000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/03-desktop-milano-punti.png` });

  // scheda zona aperta: la copertura arriva dall'endpoint del contesto; se
  // l'importazione Overpass non riesce (rete del collaudo) la scheda mostra
  // «dato non disponibile» con fonte e nota dichiarate — degrado onesto,
  // mai un valore di fantasia
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${OUT}/04-desktop-scheda-zona.png` });

  // chip indicatore Trasporti: il territorio si ricolora
  await page.locator(".mapx-col .mapx-chip", { hasText: "Trasporti" }).first().click().catch(() => {});
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/05-desktop-indicatore.png` });
  await desk.close();

  /* ---- MOBILE 375×812 ---- */
  const mob = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
  page = await mob.newPage();
  await page.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle" });
  await refuseCookies(page);
  await page.waitForSelector(".mapx .maplibregl-canvas", { timeout: 20000 });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/06-mobile-base.png` });
  await page.locator(".mapx-filters-btn").click();
  await page.waitForSelector(".mapx-filters-panel");
  await page.locator(".mapx-filters-panel .mapx-zlist button").first().click();
  await page.waitForSelector(".mapx-sheet");
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${OUT}/07-mobile-scheda.png` });
  await mob.close();

  await browser.close();
  console.log("screenshot:", fs.readdirSync(OUT).join(", "));
})();
