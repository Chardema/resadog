import { randomUUID } from "crypto";
import { BIRTH_DATE_PROOF_MAX_BYTES } from "@/lib/pet-birth-date-proof";

/**
 * Règles du fichier justificatif (C50), sans accès au stockage : partagées par
 * la route d'envoi (POST /api/pets/birth-date-proof) et le script de reprise
 * des anciens fichiers UploadThing. Le client Supabase est dans
 * birth-date-proof-storage.ts (serveur seulement).
 */

/** Bucket privé Supabase Storage des justificatifs. */
export const BIRTH_DATE_PROOF_BUCKET = "pet-birth-date-proofs";

export { BIRTH_DATE_PROOF_MAX_BYTES };

export type BirthDateProofFileType = {
  extension: "jpg" | "png" | "webp" | "heic" | "pdf";
  contentType: "image/jpeg" | "image/png" | "image/webp" | "image/heic" | "application/pdf";
};

/** Types acceptés, dans l'ordre de la liste du bucket. */
export const BIRTH_DATE_PROOF_CONTENT_TYPES: BirthDateProofFileType["contentType"][] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
];

// Marques HEIC/HEIF des photos de téléphone (« ftyp » puis la marque).
const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx"]);

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0) {
  return bytes.length >= offset + signature.length
    && signature.every((value, index) => bytes[offset + index] === value);
}

function ascii(bytes: Uint8Array, start: number, end: number) {
  return bytes.length >= end ? String.fromCharCode(...bytes.subarray(start, end)) : "";
}

/**
 * Type du fichier lu sur ses premiers octets, jamais sur le type annoncé ni
 * le nom. Null si ce n'est ni une image JPEG, PNG, WebP ou HEIC, ni un PDF.
 */
export function detectBirthDateProofFileType(bytes: Uint8Array): BirthDateProofFileType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { extension: "jpg", contentType: "image/jpeg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { extension: "png", contentType: "image/png" };
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return { extension: "webp", contentType: "image/webp" };
  }
  if (ascii(bytes, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(bytes, 8, 12))) {
    return { extension: "heic", contentType: "image/heic" };
  }
  if (ascii(bytes, 0, 5) === "%PDF-") return { extension: "pdf", contentType: "application/pdf" };
  return null;
}

/** Clé d'un nouvel envoi : « <userId>/<uuid>.<ext> », tirée au hasard côté serveur. */
export function createBirthDateProofUploadKey(userId: string, extension: BirthDateProofFileType["extension"]) {
  return `${userId}/${randomUUID()}.${extension}`;
}

/**
 * Clé de la copie d'un ancien fichier : « legacy/<ownerId>/<petId>.<ext> ».
 * Fixe pour un animal : rejouer le script retrouve la copie déjà faite au lieu
 * d'en créer une autre. Le préfixe « legacy/ » la garde lisible par l'équipe
 * seule (getOwnerReadableBirthDateProofKey).
 */
export function createMigratedBirthDateProofKey(
  ownerId: string,
  petId: string,
  extension: BirthDateProofFileType["extension"]
) {
  return `legacy/${ownerId}/${petId}.${extension}`;
}
