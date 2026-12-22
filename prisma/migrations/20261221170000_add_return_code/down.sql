-- Retour arrière de 20261221170000_add_return_code (à la main).
-- Couper d'abord CODE_RETOUR_ACTIF. Les réservations déjà remisées gardent
-- leur prix et leur source de remise ; les crédits déjà débités le restent.
-- PostgreSQL ne sait pas retirer une valeur d'enum : 'RETURN_CODE' reste, sans
-- effet tant qu'aucune ligne ne l'utilise.
DROP TABLE IF EXISTS "ReturnCodeUse";
DROP TABLE IF EXISTS "ReturnCode";
ALTER TABLE "Booking" DROP COLUMN IF EXISTS "returnCodePlan";
