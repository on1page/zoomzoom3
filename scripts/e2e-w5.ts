// W5 — collaudo e2e dei flussi Wave 1-5 contro http://localhost:3000.
// Esegue: registrazione/login, creazione immobile, scheda tecnica solo-proprietario,
// acquisto crediti (ordine → bonifico registrato dallo staff), domanda al
// proprietario con inoltro immediato, risposta del proprietario, percorso ex
// residenti (recensione + opt-in + domanda con cooldown 30 giorni).
// Ogni account è buttato via: cleanup in finally (cancellazione a cascata).
// Uso: cd /home/z/my-project && bun scripts/e2e-w5.ts
import { execSync } from "node:child_process";
import { currentTotp } from "../src/lib/server/totp";

const BASE = "http://localhost:3000";
const SUFFIX = `zz${Date.now()}`;
const EMAIL_A = `a${SUFFIX}@collaudo-zz.test`;
const EMAIL_B = `b${SUFFIX}@collaudo-zz.test`;
const EMAIL_C = `c${SUFFIX}@collaudo-zz.test`;
const PASSWORD = `Collaudo-${SUFFIX}-W5!`;

type Any = Record<string, any>;
let passed = 0, failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) { passed++; console.log(`PASS  ${name}${detail ? " — " + detail : ""}`); }
  else { failed++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
}

/* ---------- cookie jar manuale (un barattolo per account) ---------- */
class Jar {
  cookies = new Map<string, string>();
  store(res: Response) {
    const list = typeof (res.headers as Any).getSetCookie === "function"
      ? (res.headers as Any).getSetCookie() as string[]
      : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")!] : []);
    for (const c of list) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1));
    }
  }
  header(): string | null {
    return this.cookies.size ? [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ") : null;
  }
}

