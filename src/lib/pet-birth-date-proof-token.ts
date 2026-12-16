import { createHmac, timingSafeEqual } from "crypto";
import { isBirthDateProofUploadKey } from "@/lib/pet-birth-date-proof";

/**
 * Preuve sans état qu'une clé de justificatif vient d'un envoi de ce compte
 * (C50, serveur seulement). Seules les clés d'envoi du bucket
 * (« <userId>/<uuid>.<ext> », userId de ce compte) sont signées ou acceptées.
 * À la fin de l'envoi (POST /api/pets/birth-date-proof), le serveur rend un jeton
 * « <expiration en ms>.<HMAC-SHA256 base64url> » signé avec AUTH_SECRET (ou
 * NEXTAUTH_SECRET) sur « pet-birth-date-proof:<userId>:<clé>:<expiration> ».
 * Les routes des animaux refusent toute clé nouvelle sans ce jeton : une
 * adresse ou la clé d'un autre compte n'est jamais acceptée.
 */

export const BIRTH_DATE_PROOF_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

function getSecret() {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || null;
}

function sign(secret: string, userId: string, key: string, expiresAt: number) {
  return createHmac("sha256", secret)
    .update(`pet-birth-date-proof:${userId}:${key}:${expiresAt}`)
    .digest("base64url");
}

/** Jeton rendu à la fin de l'envoi ; null sans secret (aucune clé acceptée). */
export function signBirthDateProofUpload(userId: string, key: string, now = Date.now()) {
  const secret = getSecret();
  if (!secret || !isBirthDateProofUploadKey(key, userId)) return null;
  const expiresAt = now + BIRTH_DATE_PROOF_UPLOAD_TTL_MS;
  return `${expiresAt}.${sign(secret, userId, key, expiresAt)}`;
}

/** Vrai si la clé a été envoyée par ce compte et que le jeton n'a pas expiré. */
export function isBirthDateProofUploadValid(token: unknown, userId: string, key: unknown, now = Date.now()) {
  const secret = getSecret();
  if (!secret || typeof token !== "string" || !isBirthDateProofUploadKey(key, userId)) return false;
  const match = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (expiresAt <= now || expiresAt > now + BIRTH_DATE_PROOF_UPLOAD_TTL_MS) return false;
  const expected = Buffer.from(sign(secret, userId, key, expiresAt));
  const received = Buffer.from(match[2]);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export type BirthDateProofInput =
  | { kind: "unchanged" }
  | { kind: "removed" }
  | { kind: "set"; key: string }
  | { kind: "invalid" };

/**
 * Champ « justificatif » reçu par les routes des animaux. Absent : inchangé.
 * Vide : retiré. Clé déjà enregistrée pour cet animal : inchangé. Autre clé :
 * acceptée seulement avec le jeton rendu à ce compte à la fin de l'envoi.
 */
export function resolveBirthDateProofInput({
  key,
  token,
  userId,
  currentKey,
  now = Date.now(),
}: {
  key: string | undefined;
  token: unknown;
  userId: string;
  currentKey?: string | null;
  now?: number;
}): BirthDateProofInput {
  if (key === undefined) return { kind: "unchanged" };
  if (key === "") return { kind: "removed" };
  if (currentKey && key === currentKey) return { kind: "unchanged" };
  return isBirthDateProofUploadValid(token, userId, key, now) ? { kind: "set", key } : { kind: "invalid" };
}
