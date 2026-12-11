import type { Prisma, ServiceType } from "@prisma/client";
import {
  findUnavailableDates,
  getDateRangeBounds,
  type AvailabilityRequest,
} from "@/lib/booking-availability";

/** Statuts qui occupent une date : demandes acceptées ou en cours d'acceptation. */
export const CAPACITY_BOOKING_STATUSES = ["ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"] as const;

/** Charge blocages et réservations du service, puis applique la règle partagée. */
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
    db.booking.findMany({
      where: {
        ...(options.excludeBookingId ? { id: { not: options.excludeBookingId } } : {}),
        status: { in: [...CAPACITY_BOOKING_STATUSES] },
        serviceType,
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
    }),
  ]);

  return findUnavailableDates(request, existingBookings, availabilities);
}
