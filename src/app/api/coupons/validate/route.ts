import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { distributedRateLimit } from "@/lib/rate-limit";
import { isCouponAcceptanceValid, signCouponAcceptance } from "@/lib/coupon-acceptance";
import { calculateCouponDiscount, getCouponRefusal, getCouponSuccessMessageCode } from "@/lib/coupon-pricing";
import type { CouponReasonCode, CouponRefusal } from "@/lib/coupon-codes";
import { formatBookingAmount, formatBookingPrice } from "@/lib/booking-locale-format";
import { calculateBookingPrice } from "@/lib/pricing";
import { getServicePetLimitError, SERVICE_TYPES } from "@/lib/services";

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

const MAX_QUOTE_SPAN_DAYS = 366;

const quoteSchema = z.object({
  petIds: z.array(z.string()).min(1).max(20),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  visitSlots: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    duration: z.number().int().positive(),
  })).max(200).optional(),
});

/**
 * Devis recalculé comme à la création (calculateBookingPrice, animaux du
 * compte, dates communes) : prix avant remises hors dernière minute et
 * quantité. Null si le devis est incomplet ou ne correspond pas au compte.
 */
async function priceQuote(userId: string, serviceType: unknown, rawQuote: unknown) {
  const parsedService = z.enum(SERVICE_TYPES).safeParse(serviceType);
  const parsedQuote = quoteSchema.safeParse(rawQuote);
  if (!parsedService.success || !parsedQuote.success) return null;
  const quote = parsedQuote.data;
  if (new Set(quote.petIds).size !== quote.petIds.length) return null;
  if (getServicePetLimitError(parsedService.data, quote.petIds.length)) return null;
  // Calcul jour par jour : période bornée (la revalidation n'est pas limitée).
  const spanDays = (Date.parse(quote.endDate) - Date.parse(quote.startDate)) / 86_400_000;
  if (!Number.isFinite(spanDays) || spanDays < 0 || spanDays > MAX_QUOTE_SPAN_DAYS) return null;

  const petsFromDb = await prisma.pet.findMany({
    where: { id: { in: quote.petIds }, ownerId: userId },
    select: { id: true, species: true, age: true, birthDate: true },
  });
  if (petsFromDb.length !== quote.petIds.length) return null;
  const pets = quote.petIds
    .map((id) => petsFromDb.find((pet) => pet.id === id))
    .filter((pet) => pet !== undefined);

  const priceResult = calculateBookingPrice({
    serviceType: parsedService.data,
    pets,
    pricingContextPets: pets,
    startDate: quote.startDate,
    endDate: quote.endDate,
    startTime: quote.startTime,
    endTime: quote.endTime,
    visitSlots: quote.visitSlots || [],
    requestedAt: new Date(),
  });
  if (priceResult.total <= 0) return null;
  return { priceBeforeDiscounts: priceResult.priceBeforeDiscounts, quantity: priceResult.quantity };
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

    if (!code || typeof code !== "string" || (body.quote === undefined && typeof totalAmount !== "number")) {
      return NextResponse.json(
        { error: "Code et montant requis" },
        { status: 400 }
      );
    }

    // Même quantité et même prix avant remises que /api/bookings : le serveur
    // recalcule le devis envoyé par la page. Sans devis (onglet ouvert avant
    // ce changement), ancienne règle : total et durée envoyés par la page.
    let priceBeforeDiscounts: number;
    let quantity: number;
    if (body.quote !== undefined) {
      const quote = await priceQuote(session.user.id, serviceType, body.quote);
      if (!quote) {
        return NextResponse.json(
          { error: "Devis invalide", code: "QUOTE_INVALID" },
          { status: 400 }
        );
      }
      priceBeforeDiscounts = quote.priceBeforeDiscounts;
      quantity = quote.quantity;
    } else {
      priceBeforeDiscounts = totalAmount;
      quantity = typeof duration === "number" ? duration : 1;
    }

    // Chercher le coupon
    const coupon = await prisma.coupon.findUnique({
      where: { code: code.toUpperCase() },
    });

    const refusal = getCouponRefusal(coupon, {
      now: new Date(),
      userEmail: session.user.email || "",
      priceBeforeDiscounts,
      serviceType,
    });
    if (refusal || !coupon) {
      return couponRefusalResponse(refusal ?? { reasonCode: "COUPON_INVALID" });
    }

    const { discountAmount, finalAmount, capped } = calculateCouponDiscount({
      totalAmount: priceBeforeDiscounts,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      quantity,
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
      originalAmount: priceBeforeDiscounts,
      discountAmount: discountAmount,
      finalAmount: finalAmount,
      quantity,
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
