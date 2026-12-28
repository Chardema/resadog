import {
  findUnavailableDates,
  getAvailabilityRequest,
  getBlockingOtherService,
  getBookingSlotsForDate,
  getHourlyBookingConflicts,
  getOccupiedDateKeys,
  getPresenceDateKeys,
  type AvailabilityBlock,
  type AvailabilityBooking,
  type UnavailableReason,
} from "@/lib/booking-availability";
import { isHourlyServiceType } from "@/lib/services";

export type ExistingConflict = {
  bookingId: string;
  serviceType: string;
  date: string;
  reason: UnavailableReason;
  /** Autres réservations acceptées qui occupent la même nuit, le même jour ou le même créneau. */
  withBookingIds: string[];
};

/**
 * Repère les réservations déjà acceptées qui ne passeraient plus la règle
 * partagée de `findUnavailableDates` (un seul animal hébergé par nuit, limites
 * d'un même service, hébergement et garderie le même jour, blocages manuels).
 * Les réservations passées en entrée doivent être les réservations acceptées ;
 * rien n'est modifié.
 */
export function findExistingConflicts(
  bookings: AvailabilityBooking[],
  availabilitiesByService: Map<string, AvailabilityBlock[]> = new Map()
): ExistingConflict[] {
  const conflicts: ExistingConflict[] = [];

  for (const booking of bookings) {
    const otherService = getBlockingOtherService(booking.serviceType);
    const others = bookings.filter((other) =>
      other.id !== booking.id && (other.serviceType === booking.serviceType || other.serviceType === otherService)
    );
    const request = getAvailabilityRequest(booking);
    const unavailable = findUnavailableDates(request, others, availabilitiesByService.get(booking.serviceType) || []);

    for (const { date, reason } of unavailable) {
      const withBookingIds = reason === "BLOCKED"
        ? []
        : others
            .filter((other) =>
              other.serviceType !== booking.serviceType
                ? getPresenceDateKeys(other).includes(date)
                : isHourlyServiceType(booking.serviceType)
                  ? getHourlyBookingConflicts([other], getBookingSlotsForDate(booking, date)).length > 0
                  : request.occupiedKeys.includes(date) && getOccupiedDateKeys(other).includes(date)
            )
            .map((other) => other.id)
            .sort();
      conflicts.push({ bookingId: booking.id, serviceType: booking.serviceType, date, reason, withBookingIds });
    }
  }

  return conflicts.sort((first, second) =>
    first.date.localeCompare(second.date) || first.bookingId.localeCompare(second.bookingId)
  );
}
