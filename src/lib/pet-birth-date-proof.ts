/**
 * Justificatif de date de naissance privé (C50), partie utilisable partout
 * (pages comprises).
 *
 * Le fichier est envoyé dans le bucket privé Supabase Storage par la route
 * POST /api/pets/birth-date-proof ; seule sa clé (chemin de l'objet) est
 * enregistrée (Pet.birthDateProofKey). Il se lit seulement par la route
 * /api/pets/[id]/birth-date-proof (adresse signée courte). Les anciens
 * fichiers restent chez UploadThing tant que le script de reprise ne les a pas
 * copiés : ancienne clé UploadThing, ou ancienne adresse
 * (Pet.birthDateProofUrl) quand la clé est vide. Jeton d'envoi : voir
 * pet-birth-date-proof-token.ts (serveur).
 */

/** Route d'envoi du justificatif dans le bucket privé. */
export const BIRTH_DATE_PROOF_UPLOAD_PATH = "/api/pets/birth-date-proof";

/** 4 Mo, comme l'ancien envoi UploadThing. */
export const BIRTH_DATE_PROOF_MAX_BYTES = 4 * 1024 * 1024;

/** Durée de l'adresse signée rendue par la route de lecture. */
export const BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS = 5 * 60;

// Clés du bucket, toujours construites côté serveur, jamais tirées d'un nom
// de fichier :
// - envoi d'un client : « <userId>/<uuid>.<ext> » ;
// - copie d'un ancien fichier par le script : « legacy/<ownerId>/<petId>.<ext> ».
const ID = "[A-Za-z0-9_-]{1,64}";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const EXTENSION = "(?:jpg|png|webp|heic|pdf)";
const UPLOADED_KEY_PATTERN = new RegExp(`^(${ID})/${UUID}\\.${EXTENSION}$`);
const MIGRATED_KEY_PATTERN = new RegExp(`^legacy/${ID}/${ID}\\.${EXTENSION}$`);

/** Clé d'un envoi par la route ; avec `userId`, seulement un envoi de ce compte. */
export function isBirthDateProofUploadKey(value: unknown, userId?: string): value is string {
  if (typeof value !== "string") return false;
  const match = UPLOADED_KEY_PATTERN.exec(value);
  return match !== null && (userId === undefined || match[1] === userId);
}

/** Clé d'un ancien fichier UploadThing copié dans le bucket par le script de reprise. */
export function isMigratedBirthDateProofKey(value: unknown): value is string {
  return typeof value === "string" && MIGRATED_KEY_PATTERN.test(value);
}

/** Clé d'un objet du bucket privé (envoi ou copie). */
export function isBirthDateProofStorageKey(value: unknown): value is string {
  return isBirthDateProofUploadKey(value) || isMigratedBirthDateProofKey(value);
}

/** Justificatif PDF : la route de lecture le fait télécharger, comme avant. */
export function isPdfBirthDateProofKey(key: string) {
  return key.endsWith(".pdf");
}

// Anciennes clés UploadThing : lettres, chiffres, « - », « _ », « . »
// (« <uuid>_<nom>.pdf » compris). Pas de « / » : jamais une clé du bucket.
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

/**
 * Clé du fichier : la clé enregistrée (bucket ou ancienne clé UploadThing),
 * sinon celle tirée de l'ancienne adresse. Le stockage se lit sur la forme :
 * isBirthDateProofStorageKey pour le bucket, sinon UploadThing.
 */
export function getBirthDateProofFileKey(pet: PetProofFields) {
  const key = pet.birthDateProofKey;
  if (isBirthDateProofStorageKey(key) || isUploadThingKey(key)) return key;
  return extractUploadThingKeyFromUrl(pet.birthDateProofUrl);
}

/**
 * Clé lisible par le propriétaire : seulement une clé du bucket écrite par
 * l'envoi à jeton (« <userId>/<uuid>.<ext> », de ce compte si `ownerId` est
 * donné), qui efface l'ancienne adresse. Une ancienne clé UploadThing ou une
 * copie du script de reprise (« legacy/... ») vient d'une adresse : l'ancien
 * champ acceptait n'importe quelle adresse, le fichier peut être celui d'un
 * autre client. Lisible alors par l'équipe seule.
 */
export function getOwnerReadableBirthDateProofKey(pet: PetProofFields & { ownerId?: string }) {
  return isBirthDateProofUploadKey(pet.birthDateProofKey, pet.ownerId) && !pet.birthDateProofUrl
    ? pet.birthDateProofKey
    : null;
}

/** Route de lecture (propriétaire connecté ou administration). */
export function getBirthDateProofPath(petId: string) {
  return `/api/pets/${encodeURIComponent(petId)}/birth-date-proof`;
}
