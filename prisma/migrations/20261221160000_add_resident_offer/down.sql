-- Retour arrière de 20261221160000_add_resident_offer (à la main).
-- Couper d'abord RESIDENTS_BUSSY_ACTIF. Les réservations déjà remisées gardent
-- leur prix et leur source de remise.
-- PostgreSQL ne sait pas retirer une valeur d'enum : 'RESIDENT' reste, sans
-- effet tant qu'aucune ligne ne l'utilise.
DROP TABLE IF EXISTS "ResidentOfferUse";
