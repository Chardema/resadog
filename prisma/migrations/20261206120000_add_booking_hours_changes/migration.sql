-- Garderie : trace des horaires modifiés par l'équipe (qui, quand, horaires et
-- prix avant / après). Migration additive : nouvelle table, aucune donnée à
-- migrer.

-- CreateTable
CREATE TABLE "BookingHoursChange" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedByName" TEXT NOT NULL,
    "previousStartTime" TEXT NOT NULL,
    "previousEndTime" TEXT NOT NULL,
    "newStartTime" TEXT NOT NULL,
    "newEndTime" TEXT NOT NULL,
    "previousTotal" DOUBLE PRECISION NOT NULL,
    "newTotal" DOUBLE PRECISION NOT NULL,
    "clientNote" TEXT,
    "clientNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingHoursChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingHoursChange_bookingId_createdAt_idx" ON "BookingHoursChange"("bookingId", "createdAt");

-- AddForeignKey
ALTER TABLE "BookingHoursChange" ADD CONSTRAINT "BookingHoursChange_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
