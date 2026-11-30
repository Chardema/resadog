-- Offres ciblées : remise unique figée à la création de la demande.
-- Migration additive : colonnes nullables et nouveau type, aucune donnée
-- à migrer. Les réservations existantes gardent des valeurs nulles et leur
-- affichage actuel.

-- CreateEnum
CREATE TYPE "BookingDiscountSource" AS ENUM ('NONE', 'LONG_STAY', 'WEEKDAY', 'FIRST_BOOKING', 'DAY_PACK', 'PREMIUM', 'COUPON');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "priceBeforeDiscounts" DOUBLE PRECISION,
ADD COLUMN "discountSource" "BookingDiscountSource",
ADD COLUMN "discountAmount" DOUBLE PRECISION;
