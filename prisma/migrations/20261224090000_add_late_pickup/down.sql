-- Retour arrière de 20261224090000_add_late_pickup (à la main).
-- Couper d'abord RETARD_REPRISE_ACTIF, puis exporter les deux tables : elles
-- portent les preuves d'accord et la trace des débits. Les paiements déjà
-- encaissés restent dans Stripe.
DROP TABLE IF EXISTS "LatePickupFee";
DROP TABLE IF EXISTS "LatePickupConsent";
