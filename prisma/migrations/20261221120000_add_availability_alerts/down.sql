-- Retour arrière de 20261221120000_add_availability_alerts (à la main).
-- Supprime les alertes en cours : couper d'abord ALERTE_DISPONIBILITE_ACTIVE.
DROP TABLE IF EXISTS "AvailabilityAlert";
