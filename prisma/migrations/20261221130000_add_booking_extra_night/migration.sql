-- Nuit supplémentaire. Migration additive : 1 valeur d'enum et 1 table
-- nouvelles, aucune ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur la valeur, la table et
-- chaque index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- NUIT_SUPPLEMENTAIRE_ACTIVE : sans le réglage, la table n'est jamais lue.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

ALTER TYPE "BookingDiscountSource" ADD VALUE IF NOT EXISTS 'EXTRA_NIGHT';

CREATE TABLE IF NOT EXISTS "BookingExtraNight" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "originalStartDate" TIMESTAMP(3) NOT NULL,
    "originalEndDate" TIMESTAMP(3) NOT NULL,
    "newStartDate" TIMESTAMP(3) NOT NULL,
    "newEndDate" TIMESTAMP(3) NOT NULL,
    "originalTotalCents" INTEGER NOT NULL,
    "newTotalCents" INTEGER NOT NULL,
    "newPriceBeforeDiscountsCents" INTEGER NOT NULL,
    "amountDueCents" INTEGER NOT NULL,
    "discountSource" "BookingDiscountSource" NOT NULL,
    "clientLocale" TEXT,
    "checkoutAttempt" INTEGER NOT NULL DEFAULT 0,
    "checkoutExpiresAt" TIMESTAMP(3),
    "stripeCheckoutSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "isolationReason" TEXT,
    "teamAttentionAt" TIMESTAMP(3),
    "teamAcknowledgedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingExtraNight_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BookingExtraNight_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "BookingExtraNight_bookingId_key" ON "BookingExtraNight"("bookingId");

CREATE UNIQUE INDEX IF NOT EXISTS "BookingExtraNight_stripeCheckoutSessionId_key" ON "BookingExtraNight"("stripeCheckoutSessionId");

CREATE UNIQUE INDEX IF NOT EXISTS "BookingExtraNight_stripePaymentIntentId_key" ON "BookingExtraNight"("stripePaymentIntentId");

CREATE INDEX IF NOT EXISTS "BookingExtraNight_status_idx" ON "BookingExtraNight"("status");

CREATE INDEX IF NOT EXISTS "BookingExtraNight_teamAttentionAt_teamAcknowledgedAt_idx" ON "BookingExtraNight"("teamAttentionAt", "teamAcknowledgedAt");

ALTER TABLE "BookingExtraNight" ENABLE ROW LEVEL SECURITY;
