-- Retard à la reprise. Migration additive : 2 tables nouvelles, aucune table ni
-- ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur les tables et les index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- RETARD_REPRISE_ACTIF : sans le réglage, ces tables ne sont jamais lues.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

CREATE TABLE IF NOT EXISTS "LatePickupConsent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "consentText" TEXT NOT NULL,
    "clauseText" TEXT NOT NULL,
    "legalVersion" TEXT NOT NULL,
    "cap" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "stripeCustomerId" TEXT,
    "stripePaymentMethodId" TEXT,
    "cardLast4" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LatePickupConsent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LatePickupConsent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LatePickupConsent_bookingId_key" ON "LatePickupConsent"("bookingId");

CREATE TABLE IF NOT EXISTS "LatePickupFee" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "pickupDate" TEXT NOT NULL,
    "expectedAt" TIMESTAMP(3) NOT NULL,
    "actualAt" TIMESTAMP(3) NOT NULL,
    "agreedNote" TEXT,
    "billableMinutes" INTEGER NOT NULL,
    "startedHours" INTEGER NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "cap" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "stripePaymentIntentId" TEXT,
    "failureCode" TEXT,
    "decidedById" TEXT NOT NULL,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL,
    "chargedAt" TIMESTAMP(3),
    "emailLockedUntil" TIMESTAMP(3),
    "emailSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LatePickupFee_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LatePickupFee_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LatePickupFee_stripePaymentIntentId_key" ON "LatePickupFee"("stripePaymentIntentId");

-- Une seule décision par réservation et reprise datée, même en double clic.
CREATE UNIQUE INDEX IF NOT EXISTS "LatePickupFee_bookingId_pickupDate_key" ON "LatePickupFee"("bookingId", "pickupDate");

ALTER TABLE "LatePickupConsent" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "LatePickupFee" ENABLE ROW LEVEL SECURITY;
