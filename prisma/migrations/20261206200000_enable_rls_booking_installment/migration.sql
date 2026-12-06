-- Row Level Security sans règle, comme les autres tables de la base de production :
-- bloque l'accès par l'API publique de Supabase (clé anon), sans effet sur Prisma
-- (rôle propriétaire). Déjà appliqué à la main en production le 6/12/2026.
ALTER TABLE "BookingInstallment" ENABLE ROW LEVEL SECURITY;
