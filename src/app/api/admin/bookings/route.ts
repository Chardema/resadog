import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { loadFinanceReport } from "@/lib/finance-server";
import { extractServiceDetails, stripServiceDetails } from "@/lib/booking-details";
import { calculateBookingPrice, LAST_MINUTE_LABEL, type PriceRateGroup, type Species } from "@/lib/pricing";
import { getStoredPricingSummary } from "@/lib/booking-pricing-summary";
import { NO_OFFERS, type DiscountSource } from "@/lib/offers";
import { sweepHoursProposals } from "@/lib/day-care-hours-gap";
import { ACTIONABLE_BOOKING_WHERE, ADMIN_VISIBLE_BOOKING_WHERE } from "@/lib/admin-actionable-bookings";
import { getAcceptanceGate, getBookingPets, getPuppySurchargeMismatches } from "@/lib/booking-acceptance-gate";
import { isDirectPayment } from "@/lib/direct-booking";
import type { Prisma } from "@prisma/client";

// Champs de la fiche lus par la porte d'acceptation (jamais renvoyés tels quels).
const ACCEPTANCE_PET_SELECT = {
  id: true, name: true, breed: true, imageUrl: true, species: true, age: true, birthDate: true,
  birthDateProofUrl: true, birthDateVerifiedAt: true, weight: true, gender: true, spayedNeutered: true,
  medicalInfo: true, behaviorNotes: true, feedingSchedule: true, medications: true, vetInfo: true, emergencyContact: true,
} satisfies Prisma.PetSelect;

export const maxDuration = 60;

type PricingPet = {
  id: string;
  name: string;
  species: Species;
  age: number | null;
  birthDate?: Date | null;
};

const roundMoney = (value: number) => Math.round(value * 100) / 100;

function parsePremiumDiscount(notes?: string | null) {
  const value = notes?.match(/Avantage Premium:\s*-([\d.,]+)\s*€/i)?.[1];
  if (!value) return 0;
  const amount = Number(value.replace(",", "."));
  return Number.isFinite(amount) ? amount : 0;
}

function parsePromoCode(notes?: string | null) {
  return notes?.match(/Code promo:\s*([^\n]+)/i)?.[1]?.trim() || null;
}

function buildPriceBreakdown(input: {
  serviceType: string;
  requestedAt: Date;
  startDate: Date;
  endDate: Date;
  startTime?: string | null;
  endTime?: string | null;
  totalPrice: number;
  notes?: string | null;
  priceBeforeDiscounts?: number | null;
  discountSource?: DiscountSource | null;
  discountAmount?: number | null;
  pets: PricingPet[];
  visitSlots?: { date: string; startTime: string; duration: number }[];
}) {
  if (input.pets.length === 0) return null;

  // Nouvelles réservations : remise unique enregistrée à la création, jamais
  // recalculée avec les offres du jour.
  const stored = getStoredPricingSummary(input);
  if (stored) return buildStoredPriceBreakdown(input, stored);

  const priceResult = calculateBookingPrice({
    requestedAt: input.requestedAt,
    serviceType: input.serviceType,
    pets: input.pets,
    startDate: input.startDate.toISOString().slice(0, 10),
    endDate: input.endDate.toISOString().slice(0, 10),
    startTime: input.startTime || undefined,
    endTime: input.endTime || undefined,
    visitSlots: input.visitSlots,
  });

  if (priceResult.total <= 0) return null;

  const adjustments: { label: string; amount: number }[] = [];
  const totalAdjustment = roundMoney(input.totalPrice - priceResult.total);

  if (totalAdjustment < 0) {
    let remainingDiscount = roundMoney(-totalAdjustment);
    const premiumDiscount = Math.min(remainingDiscount, parsePremiumDiscount(input.notes));
    const promoCode = parsePromoCode(input.notes);
    const couponDiscount = promoCode
      ? roundMoney(Math.max(0, remainingDiscount - premiumDiscount))
      : 0;

    if (couponDiscount > 0) {
      adjustments.push({ label: `Réduction ${promoCode}`, amount: -couponDiscount });
      remainingDiscount = roundMoney(remainingDiscount - couponDiscount);
    }
    if (premiumDiscount > 0) {
      adjustments.push({ label: "Avantage Premium", amount: -premiumDiscount });
      remainingDiscount = roundMoney(remainingDiscount - premiumDiscount);
    }
    if (remainingDiscount > 0) {
      adjustments.push({ label: "Réduction appliquée", amount: -remainingDiscount });
    }
  } else if (totalAdjustment > 0) {
    adjustments.push({ label: "Ajustement du tarif réservé", amount: totalAdjustment });
  }

  const petNames = new Map(input.pets.map((pet) => [pet.id, pet.name]));
  return {
    subtotal: priceResult.total,
    total: input.totalPrice,
    pets: priceResult.pets.map((pet) => ({
      petId: pet.petId,
      petName: petNames.get(pet.petId) || "Animal",
      subtotal: pet.total,
      lines: pet.rateGroups.map((group: PriceRateGroup) => ({
        label: group.label,
        unitPrice: group.unitPrice,
        quantity: group.quantity,
        total: group.total,
        type: group.type,
      })),
    })),
    sharedLines: priceResult.durationExtra > 0
      ? [{
          label: "Supplément durée prolongée",
          unitPrice: priceResult.durationExtra,
          quantity: 1,
          total: priceResult.durationExtra,
          type: "surcharge" as const,
        }]
      : [],
    adjustments,
  };
}

