/**
 * Codes échangés entre les routes du coupon et la page de réservation.
 * Le serveur renvoie un code (et ses paramètres en nombres), la page affiche
 * le texte traduit ; si le code est inconnu, elle reprend le texte français
 * `error` ou `message` du serveur. Aucune dépendance serveur : importable
 * depuis la page.
 */

// Raisons d'un refus du coupon (M-B). Un refus porte toujours `reasonCode` :
// une erreur sans `reasonCode` (401, 429, 5xx, demande incomplète) n'est pas
// un refus du coupon.
export const COUPON_REASON_CODES = [
  "COUPON_INVALID",
  "COUPON_INACTIVE",
  "COUPON_NOT_YET_VALID",
  "COUPON_EXPIRED",
  "COUPON_MAX_USES",
  "COUPON_MIN_AMOUNT",
  "COUPON_ACCOUNT_RESTRICTED",
  "COUPON_SERVICE_NOT_APPLICABLE",
  "COUPON_COMMON_DATES_REQUIRED",
] as const;

export type CouponReasonCode = (typeof COUPON_REASON_CODES)[number];

// `min` : montant minimum en euros, seulement pour COUPON_MIN_AMOUNT.
export type CouponReasonParams = { min?: number };

export type CouponRefusal = {
  reasonCode: CouponReasonCode;
  reasonParams?: CouponReasonParams;
};

export function isCouponReasonCode(value: unknown): value is CouponReasonCode {
  return typeof value === "string" && (COUPON_REASON_CODES as readonly string[]).includes(value);
}

// Messages de succès de la validation (sous le champ du code).
export const COUPON_MESSAGE_CODES = [
  "COUPON_PERCENT",
  "COUPON_FIXED",
  "COUPON_CAPPED",
  "COUPON_CUSTOM_TOTAL",
] as const;

export type CouponMessageCode = (typeof COUPON_MESSAGE_CODES)[number];

// `value` : taux en % (COUPON_PERCENT) ; `amount` : montant en euros
// (COUPON_FIXED, COUPON_CAPPED : remise ; COUPON_CUSTOM_TOTAL : prix final).
export type CouponMessageParams = { value?: number; amount?: number };

export function isCouponMessageCode(value: unknown): value is CouponMessageCode {
  return typeof value === "string" && (COUPON_MESSAGE_CODES as readonly string[]).includes(value);
}

// /api/coupons/auto : raison d'un `autoCoupon: null`, pour l'équipe seulement.
// Jamais affichée au client.
export const AUTO_COUPON_REASON_CODES = [
  "NONE_ASSIGNED",
  "INACTIVE",
  "NOT_YET_VALID_OR_EXPIRED",
  "MAX_USES",
  "ACCOUNT_RESTRICTED",
] as const;

export type AutoCouponReasonCode = (typeof AUTO_COUPON_REASON_CODES)[number];

// /api/bookings : total envoyé par la page (`expectedTotal`) différent du
// total que le serveur enregistrerait.
export const PRICE_CHANGED_CODE = "PRICE_CHANGED";
export const FIRST_BOOKING_OFFER_CHANGED_CODE = "FIRST_BOOKING_OFFER_CHANGED";
export const EXPECTED_TOTAL_TOLERANCE_CENTS = 1;

export function hasExpectedTotalChanged(expectedTotal: number, total: number) {
  return Math.abs(Math.round(expectedTotal * 100) - Math.round(total * 100)) > EXPECTED_TOTAL_TOLERANCE_CENTS;
}

// Devis envoyé à /api/coupons/validate pour que le serveur recalcule la
// quantité et le prix avant remises comme à la création (mêmes champs que
// /api/bookings, dates communes à tous les animaux).
export type CouponQuote = {
  petIds: string[];
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  visitSlots?: Array<{ date: string; startTime: string; duration: number }>;
};

export type CouponValidateRequest = {
  code: string;
  serviceType: string;
  quote?: CouponQuote;
  // Ancienne forme, utilisée seulement sans `quote`.
  totalAmount?: number;
  duration?: number;
  // Jeton rendu par une validation acceptée : la revalidation du même code
  // n'est pas comptée dans la limite de 20 par heure.
  acceptedToken?: string;
};

export type CouponValidateSuccess = {
  success: true;
  coupon: {
    code: string;
    description: string | null;
    discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "CUSTOM_TOTAL";
    discountValue: number;
  };
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  quantity: number;
  capped: boolean;
  message: string;
  messageCode: CouponMessageCode;
  messageParams: CouponMessageParams;
  acceptedToken: string | null;
};

export type CouponErrorResponse = {
  error: string;
  reasonCode?: CouponReasonCode;
  reasonParams?: CouponReasonParams;
  code?: string;
};

export type PriceChangedResponse = {
  code: typeof PRICE_CHANGED_CODE;
  newTotal: number;
  error: string;
};
