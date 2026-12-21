-- Alerte de disponibilité (planche 17). Migration additive : 1 table
-- nouvelle, aucune ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur la table et chaque index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- ALERTE_DISPONIBILITE_ACTIVE : sans le réglage, la table n'est jamais lue.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

CREATE TABLE IF NOT EXISTS "AvailabilityAlert" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "email" TEXT,
    "activeKey" TEXT,
    "serviceType" "ServiceType" NOT NULL,
    "species" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "confirmTokenHash" TEXT,
    "unsubscribeTokenHash" TEXT,
    "searchTokenHash" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "linkExpiresAt" TIMESTAMP(3),
    "purgeAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AvailabilityAlert_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AvailabilityAlert_activeKey_key" ON "AvailabilityAlert"("activeKey");

CREATE UNIQUE INDEX IF NOT EXISTS "AvailabilityAlert_confirmTokenHash_key" ON "AvailabilityAlert"("confirmTokenHash");

CREATE UNIQUE INDEX IF NOT EXISTS "AvailabilityAlert_unsubscribeTokenHash_key" ON "AvailabilityAlert"("unsubscribeTokenHash");

CREATE UNIQUE INDEX IF NOT EXISTS "AvailabilityAlert_searchTokenHash_key" ON "AvailabilityAlert"("searchTokenHash");

CREATE INDEX IF NOT EXISTS "AvailabilityAlert_status_purgeAt_idx" ON "AvailabilityAlert"("status", "purgeAt");

-- Row Level Security sans règle, comme les autres tables (migration
-- 20261206200000) : bloque l'API publique de Supabase (clé anon), sans effet
-- sur Prisma (rôle propriétaire). Sans effet si déjà activé.
ALTER TABLE "AvailabilityAlert" ENABLE ROW LEVEL SECURITY;
