import { prisma } from "@/lib/db/prisma";
import { getBirthDateProofBucket } from "@/lib/birth-date-proof-storage";
import { getBirthDateProofFileKey, isBirthDateProofStorageKey } from "@/lib/pet-birth-date-proof";
import { getUploadThingApi } from "@/lib/uploadthing-server";

type PetProofFields = {
  birthDateProofKey?: string | null;
  birthDateProofUrl?: string | null;
};

/**
 * Clés parmi `keys` encore référencées par un animal (clé enregistrée ou
 * ancienne adresse qui finit par la clé), hors animaux de `excludeOwnerId`.
 *
 * Avant la clé, le champ acceptait n'importe quelle adresse : un compte a pu
 * enregistrer l'adresse du fichier d'un autre. Une clé référencée ailleurs
 * n'est donc jamais supprimée (sinon un compte pourrait détruire le fichier
 * d'un autre). La garder ne l'expose pas : un client ne lit jamais une clé
 * tirée d'une adresse (getOwnerReadableBirthDateProofKey).
 */
export async function findBirthDateProofKeysReferencedElsewhere(
  keys: readonly string[],
  { excludeOwnerId }: { excludeOwnerId?: string } = {}
) {
  if (keys.length === 0) return new Set<string>();
  const rows = await prisma.pet.findMany({
    where: {
      ...(excludeOwnerId ? { ownerId: { not: excludeOwnerId } } : {}),
      OR: keys.flatMap((key) => [
        { birthDateProofKey: key },
        { birthDateProofUrl: { endsWith: `/${key}` } },
      ]),
    },
    select: { birthDateProofKey: true, birthDateProofUrl: true },
  });
  const wanted = new Set(keys);
  const referenced = new Set<string>();
  for (const row of rows) {
    for (const key of [row.birthDateProofKey, getBirthDateProofFileKey({ birthDateProofUrl: row.birthDateProofUrl })]) {
      if (key && wanted.has(key)) referenced.add(key);
    }
  }
  return referenced;
}

/**
 * Supprime les justificatifs de ces animaux (clé enregistrée, sinon clé tirée
 * de l'ancienne adresse), sauf ceux qu'un autre animal référence encore
 * (gardés, rendus dans `kept`). Clé du bucket : remove() dans le bucket privé ;
 * ancienne clé UploadThing : deleteFiles() chez UploadThing. Sans fichier :
 * aucun appel. Les animaux passés doivent déjà être supprimés, ou exclus par
 * `excludeOwnerId` (suppression d'un compte).
 */
export async function deleteBirthDateProofFiles(
  pets: PetProofFields[],
  options: { excludeOwnerId?: string } = {}
) {
  const candidates = [...new Set(pets.map(getBirthDateProofFileKey).filter((key): key is string => Boolean(key)))];
  const referenced = await findBirthDateProofKeysReferencedElsewhere(candidates, options);
  const keys = candidates.filter((key) => !referenced.has(key));
  const kept = candidates.filter((key) => referenced.has(key));
  const storageKeys = keys.filter((key) => isBirthDateProofStorageKey(key));
  const legacyKeys = keys.filter((key) => !isBirthDateProofStorageKey(key));

  let deletedCount = 0;
  if (storageKeys.length > 0) {
    const { data, error } = await getBirthDateProofBucket().remove(storageKeys);
    if (error) throw new Error(error.message);
    deletedCount += data.length;
  }
  if (legacyKeys.length > 0) {
    deletedCount += (await getUploadThingApi().deleteFiles(legacyKeys)).deletedCount;
  }
  return { keys, kept, deletedCount };
}

/**
 * Suppression d'un compte (C51) : à appeler AVANT de supprimer l'utilisateur
 * (ses animaux partent avec lui, les clés seraient perdues). Une erreur du
 * stockage est propagée : ne pas supprimer le compte tant qu'elle n'est pas
 * résolue, sinon les fichiers restent sans propriétaire.
 */
export async function deleteUserBirthDateProofFiles(userId: string) {
  const pets = await prisma.pet.findMany({
    where: { ownerId: userId },
    select: { birthDateProofKey: true, birthDateProofUrl: true },
  });
  return deleteBirthDateProofFiles(pets, { excludeOwnerId: userId });
}
