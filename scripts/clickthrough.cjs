// Collaudo del wizard recensione in 4 passi (v4, grafica di riferimento) +
// home snella: click-through completo su mobile 375 e desktop 1280.
// Uso: TOKEN=<token> node scripts/flusso-snellite/clickthrough.cjs <cartella-output>
const { chromium } = require("/home/z/my-project/node_modules/playwright-core");
const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const fs = require("fs");

const BASE = "http://localhost:3000";
const TOKEN = process.env.TOKEN;
const OUT = process.argv[2] || "/home/z/my-project/work/snellite/anteprime";
fs.mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log(" ", ...a);

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: "zz_session", value: TOKEN, url: BASE }]);
  const page = await ctx.newPage();
  page.on("pageerror", e => log("[pageerror]", String(e).slice(0, 200)));
  page.on("console", m => { if (m.type() === "error") log("[console.error]", m.text().slice(0, 200)); });

  const refuseCookies = async () => {
    try {
      await page.waitForFunction(() => !!document.querySelector(".cookie-banner button"), null, { timeout: 6000 });
      await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll(".cookie-banner button")).find(x => /Rifiuta/i.test(x.textContent || ""));
        if (b) b.click();
      });
      await page.waitForTimeout(500);
    } catch { }
  };

  /* ---------- WIZARD: mobile 375x812 ---------- */
  await page.goto(`${BASE}/#/recensione`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".rw-search input[type='search']", { timeout: 20000 });
  await refuseCookies();

  // Passo 1 — Dove
  log("passo 1: ricerca «Via dei Mille»");
  await page.fill(".rw-search input[type='search']", "Via dei Mille");
  await page.waitForSelector(".rw-results .pick-card", { timeout: 12000 });
  await page.screenshot({ path: `${OUT}/10-passo1-ricerca@375.png` });
  await page.click(".rw-results .pick-card >> nth=0");
  await page.waitForSelector(".rw-radio", { timeout: 8000 });
  const qText = await page.textContent(".rw-q");
  log("  domanda rapporto:", qText);
  await page.screenshot({ path: `${OUT}/11-passo1-rapporto@375.png` });
  await page.click(".rw-radio >> nth=0");
  await page.click(".rw-actions .btn");
  await page.waitForSelector(".rw-rate", { timeout: 8000 });

  // Passo 2 — Esperienza (voto 2 = negativo, chip «bad»)
  log("passo 2: voto 2 + 2 motivi");
  await page.click(".rw-rate button >> nth=1"); // «2»
  await page.waitForSelector(".rw-chip", { timeout: 5000 });
  const chips1 = await page.$$eval(".rw-chip", els => els.map(e => e.textContent.trim()));
  log("  chip visibili:", chips1.join(", "));
  await page.screenshot({ path: `${OUT}/12-passo2-esperienza@375.png` });
  await page.click(".rw-chip >> nth=0");
  await page.click(".rw-chip >> nth=1");
  await page.click(".rw-actions .btn");
  await page.waitForSelector(".rw-text", { timeout: 8000 });

  // Passo 3 — Racconta (testo 100+ e un pro)
  log("passo 3: testo + pro");
  const racconto = "Ho vissuto due anni in questo appartamento: la caldaia ha richiesto tre interventi in inverno e il condominio non ha mai votato i lavori necessari. Le spese sono salite due volte senza spiegazioni chiare in assemblea.";
  await page.fill(".rw-text", racconto);
  await page.waitForSelector(".rw-countrow .zz-count.ok", { timeout: 5000 });
  const chips2 = await page.$$eval(".rw-chip", els => els.map(e => e.textContent.trim()));
  log("  chip pro:", chips2.join(", "));
  await page.click(".rw-chip >> nth=0");
  await page.screenshot({ path: `${OUT}/13-passo3-racconta@375.png` });
  await page.click(".rw-actions .btn");
  await page.waitForSelector(".rw-sum", { timeout: 8000 });

  // Passo 4 — Quasi fatto
  log("passo 4: riepilogo e suggerimenti");
  await page.screenshot({ path: `${OUT}/14-passo4-quasi-fatto@375.png`, fullPage: false });
  const sug = await page.$$eval(".rw-suggest-head .t", els => els.map(e => e.textContent.trim()));
  log("  carte suggerimento:", sug.join(" | "));
  // apri la prima carta extra se c'è
  const addBtn = await page.$(".rw-suggest .btn");
  if (addBtn) {
    await addBtn.click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/15-passo4-extra-aperta@375.png`, fullPage: true });
    // rimuovi la carta: la lasciamo vuota ma aperta blocca la pubblicazione
    const rm = await page.$(".rw-suggest-body .link");
    if (rm) await rm.click();
    await page.waitForTimeout(300);
  }
  // dichiara onestà e pubblica
  const checks = await page.$$(".checkline input[type='checkbox']");
  if (checks.length) await checks[0].check();
  await page.screenshot({ path: `${OUT}/16-passo4-pronta@375.png` });
  await page.click(".rw-actions .btn");
  await page.waitForFunction(() => /Recensione pubblicata/.test(document.body.textContent || ""), null, { timeout: 15000 });
  log("  pubblicata OK");
  await page.screenshot({ path: `${OUT}/17-pubblicata@375.png` });

  /* ---------- HOME: mobile fold + desktop ---------- */
  await page.goto(`${BASE}/#/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".hero-search", { timeout: 15000 });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.waitForTimeout(700);
  const fold = await page.evaluate(() => {
    const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
    return { search: r(".hero .searchbar"), cta: r(".hero .hero-cta, a.btn-hero-cta"), badges: r(".hero-badges"), note: r(".hero-note") };
  });
  log("home 375x667 fold:", JSON.stringify(fold));
  await page.screenshot({ path: `${OUT}/01-home-fold@375.png` });
  await page.screenshot({ path: `${OUT}/02-home-full@375.png`, fullPage: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/03-home@1280.png`, fullPage: true });

  /* ---------- CERCA: stato vuoto con giorni Premium corretti ---------- */
  await page.goto(`${BASE}/#/cerca?q=zzzz-non-esiste`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!document.querySelector(".alert, .method-box"), null, { timeout: 15000 });
  await page.waitForTimeout(900);
  const emptyMsg = await page.evaluate(() => (document.querySelector(".alert") || {}).textContent || "");
  log("stato vuoto ricerca:", emptyMsg.trim().replace(/\s+/g, " ").slice(0, 200));
  await page.screenshot({ path: `${OUT}/04-cerca-vuota@1280.png` });

  await browser.close();
  console.log("OK — screenshot in", OUT);
})().catch(e => { console.error("FALLITO:", String(e).slice(0, 500)); process.exit(1); });
