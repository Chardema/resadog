/**
 * Copie les anciens justificatifs de naissance (fichiers UploadThing, publics
 * sur l'offre gratuite) dans le bucket privé Supabase « pet-birth-date-proofs »,
 * puis enregistre la nouvelle clé et efface l'ancienne adresse. Remplace
 * l'ancien script de bascule en privé (updateACL), impossible sans offre
 * UploadThing payante. Logique et garde-fous : runBirthDateProofLegacyCopy
 * (src/lib/birth-date-proof-maintenance.ts).
 *
 * À BLANC PAR DÉFAUT : compte et liste, n'appelle ni UploadThing ni Supabase.
 * --apply copie (téléchargement, vérification taille et type, envoi, relecture,
 * écriture en base). --delete-legacy, avec --apply seulement, supprime en plus
 * chaque ancien fichier UploadThing après relecture de sa copie et écriture
 * de la nouvelle clé : la clé UploadThing n'étant plus en base ensuite, il
 * faut le demander dans le même passage pour que la suppression soit faite.
 * Refuse de tourner sans CONFIRM_PET_PROOF_COPY_TO_STORAGE=oui.
 * Rejouable. Journal : identifiants d'animaux seulement, jamais de clé,
 * d'adresse de fichier ni de variable.
 *
 * À lancer seulement après accord : bucket créé, route d'envoi en production.
 *
 * Usage :
 *   CONFIRM_PET_PROOF_COPY_TO_STORAGE=oui DATABASE_URL=... npx tsx scripts/copy-pet-birth-date-proofs-to-storage.ts
 *   CONFIRM_PET_PROOF_COPY_TO_STORAGE=oui DATABASE_URL=... UPLOADTHING_TOKEN=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     npx tsx scripts/copy-pet-birth-date-proofs-to-storage.ts --apply [--delete-legacy]
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import { UTApi } from "uploadthing/server";
import {
  COPY_CONFIRMATION_VARIABLE,
  getMissingConfirmation,
  isApplyRequested,
  isDeleteLegacyRequested,
  isStorageAlreadyExistsError,
  runBirthDateProofLegacyCopy,
  type LegacyFileApi,
  type StorageBucketApi,
} from "../src/lib/birth-date-proof-maintenance";
import { BIRTH_DATE_PROOF_BUCKET } from "../src/lib/pet-birth-date-proof-upload";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// Lit au plus maxBytes + 1 octets : au-delà, la taille est refusée sans tout charger.
async function readAtMost(response: Response, maxBytes: number) {
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total <= maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(Math.min(total, maxBytes + 1));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset);
    bytes.set(part, offset);
    offset += part.length;
    if (offset >= bytes.length) break;
  }
  return bytes;
}

function createLegacyApi(): LegacyFileApi {
  const utapi = new UTApi();
  return {
    async download(legacyKey, maxBytes) {
      const { ufsUrl } = await utapi.generateSignedURL(legacyKey, { expiresIn: 60 });
      const response = await fetch(ufsUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (Number(response.headers.get("content-length")) > maxBytes) return new Uint8Array(maxBytes + 1);
      return readAtMost(response, maxBytes);
    },
    deleteFiles: (legacyKeys) => utapi.deleteFiles(legacyKeys),
  };
}

function createBucketApi(url: string, serviceRoleKey: string): StorageBucketApi {
  const bucket = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).storage.from(BIRTH_DATE_PROOF_BUCKET);
  return {
    async upload(path, bytes, contentType) {
      const { error } = await bucket.upload(path, bytes, { contentType, upsert: false });
      if (!error) return "created";
      if (isStorageAlreadyExistsError(error as { message?: string; statusCode?: string; status?: number })) {
        return "exists";
      }
      throw new Error(error.message);
    },
    async download(path) {
      const { data, error } = await bucket.download(path);
      if (error) throw new Error(error.message);
      return new Uint8Array(await data.arrayBuffer());
    },
    async remove(path) {
      const { error } = await bucket.remove([path]);
      if (error) throw new Error(error.message);
    },
  };
}

async function main() {
  const refusal = getMissingConfirmation(process.env, COPY_CONFIRMATION_VARIABLE);
  if (refusal) fail(refusal);
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) fail("DATABASE_URL n'est pas défini.");

  const argv = process.argv.slice(2);
  const apply = isApplyRequested(argv);
  const deleteLegacy = isDeleteLegacyRequested(argv);
  if (deleteLegacy && !apply) fail("--delete-legacy demande --apply.");

  // Accès réels créés seulement en mode --apply : le mode à blanc ne lit que la base.
  let legacy: LegacyFileApi;
  let bucket: StorageBucketApi;
  if (apply) {
    const supabaseUrl = process.env.SUPABASE_URL?.trim();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (!process.env.UPLOADTHING_TOKEN) fail("UPLOADTHING_TOKEN n'est pas défini.");
    if (!supabaseUrl || !serviceRoleKey) fail("SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY doivent être définis.");
    legacy = createLegacyApi();
    bucket = createBucketApi(supabaseUrl, serviceRoleKey);
  } else {
    const unused = () => Promise.reject(new Error("mode à blanc"));
    legacy = { download: unused, deleteFiles: unused };
    bucket = { upload: unused, download: unused, remove: unused };
  }

  const pool = new Pool({ connectionString });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  // L'ancien champ acceptait n'importe quelle adresse UploadThing : la même clé
  // peut servir ailleurs (photo d'animal, avatar, pièce jointe d'un message ou
  // du journal). Toute référence, quel que soit le champ, empêche la suppression.
  let journalKeys: Set<string> | undefined;
  const urlEndsWith = (legacyKey: string) => ({ endsWith: `/${legacyKey}` });
  async function countLegacyReferences(legacyKey: string) {
    const [pets, users, messages] = await Promise.all([
      prisma.pet.count({
        where: {
          OR: [
            { birthDateProofKey: legacyKey },
            { birthDateProofUrl: urlEndsWith(legacyKey) },
            { imageUrl: urlEndsWith(legacyKey) },
          ],
        },
      }),
      prisma.user.count({ where: { image: urlEndsWith(legacyKey) } }),
      prisma.message.count({ where: { mediaUrl: urlEndsWith(legacyKey) } }),
    ]);
    if (!journalKeys) {
      // Tableau d'adresses : lu une fois, réduit au dernier segment de chaque adresse.
      const entries = await prisma.journalEntry.findMany({
        where: { mediaUrls: { isEmpty: false } },
        select: { mediaUrls: true },
      });
      journalKeys = new Set(entries.flatMap((entry) => entry.mediaUrls.map((url) => url.split("/").pop() ?? "")));
    }
    return pets + users + messages + (journalKeys.has(legacyKey) ? 1 : 0);
  }

  try {
    const summary = await runBirthDateProofLegacyCopy({
      apply,
      deleteLegacy,
      legacy,
      bucket,
      store: {
        findRowsWithProof: () =>
          prisma.pet.findMany({
            where: { OR: [{ birthDateProofKey: { not: null } }, { birthDateProofUrl: { not: null } }] },
            select: { id: true, ownerId: true, birthDateProofUrl: true, birthDateProofKey: true },
            orderBy: { createdAt: "asc" },
          }),
        replaceWithStorageKey: async (row, storageKey) => {
          const { count } = await prisma.pet.updateMany({
            where: { id: row.id, birthDateProofKey: row.birthDateProofKey, birthDateProofUrl: row.birthDateProofUrl },
            data: { birthDateProofKey: storageKey, birthDateProofUrl: null },
          });
          return count;
        },
        countLegacyReferences,
      },
    });

    console.log(
      apply
        ? `Mode réel (--apply${deleteLegacy ? " --delete-legacy" : ""}).`
        : "Mode à blanc : rien n'est copié, écrit ni supprimé."
    );
    console.log(`Justificatifs à copier : ${summary.toCopy}`);
    console.log(`Copiés, relus et enregistrés : ${summary.copied}`);
    console.log(`Déjà dans le bucket (non touchés) : ${summary.alreadyInStorage}`);
    if (deleteLegacy) {
      console.log(`Anciens fichiers UploadThing supprimés : ${summary.legacyDeleted}`);
      console.log(`Anciens fichiers gardés (encore référencés par un autre animal) : ${summary.legacyKept}`);
    } else if (apply) {
      console.log("Anciens fichiers UploadThing gardés (pas de --delete-legacy).");
    }
    console.log(`Refusés (taille ou type) : ${summary.rejected.length}`);
    for (const { id, reason } of summary.rejected) console.log(`  - animal ${id} : ${reason}`);
    console.log(`Échecs : ${summary.failed.length}`);
    for (const { id, reason } of summary.failed) console.log(`  - animal ${id} : ${reason}`);
    console.log(`Clés ou adresses non reconnues (à regarder à la main) : ${summary.unrecognized.length}`);
    for (const id of summary.unrecognized) console.log(`  - animal ${id}`);
    console.log(`Fichiers partagés entre comptes (ni copiés ni supprimés, à regarder à la main) : ${summary.shared.length}`);
    for (const id of summary.shared) console.log(`  - animal ${id}`);
    if (summary.failed.length > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  // Message seul : jamais d'objet d'erreur complet (en-têtes, jetons).
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
