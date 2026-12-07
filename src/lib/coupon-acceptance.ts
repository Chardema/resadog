import { createHmac, timingSafeEqual } from "crypto";

/**
 * Preuve sans état qu'un code a déjà été accepté pour un compte : la
 * revalidation du même code (changement du devis) n'est pas comptée dans la
 * limite de 20 validations par heure, qui vise les essais de codes différents.
 *
 * Jeton « <expiration en ms>.<HMAC-SHA256 base64url> », signé avec
 * AUTH_SECRET (ou NEXTAUTH_SECRET) sur « coupon-accepted:<userId>:<CODE>:<expiration> ».
 * Aucune table : rien n'est stocké, le jeton est rendu par la validation
 * acceptée et renvoyé par la page.
 */

export const COUPON_ACCEPTANCE_TTL_MS = 24 * 60 * 60 * 1000;

function getSecret() {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || null;
}

function sign(secret: string, userId: string, code: string, expiresAt: number) {
  return createHmac("sha256", secret)
    .update(`coupon-accepted:${userId}:${code.toUpperCase()}:${expiresAt}`)
    .digest("base64url");
}

/** Jeton pour ce compte et ce code ; null sans secret (aucune exemption). */
export function signCouponAcceptance(userId: string, code: string, now = Date.now()) {
  const secret = getSecret();
  if (!secret) return null;
  const expiresAt = now + COUPON_ACCEPTANCE_TTL_MS;
  return `${expiresAt}.${sign(secret, userId, code, expiresAt)}`;
}

/** Vrai si le jeton a été rendu à ce compte pour ce code et n'a pas expiré. */
export function isCouponAcceptanceValid(token: unknown, userId: string, code: string, now = Date.now()) {
  const secret = getSecret();
  if (!secret || typeof token !== "string") return false;
  const match = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (expiresAt <= now || expiresAt > now + COUPON_ACCEPTANCE_TTL_MS) return false;
  const expected = Buffer.from(sign(secret, userId, code, expiresAt));
  const received = Buffer.from(match[2]);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
