-- Garderie : horaires proposés par l'équipe quand le prix monte (écart payé
-- par le client dans son espace, par Stripe Checkout). Migration additive :
-- nouvelle table et nouvel enum, aucune donnée existante modifiée.

-- CreateEnum
CREATE TYPE "BookingHoursProposalStatus" AS ENUM ('AWAITING_PAYMENT', 'PAID', 'REFUSED', 'EXPIRED', 'CANCELLED');

-- CreateTable
CREATE TABLE "BookingHoursProposal" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "status" "BookingHoursProposalStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "proposedById" TEXT NOT NULL,
    "proposedByName" TEXT NOT NULL,
    "previousStartTime" TEXT NOT NULL,
    "previousEndTime" TEXT NOT NULL,
    "newStartTime" TEXT NOT NULL,
    "newEndTime" TEXT NOT NULL,
    "previousTotalCents" INTEGER NOT NULL,
    "newTotalCents" INTEGER NOT NULL,
    "gapCents" INTEGER NOT NULL,
    "clientNote" TEXT,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "clientNotifiedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "clientLocale" TEXT,
    "checkoutAttempt" INTEGER NOT NULL DEFAULT 0,
    "checkoutExpiresAt" TIMESTAMP(3),
    "stripeCheckoutSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "amountPaidCents" INTEGER,
    "paidAt" TIMESTAMP(3),
    "hoursChangeId" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedByName" TEXT,
    "closeReason" TEXT,
    "latePaymentIntentId" TEXT,
    "lateAmountCents" INTEGER,
    "lateRefundId" TEXT,
    "lateRefundStatus" "RefundStatus",
    "teamAttentionAt" TIMESTAMP(3),
    "teamAcknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingHoursProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingHoursProposal_stripeCheckoutSessionId_key" ON "BookingHoursProposal"("stripeCheckoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingHoursProposal_stripePaymentIntentId_key" ON "BookingHoursProposal"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingHoursProposal_hoursChangeId_key" ON "BookingHoursProposal"("hoursChangeId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingHoursProposal_latePaymentIntentId_key" ON "BookingHoursProposal"("latePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingHoursProposal_lateRefundId_key" ON "BookingHoursProposal"("lateRefundId");

-- CreateIndex
CREATE INDEX "BookingHoursProposal_bookingId_createdAt_idx" ON "BookingHoursProposal"("bookingId", "createdAt");

-- CreateIndex
CREATE INDEX "BookingHoursProposal_status_deadlineAt_idx" ON "BookingHoursProposal"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "BookingHoursProposal_teamAttentionAt_teamAcknowledgedAt_idx" ON "BookingHoursProposal"("teamAttentionAt", "teamAcknowledgedAt");

-- AddForeignKey
ALTER TABLE "BookingHoursProposal" ADD CONSTRAINT "BookingHoursProposal_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingHoursProposal" ADD CONSTRAINT "BookingHoursProposal_hoursChangeId_fkey" FOREIGN KEY ("hoursChangeId") REFERENCES "BookingHoursChange"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Une seule modification en attente de paiement à la fois par réservation.
-- Index partiel : non exprimable dans schema.prisma, posé ici seulement.
CREATE UNIQUE INDEX "BookingHoursProposal_one_awaiting_per_booking" ON "BookingHoursProposal"("bookingId") WHERE "status" = 'AWAITING_PAYMENT';
