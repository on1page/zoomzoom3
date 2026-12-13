// W5 — attiva residentContactEnabled nell'impostazione "app" (richiesta del test e2e).
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const row = await db.setting.findUnique({ where: { key: "app" } });
const s = JSON.parse(row?.value || "{}");
s.residentContactEnabled = true;
await db.setting.upsert({
  where: { key: "app" },
  update: { value: JSON.stringify(s) },
  create: { key: "app", value: JSON.stringify(s) },
});
console.log("residentContactEnabled set to", s.residentContactEnabled);
await db.$disconnect();
