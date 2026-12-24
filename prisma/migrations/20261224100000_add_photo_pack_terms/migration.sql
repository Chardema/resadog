-- Pack photos : version des conditions publiées à l'achat (CGV et article 5 bis)
-- et date de la demande du client pour un nouveau lien. Ajout seul, colonnes
-- vides autorisées : aucune ligne existante n'est modifiée.
ALTER TABLE "PhotoPack" ADD COLUMN IF NOT EXISTS "cgvVersion" TEXT;
ALTER TABLE "PhotoPack" ADD COLUMN IF NOT EXISTS "termsVersion" TEXT;
ALTER TABLE "PhotoPackLinkReplacement" ADD COLUMN IF NOT EXISTS "requestedOn" DATE;
