-- ZoomZoom — migrazione manuale per PostgreSQL / Supabase
-- Tabella ZoneCoverage: cache delle coperture reali dei servizi entro 500 m
-- (importazione OpenStreetMap/Overpass, on demand al primo interesse e cron
-- /api/cron/coverage). Serve alla scheda zona e alla colonna destra della
-- scheda immobile («Copertura dei servizi entro 500 m»).
-- Se questa tabella manca, l'endpoint /api/public/zone-context va in errore
-- 500 (Prisma P2021). Le versioni recenti dell'app degradano con onestà su
-- «dato non disponibile», ma senza la tabella la copertura non può né
-- essere salvata né essere letta: va creata.
-- Applica con: psql "$DATABASE_URL" -f prisma/migrations-manuali/2026-12-zone-coverage.sql
-- (oppure incolla lo script nello SQL Editor di Supabase).
-- In sviluppo SQLite non serve: bun run db:push crea la tabella dallo schema.

BEGIN;

CREATE TABLE IF NOT EXISTS "ZoneCoverage" (
    "id"             TEXT NOT NULL,
    "zoneId"         TEXT NOT NULL,
    "criterion"      TEXT NOT NULL,          -- chiave del criterio del catalogo zone (es. "trasporti")
    "value"          INTEGER,                -- percentuale 0-100; NULL = importazione non riuscita
    "radiusM"        INTEGER NOT NULL DEFAULT 500,
    "found"          INTEGER NOT NULL DEFAULT 0,
    "categoriesJson" TEXT NOT NULL DEFAULT '{}',
    "source"         TEXT NOT NULL,
    "license"        TEXT NOT NULL,
    "fetchedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ZoneCoverage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ZoneCoverage_zoneId_criterion_key" ON "ZoneCoverage"("zoneId", "criterion");
CREATE INDEX IF NOT EXISTS "ZoneCoverage_fetchedAt_idx" ON "ZoneCoverage"("fetchedAt");

DO $$ BEGIN
  ALTER TABLE "ZoneCoverage"
    ADD CONSTRAINT "ZoneCoverage_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;
