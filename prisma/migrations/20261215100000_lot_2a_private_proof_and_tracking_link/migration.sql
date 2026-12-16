-- Lot 2a (PR 2) : justificatif privé, rappels uniques, fin de validité de la
-- carte et lien privé de suivi. Migration additive : 4 colonnes vides permises
-- et 1 table nouvelle, aucune ligne existante modifiée.
--
-- Rejouable à la main sans effet : IF NOT EXISTS sur chaque colonne, table et
-- index, contrainte de clé étrangère posée seulement si elle manque.
-- À appliquer à la main (prisma migrate deploy) AVANT la fusion de la PR :
-- les migrations ne tournent pas au build et Vercel déploie dès la fusion.
-- Retour arrière : voir down.sql dans ce dossier (non appliqué automatiquement).

-- Clé UploadThing du justificatif (fichier privé). L'ancienne adresse
-- birthDateProofUrl reste lue tant que la clé est vide.
ALTER TABLE "Pet" ADD COLUMN IF NOT EXISTS "birthDateProofKey" TEXT;

-- Fin de validité de l'autorisation bancaire, relance du client (E6) et
-- alerte « dossier complet » (E4).
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "authorizationExpiresAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "clientReminderSentAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "dossierCompleteAlertSentAt" TIMESTAMP(3);

-- Lien privé de suivi : seul le hachage du jeton est enregistré.
CREATE TABLE IF NOT EXISTS "BookingTrackingLink" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "BookingTrackingLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BookingTrackingLink_bookingId_key" ON "BookingTrackingLink"("bookingId");

CREATE UNIQUE INDEX IF NOT EXISTS "BookingTrackingLink_tokenHash_key" ON "BookingTrackingLink"("tokenHash");

-- Le lien est supprimé avec la demande.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'BookingTrackingLink_bookingId_fkey'
          AND conrelid = '"BookingTrackingLink"'::regclass
    ) THEN
        ALTER TABLE "BookingTrackingLink"
            ADD CONSTRAINT "BookingTrackingLink_bookingId_fkey"
            FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Row Level Security sans règle, comme les autres tables (migration
-- 20261206200000) : bloque l'API publique de Supabase (clé anon), sans effet
-- sur Prisma (rôle propriétaire). Sans effet si déjà activé.
ALTER TABLE "BookingTrackingLink" ENABLE ROW LEVEL SECURITY;
