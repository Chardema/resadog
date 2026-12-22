-- Nuit isolée. Migration additive : 1 valeur d'enum nouvelle, aucune table,
-- aucune ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur la valeur.
-- À appliquer à la main (prisma migrate deploy) avant d'activer
-- NUIT_ISOLEE_ACTIVE.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

ALTER TYPE "BookingDiscountSource" ADD VALUE IF NOT EXISTS 'ISOLATED_NIGHT';
