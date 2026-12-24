-- Retour arrière de 20261224100000_add_photo_pack_terms (à la main), avant celui
-- de 20261222100000_add_photo_pack. Efface la preuve des conditions acceptées et
-- les dates de demande : les copier d'abord si des packs ont été vendus.
ALTER TABLE "PhotoPackLinkReplacement" DROP COLUMN IF EXISTS "requestedOn";
ALTER TABLE "PhotoPack" DROP COLUMN IF EXISTS "termsVersion";
ALTER TABLE "PhotoPack" DROP COLUMN IF EXISTS "cgvVersion";
