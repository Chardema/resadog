import { Prisma, type ServiceType } from "@prisma/client";
import {
  getAvailabilityRequest,
  getBookingDateKeys,
  type AvailabilityBooking,
} from "@/lib/booking-availability";
import { findUnavailableDatesInDb, hasOtherServiceConflictInDb, lockCapacityDates } from "@/lib/booking-availability-server";
import { prisma } from "@/lib/db/prisma";
import { isHourlyServiceType, isOvernightServiceType } from "@/lib/services";
import { FIRST_BOOKING_CONFLICT_ADMIN_MESSAGE, findFirstBookingConflictForAcceptance } from "@/lib/first-booking-offer";
import { getAcceptanceGate, type AcceptanceGateCode } from "@/lib/booking-acceptance-gate";
import { consumeResidentOfferForAcceptance, RESIDENT_CONFLICT_ADMIN_MESSAGE } from "@/lib/residents-server";
import { REFERRAL_CONFLICT_ADMIN_MESSAGE } from "@/lib/parrainage-server";
import { consumeReturnCodeForAcceptance, readReturnCodePlan, RETURN_CODE_CONFLICT_ADMIN_MESSAGE } from "@/lib/code-retour-server";

const bookingForConfirmation = Prisma.validator<Prisma.BookingDefaultArgs>()({
  include: {
    payment: true,
    client: true,
    pets: true,
    pet: true,
  },
});

export class BookingConfirmationError extends Error {
  constructor(
    public readonly code: "NOT_FOUND" | "BUSY" | "INVALID_STATUS" | "INVALID_PAYMENT" | "UNAVAILABLE" | "FIRST_BOOKING_CONFLICT" | AcceptanceGateCode,
    message: string,
    public readonly blockedDates: string[] = []
  ) {
    super(message);
  }
}

/** Au-delà, une prise ACCEPTING est considérée comme abandonnée. */
export const STALE_ACCEPTING_MS = 10 * 60 * 1000;

/**
 * Réserve atomiquement la capacité avant d'appeler Stripe. Les advisory locks
 * sérialisent les confirmations pour chaque couple service/date (hébergement et
 * garderie ensemble, voir getCapacityLockKeys), y compris lorsque plusieurs instances serveur traitent des requêtes concurrentes.
 */
