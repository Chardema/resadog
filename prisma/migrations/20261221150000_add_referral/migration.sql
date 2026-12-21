-- Parrainage. Migration additive : 2 valeurs d'enum et 2 tables nouvelles,
-- aucune colonne ni ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur les valeurs, les tables
-- et chaque index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- PARRAINAGE_ACTIF : sans le réglage, la table n'est jamais lue.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

ALTER TYPE "BookingDiscountSource" ADD VALUE IF NOT EXISTS 'REFERRAL';

ALTER TYPE "LoyaltyTransactionType" ADD VALUE IF NOT EXISTS 'REFERRAL_CREDIT';

CREATE TABLE IF NOT EXISTS "ReferralCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralCode_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReferralCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_code_key" ON "ReferralCode"("code");

CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_userId_key" ON "ReferralCode"("userId");

ALTER TABLE "ReferralCode" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "Referral" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "refereeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "bookingId" TEXT,
    "creditedAt" TIMESTAMP(3),

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Referral_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Referral_refereeId_fkey" FOREIGN KEY ("refereeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Referral_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- Un filleul n'a qu'un parrain : empêche la double attribution.
CREATE UNIQUE INDEX IF NOT EXISTS "Referral_refereeId_key" ON "Referral"("refereeId");

CREATE UNIQUE INDEX IF NOT EXISTS "Referral_bookingId_key" ON "Referral"("bookingId");

CREATE INDEX IF NOT EXISTS "Referral_referrerId_idx" ON "Referral"("referrerId");

ALTER TABLE "Referral" ENABLE ROW LEVEL SECURITY;

-- Crédit du parrain : une ligne REFERRAL_CREDIT par garde du filleul, garantie
-- par l'index unique existant "LoyaltyTransaction_bookingId_type_key".
