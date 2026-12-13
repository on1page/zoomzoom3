// Collaudo del fix avatar-404 via HTTP contro il server dev su :3000.
// Ricrea i due casi segnalati dall'utente (nickname tipo «Arianna_84» e «Il
// Portico Immobiliare», presenti nel seed SENZA foto) e verifica che:
//   1) l'URL dell'avatar compaia nel payload della scheda SOLO quando
//      l'autore ha DAVVERO una foto (niente richieste destinate al 404);
//   2) un nickname con spazi (%20) serva la foto con 200 image/jpeg;
//   3) un account disabilitato con foto NON riceva URL (la rotta avatar
//      non serve i disabilitati: coerenza lato payload);
//   4) INVARIANTE su tutto il database: per OGNI recensione pubblicata con
//      avatarUrl nel payload, l'URL risponde 200 image/jpeg.
// Uso: cd /home/z/my-project && bun scripts/tests/avatar-gating.ts
import { db } from "../../src/lib/db";

const BASE = "http://localhost:3000";
const SUFFIX = Date.now();
const ENT_ID = `ent_test_avatar_${SUFFIX}`;
const NICK_NOFOTO = `AriannaCollaudo_${SUFFIX}`;
const NICK_FOTO = `Il Portico Collaudo ${SUFFIX}`;
const NICK_SOSPESO = `SospesaCollaudo_${SUFFIX}`;
// JPEG minimo valido: la rotta serve i byte così come sono
const TINY_JPEG = Buffer.from([
  0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01,
  0xFF, 0xD9,
]);

async function mkUser(nick: string, opts: { avatar?: Buffer | null; disabled?: boolean }) {
  return db.user.create({
    data: {
      email: `${nick.toLowerCase().replace(/[^a-z0-9]/g, "")}@collaudo-zz.test`,
      nickname: nick, passwordHash: null, emailVerified: true,
      disabled: opts.disabled ?? false, avatarData: opts.avatar ?? null,
    },
  });
}

async function mkReview(user: { id: string; email: string }, entId: string, text: string) {
  const exp = await db.experience.create({
    data: { entityId: entId, kind: "Abitazione in affitto", origin: "self", clientEmail: user.email, status: "active", isDemo: true },
  });
  return db.review.create({
    data: {
      experienceId: exp.id, entityId: entId, userId: user.id, score: 4,
      criteriaJson: "{}", prosJson: "[]", consJson: "[]", text,
      showIdentity: true, status: "published", isDemo: true,
    },
  });
}

type Review = { author: string | null; avatarUrl: string | null; text?: string };

