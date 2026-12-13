-- ZoomZoom — migrazione manuale per PostgreSQL / Supabase
-- Nuove tabelle: scheda tecnica degli immobili (BuildingFact,
-- BuildingFactConfirm) e «Chiedi a chi ci ha vissuto»
-- (ResidentAvailability, ResidentQuestion, ResidentDelivery,
-- ResidentAnswer, ResidentBlock, CreditEntry).
-- Compatibile con la migrazione Postgres/Supabase già applicata:
-- si aggiungono solo nuove tabelle, nessuna modifica a quelle esistenti.
-- Applica con: psql "$DATABASE_URL" -f prisma/migrations-manuali/2026-12-scheda-tecnica-ex-residenti.sql
-- (oppure incolla lo script nello SQL Editor di Supabase).

BEGIN;

-- ---------- Scheda tecnica degli immobili ----------

CREATE TABLE IF NOT EXISTS "BuildingFact" (
    "id"           TEXT NOT NULL,
    "entityId"     TEXT NOT NULL,
    "kind"         TEXT NOT NULL,          -- construction-year | last-intervention
    "year"         INTEGER NOT NULL,
    "label"        TEXT,
    "status"       TEXT NOT NULL DEFAULT 'dichiarato',   -- dichiarato | verificato
    "confirmCount" INTEGER NOT NULL DEFAULT 0,
    "source"       TEXT,
    "createdById"  TEXT,
    "verifiedById" TEXT,
    "verifiedAt"   TIMESTAMP(3),
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BuildingFact_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BuildingFact_entityId_idx" ON "BuildingFact"("entityId");
DO $$ BEGIN
  ALTER TABLE "BuildingFact" ADD CONSTRAINT "BuildingFact_entityId_kind_key" UNIQUE ("entityId", "kind");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BuildingFact"
    ADD CONSTRAINT "BuildingFact_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BuildingFact"
    ADD CONSTRAINT "BuildingFact_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "BuildingFactConfirm" (
    "id"        TEXT NOT NULL,
    "factId"    TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BuildingFactConfirm_pkey" PRIMARY KEY ("id")
);
DO $$ BEGIN
  ALTER TABLE "BuildingFactConfirm" ADD CONSTRAINT "BuildingFactConfirm_factId_userId_key" UNIQUE ("factId", "userId");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BuildingFactConfirm"
    ADD CONSTRAINT "BuildingFactConfirm_factId_fkey" FOREIGN KEY ("factId") REFERENCES "BuildingFact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BuildingFactConfirm"
    ADD CONSTRAINT "BuildingFactConfirm_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- «Chiedi a chi ci ha vissuto» ----------

CREATE TABLE IF NOT EXISTS "ResidentAvailability" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "entityId"  TEXT NOT NULL,
    "optIn"     BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResidentAvailability_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ResidentAvailability_entityId_optIn_idx" ON "ResidentAvailability"("entityId", "optIn");
