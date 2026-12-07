import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { distributedRateLimit } from "@/lib/rate-limit";
import { isCouponAcceptanceValid, signCouponAcceptance } from "@/lib/coupon-acceptance";
import { calculateCouponDiscount, getCouponRefusal, getCouponSuccessMessageCode } from "@/lib/coupon-pricing";
import type { CouponReasonCode, CouponRefusal } from "@/lib/coupon-codes";
import { formatBookingAmount, formatBookingPrice } from "@/lib/booking-locale-format";

function getCouponSuccessMessage(input: {
  discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "CUSTOM_TOTAL";
  discountValue: number;
  discountAmount: number;
  finalAmount: number;
  capped: boolean;
}) {
  if (input.discountType === "CUSTOM_TOTAL") {
    return `Tarif personnalisé appliqué : ${formatBookingAmount(input.finalAmount, "fr")}`;
  }

  if (input.capped) {
    return `Réduction plafonnée à ${formatBookingAmount(input.discountAmount, "fr")}`;
  }

  return input.discountType === "PERCENTAGE"
    ? `Réduction de ${input.discountValue}% appliquée`
    : `Réduction de ${formatBookingPrice(input.discountAmount, "fr")}\u00a0€ appliquée`;
}

// Textes français d'avant les codes, gardés en repli pour la page.
const REFUSAL_TEXT: Record<Exclude<CouponReasonCode, "COUPON_COMMON_DATES_REQUIRED">, (min?: number) => string> = {
  COUPON_INVALID: () => "Code promo invalide",
  COUPON_INACTIVE: () => "Ce code promo n'est plus actif",
  COUPON_NOT_YET_VALID: () => "Ce code promo n'est pas encore valide",
  COUPON_EXPIRED: () => "Ce code promo a expiré",
  COUPON_MAX_USES: () => "Ce code promo a atteint son nombre maximum d'utilisations",
  COUPON_MIN_AMOUNT: (min) => `Montant minimum de ${formatBookingPrice(min ?? 0, "fr")}\u00a0€ requis pour utiliser ce code`,
  COUPON_ACCOUNT_RESTRICTED: () => "Ce code promo n'est pas valide pour votre compte",
  COUPON_SERVICE_NOT_APPLICABLE: () => "Ce code promo n'est pas valide pour ce type de service",
};

function couponRefusalResponse(refusal: CouponRefusal) {
  const reasonCode = refusal.reasonCode as keyof typeof REFUSAL_TEXT;
  const status = reasonCode === "COUPON_INVALID" ? 404 : reasonCode === "COUPON_ACCOUNT_RESTRICTED" ? 403 : 400;
  return NextResponse.json(
    {
      error: REFUSAL_TEXT[reasonCode](refusal.reasonParams?.min),
      reasonCode,
      ...(refusal.reasonParams ? { reasonParams: refusal.reasonParams } : {}),
    },
    { status }
  );
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Vous devez être connecté" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { code, totalAmount, serviceType, duration, acceptedToken } = body;

    // Limite : 20 validations par compte et par heure (essais de codes). La
    // revalidation d'un code déjà accepté pour ce compte (jeton signé rendu
    // par la validation acceptée, voir coupon-acceptance.ts) n'est pas comptée.
    const isRevalidation = typeof code === "string" && isCouponAcceptanceValid(acceptedToken, session.user.id, code);
    if (!isRevalidation) {
      const { success } = await distributedRateLimit(`coupon:${session.user.id}`, { maxRequests: 20, windowSeconds: 3600 });
      if (!success) {
        return NextResponse.json(
          { error: "Trop de tentatives. Réessayez plus tard." },
          { status: 429 }
        );
      }
    }

    if (!code || typeof code !== "string" || typeof totalAmount !== "number") {
      return NextResponse.json(
        { error: "Code et montant requis" },
        { status: 400 }
      );
    }

    // Chercher le coupon
    const coupon = await prisma.coupon.findUnique({
      where: { code: code.toUpperCase() },
    });

    const refusal = getCouponRefusal(coupon, {
      now: new Date(),
      userEmail: session.user.email || "",
      priceBeforeDiscounts: totalAmount,
      serviceType,
    });
    if (refusal || !coupon) {
      return couponRefusalResponse(refusal ?? { reasonCode: "COUPON_INVALID" });
    }

    const { discountAmount, finalAmount, capped } = calculateCouponDiscount({
      totalAmount,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      quantity: duration,
    });

    const messageInput = {
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      discountAmount,
      finalAmount,
      capped,
    };

    return NextResponse.json({
      success: true,
      coupon: {
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
      },
      originalAmount: totalAmount,
      discountAmount: discountAmount,
      finalAmount: finalAmount,
      capped,
      // Texte français en repli ; la page affiche le texte de messageCode.
      message: getCouponSuccessMessage(messageInput),
      ...getCouponSuccessMessageCode(messageInput),
      // À renvoyer avec les revalidations de ce code : non comptées dans la limite.
      acceptedToken: signCouponAcceptance(session.user.id, coupon.code),
    });
  } catch (error) {
    console.error("Erreur lors de la validation du coupon:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}
