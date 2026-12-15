import { prisma } from "@/lib/db/prisma";
import { getBirthDateProofFileKey } from "@/lib/pet-birth-date-proof";
import { getUploadThingApi } from "@/lib/uploadthing-server";

type PetProofFields = {
  birthDateProofKey?: string | null;
  birthDateProofUrl?: string | null;
};

/**
 * Supprime chez UploadThing les justificatifs de ces animaux (clé enregistrée,
 * sinon clé tirée de l'ancienne adresse). Sans fichier : aucun appel.
 */
export async function deleteBirthDateProofFiles(pets: PetProofFields[]) {
  const keys = [...new Set(pets.map(getBirthDateProofFileKey).filter((key): key is string => Boolean(key)))];
  if (keys.length === 0) return { keys, deletedCount: 0 };
  const result = await getUploadThingApi().deleteFiles(keys);
  return { keys, deletedCount: result.deletedCount };
}

/**
 * Suppression d'un compte (C51) : à appeler AVANT de supprimer l'utilisateur
 * (ses animaux partent avec lui, les clés seraient perdues). Une erreur
 * UploadThing est propagée : ne pas supprimer le compte tant qu'elle n'est pas
 * résolue, sinon les fichiers restent sans propriétaire.
 */
export async function deleteUserBirthDateProofFiles(userId: string) {
  const pets = await prisma.pet.findMany({
    where: { ownerId: userId },
    select: { birthDateProofKey: true, birthDateProofUrl: true },
  });
  return deleteBirthDateProofFiles(pets);
}
