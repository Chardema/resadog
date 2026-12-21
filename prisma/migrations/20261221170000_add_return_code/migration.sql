-- Code de retour en hébergement. Migration additive : 1 valeur d'enum,
-- 1 colonne facultative sur "Booking" et 2 tables nouvelles, aucune ligne
-- existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur la valeur, la colonne,
-- les tables et chaque index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- CODE_RETOUR_ACTIF : sans le réglage, ni la colonne ni les tables ne sont lues.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

ALTER TYPE "BookingDiscountSource" ADD VALUE IF NOT EXISTS 'RETURN_CODE';

ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "returnCodePlan" JSONB;

CREATE TABLE IF NOT EXISTS "ReturnCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReturnCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ReturnCode_code_key" ON "ReturnCode"("code");

CREATE INDEX IF NOT EXISTS "ReturnCode_userId_idx" ON "ReturnCode"("userId");

CREATE INDEX IF NOT EXISTS "ReturnCode_emailKey_idx" ON "ReturnCode"("emailKey");

CREATE TABLE IF NOT EXISTS "ReturnCodeUse" (
    "id" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "returnCodeId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "codeDiscountCents" INTEGER NOT NULL,
    "creditCouponId" TEXT,
    "creditUsedCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReturnCodeUse_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReturnCodeUse_returnCodeId_fkey" FOREIGN KEY ("returnCodeId") REFERENCES "ReturnCode"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReturnCodeUse_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Une seule utilisation par e-mail normalisé (minuscules, sans espaces autour),
-- par code et par réservation : deux onglets, ou un compte et un invité
-- identifié au même e-mail, ne peuvent pas tous deux consommer le code.
CREATE UNIQUE INDEX IF NOT EXISTS "ReturnCodeUse_emailKey_key" ON "ReturnCodeUse"("emailKey");

CREATE UNIQUE INDEX IF NOT EXISTS "ReturnCodeUse_returnCodeId_key" ON "ReturnCodeUse"("returnCodeId");

CREATE UNIQUE INDEX IF NOT EXISTS "ReturnCodeUse_bookingId_key" ON "ReturnCodeUse"("bookingId");

CREATE INDEX IF NOT EXISTS "ReturnCodeUse_userId_idx" ON "ReturnCodeUse"("userId");

ALTER TABLE "ReturnCode" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "ReturnCodeUse" ENABLE ROW LEVEL SECURITY;
