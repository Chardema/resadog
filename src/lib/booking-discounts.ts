import type { CouponDiscountType } from "@/lib/coupon-pricing";
import { calculatePremiumDiscount } from "@/lib/loyalty";
import { FIRST_BOOKING_OFFER_RATE, FIRST_BOOKING_OFFER_SERVICES, type DiscountSource, type GridDiscountSource } from "@/lib/offers";

export type BookingDiscountSource = DiscountSource;

type CouponCandidate = {
  code: string;
  discountType: CouponDiscountType;
  finalAmount: number;
};

type DiscountCandidate = {
  source: BookingDiscountSource;
  finalCents: number;
  priority: number;
};

const toCents = (amount: number) => Math.round(Math.max(0, amount) * 100);

// Égalité : nuit supplémentaire et nuit isolée > code de retour (conservé) >
// remise de grille > offre 1re réservation > offre résidents > parrainage >
// Premium > code.
const PRIORITY: Record<BookingDiscountSource, number> = {
  NONE: 0,
  COUPON: 1,
  PREMIUM: 2,
  REFERRAL: 3,
  RESIDENT: 3.5,
  FIRST_BOOKING: 4,
  LONG_STAY: 5,
  WEEKDAY: 5,
  DAY_PACK: 5,
  RETURN_CODE: 5.5,
  EXTRA_NIGHT: 6,
  ISOLATED_NIGHT: 6,
};

/**
 * Offre 2 : -10 % sur le prix avant remises, sans plafond, prestations de
 * FIRST_BOOKING_OFFER_SERVICES seulement. Remise arrondie une fois, en
 * centimes. Null si la prestation est exclue ou si le client n'est pas
 * éligible (éligibilité décidée par le serveur).
 */
export function getFirstBookingOfferFinalAmount(input: {
  serviceType: string;
  priceBeforeDiscounts: number;
  eligible: boolean;
}) {
  if (!input.eligible || !FIRST_BOOKING_OFFER_SERVICES.includes(input.serviceType)) return null;
  const cents = toCents(input.priceBeforeDiscounts);
  return (cents - Math.round(cents * FIRST_BOOKING_OFFER_RATE)) / 100;
}

/**
 * Non-cumul : tous les avantages sont comparés sur le même prix avant remises
 * de toute la réservation (hors dernière minute) et un seul est retenu, le
 * prix le plus bas. Un code non retenu n'est pas consommé. Les montants sont
 * comparés en centimes.
 */
export function selectBestBookingDiscount(input: {
  originalAmount: number;
  // Prix après la remise de grille retenue par calculateBookingPrice.
  automaticFinalAmount: number;
  automaticSource?: GridDiscountSource | "NONE";
  // Offre 2 (1re réservation en ligne), déjà vérifiée par le serveur.
  firstBookingFinalAmount?: number | null;
  coupon?: CouponCandidate | null;
  isPremium: boolean;
  // Nuit supplémentaire : prix avant remises moins la remise de la nuit
  // ajoutée (getExtraNightDiscount), déjà vérifiée par le serveur.
  extraNightFinalAmount?: number | null;
  // Nuit isolée : prix avant remises moins la remise de la nuit
  // (getIsolatedNightDiscount), déjà vérifiée par le serveur.
  isolatedNightFinalAmount?: number | null;
  // Parrainage : getReferralFinalAmount, avantage du filleul déjà vérifié par
  // le serveur.
  referralFinalAmount?: number | null;
  // Résidents de Bussy-Saint-Georges : getResidentFinalAmount, commune et
  // usage unique déjà vérifiés par le serveur.
  residentFinalAmount?: number | null;
  // Code de retour : getReturnCodeCandidate, code et bénéficiaire déjà
  // vérifiés par le serveur. Comparé sans le crédit de parrainage, débité
  // ensuite seulement si le code est retenu.
  returnCode?: { finalAmount: number; creditUsedCents: number } | null;
}) {
  const originalCents = toCents(input.originalAmount);
  const capped = (amount: number) => Math.min(originalCents, toCents(amount));

  const candidates: DiscountCandidate[] = [
    { source: "NONE", finalCents: originalCents, priority: PRIORITY.NONE },
  ];
  const add = (source: BookingDiscountSource, finalCents: number) => {
    if (finalCents < originalCents) candidates.push({ source, finalCents, priority: PRIORITY[source] });
  };

  const automaticSource = input.automaticSource && input.automaticSource !== "NONE" ? input.automaticSource : "LONG_STAY";
  add(automaticSource, capped(input.automaticFinalAmount));
  if (typeof input.firstBookingFinalAmount === "number") add("FIRST_BOOKING", capped(input.firstBookingFinalAmount));
  // Tous les codes, y compris CUSTOM_TOTAL, passent par la même comparaison.
  if (input.coupon) add("COUPON", capped(input.coupon.finalAmount));
  if (typeof input.extraNightFinalAmount === "number") add("EXTRA_NIGHT", capped(input.extraNightFinalAmount));
  if (typeof input.isolatedNightFinalAmount === "number") add("ISOLATED_NIGHT", capped(input.isolatedNightFinalAmount));
  if (typeof input.referralFinalAmount === "number") add("REFERRAL", capped(input.referralFinalAmount));
  if (typeof input.residentFinalAmount === "number") add("RESIDENT", capped(input.residentFinalAmount));
  if (input.returnCode) add("RETURN_CODE", capped(input.returnCode.finalAmount));

  const premiumDiscount = input.isPremium ? calculatePremiumDiscount(originalCents / 100) : null;
  if (premiumDiscount && premiumDiscount.discountAmount > 0) add("PREMIUM", toCents(premiumDiscount.finalAmount));

  const selected = candidates.reduce((best, candidate) => {
    if (candidate.finalCents < best.finalCents) return candidate;
    if (candidate.finalCents === best.finalCents && candidate.priority > best.priority) return candidate;
    return best;
  });

  // Crédit de parrainage du code de retour : en dernier, après la comparaison.
  const returnCodeCreditUsedCents = selected.source === "RETURN_CODE" && input.returnCode
    ? Math.min(selected.finalCents, Math.max(0, Math.round(input.returnCode.creditUsedCents)))
    : 0;
  const finalCents = selected.finalCents - returnCodeCreditUsedCents;

  return {
    source: selected.source,
    originalAmount: originalCents / 100,
    finalAmount: finalCents / 100,
    discountAmount: (originalCents - finalCents) / 100,
    appliedCouponCode: selected.source === "COUPON" ? input.coupon?.code || null : null,
    premiumDiscount: selected.source === "PREMIUM" ? premiumDiscount : null,
    // Plusieurs avantages possibles : « Une seule remise s’applique… ».
    hasMultipleAdvantages: candidates.length > 2,
    // Code valide mais non retenu : conservé, non utilisé.
    couponNotUsed: Boolean(input.coupon) && selected.source !== "COUPON",
    // Code de retour valide mais non retenu : conservé (C4).
    returnCodeNotUsed: Boolean(input.returnCode) && selected.source !== "RETURN_CODE",
    returnCodeCreditUsedCents,
  };
}

