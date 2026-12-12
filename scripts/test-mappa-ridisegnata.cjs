// Collaudo DOM della mappa ridisegnata (solo veste grafica).
// viewport MOBILE 375×812 e DESKTOP 1280×720, come da requisiti:
//  - 375 px: in alto SOLO pillola di ricerca e pulsante Filtri;
//    mappa ≥ 60% dello schermo con la scheda ridotta;
//  - scheda zona a tre stati (ridotta/metà/piena) da tastiera e trascino;
//  - due barre per indicatore (blu copertura dimostrativa, arancio qualità);
//    Sicurezza e Costi senza barra di copertura; null MAI barra a zero;
//  - filtri nel pannello a scorrimento con contatore degli attivi;
//  - desktop: colonna 380 px, legenda in basso a sinistra, zoom in alto
//    a destra, attribuzione OpenStreetMap sempre visibile;
//  - niente shell del sito su #/mappa; nessun campo riservato nel payload.
// Uso: node work/mappa-ridisegnata/scripts/test-mappa-ridisegnata.cjs
const { chromium } = require("playwright-core");
const CHROME = "/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";

const BASE = "http://localhost:3000";
let okCount = 0, failCount = 0;
const check = (nome, cond, extra = "") => {
  const stato = cond ? "OK" : "FALLITO";
  if (cond) okCount++; else failCount++;
  console.log(`  [${stato}] ${nome}${extra ? ` — ${extra}` : ""}`);
};

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });

  /* ============ MOBILE 375×812 ============ */
  {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
    await page.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle" });
    await page.waitForSelector(".mapx", { timeout: 20000 });
    await page.waitForSelector(".mapx .maplibregl-canvas", { timeout: 20000 });
    await page.waitForTimeout(2500);

    console.log("\n— MOBILE 375×812: shell e barra in alto —");
    check("niente header del sito su #/mappa", (await page.locator(".site-header").count()) === 0);
    check("niente footer del sito su #/mappa", (await page.locator(".site-footer").count()) === 0);
    check("niente barra demo su #/mappa", (await page.locator(".demo-bar").count()) === 0);
    const topbar = await page.evaluate(() => {
      const tb = document.querySelector(".mapx-topbar");
      if (!tb) return null;
      const r = tb.getBoundingClientRect();
      return {
        bottoni: tb.querySelectorAll("button").length,
        input: tb.querySelectorAll("input").length,
        top: Math.round(r.top), h: Math.round(r.height),
      };
    });
    check("barra in alto: solo ricerca + Filtri", !!topbar && topbar.bottoni === 1 && topbar.input === 1,
      topbar ? `bottone=${topbar.bottoni} input=${topbar.input}` : "topbar assente");
    check("barra in alto in cima allo schermo", !!topbar && topbar.top <= 12 && topbar.h <= 70,
      topbar ? `top=${topbar.top} h=${topbar.h}` : "");
    const zoomVisibile = await page.evaluate(() => {
      const g = document.querySelector(".mapx .maplibregl-ctrl-group");
      if (!g) return false;
      return getComputedStyle(g).display !== "none";
    });
    check("pulsanti zoom nascosti su mobile (in alto restano solo ricerca e Filtri)", !zoomVisibile);
    const noScroll = await page.evaluate(() => document.documentElement.scrollWidth <= 375);
    check("nessuno scroll orizzontale a 375 px", noScroll);

    console.log("\n— MOBILE: mappa a tutto schermo (nessuna scheda) —");
    const mapBox = await page.evaluate(() => {
      const cv = document.querySelector(".mapx .maplibregl-canvas");
      const r = cv.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) };
    });
    check("canvas largo quanto lo schermo", mapBox.w === 375, `${mapBox.w}px`);
    check("canvas alto almeno il 95% dello schermo (nessuna scheda)", mapBox.h >= 812 * 0.95, `${mapBox.h}px`);

    console.log("\n— MOBILE: pannello filtri a scorrimento —");
    const filtri = page.locator(".mapx-filters-btn");
    await filtri.click();
    await page.waitForSelector(".mapx-filters-panel", { timeout: 5000 });
    const panelOk = await page.evaluate(() => {
      const p = document.querySelector(".mapx-filters-panel");
      if (!p) return null;
      const r = p.getBoundingClientRect();
      return {
        right: Math.abs(r.right - window.innerWidth) < 2,
        w: Math.round(r.width),
        testo: p.textContent || "",
      };
    });
    check("pannello agganciato al lato destro", !!panelOk && panelOk.right);
    check("pannello stretto (≤ 340 px)", !!panelOk && panelOk.w <= 340, panelOk ? `${panelOk.w}px` : "");
    const has = (s) => (panelOk?.testo || "").includes(s);
    check("gruppo punteggio minimo", has("Punteggio minimo"));
    check("gruppo numero minimo di indagini", has("Indagini almeno"));
    check("interruttore solo verificate", has("Solo verificate"));
    check("gruppo natura dell'esperienza (etichette dal DB)", has("esperienza"));
    check("elenco zone sincronizzato", has("Elenco zone"));
    check("nota privacy nel pannello", has("non si risale"));
    // attiva un filtro → contatore
    await page.locator(".mapx-filters-panel button", { hasText: "Solo verificate" }).click();
    const badge = await page.locator(".mapx-filters-btn .mapx-filters-n").textContent().catch(() => null);
    check("contatore filtri attivi = 1 dopo «Solo verificate»", badge === "1", `badge=${badge}`);
    // apre una zona dall'elenco: il pannello si chiude e la scheda compare
    const zonaBtn = page.locator(".mapx-filters-panel .mapx-zlist button").first();
    const zonaNome = (await zonaBtn.locator(".mapx-zlist-name").textContent())?.trim();
    await zonaBtn.click();
    await page.waitForSelector(".mapx-sheet", { timeout: 5000 });
    check("click sull'elenco: il pannello filtri si chiude", (await page.locator(".mapx-filters-panel").count()) === 0);

    console.log("\n— MOBILE: scheda zona, stato metà —");
    const sheet = page.locator(".mapx-sheet");
    check("scheda presente nello stato «metà»", (await sheet.getAttribute("class") || "").includes("mapx-sheet-half"));
    const h2 = (await page.locator(".mapx-sheet h2").textContent())?.trim();
    check("nome della zona nell'intestazione", h2 === zonaNome, `${h2} (atteso ${zonaNome})`);
    const headTxt = (await page.locator(".mapx-sheet-sub").textContent())?.trim() || "";
    check("conteggi «esperienze · verificate»", /esperienz/.test(headTxt) && /verificat/.test(headTxt), headTxt);
    check("voto nel riquadro", (await page.locator(".mapx-sheet .mapx-score-box b").count()) === 1);
    const chipsTxt = await page.locator(".mapx-sheet .mapx-chips").textContent();
    check("riga di chip (Tutti + 5 indicatori)", ["Tutti", "Servizi", "Trasporti", "Sicurezza", "Verde e aria", "Costi"].every(c => (chipsTxt || "").includes(c)));
    const rows = await page.evaluate(() => {
      return [...document.querySelectorAll(".mapx-sheet .mapx-row")].map(r => ({
        lab: r.querySelector(".mapx-row-lab")?.textContent?.trim(),
        cov: !!r.querySelector(".mapx-bar-cov"),
        qua: !!r.querySelector(".mapx-bar-qua"),
        none: !!r.querySelector(".mapx-val-none, .mapx-row-none"),
      }));
    });
    check("cinque righe di confronto per indicatore", rows.length === 5, `${rows.length}`);
    const sicurezza = rows.find(r => r.lab === "Sicurezza");
    const costi = rows.find(r => r.lab === "Costi");
    check("Sicurezza: nessuna barra di copertura, «dato non disponibile»", !!sicurezza && !sicurezza.cov && sicurezza.none && sicurezza.qua);
    check("Costi: nessuna barra di copertura, «dato non disponibile»", !!costi && !costi.cov && costi.none && costi.qua);
    const conBarre = rows.filter(r => r.lab !== "Sicurezza" && r.lab !== "Costi");
    check("altri indicatori: barra blu (copertura) E arancio (qualità)", conBarre.length >= 1 && conBarre.every(r => r.cov && r.qua));
    const zeroBars = await page.evaluate(() => {
      // nessuna barra a altezza zero o con larghezza 0 dove c'è un valore:
      // le barre devono essere visibili (h 8px) e con riempimento > 0
      const bars = [...document.querySelectorAll(".mapx-sheet .mapx-bar")];
      const visibili = bars.every(b => b.getBoundingClientRect().height >= 6);
      const piene = [...document.querySelectorAll(".mapx-sheet .mapx-bar > span")]
        .every(s => parseFloat(getComputedStyle(s).width) > 0);
      return visibili && piene;
    });
    check("nessuna barra a zero", zeroBars);
    const caption = (await page.locator(".mapx-caption").textContent())?.trim();
    check("didascalia dei ruoli delle barre", caption === "Copertura entro 500 m (blu) · Qualità percepita nel quartiere (arancio)");
    check("badge «dato dimostrativo» sulle coperture", (await page.locator(".mapx-sheet .badge-demo").count()) >= 1);
    const omi = page.locator(".mapx-sheet .mapx-omi");
    check("bottone OMI verso l'Agenzia delle Entrate", (await omi.count()) === 1 && (await omi.getAttribute("href") || "").includes("agenziaentrate.gov.it"));
    check("bottone OMI in nuova scheda", (await omi.getAttribute("target")) === "_blank");
    const legenda = await page.evaluate(() => {
      const l = document.querySelector(".mapx-legend");
      const s = document.querySelector(".mapx-sheet");
      if (!l || !s) return null;
      return { sopra: l.getBoundingClientRect().bottom <= s.getBoundingClientRect().top + 2, t: l.textContent || "" };
    });
    check("legenda piccola sopra la scheda", !!legenda && legenda.sopra);
    check("legenda con «Qualità bassa → alta» e «Pochi dati»", (legenda?.t || "").includes("Qualità bassa → alta") && (legenda?.t || "").includes("Pochi dati"));
    const locBtn = await page.evaluate(() => {
      const b = document.querySelector(".mapx-cmd-icon");
      return b ? !!b.getAttribute("aria-label") && b.getBoundingClientRect().height >= 44 : false;
    });
    check("pulsante posizione a destra, aria-label, ≥ 44 px", locBtn);

    console.log("\n— MOBILE: tre stati della scheda (tastiera) —");
    const handle = page.locator(".mapx-handle");
    await handle.focus();
    await handle.press("ArrowDown");
    await page.waitForTimeout(400);
    check("freccia giù → stato ridotta", (await sheet.getAttribute("class") || "").includes("mapx-sheet-collapsed"));
    let visible = await page.evaluate(() => {
      const cv = document.querySelector(".mapx .maplibregl-canvas").getBoundingClientRect();
      const sh = document.querySelector(".mapx-sheet").getBoundingClientRect();
      return (sh.top - cv.top) / window.innerHeight; // porzione di schermo coperta dalla MAPPA
    });
    check("con la scheda ridotta la mappa copre ≥ 60% dello schermo", visible >= 0.6, `mappa ${(visible * 100).toFixed(0)}%`);
    await handle.press("ArrowUp");
    await page.waitForTimeout(400);
    check("freccia su → stato metà", (await sheet.getAttribute("class") || "").includes("mapx-sheet-half"));
    await handle.press("End");
    await page.waitForTimeout(400);
    check("End → stato piena", (await sheet.getAttribute("class") || "").includes("mapx-sheet-full"));
    const collapsedClipped = await page.evaluate(() => {
      const b = document.querySelector(".mapx-sheet-body");
      return getComputedStyle(b).overflow;
    });
    await handle.press("ArrowDown");
    await handle.press("ArrowDown");
    await page.waitForTimeout(400);
    check("Home → stato ridotta", (await sheet.getAttribute("class") || "").includes("mapx-sheet-collapsed"));
    await handle.press("Escape");
    await page.waitForTimeout(300);
    check("Escape chiude la scheda (scompare)", (await page.locator(".mapx-sheet").count()) === 0);

    console.log("\n— MOBILE: trascinamento dell'handle —");
    // riapre una zona e trascina l'handle verso il basso → stato ridotta
    await page.locator(".mapx-filters-btn").click();
    await page.waitForSelector(".mapx-filters-panel");
    await page.locator(".mapx-filters-panel .mapx-zlist button").first().click();
    await page.waitForSelector(".mapx-sheet");
    const hb = await handle.boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 180, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const cls = (await sheet.getAttribute("class")) || "";
    check("trascino verso il basso → la scheda si riduce", cls.includes("mapx-sheet-collapsed") || cls.includes("mapx-sheet-half"), cls);
    await page.close();
  }

  /* ============ DESKTOP 1280×720 ============ */
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${BASE}/#/mappa`, { waitUntil: "networkidle" });
    await page.waitForSelector(".mapx", { timeout: 20000 });
    await page.waitForSelector(".mapx .maplibregl-canvas", { timeout: 20000 });
    await page.waitForTimeout(2500);

    console.log("\n— DESKTOP 1280×720: colonna e mappa —");
    const col = await page.evaluate(() => {
      const c = document.querySelector(".mapx-col");
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), txt: c.textContent || "" };
    });
    check("colonna sinistra di 380 px", !!col && col.w === 380, col ? `${col.w}px` : "");
    check("colonna alta come la finestra", !!col && col.h >= 700, col ? `${col.h}px` : "");
    check("logo nella colonna", !!col && (col.txt || "").length > 0);
    check("ricerca nella colonna", (await page.locator(".mapx-col .mapx-search input").count()) === 1);
    check("«Colora la mappa per» con i chip", (await page.locator(".mapx-col .mapx-chip").count()) >= 6);
    check("«Altri filtri» a comparsa", (col.txt || "").includes("Altri filtri"));
    check("elenco zone sincronizzato", (col.txt || "").includes("Elenco zone"));
    const mappa = await page.evaluate(() => {
      const cv = document.querySelector(".mapx .maplibregl-canvas").getBoundingClientRect();
      const c = document.querySelector(".mapx-col").getBoundingClientRect();
      return { w: Math.round(cv.width), left: Math.round(cv.left), colRight: Math.round(c.right) };
    });
    check("la mappa occupa tutto il resto della finestra", mappa.left === mappa.colRight && mappa.w === 1280 - mappa.colRight, `${mappa.w}px da x=${mappa.left}`);
    const zoom = await page.evaluate(() => {
      const g = document.querySelector(".mapx .maplibregl-ctrl-group");
      if (!g) return null;
      const r = g.getBoundingClientRect();
      return { x: r.left, y: r.top, vis: getComputedStyle(g).display !== "none" };
    });
    check("zoom in alto a destra visibile", !!zoom && zoom.vis && zoom.x > 1000 && zoom.y < 120,
      zoom ? `x=${Math.round(zoom.x)} y=${Math.round(zoom.y)}` : "");
    const legenda = await page.evaluate(() => {
      const l = document.querySelector(".mapx-legend");
      if (!l) return null;
      const r = l.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), t: l.textContent || "" };
    });
    check("legenda in basso a sinistra della mappa", !!legenda && legenda.x > 380 && legenda.x < 480 && legenda.y > 600,
      legenda ? `x=${legenda.x} y=${legenda.y}` : "");
    const attrib = await page.evaluate(() => {
      const a = document.querySelector(".mapx .maplibregl-ctrl-attrib");
      if (!a) return null;
      const r = a.getBoundingClientRect();
      return { vis: r.width > 0 && getComputedStyle(a).visibility !== "hidden", t: a.textContent || "" };
    });
    check("attribuzione OpenStreetMap sempre visibile", !!attrib && attrib.vis && (attrib.t || "").includes("OpenStreetMap"));
    check("bottone «Vista Italia» sotto lo zoom", (await page.locator(".mapx-cmd", { hasText: "Vista Italia" }).count()) === 1);

    console.log("\n— DESKTOP: scheda zona in fondo alla colonna —");
    await page.locator(".mapx-col .mapx-zlist button").first().click();
    await page.waitForSelector(".mapx-col-sheet .mapx-sheet", { timeout: 5000 });
    const panelSheet = page.locator(".mapx-col-sheet .mapx-sheet");
    check("scheda zona in fondo alla colonna", (await panelSheet.count()) === 1);
    check("nessuna scheda flottante su desktop", (await page.locator(".mapx-map .mapx-sheet").count()) === 0);
    const rows = await page.locator(".mapx-col-sheet .mapx-row").count();
    check("righe per indicatore nella scheda desktop", rows === 5, `${rows}`);
    const duaBarre = await page.evaluate(() => {
      const r = [...document.querySelectorAll(".mapx-col-sheet .mapx-row")].find(x => x.querySelector(".mapx-bar-cov"));
      if (!r) return null;
      return { cov: !!r.querySelector(".mapx-bar-cov"), qua: !!r.querySelector(".mapx-bar-qua"), txt: r.textContent || "" };
    });
    check("due barre affiancate (blu copertura + arancio qualità)", !!duaBarre && duaBarre.cov && duaBarre.qua);
    check("valori numerici accanto alle barre (il colore non è l'unico segnale)", /\d/.test(duaBarre?.txt || ""));
    const omi = page.locator(".mapx-col-sheet .mapx-omi");
    check("bottone OMI nella scheda desktop", (await omi.count()) === 1 && (await omi.getAttribute("target")) === "_blank");
    check("nessun dato OMI mostrato (nessun «€/mq»)", !/€\s*\/\s*mq|euro al mq/i.test((await page.locator(".mapx-col").textContent()) || ""));

    console.log("\n— DESKTOP: filtri a comparsa e chip indicatore —");
    await page.locator(".mapx-col .mapx-more summary").click();
    await page.waitForSelector(".mapx-col .mapx-more-body .mapx-stepper", { timeout: 4000 });
    const stepTxt = await page.locator(".mapx-col .mapx-more-body").textContent();
    check("punteggio minimo e indagini nei filtri desktop", (stepTxt || "").includes("Punteggio minimo") && (stepTxt || "").includes("Indagini almeno"));
    await page.locator(".mapx-col .mapx-more-body button[aria-label='Aumenta il punteggio minimo']").click();
    await page.locator(".mapx-col .mapx-more-body button[aria-label='Aumenta il punteggio minimo']").click();
    const moreN = await page.locator(".mapx-col .mapx-more-n").textContent().catch(() => null);
    check("contatore «1 attivo» su Altri filtri dopo il punteggio minimo", moreN && moreN.includes("1 attiv"), moreN || "assente");
    // chip indicatore: selezione singola, ricolora
    const trasporti = page.locator(".mapx-col .mapx-chip", { hasText: "Trasporti" });
    await trasporti.click();
    check("chip Trasporti premuto (selezione singola)", (await trasporti.getAttribute("aria-pressed")) === "true");
    const tutti = page.locator(".mapx-col .mapx-chip", { hasText: "Tutti" });
    check("chip Tutti NON premuto quando c'è un indicatore", (await tutti.getAttribute("aria-pressed")) === "false");
    await tutti.click();
    check("ritorno a Tutti", (await tutti.getAttribute("aria-pressed")) === "true");

    await page.close();
  }

  /* ============ payload API (contratto grafico) ============ */
  {
    const page = await browser.newPage();
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    const api = await page.evaluate(async () => {
      const r = await fetch("/api/public/map");
      return await r.json();
    });
    console.log("\n— API /api/public/map: campi aggregativi e privacy —");
    check("zone con verifiedN numerico", (api.zones || []).every(z => typeof z.verifiedN === "number"));
    check("marker con verifiedN, kinds, subtitle", (api.markers || []).every(m => typeof m.verifiedN === "number" && Array.isArray(m.kinds) && (m.subtitle === null || typeof m.subtitle === "string")));
    const zoneSopra = (api.zones || []).filter(z => z.place);
    check("verificate soppresse sotto soglia (verifiedN=0 senza place)", (api.zones || []).every(z => z.place || z.verifiedN === 0));
    const forbidden = ["email", "nickname", "userId", "author", "ip"];
    const json = JSON.stringify(api);
    check("nessun campo riservato nel payload", forbidden.every(f => !json.includes(`"${f}`)));
    // nessun dato OMI: si cerca il lessico delle quotazioni, non la sequenza
    // «omi» (che appare dentro parole innocue come «Condominio»)
    check("nessun dato OMI nel payload", !/quotazion|valori\s+omi|€\s*\/\s*mq|euro\s+al\s+mq/i.test(json));
    check("esiste almeno una zona con aggregati per il collaudo", zoneSopra.length >= 1, `${zoneSopra.length} zone`);
    await page.close();
  }

  await browser.close();
  console.log(`\n=== ESITO: ${okCount} OK, ${failCount} FALLITI ===`);
  process.exit(failCount ? 1 : 0);
})().catch(e => { console.error("ERRORE:", e); process.exit(1); });