function buildStoredPriceBreakdown(
  input: Parameters<typeof buildPriceBreakdown>[0],
  stored: NonNullable<ReturnType<typeof getStoredPricingSummary>>
) {
  // Lignes de grille brutes (sans remise) : seules les quantités et tarifs servent.
  const priceResult = calculateBookingPrice({
    requestedAt: input.requestedAt,
    serviceType: input.serviceType,
    pets: input.pets,
    startDate: input.startDate.toISOString().slice(0, 10),
    endDate: input.endDate.toISOString().slice(0, 10),
    startTime: input.startTime || undefined,
    endTime: input.endTime || undefined,
    visitSlots: input.visitSlots,
    offers: NO_OFFERS,
  });
  const petNames = new Map(input.pets.map((pet) => [pet.id, pet.name]));
  const sharedLines: { label: string; unitPrice: number; quantity: number; total: number; type: "surcharge" }[] = [];
  if (priceResult.durationExtra > 0) {
    sharedLines.push({ label: "Supplément durée prolongée", unitPrice: priceResult.durationExtra, quantity: 1, total: priceResult.durationExtra, type: "surcharge" });
  }
  if (stored.lastMinuteFee > 0) {
    sharedLines.push({ label: LAST_MINUTE_LABEL, unitPrice: stored.lastMinuteFee, quantity: 1, total: stored.lastMinuteFee, type: "surcharge" });
  }
  const adjustments: { label: string; amount: number }[] = [];
  if (stored.discountLabel && stored.discountAmount > 0) {
    adjustments.push({ label: stored.discountLabel, amount: -stored.discountAmount });
  }
  if (stored.adjustment !== 0) {
    adjustments.push({ label: "Ajustement du tarif réservé", amount: stored.adjustment });
  }
  return {
    subtotal: roundMoney(stored.priceBeforeDiscounts + stored.lastMinuteFee),
    total: input.totalPrice,
    pets: priceResult.pets.map((pet) => {
      const groups = pet.rateGroups.filter((group: PriceRateGroup) => group.type !== "discount");
      return {
        petId: pet.petId,
        petName: petNames.get(pet.petId) || "Animal",
        subtotal: roundMoney(groups.reduce((sum, group) => sum + group.total, 0)),
        lines: groups.map((group) => ({
          label: group.label,
          unitPrice: group.unitPrice,
          quantity: group.quantity,
          total: group.total,
          type: group.type,
        })),
      };
    }),
    sharedLines,
    adjustments,
  };
}

