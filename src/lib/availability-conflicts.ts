import {
  findUnavailableDates,
  getAvailabilityRequest,
  getBlockingOtherService,
  getBookingSlotsForDate,
  getHourlyBookingConflicts,
  getOccupiedDateKeys,
  getOtherServiceDateKeys,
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
 * Un jour bloqué à la main et pris par l'autre service donne deux lignes.
 * Les réservations passées en entrée doivent être les réservations acceptées ;
 * les réservations terminées, à part, ne comptent que face à l'autre service.
 * Rien n'est modifié.
 */
export function findExistingConflicts(
  bookings: AvailabilityBooking[],
  availabilitiesByService: Map<string, AvailabilityBlock[]> = new Map(),
  completedBookings: AvailabilityBooking[] = []
): ExistingConflict[] {
  const conflicts: ExistingConflict[] = [];

  for (const booking of bookings) {
    const otherService = getBlockingOtherService(booking.serviceType);
    const others = [
      ...bookings.filter((other) =>
        other.id !== booking.id && (other.serviceType === booking.serviceType || other.serviceType === otherService)
      ),
      ...completedBookings.filter((other) => other.serviceType === otherService),
    ];
    const request = getAvailabilityRequest(booking);
    const unavailable = findUnavailableDates(request, others, availabilitiesByService.get(booking.serviceType) || []);

    // Le blocage manuel passe avant dans la règle partagée : il ne doit pas
    // cacher un hébergement et une garderie acceptés le même jour.
    const blockedDates = new Set(unavailable.filter(({ reason }) => reason === "BLOCKED").map(({ date }) => date));
    const hidden = getOtherServiceDateKeys(request, others)
      .filter((date) => blockedDates.has(date))
      .map((date) => ({ date, reason: "OTHER_SERVICE" as const }));

    for (const { date, reason } of [...unavailable, ...hidden]) {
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
