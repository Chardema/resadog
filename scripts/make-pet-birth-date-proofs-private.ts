/**
 * Bascule en accès privé, chez UploadThing (updateACL), les justificatifs de
 * naissance déjà envoyés en public. Ne lit que les clés enregistrées : lancer
 * d'abord scripts/backfill-pet-birth-date-proof-keys.ts --apply. Les animaux
 * qui n'ont encore qu'une adresse sont listés, pas basculés.
 * Rejouable : rebasculer un fichier déjà privé est sans effet.
 *
 * À BLANC PAR DÉFAUT : compte les fichiers concernés. --apply bascule.
 * Refuse de tourner sans CONFIRM_PET_PROOF_ACL_PRIVATE=oui.
 * À lancer seulement après accord, la route de lecture déjà en production.
 * Ensuite : vérifier que l'équipe lit les justificatifs par l'administration.
 * Retour : updateACL(clés, "public-read") avec la même liste.
 *
 * Usage :
 *   CONFIRM_PET_PROOF_ACL_PRIVATE=oui DATABASE_URL=... UPLOADTHING_TOKEN=... npx tsx scripts/make-pet-birth-date-proofs-private.ts
 *   CONFIRM_PET_PROOF_ACL_PRIVATE=oui DATABASE_URL=... UPLOADTHING_TOKEN=... npx tsx scripts/make-pet-birth-date-proofs-private.ts --apply
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { UTApi } from "uploadthing/server";
import {
  ACL_CONFIRMATION_VARIABLE,
  getMissingConfirmation,
  isApplyRequested,
  runBirthDateProofAclSwitch,
} from "../src/lib/birth-date-proof-maintenance";

async function main() {
  const refusal = getMissingConfirmation(process.env, ACL_CONFIRMATION_VARIABLE);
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
  if (apply && !process.env.UPLOADTHING_TOKEN) {
    console.error("UPLOADTHING_TOKEN n'est pas défini.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  let utapi: UTApi | null = null;

  try {
    const summary = await runBirthDateProofAclSwitch({
      apply,
      store: {
        findRowsWithProof: () =>
          prisma.pet.findMany({
            where: { OR: [{ birthDateProofKey: { not: null } }, { birthDateProofUrl: { not: null } }] },
            select: { id: true, ownerId: true, birthDateProofUrl: true, birthDateProofKey: true },
            orderBy: { createdAt: "asc" },
          }),
      },
      // UTApi créé seulement en mode réel : le mode à blanc n'appelle pas UploadThing.
      api: {
        updateACL: (keys, acl) => {
          utapi ??= new UTApi();
          return utapi.updateACL(keys, acl);
        },
      },
    });

    console.log(apply ? "Mode réel (--apply)." : "Mode à blanc : rien n'est basculé.");
    console.log(`Fichiers à basculer en privé : ${summary.toSwitch}`);
    console.log(`Fichiers basculés : ${summary.switched}`);
    console.log(`Échecs : ${summary.failedKeys.length}`);
    for (const key of summary.failedKeys) console.log(`  - clé ${key}`);
    console.log(`Animaux sans clé (script de clés d'abord) : ${summary.withoutKey.length}`);
    for (const id of summary.withoutKey) console.log(`  - animal ${id}`);
    if (summary.failedKeys.length > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
