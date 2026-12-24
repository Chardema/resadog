-- Pack photos. Migration additive : 3 tables nouvelles, aucune colonne ni ligne
-- existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur les tables et chaque index.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- PACK_PHOTOS_ACTIVE.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

CREATE TABLE IF NOT EXISTS "PhotoPack" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CHECKOUT_OPEN',
    "amountCents" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "checkoutAttempt" INTEGER NOT NULL DEFAULT 0,
    "checkoutExpiresAt" TIMESTAMP(3),
    "stripeCheckoutSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "authorizedAt" TIMESTAMP(3),
    "authorizationExpiresAt" TIMESTAMP(3),
    "capturedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "removalReason" TEXT,
    "refundedAt" TIMESTAMP(3),
    "refundId" TEXT,
    "refundStatus" TEXT,
    "refundReason" TEXT,
    "linkUrl" TEXT,
    "linkExpiresAt" TIMESTAMP(3),
    "linkHasPassword" BOOLEAN NOT NULL DEFAULT false,
    "linkSavedAt" TIMESTAMP(3),
    "linkSavedBy" TEXT,
    "sharpPhotosConfirmedAt" TIMESTAMP(3),
    "sharpPhotosConfirmedBy" TEXT,
    "noGpsConfirmedAt" TIMESTAMP(3),
    "noGpsConfirmedBy" TEXT,
    "paidNotifiedAt" TIMESTAMP(3),
    "deliveryNotifiedAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "removalNotifiedAt" TIMESTAMP(3),
    "refundNotifiedAt" TIMESTAMP(3),
    "stripeInvoiceId" TEXT,
    "invoiceUrl" TEXT,
    "teamAttentionAt" TIMESTAMP(3),
    "teamAcknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PhotoPack_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PhotoPack_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PhotoPackLinkReplacement" (
    "id" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "afterExpiry" BOOLEAN NOT NULL,
    "previousExpiresAt" TIMESTAMP(3),
    "author" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoPackLinkReplacement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PhotoPackLinkReplacement_packId_fkey" FOREIGN KEY ("packId") REFERENCES "PhotoPack"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PhotoPackEvent" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "placement" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoPackEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PhotoPackEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PhotoPack_bookingId_key" ON "PhotoPack"("bookingId");

CREATE UNIQUE INDEX IF NOT EXISTS "PhotoPack_stripeCheckoutSessionId_key" ON "PhotoPack"("stripeCheckoutSessionId");

CREATE UNIQUE INDEX IF NOT EXISTS "PhotoPack_stripePaymentIntentId_key" ON "PhotoPack"("stripePaymentIntentId");

CREATE INDEX IF NOT EXISTS "PhotoPack_status_idx" ON "PhotoPack"("status");

CREATE INDEX IF NOT EXISTS "PhotoPack_linkExpiresAt_idx" ON "PhotoPack"("linkExpiresAt");

CREATE INDEX IF NOT EXISTS "PhotoPackLinkReplacement_packId_idx" ON "PhotoPackLinkReplacement"("packId");

CREATE INDEX IF NOT EXISTS "PhotoPackEvent_bookingId_type_idx" ON "PhotoPackEvent"("bookingId", "type");

CREATE INDEX IF NOT EXISTS "PhotoPackEvent_placement_type_idx" ON "PhotoPackEvent"("placement", "type");

ALTER TABLE "PhotoPack" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "PhotoPackLinkReplacement" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "PhotoPackEvent" ENABLE ROW LEVEL SECURITY;