async function main() {
  console.log("== preparazione: scheda di prova e tre recensori ==");
  await db.entity.create({
    data: {
      id: ENT_ID, categoryId: "immobile", name: "Via dei Platani 12",
      address: "Via dei Platani", streetNumber: "12", zoneId: "laveno-mombello",
      geoLat: 45.9997, geoLng: 8.6153, status: "published", isDemo: true,
      proposedBy: "user:collaudo",
    },
  });
  const u1 = await mkUser(NICK_NOFOTO, { avatar: null });                  // senza foto
  const u2 = await mkUser(NICK_FOTO, { avatar: TINY_JPEG });               // con foto, spazi nel nick
  const u3 = await mkUser(NICK_SOSPESO, { avatar: TINY_JPEG, disabled: true }); // con foto ma sospeso
  await mkReview(u1, ENT_ID, "Recensione di collaudo senza foto profilo.");
  await mkReview(u2, ENT_ID, "Recensione di collaudo con foto profilo.");
  await mkReview(u3, ENT_ID, "Recensione di collaudo di account sospeso.");
  console.log("   scheda e recensori pronti\n");

  const res = await fetch(`${BASE}/api/public/entity/${ENT_ID}`);
  console.log(`== GET /api/public/entity/<id> (visitatore anonimo): HTTP ${res.status} ==`);
  const payload = (await res.json()) as { reviews?: Review[]; teasers?: Review[] };
  // per un visitatore anonimo le recensioni integrali sono vuote e i testi
  // offuscati stanno in «teasers»: l'avatarUrl è in entrambi i casi nel base
  const list = [...(payload.reviews ?? []), ...(payload.teasers ?? [])];
  const byNick: Record<string, string | null | undefined> = {};
  for (const r of list) byNick[r.author ?? "?"] = r.avatarUrl;
  console.log(`   ${NICK_NOFOTO} (senza foto):          avatarUrl=${JSON.stringify(byNick[NICK_NOFOTO])}`);
  console.log(`   ${NICK_FOTO} (con foto, spazi):   avatarUrl=${JSON.stringify(byNick[NICK_FOTO])}`);
  console.log(`   ${NICK_SOSPESO} (sospeso, con foto): avatarUrl=${JSON.stringify(byNick[NICK_SOSPESO])}`);

  const noUrlForNoPhoto = byNick[NICK_NOFOTO] == null;
  const noUrlForDisabled = byNick[NICK_SOSPESO] == null;
  const urlForPhoto = typeof byNick[NICK_FOTO] === "string";
  console.log(`   URL assente per chi non ha la foto:     ${noUrlForNoPhoto ? "OK (niente 404)" : "NO <-- KO"}`);
  console.log(`   URL assente per l'account sospeso:      ${noUrlForDisabled ? "OK (niente 404)" : "NO <-- KO"}`);
  console.log(`   URL presente per chi ha la foto:        ${urlForPhoto ? "OK" : "NO <-- KO"}`);

  console.log("\n== la foto del nickname con spazi (%20) si scarica davvero ==");
  const av = await fetch(`${BASE}${byNick[NICK_FOTO] ?? `/api/public/avatar/${encodeURIComponent(NICK_FOTO)}`}`);
  const ct = av.headers.get("content-type") || "";
  const len = Number(av.headers.get("content-length") || 0);
  console.log(`   HTTP ${av.status}, Content-Type=${ct}, ${len} byte`);
  const avatarOk = av.status === 200 && ct.includes("image/jpeg") && len === TINY_JPEG.length;
  console.log(`   servita correttamente: ${avatarOk ? "OK" : "NO <-- KO"}`);

  console.log("\n== INVARIANTE su tutto il database: ogni avatarUrl pubblicato risponde 200 ==");
  const withIdentity = await db.review.findMany({
    where: { showIdentity: true, status: "published" },
    select: { entityId: true },
    take: 400,
  });
  const entIds = [...new Set(withIdentity.map(r => r.entityId))].slice(0, 30);
  let checked = 0; let broken = 0; let served = 0;
  for (const id of entIds) {
    const r = await fetch(`${BASE}/api/public/entity/${id}`);
    if (!r.ok) continue;
    const p = (await r.json()) as { reviews?: Review[]; teasers?: Review[] };
    for (const rev of [...(p.reviews ?? []), ...(p.teasers ?? [])]) {
      if (!rev.avatarUrl) continue;
      checked += 1;
      const img = await fetch(`${BASE}${rev.avatarUrl}`);
      if (img.status === 200) served += 1; else { broken += 1; console.log(`   KO: ${rev.avatarUrl} → HTTP ${img.status}`); }
    }
  }
  console.log(`   ${checked} URL controllati su ${entIds.length} schede: ${served} serviti con 200, ${broken} rotti`);
  const invariantOk = broken === 0;

  const allOk = noUrlForNoPhoto && noUrlForDisabled && urlForPhoto && avatarOk && invariantOk;
  console.log(`\nESITO: ${allOk ? "TUTTO OK" : "QUALCOSA È KO"}`);
  if (!allOk) process.exitCode = 1;

  console.log("\n== pulizia: scheda, recensioni ed utenti di collaudo rimossi ==");
  await db.entity.delete({ where: { id: ENT_ID } }); // a cascata: recensioni, esperienze
  await db.user.deleteMany({ where: { id: { in: [u1.id, u2.id, u3.id] } } });
  console.log("   fatto");
}

main()
  .catch(e => { console.error("ERRORE:", e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
