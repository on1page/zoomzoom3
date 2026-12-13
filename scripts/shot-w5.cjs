// W5 — anteprime dei flussi verificati (JPEG ~q75, nomi richiesti dal piano):
//   1. home-1280.png        home 1280x900 (hero + mappa)
//   2. home-search-1280.png ricerca "Milano" nella hero (suggerimenti aperti)
//   3. scheda-1280.png      scheda immobile con ≥2 indagini: «Scheda tecnica»
//                           (Valori tecnici) + blocco «Come è stato vissuto»
//   4. scheda-375.png       stessa scheda a 390x844, intera (full page)
//   5. crediti-1280.png     #/crediti da ospite (pacchetti + avviso di login)
//   6. home-375.png         home a 390x844
// Uso: dev server attivo su :3000 → bun scripts/shot-w5.cjs (o node)
const { chromium } = require("playwright-core");

const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const BASE = "http://localhost:3000";
const OUT = "/home/z/my-project/scripts/shots";

(async () => {
  const fs = require("fs");
  fs.mkdirSync(OUT, { recursive: true });
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient();

  // scheda immobile pubblicata con almeno 2 indagini pubbliche (solo id e nome)
  const ents = await db.entity.findMany({
    where: { categoryId: "immobile", status: "published", reviews: { some: { status: "published" } } },
    select: {
      id: true, name: true,
      _count: { select: { reviews: { where: { status: "published" } } } },
    },
    orderBy: { reviews: { _count: "desc" } },
    take: 40,
  });
  const target = ents.find(e => e._count.reviews >= 2);
  if (!target) throw new Error("nessun immobile pubblicato con almeno 2 indagini");
  console.log("scheda scelta:", target.id, "|", target.name, "| indagini pubbliche:", target._count.reviews);
  await db.$disconnect();

  const browser = await chromium.launch({ executablePath: CHROME });
  const CONSENT = { name: "zz_consent", value: encodeURIComponent(JSON.stringify({ technical: true, statistics: true, marketing: false, v: 1 })), url: BASE };
  const shoot = (page, name, opts = {}) =>
    page.screenshot({ path: `${OUT}/${name}`, type: "jpeg", quality: 75, ...opts })
      .then(() => console.log("scattata", name));

  /* ---- 1) home 1280x900 ---- */
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await desk.addCookies([CONSENT]);
  {
    const page = await desk.newPage();
    await page.goto(`${BASE}/#/`, { waitUntil: "networkidle" });
    await page.waitForSelector("section.hero", { timeout: 15000 });
    await page.waitForTimeout(1800); // mappa/hero
    await shoot(page, "home-1280.png");
    await page.close();
  }

  /* ---- 2) ricerca nella hero: "Milano" con suggerimenti ---- */
  {
    const page = await desk.newPage();
    await page.goto(`${BASE}/#/`, { waitUntil: "networkidle" });
    await page.waitForSelector(".hero-search input", { timeout: 15000 });
    await page.type(".hero-search input", "Milano", { delay: 90 });
    await page.waitForTimeout(1500); // suggerimenti
    await shoot(page, "home-search-1280.png");
    await page.close();
  }

  /* ---- 3) scheda immobile 1280x900: Scheda tecnica + Come è stato vissuto ---- */
  {
    const page = await desk.newPage();
    await page.goto(`${BASE}/#/scheda/${target.id}`, { waitUntil: "networkidle" });
    await page.waitForSelector("section[aria-label='Scheda tecnica']", { timeout: 15000 });
    await page.waitForTimeout(1500); // recensioni e timeline
    // allinea la scheda tecnica poco sotto il bordo: nel riquadro entrano
    // sia «Scheda tecnica» (Valori tecnici) sia «Come è stato vissuto»
    await page.evaluate(() => {
      const el = document.querySelector("section[aria-label='Scheda tecnica']");
      if (el) window.scrollBy(0, Math.max(0, el.getBoundingClientRect().top - 16));
    });
    await page.waitForTimeout(500);
    await shoot(page, "scheda-1280.png");
    await page.close();
  }

  /* ---- 4) stessa scheda a 390x844, pagina intera ---- */
  const mob = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mob.addCookies([CONSENT]);
  {
    const page = await mob.newPage();
    await page.goto(`${BASE}/#/scheda/${target.id}`, { waitUntil: "networkidle" });
    await page.waitForSelector("section[aria-label='Scheda tecnica']", { timeout: 15000 });
    await page.waitForTimeout(1500);
    await shoot(page, "scheda-375.png", { fullPage: true });
    await page.close();
  }

  /* ---- 5) #/crediti da ospite (pacchetti + avviso di login) ---- */
  {
    const page = await desk.newPage();
    await page.goto(`${BASE}/#/crediti`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    await shoot(page, "crediti-1280.png");
    await page.close();
  }

  /* ---- 6) home 390x844 ---- */
  {
    const page = await mob.newPage();
    await page.goto(`${BASE}/#/`, { waitUntil: "networkidle" });
    await page.waitForSelector("section.hero", { timeout: 15000 });
    await page.waitForTimeout(1800);
    await shoot(page, "home-375.png");
    await page.close();
  }

  await browser.close();
  console.log("anteprime in", OUT);
})();
