-- ZoomZoom — migrazione manuale per PostgreSQL / Supabase
-- 1) Domande al proprietario: nuovo campo «addressee» su ResidentQuestion
--    (residents = ex residenti del registro, default; owner = proprietario
--    che ha rivendicato la scheda dell'immobile).
-- 2) Acquisto dei pacchetti di crediti: nuova tabella CreditOrder
--    (bonifico tracciato con causale CRE-XXXXXX, registrazione dello staff).
-- Applica con: psql "$DATABASE_URL" -f prisma/migrations-manuali/2026-12-domande-proprietario-crediti.sql
-- (oppure incolla lo script nello SQL Editor di Supabase).

BEGIN;

-- ---------- Domande al proprietario ----------

ALTER TABLE "ResidentQuestion" ADD COLUMN IF NOT EXISTS "addressee" TEXT NOT NULL DEFAULT 'residents';

-- ---------- Ordini di acquisto dei crediti ----------

CREATE TABLE IF NOT EXISTS "CreditOrder" (
    "id"         TEXT NOT NULL,
    "userId"     TEXT NOT NULL,
    "packSlug"   TEXT NOT NULL,
    "packName"   TEXT NOT NULL,
    "credits"    INTEGER NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "code"       TEXT NOT NULL,
    "status"     TEXT NOT NULL DEFAULT 'pending',   -- pending | paid | cancelled
    "paymentRef" TEXT,
    "creditedAt" TIMESTAMP(3),
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "CreditOrder_code_key" ON "CreditOrder"("code");
CREATE INDEX IF NOT EXISTS "CreditOrder_userId_idx" ON "CreditOrder"("userId");
CREATE INDEX IF NOT EXISTS "CreditOrder_status_idx" ON "CreditOrder"("status");
DO $$ BEGIN
  ALTER TABLE "CreditOrder"
    ADD CONSTRAINT "CreditOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;
