import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

// Pour Prisma 7, un driver adapter est requis à l'instanciation de PrismaClient
const connectionString =
  process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/resadog_placeholder';

const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);

// Colonnes dont la migration suit la mise en ligne (réglage coupé) : jamais lues
// par défaut, sinon toute lecture d'une réservation échoue tant que la colonne
// n'existe pas. Pour la lire : un `select` explicite.
const omit = { booking: { returnCodePlan: true } } as const;

const prismaInstance = new PrismaClient({
  adapter,
  omit,
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  // Type inchangé pour les appelants : seule la lecture par défaut est réduite
  // (un essai vérifie qu'aucune lecture de la colonne ne compte dessus).
}) as unknown as PrismaClient;

export const prisma = globalForPrisma.prisma ?? prismaInstance;

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
