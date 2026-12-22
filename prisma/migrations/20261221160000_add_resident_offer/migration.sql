-- Offre résidents de Bussy-Saint-Georges. Migration additive : 1 valeur
-- d'enum et 1 table nouvelle, aucune colonne ni ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur la valeur, la table et
-- chaque index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- RESIDENTS_BUSSY_ACTIF : sans le réglage, la table n'est jamais lue.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

ALTER TYPE "BookingDiscountSource" ADD VALUE IF NOT EXISTS 'RESIDENT';

CREATE TABLE IF NOT EXISTS "ResidentOfferUse" (
    "id" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResidentOfferUse_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResidentOfferUse_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Une seule utilisation par e-mail normalisé (minuscules, sans espaces autour) :
-- deux demandes simultanées ne peuvent pas toutes deux consommer l'offre.
CREATE UNIQUE INDEX IF NOT EXISTS "ResidentOfferUse_emailKey_key" ON "ResidentOfferUse"("emailKey");

CREATE UNIQUE INDEX IF NOT EXISTS "ResidentOfferUse_bookingId_key" ON "ResidentOfferUse"("bookingId");

CREATE INDEX IF NOT EXISTS "ResidentOfferUse_userId_idx" ON "ResidentOfferUse"("userId");

ALTER TABLE "ResidentOfferUse" ENABLE ROW LEVEL SECURITY;