DO $$ BEGIN
  ALTER TABLE "ResidentAvailability" ADD CONSTRAINT "ResidentAvailability_userId_entityId_key" UNIQUE ("userId", "entityId");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentAvailability"
    ADD CONSTRAINT "ResidentAvailability_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentAvailability"
    ADD CONSTRAINT "ResidentAvailability_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ResidentQuestion" (
    "id"             TEXT NOT NULL,
    "entityId"       TEXT NOT NULL,
    "askerId"        TEXT NOT NULL,
    "bandYears"      INTEGER NOT NULL,     -- 3 | 5 | 10 | 0 (tutti)
    "text"           TEXT NOT NULL,
    "status"         TEXT NOT NULL DEFAULT 'open',  -- open | answered | expired | refunded | closed
    "answersCount"   INTEGER NOT NULL DEFAULT 0,
    "expiresAt"      TIMESTAMP(3) NOT NULL,
    "refundedAt"     TIMESTAMP(3),
    "reportedReason" TEXT,
    "reportedAt"     TIMESTAMP(3),
    "hiddenAt"       TIMESTAMP(3),
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResidentQuestion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ResidentQuestion_entityId_askerId_createdAt_idx" ON "ResidentQuestion"("entityId", "askerId", "createdAt");
CREATE INDEX IF NOT EXISTS "ResidentQuestion_status_expiresAt_idx" ON "ResidentQuestion"("status", "expiresAt");
DO $$ BEGIN
  ALTER TABLE "ResidentQuestion"
    ADD CONSTRAINT "ResidentQuestion_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "Entity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentQuestion"
    ADD CONSTRAINT "ResidentQuestion_askerId_fkey" FOREIGN KEY ("askerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ResidentDelivery" (
    "id"              TEXT NOT NULL,
    "questionId"      TEXT NOT NULL,
    "recipientId"     TEXT NOT NULL,
    "mode"            TEXT NOT NULL,       -- normal | proposal
    "status"          TEXT NOT NULL DEFAULT 'pending',  -- pending | accepted | refused | ignored
    "acceptedAt"      TIMESTAMP(3),
    "refusedAt"       TIMESTAMP(3),
    "ignoredAt"       TIMESTAMP(3),
    "notifiedAt"      TIMESTAMP(3) NOT NULL,
    "notifiedEmailAt" TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResidentDelivery_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ResidentDelivery_recipientId_status_idx" ON "ResidentDelivery"("recipientId", "status");
DO $$ BEGIN
  ALTER TABLE "ResidentDelivery" ADD CONSTRAINT "ResidentDelivery_questionId_recipientId_key" UNIQUE ("questionId", "recipientId");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentDelivery"
    ADD CONSTRAINT "ResidentDelivery_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ResidentQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentDelivery"
    ADD CONSTRAINT "ResidentDelivery_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ResidentAnswer" (
    "id"            TEXT NOT NULL,
    "questionId"    TEXT NOT NULL,
    "responderId"   TEXT NOT NULL,
    "role"          TEXT NOT NULL,         -- ex-inquilino | ex-residente-proprietario
    "text"          TEXT NOT NULL,
    "publishOnCard" BOOLEAN NOT NULL DEFAULT false,
    "reportedReason" TEXT,
    "reportedAt"    TIMESTAMP(3),
    "hiddenAt"      TIMESTAMP(3),
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResidentAnswer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ResidentAnswer_questionId_idx" ON "ResidentAnswer"("questionId");
CREATE INDEX IF NOT EXISTS "ResidentAnswer_responderId_idx" ON "ResidentAnswer"("responderId");
DO $$ BEGIN
  ALTER TABLE "ResidentAnswer"
    ADD CONSTRAINT "ResidentAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ResidentQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentAnswer"
    ADD CONSTRAINT "ResidentAnswer_responderId_fkey" FOREIGN KEY ("responderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ResidentBlock" (
    "id"            TEXT NOT NULL,
    "userId"        TEXT NOT NULL,         -- chi blocca (destinatario)
    "blockedUserId" TEXT NOT NULL,         -- chi viene bloccato (chiedente)
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResidentBlock_pkey" PRIMARY KEY ("id")
);
DO $$ BEGIN
  ALTER TABLE "ResidentBlock" ADD CONSTRAINT "ResidentBlock_userId_blockedUserId_key" UNIQUE ("userId", "blockedUserId");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentBlock"
    ADD CONSTRAINT "ResidentBlock_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ResidentBlock"
    ADD CONSTRAINT "ResidentBlock_blockedUserId_fkey" FOREIGN KEY ("blockedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "CreditEntry" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "kind"      TEXT NOT NULL,             -- grant | consume | refund
    "amount"    INTEGER NOT NULL,          -- +N concessione/rimborso, -1 consumo
    "note"      TEXT,
    "refType"   TEXT,                      -- resident-question | admin
    "refId"     TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CreditEntry_userId_idx" ON "CreditEntry"("userId");
CREATE INDEX IF NOT EXISTS "CreditEntry_refType_refId_idx" ON "CreditEntry"("refType", "refId");
DO $$ BEGIN
  ALTER TABLE "CreditEntry"
    ADD CONSTRAINT "CreditEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;