/**
 * Total d'une demande à partir du calcul de grille : un seul avantage retenu,
 * puis le supplément de dernière minute ajouté après la remise (jamais
 * remisé). Renvoie aussi les champs de remise à enregistrer sur la réservation.
 */
export function resolveBookingTotal(input: {
  price: {
    priceBeforeDiscounts: number;
    total: number;
    lastMinuteFee: number;
    gridDiscount: { source: GridDiscountSource | "NONE" };
  };
  firstBookingFinalAmount?: number | null;
  coupon?: CouponCandidate | null;
  isPremium: boolean;
  // Remise de la nuit ajoutée (getExtraNightDiscount), en euros.
  extraNightDiscount?: number | null;
  // Remise de la nuit isolée (getIsolatedNightDiscount), en euros.
  isolatedNightDiscount?: number | null;
  // Parrainage : getReferralFinalAmount, en euros.
  referralFinalAmount?: number | null;
  // Résidents de Bussy-Saint-Georges : getResidentFinalAmount, en euros.
  residentFinalAmount?: number | null;
  // Code de retour : getReturnCodeCandidate.
  returnCode?: { finalAmount: number; creditUsedCents: number } | null;
}) {
  const selected = selectBestBookingDiscount({
    originalAmount: input.price.priceBeforeDiscounts,
    automaticFinalAmount: (toCents(input.price.total) - toCents(input.price.lastMinuteFee)) / 100,
    automaticSource: input.price.gridDiscount.source,
    firstBookingFinalAmount: input.firstBookingFinalAmount,
    coupon: input.coupon,
    isPremium: input.isPremium,
    extraNightFinalAmount: typeof input.extraNightDiscount === "number"
      ? (toCents(input.price.priceBeforeDiscounts) - toCents(input.extraNightDiscount)) / 100
      : null,
    isolatedNightFinalAmount: typeof input.isolatedNightDiscount === "number"
      ? (toCents(input.price.priceBeforeDiscounts) - toCents(input.isolatedNightDiscount)) / 100
      : null,
    referralFinalAmount: input.referralFinalAmount,
    residentFinalAmount: input.residentFinalAmount,
    returnCode: input.returnCode,
  });
  return {
    selected,
    finalTotal: (toCents(selected.finalAmount) + toCents(input.price.lastMinuteFee)) / 100,
    storedDiscount: {
      priceBeforeDiscounts: selected.originalAmount,
      discountSource: selected.source,
      discountAmount: selected.discountAmount,
    },
  };
}
