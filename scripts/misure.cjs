// Verifiche di misura: barra «Passo 4 di 4» al 100%, sovrapposizioni della
// carta extra aperta (viewport reale, non fullPage), spaziature della searchbar
// home su 375px, header di PhotoInput dentro il bordo della carta.
// Uso: TOKEN=<token> node scripts/flusso-snellite/misure.cjs
const { chromium } = require("/home/z/my-project/node_modules/playwright-core");
const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";

const BASE = "http://localhost:3000";
const OUT = "/home/z/my-project/work/snellite/anteprime";

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await ctx.addCookies([{ name: "zz_session", value: process.env.TOKEN, url: BASE }]);
  const page = await ctx.newPage();
  const log = (...a) => console.log(" ", ...a);

  // wizard fino al passo 4 con la seconda scheda «Via dei Mille» (vimodrone)
  await page.goto(`${BASE}/#/recensione`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".rw-search input[type='search']", { timeout: 20000 });
  try { await page.evaluate(() => { const b = Array.from(document.querySelectorAll(".cookie-banner button")).find(x => /Rifiuta/i.test(x.textContent || "")); if (b) b.click(); }); } catch { }
  await page.fill(".rw-search input[type='search']", "Via dei Mille");
  await page.waitForSelector(".rw-results .pick-card", { timeout: 12000 });
  await page.waitForTimeout(400);
  const cards = await page.$$eval(".rw-results .pick-card", els => els.map(e => (e.querySelector(".pick-title") || {}).textContent || ""));
  log("carte trovate:", JSON.stringify(cards));
  // evita la scheda già recensita dall'utente uitest (melzo): prendi la prima
  // che non l'ha già — con i dati attuali è la vimodrone (indice 0)
  const idx = cards.findIndex(t => t === "Via dei Mille 15");
  const target = 0;
  log(`uso la carta n.${target}:`, cards[target]);
  await page.evaluate((i) => { document.querySelectorAll(".rw-results .pick-card")[i].click(); }, target);
  const after = await page.evaluate(() => ({ radios: document.querySelectorAll(".rw-radio").length, body: (document.querySelector(".rw") || {}).textContent?.slice(0, 120) }));
  log("dopo il click:", JSON.stringify(after));
  await page.waitForSelector(".rw-radio", { timeout: 10000 });
  await page.click(".rw-radio >> nth=0");
  await page.click(".rw-actions .btn");
  await page.waitForSelector(".rw-rate");
  await page.click(".rw-rate button >> nth=1");
  await page.click(".rw-chip >> nth=0");
  await page.click(".rw-actions .btn");
  await page.waitForSelector(".rw-text");
  await page.fill(".rw-text", "Appartamento spacious e luminoso, conduzione onesta: l'ho lasciato solo per lavoro. La posizione è comoda ai servizi e i vicini sono sempre stati rispettosi e cordiali con noi.");
  await page.waitForSelector(".rw-countrow .zz-count.ok");
  await page.click(".rw-chip >> nth=0");
  await page.click(".rw-actions .btn");
  await page.waitForSelector(".rw-sum");
  await page.waitForTimeout(600); // fine transizione barra

  // 1) riempimento della barra al passo 4
  const bar = await page.evaluate(() => {
    const barEl = document.querySelector(".rw-bar");
    const span = document.querySelector(".rw-bar > span");
    return { barW: barEl.getBoundingClientRect().width, spanW: span.getBoundingClientRect().width, label: document.querySelector(".rw-step-label").textContent };
  });
  log("barra:", JSON.stringify(bar), `→ ${Math.round((bar.spanW / bar.barW) * 100)}%`);

  // 2) carta admin aperta: nessuna sovrapposizione col pulsante sticky (viewport reale)
  await page.click(".rw-suggest .btn");
  await page.waitForTimeout(400);
  const overlap = await page.evaluate(() => {
    const btn = document.querySelector(".rw-actions .btn").getBoundingClientRect();
    const label = document.getElementById("am-text").getBoundingClientRect();
    const chips = [...document.querySelectorAll(".rw-suggest-body .rw-chip")].map(e => e.getBoundingClientRect());
    const lastChip = chips[chips.length - 1];
    return {
      btnBottom: Math.round(btn.bottom), lastChipBottom: Math.round(lastChip.bottom),
      sticky: getComputedStyle(document.querySelector(".rw-actions")).position,
      textareaVisibleInViewport: label.top < innerHeight,
      viewportH: innerHeight,
    };
  });
  log("sovapposizione carta extra:", JSON.stringify(overlap));
  await page.screenshot({ path: `${OUT}/15-passo4-extra-aperta@375.png` }); // viewport, non fullPage

  // 3) doppio clear nel campo ricerca (nativo nascosto?) — torna al passo 1
  await page.click(".rw-back");
  await page.waitForTimeout(300);
  await page.click(".rw-back");
  await page.waitForTimeout(300);
  await page.click(".rw-back");
  await page.waitForTimeout(300);
  const clearButtons = await page.evaluate(() => {
    const inp = document.querySelector(".rw-search input[type='search']");
    return { customX: !!document.querySelector(".rw-x"), inputType: inp?.type };
  });
  log("clear ricerca:", JSON.stringify(clearButtons));

  // 4) home: spaziature searchbar su 375 + controlli mappa dentro il viewport
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.waitForSelector(".hero .searchbar", { timeout: 15000 });
  await page.waitForTimeout(900);
  const home = await page.evaluate(() => {
    const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
    const input = box(".hero .searchbar input"), select = box(".hero .searchbar select"), btn = box(".hero .searchbar .btn"), cta = box(".rw-search") ? null : box("a.btn-hero-cta");
    const gaps = input && select ? select.l - input.r : null;
    // controlli mappa dentro viewport?
    const zoomIn = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "+" && b.closest(".map-wrap"));
    const gps = [...document.querySelectorAll("button")].find(b => /GPS/i.test(b.textContent) && b.closest(".map-wrap"));
    return { input, select, btn, cta, gapInputSelect: gaps, zoomIn: zoomIn ? box("x") : null, zoomInRect: zoomIn ? JSON.parse(JSON.stringify(zoomIn.getBoundingClientRect())) : null, gpsRect: gps ? JSON.parse(JSON.stringify(gps.getBoundingClientRect())) : null, vw: innerWidth };
  });
  log("home searchbar/mappa:", JSON.stringify(home));
  await page.screenshot({ path: `${OUT}/01-home-fold@375.png` });

  await browser.close();
  console.log("OK");
})().catch(e => { console.error("FALLITO:", String(e).slice(0, 500)); process.exit(1); });
