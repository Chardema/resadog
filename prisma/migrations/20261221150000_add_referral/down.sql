-- Retour arrière de 20261221150000_add_referral (à la main).
-- Couper d'abord PARRAINAGE_ACTIF. Les crédits déjà émis restent des codes
-- promo ordinaires (table "Coupon") et des lignes du registre de fidélité.
-- PostgreSQL ne sait pas retirer une valeur d'enum : 'REFERRAL' et
-- 'REFERRAL_CREDIT' restent, sans effet tant qu'aucune ligne ne les utilise.
DROP TABLE IF EXISTS "Referral";
DROP TABLE IF EXISTS "ReferralCode";
