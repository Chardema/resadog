import type { CouponMessageCode, CouponMessageParams, CouponRefusal } from "@/lib/coupon-codes";

const MAX_PROMO_DISCOUNT_RATE = 0.2;

export type CouponDiscountType = "PERCENTAGE" | "FIXED_AMOUNT" | "CUSTOM_TOTAL";

export function calculateCouponDiscount(input: {
  totalAmount: number;
  discountType: CouponDiscountType;
  discountValue: number;
  quantity?: number;
}) {
  if (input.discountType === "CUSTOM_TOTAL") {
    const finalAmount = Math.max(0, Math.min(input.totalAmount, input.discountValue));
    const roundedFinal = Math.round(finalAmount * 100) / 100;

    return {
      discountAmount: Math.round((input.totalAmount - roundedFinal) * 100) / 100,
      finalAmount: roundedFinal,
      capped: false,
    };
  }

  const requestedDiscount = input.discountType === "PERCENTAGE"
    ? input.totalAmount * input.discountValue / 100
    : input.discountValue * Math.max(1, input.quantity || 1);
  const maximumDiscount = input.totalAmount * MAX_PROMO_DISCOUNT_RATE;
  const discountAmount = Math.round(Math.min(requestedDiscount, maximumDiscount) * 100) / 100;

  return {
    discountAmount,
    finalAmount: Math.round((input.totalAmount - discountAmount) * 100) / 100,
    capped: requestedDiscount > maximumDiscount,
  };
}

export type CouponRules = {
  code: string;
  isActive: boolean;
  validFrom: Date | null;
  validUntil: Date | null;
  maxUses: number | null;
  currentUses: number;
  minAmount: number | null;
  restrictedTo: string[];
  applicableServices: string[];
  discountType: CouponDiscountType;
  discountValue: number;
};

/**
 * Raison du refus d'un coupon, ou null s'il est accepté. Même règle pour
 * /api/coupons/validate et /api/bookings : le montant minimum est comparé au
 * prix avant remises (hors dernière minute).
 */
export function getCouponRefusal(
  coupon: CouponRules | null,
  context: {
    now: Date;
    userEmail: string;
    priceBeforeDiscounts: number;
    // Absent (ancienne validation sans service) : pas de contrôle du service.
    serviceType?: string;
  }
): CouponRefusal | null {
  if (!coupon) return { reasonCode: "COUPON_INVALID" };
  if (!coupon.isActive) return { reasonCode: "COUPON_INACTIVE" };
  if (coupon.validFrom && context.now < coupon.validFrom) return { reasonCode: "COUPON_NOT_YET_VALID" };
  if (coupon.validUntil && context.now > coupon.validUntil) return { reasonCode: "COUPON_EXPIRED" };
  if (coupon.maxUses && coupon.currentUses >= coupon.maxUses) return { reasonCode: "COUPON_MAX_USES" };
  const userEmail = context.userEmail.toLowerCase();
  if (coupon.restrictedTo.length > 0 && !coupon.restrictedTo.map((email) => email.toLowerCase()).includes(userEmail)) {
    return { reasonCode: "COUPON_ACCOUNT_RESTRICTED" };
  }
  if (coupon.applicableServices.length > 0 && context.serviceType && !coupon.applicableServices.includes(context.serviceType)) {
    return { reasonCode: "COUPON_SERVICE_NOT_APPLICABLE" };
  }
  if (coupon.minAmount && context.priceBeforeDiscounts < coupon.minAmount) {
    return { reasonCode: "COUPON_MIN_AMOUNT", reasonParams: { min: coupon.minAmount } };
  }
  return null;
}

/** Code du message de succès et ses paramètres (montants en euros). */
export function getCouponSuccessMessageCode(input: {
  discountType: CouponDiscountType;
  discountValue: number;
  discountAmount: number;
  finalAmount: number;
  capped: boolean;
}): { messageCode: CouponMessageCode; messageParams: CouponMessageParams } {
  if (input.discountType === "CUSTOM_TOTAL") return { messageCode: "COUPON_CUSTOM_TOTAL", messageParams: { amount: input.finalAmount } };
  if (input.capped) return { messageCode: "COUPON_CAPPED", messageParams: { amount: input.discountAmount } };
  return input.discountType === "PERCENTAGE"
    ? { messageCode: "COUPON_PERCENT", messageParams: { value: input.discountValue } }
    : { messageCode: "COUPON_FIXED", messageParams: { amount: input.discountAmount } };
}
