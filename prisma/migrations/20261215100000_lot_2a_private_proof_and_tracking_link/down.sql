-- Retour arrière de la migration 20261215100000_lot_2a_private_proof_and_tracking_link.
-- NON appliqué automatiquement : Prisma n'exécute que migration.sql.
--
-- Ordre à suivre, seulement après accord :
-- 1. Revenir au code précédent sur Vercel : il fonctionne avec les colonnes
--    présentes, rien ne presse pour la suite.
-- 2. Si les justificatifs ont été basculés en privé et que la route de lecture
--    est retirée, les remettre en lecture publique (updateACL "public-read")
--    AVANT ce script : il efface les clés, l'équipe ne pourrait plus les lire.
-- 3. Sauvegarde de la base.
-- 4. Exécuter ce fichier à la main (psql ou éditeur SQL de Supabase).
-- 5. Marquer la migration comme annulée pour Prisma :
--      npx prisma migrate resolve --rolled-back 20261215100000_lot_2a_private_proof_and_tracking_link
--
-- Effets : liens privés déjà envoyés hors d'usage, E4 et E6 peuvent repartir
-- une fois, clés des justificatifs perdues (les anciennes adresses restent).
-- Rejouable : IF EXISTS partout.

DROP TABLE IF EXISTS "BookingTrackingLink";

ALTER TABLE "Booking" DROP COLUMN IF EXISTS "dossierCompleteAlertSentAt";
ALTER TABLE "Booking" DROP COLUMN IF EXISTS "clientReminderSentAt";
ALTER TABLE "Booking" DROP COLUMN IF EXISTS "authorizationExpiresAt";

ALTER TABLE "Pet" DROP COLUMN IF EXISTS "birthDateProofKey";