async function api(jar: Jar | null, method: string, path: string, body?: unknown): Promise<{ status: number; data: Any }> {
  const headers: Record<string, string> = { Origin: BASE };
  const cookie = jar?.header();
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, {
    method, headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  if (jar) jar.store(res);
  const data = (await res.json().catch(() => ({ ok: false, error: "risposta JSON non valida" }))) as Any;
  return { status: res.status, data };
}

function helper(...args: string[]): string {
  return execSync(`bun scripts/e2e-helper.ts ${args.map(a => `"${a}"`).join(" ")}`, {
    cwd: "/home/z/my-project", encoding: "utf8",
  }).trim();
}

/* ---------- stato condiviso tra i passi ---------- */
const jarA = new Jar(), jarB = new Jar(), jarC = new Jar();
let entityId1: string | null = null;
let entityId2: string | null = null;

const REVIEW_TEXT_1 = "Abbiamo vissuto in questo appartamento per tre anni: gli spazi sono ampi e luminosi e la zona è comoda ai servizi. Il rumore dal cortile la sera è l'aspetto più fastidioso, mentre la caldaia ha sempre funzionato senza interventi urgenti.";
const REVIEW_TEXT_2 = "Ho abitato qui due anni in affitto: la casa è ben esposta e silenziosa di notte, l'amministrazione del condominio è puntuale con le pulizie delle scale. Lo stabile è datato ma le parti comuni sono tenute con cura.";

type Step = [string, () => Promise<void>];
const steps: Step[] = [];

/* 1 — registrazione A e B */
steps.push(["1. registrazione A e B (API register)", async () => {
  for (const [tag, email] of [["A", EMAIL_A], ["B", EMAIL_B]] as const) {
    const r = await api(null, "POST", "/api/auth/register", {
      email, nickname: `Collaudo ${tag} ${SUFFIX}`, password: PASSWORD, terms: true, hp: "",
    });
    ok(`1. register ${tag} → ok`, r.data.ok === true, r.data.ok ? "" : String(r.data.error || r.status));
  }
  const out = helper("verify", EMAIL_A, EMAIL_B);
  ok("1. emailVerified=true via Prisma (A,B)", out.includes("verified: 2"), out);
}]);

/* 2 — login A e B */
steps.push(["2. login A e B (cookie zz_session)", async () => {
  for (const [tag, email, jar] of [["A", EMAIL_A, jarA], ["B", EMAIL_B, jarB]] as const) {
    const r = await api(jar, "POST", "/api/auth/login", { email, password: PASSWORD, hp: "" });
    ok(`2. login ${tag} → ok`, r.data.ok === true, r.data.ok ? "" : String(r.data.error || r.status));
  }
  ok("2. cookie di sessione presente per A", jarA.cookies.has("zz_session"));
  ok("2. cookie di sessione presente per B", jarB.cookies.has("zz_session"));
}]);

/* 3 — bootstrap: pacchetti crediti */
steps.push(["3. bootstrap: settings.creditPacks", async () => {
  const r = await api(null, "GET", "/api/public/bootstrap");
  const packs: Any[] = r.data?.settings?.creditPacks || [];
  ok("3. bootstrap → ok", r.data.ok === true);
  ok("3. almeno 1 pacchetto di crediti", packs.length >= 1,
    packs.length ? `slugs: ${packs.map(p => p.slug).join(", ")}` : "nessun pacchetto");
}]);

/* 4 — A crea l'immobile; B diventa proprietario */
steps.push(["4. A crea l'immobile 1, B rivendica (ownerUserId via Prisma)", async () => {
  const r = await api(jarA, "POST", "/api/entities", {
    address: "Via del Collaudo", streetNumber: "99",
    zone: { name: "Milano", province: "Milano", region: "Lombardia", lat: 45.4642, lng: 9.19 },
    geo: { lat: 45.4642, lng: 9.19 },
  });
  ok("4. POST /api/entities → ok", r.data.ok === true, r.data.ok ? "" : String(r.data.error || r.status));
  entityId1 = r.data.entity?.id ?? null;
  ok("4. entityId catturato", !!entityId1, `id=${entityId1}`);
  if (!entityId1) return;
  const out = helper("owner", entityId1, EMAIL_B);
  ok("4. entity.ownerUserId = utente B", out.startsWith("owner set:"), out);
}]);

/* 5 — scheda pubblica anonima */
steps.push(["5. scheda pubblica anonima: isOwner=false, hasOwner=true", async () => {
  const r = await api(null, "GET", `/api/public/entity/${entityId1}`);
  ok("5. GET /api/public/entity → ok", r.data.ok === true, r.data.ok ? "" : String(r.data.error || r.status));
  const isOwner = r.data.technical?.isOwner;
  const hasOwner = r.data.residentContact?.hasOwner;
  ok("5. technical.isOwner === false (anonimo)", isOwner === false, `isOwner=${isOwner}`);
  ok("5. residentContact.hasOwner === true", hasOwner === true, `hasOwner=${hasOwner}`);
}]);

/* 6 — dati tecnici solo proprietario */
steps.push(["6. scheda tecnica: dichiara il SOLO proprietario", async () => {
  const rB = await api(jarB, "POST", "/api/entity/technical", {
    action: "declare", entityId: entityId1, kind: "construction-year", year: 1992,
  });
  ok("6. B (proprietario) dichiara construction-year 1992 → ok", rB.data.ok === true,
    rB.data.ok ? `fact: ${rB.data.fact?.year} ${rB.data.fact?.status}` : String(rB.data.error));
  const rA = await api(jarA, "POST", "/api/entity/technical", {
    action: "declare", entityId: entityId1, kind: "last-intervention", year: 2021, label: "Serramenti e caldaia",
  });
  const err = String(rA.data.error || "");
  ok("6. A (non proprietario) BLOCCATO con errore «proprietario»",
    rA.data.ok === false && /proprietario/i.test(err), `error="${err.slice(0, 90)}"`);
}]);

/* 7 — acquisto crediti: ordine → staff registra il bonifico */
steps.push(["7. acquisto crediti (ordine CRE- → superadmin paga → saldo 1)", async () => {
  const s0 = await api(jarA, "GET", "/api/me/credits");
  ok("7. saldo iniziale di A = 0", s0.data.balance === 0, `balance=${s0.data.balance}`);
  const order = await api(jarA, "POST", "/api/me/credits", { packSlug: "singolo" });
  const o = order.data.order;
  ok("7. ordine aperto pending con causale CRE-", order.data.ok === true && String(o?.code || "").startsWith("CRE-"),
    `code=${o?.code} status=${o?.status}`);
  const orderId: string | null = o?.id ?? null;
  ok("7. orderId catturato", !!orderId);

  // staff C: registrazione API → superadmin + 2FA via Prisma → login admin
  const regC = await api(null, "POST", "/api/auth/register", {
    email: EMAIL_C, nickname: `Staff W5 ${SUFFIX}`, password: PASSWORD, terms: true, hp: "",
  });
  ok("7. register staff C → ok", regC.data.ok === true, regC.data.ok ? "" : String(regC.data.error));
  const secret = helper("make-admin", EMAIL_C);
  ok("7. C promosso superadmin con 2FA", /^[A-Z2-7]{16,}$/.test(secret), "TOTP attivato via Prisma");
  const loginC = await api(jarC, "POST", "/api/admin/login", {
    email: EMAIL_C, password: PASSWORD, code: currentTotp(secret), hp: "",
  });
  ok("7. login staff C su /api/admin/login (password+TOTP)", loginC.data.ok === true,
    loginC.data.ok ? "" : String(loginC.data.error || loginC.status));
  ok("7. cookie amministrativo presente per C", jarC.cookies.has("zz_admin_session"));

  const pay = await api(jarC, "POST", "/api/admin/action", {
    action: "creditOrder.pay", id: orderId, paymentRef: "CRO-TEST",
  });
  ok("7. superadmin registra il bonifico (creditOrder.pay)", pay.data.ok === true,
    pay.data.ok ? `status=${pay.data.status} credits=${pay.data.credits}` : String(pay.data.error));

  const s1 = await api(jarA, "GET", "/api/me/credits");
  const hist: Any[] = s1.data.history || [];
  const ord1: Any | undefined = (s1.data.orders || []).find((x: Any) => x.id === orderId);
  ok("7. saldo di A = 1 dopo l'acquisto", s1.data.balance === 1, `balance=${s1.data.balance}`);
  ok("7. ordine status=paid", ord1?.status === "paid", `status=${ord1?.status}`);
  ok("7. movimento «purchase» nel registro", hist.some(h => h.kind === "purchase"),
    hist.map(h => `${h.kind}:${h.amount}`).join(", "));
}]);

/* 8 — domanda al proprietario con inoltro immediato */
steps.push(["8. A chiede al PROPRIETARIO → consegna notificata subito", async () => {
  const q = await api(jarA, "POST", "/api/resident-contact", {
    action: "question", entityId: entityId1, band: 0,
    text: "Com'è la caldaia? Avete fatto interventi recenti?", addressee: "owner",
  });
  ok("8. domanda al proprietario → ok, 1 credito consumato", q.data.ok === true && q.data.credits === 0,
    q.data.ok ? `crediti residui=${q.data.credits}` : String(q.data.error || q.status));
  const rows = helper("delivery", entityId1, EMAIL_B).split("\n").filter(l => l.startsWith("{"));
  const d = rows.map(l => JSON.parse(l)).find((x: Any) => x.addressee === "owner");
  ok("8. consegna a B creata (residentDelivery)", !!d, d ? `deliveryId=${d.id} mode=${d.mode}` : "nessuna consegna");
  ok("8. notifiedEmailAt IMPOSTATO (inoltro immediato)", !!d?.notifiedEmailAt,
    `notifiedEmailAt=${d?.notifiedEmailAt ?? "null"}`);
}]);

/* 9 — il proprietario risponde */
steps.push(["9. B risponde → A vede la risposta con ruolo «proprietario»", async () => {
  const inbox = await api(jarB, "GET", "/api/resident-contact/inbox");
  ok("9. GET inbox B → ok", inbox.data.ok === true, inbox.data.ok ? "" : String(inbox.data.error));
  const dels: Any[] = inbox.data.deliveries || [];
  const target = dels.find(d => d.question?.addressee === "owner" && d.question?.text?.includes("caldaia"));
  ok("9. domanda visibile nella casella di B (subito, senza attese)", !!target,
    target ? `deliveryId=${target.id}` : `consegne: ${dels.length}`);
  if (!target) return;
  const ans = await api(jarB, "POST", "/api/resident-contact", {
    action: "answer", deliveryId: target.id, text: "La caldaia è del 2019, consumi ok.", publishOnCard: true,
  });
  ok("9. B risponde (publishOnCard) → ok", ans.data.ok === true, ans.data.ok ? "" : String(ans.data.error));
  const mine = await api(jarA, "GET", "/api/resident-contact/mine");
  const qs: Any[] = mine.data.questions || [];
  const q1 = qs.find(x => x.addressee === "owner" && x.text.includes("caldaia"));
  ok("9. domanda di A status=answered", q1?.status === "answered", `status=${q1?.status}`);
  ok("9. risposta con role=proprietario", q1?.answers?.[0]?.role === "proprietario",
    `role=${q1?.answers?.[0]?.role}`);
}]);

/* 10 — percorso ex residenti: recensione + opt-in + cooldown + seconda scheda */
steps.push(["10. ex residenti: opt-in, cooldown 30gg, seconda scheda ok", async () => {
  // A compra il pacchetto 5
  const order = await api(jarA, "POST", "/api/me/credits", { packSlug: "pack-5" });
  const orderId: string | null = order.data.order?.id ?? null;
  ok("10. ordine pack-5 aperto", order.data.ok === true && String(order.data.order?.code || "").startsWith("CRE-"),
    `code=${order.data.order?.code}`);
  const pay = await api(jarC, "POST", "/api/admin/action", { action: "creditOrder.pay", id: orderId, paymentRef: "CRO-TEST-5" });
  ok("10. staff registra il bonifico pack-5", pay.data.ok === true, pay.data.ok ? `credits=${pay.data.credits}` : String(pay.data.error));
  const s5 = await api(jarA, "GET", "/api/me/credits");
  ok("10. saldo di A = 5", s5.data.balance === 5, `balance=${s5.data.balance}`);

  // B pubblica un'indagine sulla scheda 1 e si dichiara disponibile
  const rev1 = await api(jarB, "POST", "/api/reviews", {
    entityId: entityId1, experienceKind: "Abitazione in affitto", score: 7,
    pros: "Spazi luminosi", cons: "Rumori dal cortile", text: REVIEW_TEXT_1, honesty: true, hp: "",
  });
  ok("10. B pubblica l'indagine sulla scheda 1", rev1.data.ok === true, rev1.data.ok ? "" : String(rev1.data.error));
  const opt1 = await api(jarB, "POST", "/api/resident-contact", { action: "availability", entityId: entityId1, optIn: true });
  ok("10. B opt-in sulla scheda 1", opt1.data.ok === true, opt1.data.ok ? "" : String(opt1.data.error));

  // A ha GIÀ chiesto sulla scheda 1 → cooldown 30 giorni deve BLOCCARE
  const blocked = await api(jarA, "POST", "/api/resident-contact", {
    action: "question", entityId: entityId1, band: 0, text: "Com'era vivere lì? Rumori di notte?", addressee: "residents",
  });
  ok("10. domanda residents sulla STESSA scheda bloccata dal cooldown (comportamento corretto)",
    blocked.data.ok === false && /già fatto una domanda|30 giorni/i.test(String(blocked.data.error || "")),
    `error="${String(blocked.data.error || "").slice(0, 80)}" (status ${blocked.status})`);

  // seconda scheda: A la crea, B recensisce e fa opt-in
  const ent2 = await api(jarA, "POST", "/api/entities", {
    address: "Via del Collaudo", streetNumber: "101",
    zone: { name: "Milano", province: "Milano", region: "Lombardia", lat: 45.4642, lng: 9.19 },
    geo: { lat: 45.4642, lng: 9.19 },
  });
  entityId2 = ent2.data.entity?.id ?? null;
  ok("10. A crea l'immobile 2", ent2.data.ok === true && !!entityId2, `id=${entityId2}`);
  const rev2 = await api(jarB, "POST", "/api/reviews", {
    entityId: entityId2, experienceKind: "Abitazione in affitto", score: 8,
    pros: "Appartamento silenzioso", cons: "Sparte comuni datate", text: REVIEW_TEXT_2, honesty: true, hp: "",
  });
  ok("10. B pubblica l'indagine sulla scheda 2", rev2.data.ok === true, rev2.data.ok ? "" : String(rev2.data.error));
  const opt2 = await api(jarB, "POST", "/api/resident-contact", { action: "availability", entityId: entityId2, optIn: true });
  ok("10. B opt-in sulla scheda 2", opt2.data.ok === true, opt2.data.ok ? "" : String(opt2.data.error));

  // A chiede agli ex residenti della scheda 2 → ok
  const q2 = await api(jarA, "POST", "/api/resident-contact", {
    action: "question", entityId: entityId2, band: 0, text: "Com'era vivere lì? Rumori di notte?", addressee: "residents",
  });
  ok("10. domanda residents sulla scheda 2 → ok (1 credito)", q2.data.ok === true && q2.data.credits === 4,
    q2.data.ok ? `crediti residui=${q2.data.credits}` : String(q2.data.error || q2.status));
  const rows = helper("delivery", entityId2, EMAIL_B).split("\n").filter(l => l.startsWith("{"));
  const d = rows.map(l => JSON.parse(l)).find((x: Any) => x.addressee === "residents");
  ok("10. consegna a B sulla scheda 2 creata", !!d, d ? `mode=${d.mode} status=${d.status}` : "nessuna consegna");
  ok("10. notifiedEmailAt IMPOSTATO (inoltro immediato)", !!d?.notifiedEmailAt,
    `notifiedEmailAt=${d?.notifiedEmailAt ?? "null"}`);
}]);

/* esecuzione: ogni passo isolato, cleanup in finally */
console.log(`E2E W5 — suffisso ${SUFFIX} (account buttati via via @collaudo-zz.test)`);
try {
  for (const [name, fn] of steps) {
    try {
      await fn();
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name} — eccezione: ${(e as Error).message}`);
    }
  }
} finally {
  try {
    const ids = [entityId1, entityId2].filter(Boolean) as string[];
    const out = helper("cleanup", ...ids, EMAIL_A, EMAIL_B, EMAIL_C);
    const c = JSON.parse(out.split("\n").filter(l => l.startsWith("{")).pop() || "{}");
    ok("11. cleanup: schede e utenti di test cancellati", c.entitiesDeleted === ids.length && c.usersDeleted === 3,
      `eliminate ${c.entitiesDeleted} schede, ${c.usersDeleted} utenti, ${c.emailsDeleted || 0} email; residui: domande=${c.leftoverQuestions} ordini=${c.leftoverOrders}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  11. cleanup — eccezione: ${(e as Error).message}`);
  }
  console.log(`E2E RESULT: ${passed}/${passed + failed} PASS`);
  if (failed) process.exitCode = 1;
}
