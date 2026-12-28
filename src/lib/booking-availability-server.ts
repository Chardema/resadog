import type { Prisma, ServiceType } from "@prisma/client";
import {
  findUnavailableDates,
  getAvailabilityRequest,
  getBlockingOtherService,
  getDateRangeBounds,
  getOtherServiceDateKeys,
  type AvailabilityBooking,
  type AvailabilityRequest,
} from "@/lib/booking-availability";

/** Statuts qui occupent une date : demandes acceptées ou en cours d'acceptation. */
export const CAPACITY_BOOKING_STATUSES = ["ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"] as const;

/** Services dont les réservations comptent pour `serviceType` : lui-même et celui qui le bloque. */
export function getCapacityServiceTypes(serviceType: string): ServiceType[] {
  const otherService = getBlockingOtherService(serviceType);
  return [serviceType as ServiceType, ...(otherService ? [otherService] : [])];
}

/**
 * Réservations qui comptent pour `serviceType` : celles qui occupent une date,
 * et celles de l'autre service même terminées. Hébergement et garderie se
 * bloquent toute la journée : terminer une garde ne libère pas ce jour pour
 * l'autre service, mais le libère toujours pour le même service.
 */
export function getCapacityBookingWhere(serviceType: string): Prisma.BookingWhereInput {
  const otherService = getBlockingOtherService(serviceType);
  return {
    OR: [
      { status: { in: [...CAPACITY_BOOKING_STATUSES] }, serviceType: { in: getCapacityServiceTypes(serviceType) } },
      ...(otherService ? [{ status: { in: ["COMPLETED" as const] }, serviceType: { in: [otherService] } }] : []),
    ],
  };
}

/**
 * Verrous à prendre avant d'accepter une garde sur ces jours. Hébergement et
 * garderie se bloquent l'un l'autre : chacun prend les clés des deux services,
 * dans un ordre unique (tri global) pour éviter tout interblocage.
 */
export function getCapacityLockKeys(serviceType: string, dayKeys: string[]): string[] {
  const serviceTypes = serviceType === "BOARDING" || serviceType === "DAY_CARE" ? ["BOARDING", "DAY_CARE"] : [serviceType];
  return serviceTypes
    .flatMap((type) => dayKeys.map((dateKey) => `booking-confirmation:${type}:${dateKey}`))
    .sort();
}

/** Prend les verrous de `getCapacityLockKeys`. L'appelant doit fournir une transaction. */
export async function lockCapacityDates(tx: Prisma.TransactionClient, serviceType: string, dayKeys: string[]) {
  for (const key of getCapacityLockKeys(serviceType, dayKeys)) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

/** Réservations qui comptent pour la demande : même service et service qui le bloque. */
function findCapacityBookings(db: Prisma.TransactionClient, request: AvailabilityRequest, excludeBookingId?: string) {
  const { start, end } = getDateRangeBounds(request.dayKeys);
  return db.booking.findMany({
    where: {
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      ...getCapacityBookingWhere(request.serviceType),
      startDate: { lte: end },
      endDate: { gte: start },
    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      startTime: true,
      endTime: true,
      serviceType: true,
      specialRequests: true,
    },
  });
}

/** Charge blocages du service et réservations qui comptent pour lui, puis applique la règle partagée. */
export async function findUnavailableDatesInDb(
  db: Prisma.TransactionClient,
  request: AvailabilityRequest,
  options: { excludeBookingId?: string } = {}
) {
  if (request.dayKeys.length === 0) return [];

  const serviceType = request.serviceType as ServiceType;
  const { start, end } = getDateRangeBounds(request.dayKeys);
  const [availabilities, existingBookings] = await Promise.all([
    db.availability.findMany({
      where: { date: { gte: start, lte: end }, serviceType },
    }),
    findCapacityBookings(db, request, options.excludeBookingId),
  ]);

  return findUnavailableDates(request, existingBookings, availabilities);
}

/**
 * Changement d'heures d'une garde déjà acceptée : les dates ne bougent pas,
 * seul un jour pris par l'autre service (hébergement face à garderie) refuse.
 * Un blocage posé après l'acceptation n'empêche pas d'ajuster les heures, et
 * ne cache pas non plus un jour pris par l'autre service.
 */
export async function hasOtherServiceConflictInDb(db: Prisma.TransactionClient, booking: AvailabilityBooking) {
  const request = getAvailabilityRequest(booking);
  if (!getBlockingOtherService(booking.serviceType) || request.dayKeys.length === 0) return false;
  return getOtherServiceDateKeys(request, await findCapacityBookings(db, request, booking.id)).length > 0;
}
