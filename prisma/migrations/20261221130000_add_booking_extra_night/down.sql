-- Retour arrière de 20261221130000_add_booking_extra_night (à la main).
-- Couper d'abord NUIT_SUPPLEMENTAIRE_ACTIVE. Les extensions déjà payées
-- restent appliquées aux réservations (dates et total).
-- PostgreSQL ne sait pas retirer une valeur d'enum : 'EXTRA_NIGHT' reste dans
-- "BookingDiscountSource", sans effet tant qu'aucune ligne ne l'utilise.
DROP TABLE IF EXISTS "BookingExtraNight";
