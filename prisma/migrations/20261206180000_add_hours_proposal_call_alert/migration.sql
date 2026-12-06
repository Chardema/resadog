-- Garderie, écart de prix : alerte « moins de 24 h » envoyée une seule fois à l'équipe.
ALTER TABLE "BookingHoursProposal" ADD COLUMN "teamCallAlertSentAt" TIMESTAMP(3);