export async function claimBookingForConfirmation(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    let booking = await tx.booking.findUnique({
      where: { id: bookingId },
      ...bookingForConfirmation,
    });

    if (!booking) {
      throw new BookingConfirmationError("NOT_FOUND", "Réservation non trouvée");
    }

    if (booking.status === "CONFIRMED") {
      return { booking, unchanged: true };
    }

    const staleAcceptingBefore = new Date(Date.now() - STALE_ACCEPTING_MS);
    const isRecoverableAccepting =
      booking.status === "ACCEPTING" && booking.updatedAt <= staleAcceptingBefore;

    if (booking.status === "ACCEPTING" && !isRecoverableAccepting) {
      throw new BookingConfirmationError(
        "BUSY",
        "Cette réservation est déjà en cours de validation. Réessayez dans quelques instants."
      );
    }

    if (booking.status !== "PENDING" && !isRecoverableAccepting) {
      throw new BookingConfirmationError(
        "INVALID_STATUS",
        "Cette réservation ne peut pas être confirmée depuis son statut actuel."
      );
    }

    if (!booking.payment?.stripePaymentId) {
      throw new BookingConfirmationError(
        "INVALID_PAYMENT",
        "Aucune autorisation Stripe n'est rattachée à cette réservation."
      );
    }

    await lockCapacityDates(tx, booking.serviceType, getBookingDateKeys(booking));

    // Le statut peut avoir changé pendant l'attente du verrou.
    booking = await tx.booking.findUnique({
      where: { id: bookingId },
      ...bookingForConfirmation,
    });
    if (!booking) {
      throw new BookingConfirmationError("NOT_FOUND", "Réservation non trouvée");
    }
    if (booking.status === "CONFIRMED") return { booking, unchanged: true };

    const isStillRecoverable =
      booking.status === "ACCEPTING" && booking.updatedAt <= staleAcceptingBefore;
    if (booking.status !== "PENDING" && !isStillRecoverable) {
      throw new BookingConfirmationError(
        booking.status === "ACCEPTING" ? "BUSY" : "INVALID_STATUS",
        booking.status === "ACCEPTING"
          ? "Cette réservation est déjà en cours de validation."
          : "Cette réservation ne peut pas être confirmée depuis son statut actuel."
      );
    }

    // Porte d'acceptation (spec 07, C21) : fiche complète, date de naissance
    // vérifiée et adresse e-mail confirmée, relues sous le verrou, avant tout
    // appel Stripe. La reprise d'une validation interrompue (ACCEPTING) n'y
    // repasse pas : la capture a pu avoir lieu, et un refus laisserait la
    // demande coincée en validation.
    if (booking.status === "PENDING") {
      const [failure] = getAcceptanceGate(booking).failures;
      if (failure) throw new BookingConfirmationError(failure.code, failure.message);
    }

    await assertBookingCapacity(tx, booking);

    // Offre 1re réservation : une seule demande remisée peut être acceptée,
    // même si deux paiements ont été autorisés en parallèle.
    if (booking.discountSource === "FIRST_BOOKING" && await findFirstBookingConflictForAcceptance(tx, booking)) {
      throw new BookingConfirmationError("FIRST_BOOKING_CONFLICT", FIRST_BOOKING_CONFLICT_ADMIN_MESSAGE);
    }
    // Parrainage : avantage réservé à la première garde, même contrôle sous le
    // même verrou (même si le réglage a été coupé depuis : le prix remisé est
    // déjà enregistré).
    if (booking.discountSource === "REFERRAL" && await findFirstBookingConflictForAcceptance(tx, booking)) {
      throw new BookingConfirmationError("FIRST_BOOKING_CONFLICT", REFERRAL_CONFLICT_ADMIN_MESSAGE);
    }
    // Offre résidents : consommée ici si le webhook ne l'a pas fait ; une autre
    // demande qui la détient déjà bloque l'acceptation (même signalement).
    if (booking.discountSource === "RESIDENT" && await consumeResidentOfferForAcceptance(tx, booking) === "CONFLICT") {
      throw new BookingConfirmationError("FIRST_BOOKING_CONFLICT", RESIDENT_CONFLICT_ADMIN_MESSAGE);
    }
    // Code de retour : code et crédit consommés ici si le webhook ne l'a pas
    // fait (même si le réglage a été coupé depuis : le prix remisé est déjà
    // enregistré). Une autre demande qui les détient bloque l'acceptation.
    const returnCodePlan = booking.discountSource === "RETURN_CODE" ? await readReturnCodePlan(booking.id, tx) : null;
    if (returnCodePlan && await consumeReturnCodeForAcceptance(tx, { ...booking, plan: returnCodePlan }) === "CONFLICT") {
      throw new BookingConfirmationError("FIRST_BOOKING_CONFLICT", RETURN_CODE_CONFLICT_ADMIN_MESSAGE);
    }

    const claimed = await tx.booking.updateMany({
      where: {
        id: booking.id,
        ...(isStillRecoverable
          ? { status: "ACCEPTING", updatedAt: { lte: staleAcceptingBefore } }
          : { status: "PENDING" }),
      },
      data: { status: "ACCEPTING" },
    });
    if (claimed.count !== 1) {
      throw new BookingConfirmationError("BUSY", "La réservation vient d'être modifiée.");
    }

    return {
      booking: { ...booking, status: "ACCEPTING" as const, updatedAt: new Date() },
      unchanged: false,
    };
  }, { maxWait: 5_000, timeout: 15_000 });
}

export type InterruptedAcceptanceResult =
  | { outcome: "CONFIRMED" | "UNCHANGED" }
  | { outcome: "OTHER_SERVICE_CONFLICT"; claimedAt: Date };

/**
 * Termine une validation interrompue après la capture Stripe (ACCEPTING vers
 * CONFIRMED), sous les mêmes verrous que les autres acceptations. Si l'autre
 * service (hébergement face à garderie) prend un des jours, rien n'est modifié :
 * l'appelant prévient l'équipe, puis libère la demande avec `claimedAt`, qui
 * désigne la prise constatée sous le verrou.
 */
