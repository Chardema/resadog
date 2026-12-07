/**
 * Détail du prix d'une réservation à partir de la remise enregistrée à sa
 * création. Aucun recalcul : une réservation n'est jamais réinterprétée avec
 * les offres du jour. Les anciennes réservations (champs nuls) gardent leur
 * ligne « Détail facturation » d'origine, lue dans les notes.
 */

import { LAST_MINUTE_FEE } from "@/lib/pricing";
import { getDiscountSourceLabel, type DiscountSource } from "@/lib/offers";

export type StoredBookingPricing = {
  totalPrice: number;
  priceBeforeDiscounts?: number | null;
  discountSource?: DiscountSource | null;
  discountAmount?: number | null;
  notes?: string | null;
};

export type BookingPricingSummary = {
  priceBeforeDiscounts: number;
  discountSource: DiscountSource;
  // Libellé français (« Code promo NOEL10 ») ; pour le client dans sa langue,
  // getCouponDiscountLabel(couponCode, locale).
  discountLabel: string | null;
  couponCode: string | null;
  discountAmount: number;
  lastMinuteFee: number;
  // Écart éventuel (ajustement postérieur du total par l'équipe).
  adjustment: number;
  total: number;
};

const toCents = (amount: number) => Math.round(amount * 100);
const formatEur = (amount: number) => amount.toFixed(2).replace(".", ",");

function getStoredCouponCode(notes?: string | null) {
  return notes?.match(/(?:^|\n)Code promo: ([A-Z0-9_-]+)/)?.[1] || null;
}

export function getStoredPricingSummary(booking: StoredBookingPricing): BookingPricingSummary | null {
  if (booking.discountSource == null || booking.priceBeforeDiscounts == null) return null;
  const discountAmount = booking.discountAmount ?? 0;
  const netCents = toCents(booking.priceBeforeDiscounts) - toCents(discountAmount);
  const extraCents = toCents(booking.totalPrice) - netCents;
  const lastMinuteCents = extraCents === toCents(LAST_MINUTE_FEE) ? extraCents : 0;
  const couponCode = booking.discountSource === "COUPON" ? getStoredCouponCode(booking.notes) : null;
  return {
    priceBeforeDiscounts: booking.priceBeforeDiscounts,
    discountSource: booking.discountSource,
    discountLabel: discountAmount > 0
      ? getDiscountSourceLabel(booking.discountSource, couponCode)
      : null,
    couponCode,
    discountAmount,
    lastMinuteFee: lastMinuteCents / 100,
    adjustment: (extraCents - lastMinuteCents) / 100,
    total: booking.totalPrice,
  };
}

/**
 * Ligne de détail reprise par le Checkout Stripe et la facture : un seul nom
 * de remise et son montant, puis la dernière minute et le total.
 */
export function getBookingPricingDetailLine(booking: StoredBookingPricing) {
  const summary = getStoredPricingSummary(booking);
  if (!summary) {
    return booking.notes?.split("\n").find((line) => line.startsWith("Détail facturation:"));
  }
  return [
    `Détail facturation : ${summary.discountLabel ? "prix avant remise" : "prix de base"} ${formatEur(summary.priceBeforeDiscounts)} EUR`,
    summary.discountLabel ? `${summary.discountLabel} : -${formatEur(summary.discountAmount)} EUR` : null,
    summary.lastMinuteFee > 0 ? `supplément dernière minute : +${formatEur(summary.lastMinuteFee)} EUR` : null,
    summary.adjustment !== 0 ? `ajustement : ${formatEur(summary.adjustment)} EUR` : null,
    `prix net : ${formatEur(summary.total)} EUR`,
  ].filter(Boolean).join(" ; ");
}
