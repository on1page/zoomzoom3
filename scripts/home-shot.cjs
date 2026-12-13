// Rilegge la home a scroll azzerato: fold 375x667 + desktop + cerca vuota.
// Uso: TOKEN=<token> node scripts/flusso-snellite/home-shot.cjs <cartella-output>
const { chromium } = require("/home/z/my-project/node_modules/playwright-core");
const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const fs = require("fs");

const BASE = "http://localhost:3000";
const OUT = process.argv[2] || "/home/z/my-project/work/snellite/anteprime";
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: "zz_session", value: process.env.TOKEN, url: BASE }]);
  const page = await ctx.newPage();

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

  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".hero-search", { timeout: 15000 });
  await refuseCookies();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  const fold = await page.evaluate(() => {
    const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
    return { search: r(".hero .searchbar"), cta: r("a.btn-hero-cta"), badges: r(".hero-badges"), note: r(".hero-note"), h1: r(".hero h1") };
  });
  console.log("home 375x667 fold:", JSON.stringify(fold));
  await page.screenshot({ path: `${OUT}/01-home-fold@375.png` });
  await page.screenshot({ path: `${OUT}/02-home-full@375.png`, fullPage: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/03-home@1280.png`, fullPage: true });

  await browser.close();
  console.log("OK");
})().catch(e => { console.error("FALLITO:", String(e).slice(0, 400)); process.exit(1); });
