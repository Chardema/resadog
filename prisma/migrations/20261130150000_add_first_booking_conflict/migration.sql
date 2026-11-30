-- Offre 2 (-10 % sur la 1re réservation en ligne) : signalement d'une demande
-- remisée dont le droit a été consommé par une autre réservation (deux
-- paiements ouverts en parallèle). Migration additive : colonne nullable,
-- aucune donnée à migrer.

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "firstBookingConflictAt" TIMESTAMP(3);