export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    // Vérifier si l'utilisateur est admin ou sitter
    if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    // Ouverture des fiches : expiration et relance des modifications
    // d'horaires en attente constatées ici (aucune tâche planifiée).
    await sweepHoursProposals();

    const searchParams = request.nextUrl.searchParams;
    const filter = searchParams.get("filter") || "all";
    
    // Une demande n'arrive dans l'admin qu'après la finalisation de Checkout et
    // la création de l'autorisation Stripe. Les autres sont des brouillons.
    let whereClause: Prisma.BookingWhereInput = ADMIN_VISIBLE_BOOKING_WHERE;

    if (filter === "pending") {
      whereClause = ACTIONABLE_BOOKING_WHERE;
    } else if (filter === "confirmed") {
      whereClause = { status: "CONFIRMED" };
    } else if (filter === "completed") {
      whereClause = { status: "COMPLETED" };
    } else if (filter === "cancelled") {
      whereClause = { status: "CANCELLED" };
    }

    const bookings = await prisma.booking.findMany({
      where: whereClause,
      include: {
        noShow: true,
        notices: { select: { id: true, kind: true, state: true, sentAt: true, error: true }, orderBy: { createdAt: "desc" } },
        // Garderie : historique des horaires modifiés par l'équipe.
        hoursChanges: { orderBy: { createdAt: "desc" } },
        // Garderie : modifications avec écart de prix (en attente, payées, closes).
        hoursProposals: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: {
            id: true, status: true, newStartTime: true, newEndTime: true, gapCents: true, deadlineAt: true,
            reminderSentAt: true, clientNotifiedAt: true, closedByName: true, closeReason: true, lateRefundStatus: true, createdAt: true,
          },
        },
        pet: { select: ACCEPTANCE_PET_SELECT },
        pets: { select: ACCEPTANCE_PET_SELECT },
        client: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            image: true,
            role: true,
            emailVerified: true,
            subscription: { select: { status: true } },
          },
        },
        payment: {
          select: {
            amount: true,
            capturedAmount: true,
            status: true,
            paymentMethod: true,
            stripePaymentId: true,
            stripeRefundId: true,
            refundStatus: true,
            refundAmount: true,
            refundFailureReason: true,
          },
        },
        // Plan acompte + solde (spec 07) : vide pour les réservations FULL.
        installments: {
          where: { kind: "BALANCE" },
          select: {
            status: true,
            amount: true,
            dueAt: true,
            attempts: true,
            lastErrorCode: true,
            paidAt: true,
            refundedAmount: true,
            stripePaymentIntentId: true,
          },
        },
      },
      orderBy: {
        startDate: "asc", // Les plus proches en premier
      },
    });

    const sortedBookings = [...bookings].sort((a, b) => {
      const premiumDelta =
        Number(b.client.subscription?.status === "ACTIVE") -
        Number(a.client.subscription?.status === "ACTIVE");
      if (premiumDelta !== 0) return premiumDelta;
      return a.startDate.getTime() - b.startDate.getTime();
    });

    const googleEmails = await prisma.emailLog.findMany({
      where: { status: "SENT", idempotencyKey: { in: bookings.map(booking => `admin-google-review-${booking.id}`) } },
      select: { idempotencyKey: true, createdAt: true }, orderBy: { createdAt: "asc" },
    });
    const googleSentAt = new Map(googleEmails.map(email => [email.idempotencyKey, email.createdAt]));

    const financeReport = await loadFinanceReport().catch(() => null);

    return NextResponse.json({
      financeWarning: financeReport === null ? "Le détail financier est momentanément indisponible." : financeReport.warnings.join(" ") || null,
      bookings: sortedBookings.map((booking) => {
        const serviceDetails = extractServiceDetails(booking.specialRequests);
        const pricingPets = (booking.pets.length > 0
          ? booking.pets
          : booking.pet
            ? [booking.pet]
            : []) as PricingPet[];
        const { id, name, email, phone, image, subscription } = booking.client;
        const client = { id, name, email, phone, image, subscription };
        // Bloc « Avant d'accepter » : demandes en ligne à traiter seulement
        // (la réservation directe reste hors de la porte).
        const awaitsAcceptance = booking.status === "PENDING" && !isDirectPayment(booking.payment?.paymentMethod);
        const acceptanceGate = awaitsAcceptance ? getAcceptanceGate(booking) : null;

        return {
          ...booking,
          client,
          acceptanceGate: acceptanceGate && {
            emailConfirmed: acceptanceGate.emailConfirmed,
            birthDateProofRequired: acceptanceGate.birthDateProofRequired,
            incompletePetNames: acceptanceGate.incompletePetNames,
            unverifiedPetNames: acceptanceGate.unverifiedPetNames,
            failures: acceptanceGate.failures.map((failure) => failure.message),
            puppySurchargeMismatches: getPuppySurchargeMismatches({
              serviceType: booking.serviceType,
              requestedAt: booking.createdAt,
              startDate: booking.startDate,
              endDate: booking.endDate,
              startTime: booking.startTime,
              endTime: booking.endTime,
              priceBeforeDiscounts: booking.priceBeforeDiscounts,
              visitSlots: serviceDetails?.visitSlots,
              pets: getBookingPets(booking),
            }),
          },
          googleReviewSentAt: googleSentAt.get(`admin-google-review-${booking.id}`) || null,
          finance: financeReport?.bookings[booking.id] || null,
          pet: booking.pet ? {
            name: booking.pet.name,
            breed: booking.pet.breed,
            imageUrl: booking.pet.imageUrl,
          } : null,
          pets: booking.pets.map((pet) => ({
            name: pet.name,
            breed: pet.breed,
            imageUrl: pet.imageUrl,
          })),
          serviceDetails,
          priceBreakdown: buildPriceBreakdown({
            requestedAt: booking.createdAt,
            serviceType: booking.serviceType,
            startDate: booking.startDate,
            endDate: booking.endDate,
            startTime: booking.startTime,
            endTime: booking.endTime,
            totalPrice: booking.totalPrice,
            notes: booking.notes,
            priceBeforeDiscounts: booking.priceBeforeDiscounts,
            discountSource: booking.discountSource,
            discountAmount: booking.discountAmount,
            pets: pricingPets,
            visitSlots: serviceDetails?.visitSlots,
          }),
          specialRequests: stripServiceDetails(booking.specialRequests),
        };
      }),
    });
  } catch (error) {
    console.error("Erreur lors de la récupération des réservations admin:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}
