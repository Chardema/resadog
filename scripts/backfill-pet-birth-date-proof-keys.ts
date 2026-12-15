/**
 * Remplit Pet.birthDateProofKey à partir de l'adresse déjà enregistrée
 * (Pet.birthDateProofUrl), seulement pour les lignes dont la clé est vide.
 * Rejouable : une ligne déjà remplie n'est jamais touchée. Un fichier que des
 * animaux de comptes différents référencent (l'ancien champ acceptait
 * n'importe quelle adresse) n'est jamais écrit : il est listé.
 * Facultatif : la copie vers le bucket privé
 * (scripts/copy-pet-birth-date-proofs-to-storage.ts) lit aussi l'adresse.
 *
 * À BLANC PAR DÉFAUT : compte et affiche ce qui serait écrit. --apply écrit.
 * Refuse de tourner sans CONFIRM_PET_PROOF_KEY_BACKFILL=oui.
 * À lancer seulement après accord, la migration 20261215100000 appliquée.
 *
 * Usage :
 *   CONFIRM_PET_PROOF_KEY_BACKFILL=oui DATABASE_URL=... npx tsx scripts/backfill-pet-birth-date-proof-keys.ts
 *   CONFIRM_PET_PROOF_KEY_BACKFILL=oui DATABASE_URL=... npx tsx scripts/backfill-pet-birth-date-proof-keys.ts --apply
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import {
  BACKFILL_CONFIRMATION_VARIABLE,
  getMissingConfirmation,
  isApplyRequested,
  runBirthDateProofKeyBackfill,
} from "../src/lib/birth-date-proof-maintenance";

async function main() {
  const refusal = getMissingConfirmation(process.env, BACKFILL_CONFIRMATION_VARIABLE);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL n'est pas défini.");
    process.exit(1);
  }

  const apply = isApplyRequested(process.argv.slice(2));
  const pool = new Pool({ connectionString });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    const summary = await runBirthDateProofKeyBackfill({
      apply,
      store: {
        findRowsWithProof: () =>
          prisma.pet.findMany({
            where: { OR: [{ birthDateProofKey: { not: null } }, { birthDateProofUrl: { not: null } }] },
            select: { id: true, ownerId: true, birthDateProofUrl: true, birthDateProofKey: true },
            orderBy: { createdAt: "asc" },
          }),
        setKeyIfEmpty: async (id, key) => {
          const { count } = await prisma.pet.updateMany({
            where: { id, birthDateProofKey: null },
            data: { birthDateProofKey: key },
          });
          return count;
        },
      },
    });

    console.log(apply ? "Mode réel (--apply)." : "Mode à blanc : rien n'est écrit.");
    console.log(`Clés à remplir : ${summary.toWrite}`);
    console.log(`Clés écrites : ${summary.written}`);
    console.log(`Clés déjà remplies (non touchées) : ${summary.alreadyKeyed}`);
    console.log(`Adresses non reconnues (à regarder à la main) : ${summary.unrecognized.length}`);
    for (const id of summary.unrecognized) console.log(`  - animal ${id}`);
    console.log(`Fichiers partagés entre comptes (non écrits, à regarder à la main) : ${summary.shared.length}`);
    for (const { id, key } of summary.shared) console.log(`  - animal ${id}, clé ${key}`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