export async function confirmInterruptedAcceptance(bookingId: string): Promise<InterruptedAcceptanceResult> {
  return prisma.$transaction(async (tx) => {
    let booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (booking?.status !== "ACCEPTING") return { outcome: "UNCHANGED" };

    await lockCapacityDates(tx, booking.serviceType, getBookingDateKeys(booking));

    // Le statut peut avoir changé pendant l'attente du verrou.
    booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (booking?.status !== "ACCEPTING") return { outcome: "UNCHANGED" };
    if (await hasOtherServiceConflictInDb(tx, booking)) {
      return { outcome: "OTHER_SERVICE_CONFLICT", claimedAt: booking.updatedAt };
    }

    const confirmed = await tx.booking.updateMany({
      where: { id: bookingId, status: "ACCEPTING" },
      data: { status: "CONFIRMED" },
    });
    return { outcome: confirmed.count === 1 ? "CONFIRMED" : "UNCHANGED" };
  }, { maxWait: 5_000, timeout: 15_000 });
}

/** KEPT : la demande est toujours ACCEPTING, l'appelant doit faire rejouer le contrôle. */
export type ReleaseClaimResult = "RELEASED" | "NOT_ACCEPTING" | "KEPT";

/**
 * Rend la demande à l'équipe. Sans `claimedAt`, l'appelant détient la prise :
 * elle est libérée quoi qu'il arrive. Avec `claimedAt` (conflit constaté par
 * `confirmInterruptedAcceptance`), une acceptation relancée entre-temps garde la
 * sienne.
 *
 * `updatedAt` change aussi à chaque écriture ordinaire : une date différente ne
 * prouve pas une nouvelle prise. Le conflit, relu sous les mêmes verrous que
 * l'acceptation, tranche : aucune prise n'est accordée tant qu'il existe. S'il a
 * disparu, le doute profite à la prise (KEPT).
 */
export async function releaseBookingConfirmationClaim(bookingId: string, claimedAt?: Date): Promise<ReleaseClaimResult> {
  const release = async (db: Prisma.TransactionClient): Promise<ReleaseClaimResult> => {
    const released = await db.booking.updateMany({
      where: { id: bookingId, status: "ACCEPTING" },
      data: { status: "PENDING" },
    });
    return released.count === 1 ? "RELEASED" : "NOT_ACCEPTING";
  };
  if (!claimedAt) return release(prisma);

  return prisma.$transaction(async (tx) => {
    let booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (booking?.status !== "ACCEPTING") return "NOT_ACCEPTING";

    await lockCapacityDates(tx, booking.serviceType, getBookingDateKeys(booking));

    // La demande peut avoir changé pendant l'attente du verrou.
    booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (booking?.status !== "ACCEPTING") return "NOT_ACCEPTING";

    const sameClaim = booking.updatedAt.getTime() === claimedAt.getTime();
    if (!sameClaim && !(await hasOtherServiceConflictInDb(tx, booking))) return "KEPT";
    return release(tx);
  }, { maxWait: 5_000, timeout: 15_000 });
}

/**
 * Contrôle de capacité à l'acceptation (en ligne ou réservation directe),
 * fait sur le serveur avec la règle partagée de `findUnavailableDates`.
 * L'appelant doit fournir une transaction.
 */
export async function assertBookingCapacity(tx: Prisma.TransactionClient, booking: AvailabilityBooking & { serviceType: ServiceType }) {
  const request = getAvailabilityRequest(booking);
  await lockCapacityDates(tx, booking.serviceType, request.dayKeys);

  const unavailable = await findUnavailableDatesInDb(tx, request, { excludeBookingId: booking.id });
  if (unavailable.length > 0) {
    const blockedDateKeys = unavailable.map(({ date }) => date);
    const otherServiceTaken = unavailable.some(({ reason }) => reason === "OTHER_SERVICE");
    throw new BookingConfirmationError(
      "UNAVAILABLE",
      isHourlyServiceType(booking.serviceType)
        ? `Cette réservation ne peut plus être acceptée : ${blockedDateKeys.length} créneau(x) sont déjà bloqués ou réservés.`
        : isOvernightServiceType(booking.serviceType)
          ? `Cette réservation ne peut plus être acceptée : ${blockedDateKeys.length} nuit(s) ou date(s) sont déjà occupées ou bloquées (un seul animal hébergé par nuit${otherServiceTaken ? ", garderie acceptée sur un jour de présence" : ""}).`
          : `Cette réservation ne peut plus être acceptée : ${blockedDateKeys.length} date(s) sont déjà bloquées ou réservées${otherServiceTaken ? " (hébergement accepté, arrivée et départ compris)" : ""}.`,
      blockedDateKeys
    );
  }
}
