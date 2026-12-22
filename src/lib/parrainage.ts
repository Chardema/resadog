// Parrainage : règles pures, sans base de données (testées seules).
//
// Le filleul reçoit REFERRAL_AMOUNT € sur sa première garde dont le prix hors
// options et suppléments, avant remise, est strictement supérieur à
// REFERRAL_MIN_AMOUNT €. Le parrain reçoit REFERRAL_AMOUNT € de crédit une
// fois cette garde réalisée (COMPLETED) et payée. Chaque avantage vaut
// REFERRAL_VALIDITY_DAYS jours à partir de sa propre date d'émission.

// Montants uniques, à confirmer avec l'article 6 des CGV.
export const REFERRAL_AMOUNT = 10;
export const REFERRAL_MIN_AMOUNT = 40;
export const REFERRAL_VALIDITY_DAYS = 90;
const REFERRAL_VALIDITY_MS = REFERRAL_VALIDITY_DAYS * 24 * 60 * 60 * 1000;

export const REFERRAL_CODE_PREFIX = "PATTE-";
export const REFERRAL_CREDIT_CODE_PREFIX = "PARRAIN-";
// Paiement : l'avantage du filleul ne s'applique plus (expiré ou première
// garde déjà consommée). Aucune session n'est ouverte.
export const REFERRAL_LOST_CODE = "REFERRAL_LOST";

// Sans I, L, O, 0, 1 : lisible à l'oral et à l'écrit.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

/** Réglage serveur PARRAINAGE_ACTIF : absent ou autre que "true" = désactivé. */
export function isReferralEnabled(env: Record<string, string | undefined> = process.env) {
  return env.PARRAINAGE_ACTIF === "true";
}

/** Date d'expiration d'un avantage émis à issuedAt. */
export function getReferralExpiry(issuedAt: Date) {
  return new Date(issuedAt.getTime() + REFERRAL_VALIDITY_MS);
}

/** Expiré à l'instant exact de l'échéance. */
export function isReferralExpired(expiresAt: Date, now: Date) {
  return now.getTime() >= expiresAt.getTime();
}

/**
 * Fin de validité du code de crédit du parrain : getCouponRefusal refuse un
 * code quand now > validUntil, donc une milliseconde avant l'échéance pour
 * qu'il soit refusé à l'instant exact de celle-ci.
 */
export function getReferralCreditValidUntil(issuedAt: Date) {
  return new Date(getReferralExpiry(issuedAt).getTime() - 1);
}

type ReferralPrice = {
  // Prix avant remises, hors dernière minute (calculateBookingPrice).
  priceBeforeDiscounts: number;
  // Suppléments par animal compris dans priceBeforeDiscounts (chiot).
  supplements: number;
  // Supplément de durée partagé (visites), compris dans priceBeforeDiscounts.
  durationExtra: number;
};

const toCents = (amount: number) => Math.round(Math.max(0, amount) * 100);

/** Montant comparé au seuil, en centimes : hors options et suppléments, avant remise. */
export function getReferralEligibleCents(price: ReferralPrice) {
  return Math.max(0, toCents(price.priceBeforeDiscounts) - toCents(price.supplements) - toCents(price.durationExtra));
}

/** Strictement supérieur au seuil : 40,00 € refusé, 40,01 € accepté. */
export function meetsReferralThreshold(price: ReferralPrice) {
  return getReferralEligibleCents(price) > REFERRAL_MIN_AMOUNT * 100;
}

/**
 * Prix candidat du parrainage pour selectBestBookingDiscount : prix avant
 * remises moins REFERRAL_AMOUNT. Null si l'avantage n'est pas actif pour ce
 * client (décidé par le serveur) ou si le seuil n'est pas atteint.
 */
export function getReferralFinalAmount(input: { active: boolean; price: ReferralPrice }) {
  if (!input.active || !meetsReferralThreshold(input.price)) return null;
  return (toCents(input.price.priceBeforeDiscounts) - REFERRAL_AMOUNT * 100) / 100;
}

export function normalizeReferralCode(code: string) {
  return code.trim().toUpperCase().replace(/\s+/g, "");
}

export function generateReferralCode(random: () => number = Math.random) {
  let token = "";
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    token += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  }
  return `${REFERRAL_CODE_PREFIX}${token}`;
}

export function generateReferralCreditCode(random: () => number = Math.random) {
  return generateReferralCode(random).replace(REFERRAL_CODE_PREFIX, REFERRAL_CREDIT_CODE_PREFIX);
}

export type ReferralRefusal = "INVALID" | "OWN_CODE" | "ALREADY_REFERRED" | "NOT_FIRST";

/**
 * Rattachement d'un filleul à un code. Refus : code inconnu, propre code (le
 * compte du filleul ou un compte lié au même e-mail ou téléphone, voir
 * findFirstBookingIdentityUserIds), filleul déjà parrainé (une seule
 * attribution), ou première garde déjà consommée.
 */
export function checkReferralAttachment(input: {
  codeOwnerId: string | null;
  refereeIdentityIds: string[];
  refereeAlreadyReferred: boolean;
  refereeHasFirstRight: boolean;
}): ReferralRefusal | null {
  if (!input.codeOwnerId) return "INVALID";
  if (input.refereeIdentityIds.includes(input.codeOwnerId)) return "OWN_CODE";
  if (input.refereeAlreadyReferred) return "ALREADY_REFERRED";
  if (!input.refereeHasFirstRight) return "NOT_FIRST";
  return null;
}

type CreditCandidate = {
  status: string;
  payment: { status: string } | null;
  installments: { status: string }[];
};

/** Garde réalisée et entièrement payée (acompte et éventuel solde). */
export function shouldCreditReferrer(booking: CreditCandidate) {
  return booking.status === "COMPLETED"
    && booking.payment?.status === "SUCCEEDED"
    && booking.installments.every((installment) => installment.status === "SUCCEEDED");
}

export type ReferrerStatus = "PENDING" | "AVAILABLE" | "USED" | "CANCELLED" | "EXPIRED";

const CANCELLED_BOOKING_STATUSES = ["CANCELLING", "CANCELLED", "EXPIRED"];

/**
 * Statut d'un parrainage vu par le parrain. Ni les dates ni le détail de la
 * garde du filleul ne sont exposés : seul le statut et, pour un crédit, sa
 * propre échéance.
 */
export function getReferrerStatus(input: {
  referralExpiresAt: Date;
  bookingStatus: string | null;
  credit: { expiresAt: Date; used: boolean } | null;
  now: Date;
}): ReferrerStatus {
  if (input.credit) {
    if (input.credit.used) return "USED";
    return isReferralExpired(input.credit.expiresAt, input.now) ? "EXPIRED" : "AVAILABLE";
  }
  if (input.bookingStatus && CANCELLED_BOOKING_STATUSES.includes(input.bookingStatus)) return "CANCELLED";
  // Avantage du filleul échu sans garde rattachée : plus aucun crédit possible.
  if (!input.bookingStatus && isReferralExpired(input.referralExpiresAt, input.now)) return "EXPIRED";
  return "PENDING";
}
