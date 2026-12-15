/**
 * Justificatif de date de naissance privé (C50), partie utilisable partout
 * (pages comprises).
 *
 * Le fichier est envoyé chez UploadThing en accès privé ; seule sa clé est
 * enregistrée (Pet.birthDateProofKey). L'ancienne adresse publique
 * (Pet.birthDateProofUrl) reste lue tant que la clé est vide. Le fichier se
 * lit seulement par la route /api/pets/[id]/birth-date-proof. Jeton d'envoi :
 * voir pet-birth-date-proof-token.ts (serveur).
 */

/** Durée de l'adresse signée UploadThing rendue par la route de lecture. */
export const BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS = 5 * 60;

// Clés UploadThing : lettres, chiffres, « - », « _ », « . » (anciennes clés
// « <uuid>_<nom>.pdf » comprises). Pas de « / » : jamais un chemin.
const UPLOADTHING_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;

export function isUploadThingKey(value: unknown): value is string {
  return typeof value === "string" && UPLOADTHING_KEY_PATTERN.test(value);
}

// Domaines des adresses de fichiers UploadThing (anciennes et actuelles).
function isUploadThingHost(hostname: string) {
  return hostname === "utfs.io"
    || hostname === "uploadthing.com"
    || hostname.endsWith(".uploadthing.com")
    || hostname.endsWith(".ufs.sh");
}

/**
 * Clé d'un fichier à partir de son adresse enregistrée :
 * « https://utfs.io/f/<clé> », « https://<app>.ufs.sh/f/<clé> »,
 * « https://utfs.io/a/<app>/<clé> ». Null si l'adresse n'a pas cette forme.
 */
export function extractUploadThingKeyFromUrl(value: string | null | undefined) {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !isUploadThingHost(url.hostname)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  let candidate: string | undefined;
  if (segments.length === 2 && segments[0] === "f") candidate = segments[1];
  if (segments.length === 3 && segments[0] === "a") candidate = segments[2];
  if (!candidate) return null;
  let key: string;
  try {
    key = decodeURIComponent(candidate);
  } catch {
    return null;
  }
  return isUploadThingKey(key) ? key : null;
}

type PetProofFields = {
  birthDateProofKey?: string | null;
  birthDateProofUrl?: string | null;
};

export function hasBirthDateProof(pet: PetProofFields) {
  return Boolean(pet.birthDateProofKey || pet.birthDateProofUrl);
}

/** Clé du fichier : la clé enregistrée, sinon celle tirée de l'ancienne adresse. */
export function getBirthDateProofFileKey(pet: PetProofFields) {
  if (isUploadThingKey(pet.birthDateProofKey)) return pet.birthDateProofKey;
  return extractUploadThingKeyFromUrl(pet.birthDateProofUrl);
}

/**
 * Clé lisible par le propriétaire : seulement une clé écrite par l'envoi à
 * jeton, qui efface l'ancienne adresse. Une clé accompagnée d'une adresse vient
 * du script de clés : l'ancien champ acceptait n'importe quelle adresse, le
 * fichier peut être celui d'un autre client. Lisible alors par l'équipe seule.
 */
export function getOwnerReadableBirthDateProofKey(pet: PetProofFields) {
  return isUploadThingKey(pet.birthDateProofKey) && !pet.birthDateProofUrl ? pet.birthDateProofKey : null;
}

/** Route de lecture (propriétaire connecté ou administration). */
export function getBirthDateProofPath(petId: string) {
  return `/api/pets/${encodeURIComponent(petId)}/birth-date-proof`;
}
