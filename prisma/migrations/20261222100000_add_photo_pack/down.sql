-- Retour arrière de 20261222100000_add_photo_pack (à la main).
-- Couper d'abord PACK_PHOTOS_ACTIVE, puis libérer ou rembourser dans Stripe
-- tout pack encore autorisé ou payé : ces lignes portent leurs identifiants.
-- Ni les réservations ni les paiements de garde ne sont touchés.
DROP TABLE IF EXISTS "PhotoPackEvent";
DROP TABLE IF EXISTS "PhotoPackLinkReplacement";
DROP TABLE IF EXISTS "PhotoPack";
