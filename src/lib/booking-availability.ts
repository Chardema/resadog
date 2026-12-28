import { extractServiceDetails } from "@/lib/booking-details";
import { isHourlyServiceType, isOvernightServiceType } from "@/lib/services";

export type AvailabilityBooking = {
  id: string;
  startDate: Date;
  endDate: Date;
  startTime?: string | null;
  endTime?: string | null;
  serviceType: string;
  specialRequests?: string | null;
};

const FULL_DAY_MINUTES = 24 * 60;

// Hébergement et garderie partagent le même lieu : un hébergement bloque la
// garderie chaque jour de présence. Deux choix réversibles, une ligne chacun.
/** Sens inverse : une garderie bloque aussi un hébergement présent ce jour-là. */
export const DAY_CARE_BLOCKS_BOARDING: boolean = true;
/** Le jour du départ d'un hébergement compte comme un jour de présence face à la garderie. */
export const BOARDING_DEPARTURE_DAY_BLOCKS: boolean = true;

export type BookingDateSlot = {
  date?: string;
  startTime: string;
  duration: number;
};

export function parseUTCDate(dateString: string): Date {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function toDateKey(date: Date): string {
  return date.toISOString().split("T")[0];
}

export function getDateKeysInRange(start: Date, end: Date): string[] {
  const days: string[] = [];
  const currentDate = new Date(start);

  while (currentDate <= end) {
    days.push(toDateKey(currentDate));
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  return days;
}

export function getBookingDateKeys(booking: AvailabilityBooking): string[] {
  const details = extractServiceDetails(booking.specialRequests);
  const visitDates = details?.visitSlots
    ?.map((slot) => slot.date)
    .filter((date): date is string => /^\d{4}-\d{2}-\d{2}$/.test(date));

  if (isHourlyServiceType(booking.serviceType) && visitDates?.length) {
    return [...new Set(visitDates)].sort();
  }

  return getDateKeysInRange(booking.startDate, booking.endDate);
}

/**
 * Nuits d'hébergement, comptées en [arrivée, départ) : un départ libère la
 * nuit de ce jour-là. Une garde arrivée et repartie le même jour (réservation
 * directe) compte pour sa seule date.
 */
export function getNightDateKeys(start: Date, end: Date): string[] {
  const days = getDateKeysInRange(start, end);
  return days.length > 1 ? days.slice(0, -1) : days;
}

/**
 * Dates qui consomment la capacité du service. Hébergement : les nuits
 * seulement. Autres services : chaque jour de garde (ou de passage), comme
 * avant.
 */
export function getOccupiedDateKeys(booking: AvailabilityBooking): string[] {
  if (isOvernightServiceType(booking.serviceType)) {
    return getNightDateKeys(booking.startDate, booking.endDate);
  }
  return getBookingDateKeys(booking);
}

/** Service dont les gardes bloquent aussi `serviceType` (garderie et hébergement seulement). */
export function getBlockingOtherService(serviceType: string): "BOARDING" | "DAY_CARE" | null {
  if (serviceType === "DAY_CARE") return "BOARDING";
  if (serviceType === "BOARDING" && DAY_CARE_BLOCKS_BOARDING) return "DAY_CARE";
  return null;
}

/**
 * Jours de présence face à l'autre service. Hébergement : arrivée et départ
 * compris (départ exclu si BOARDING_DEPARTURE_DAY_BLOCKS est coupé).
 */
export function getPresenceDateKeys(booking: AvailabilityBooking): string[] {
  return BOARDING_DEPARTURE_DAY_BLOCKS ? getBookingDateKeys(booking) : getOccupiedDateKeys(booking);
}

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function getSlotDurationFromTimes(startTime?: string | null, endTime?: string | null) {
  if (!startTime || !endTime) return 30;

  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (start === null || end === null || end <= start) return 30;

  return end - start;
}

export function getBookingSlotsForDate(
  booking: AvailabilityBooking,
  dateKey: string
): BookingDateSlot[] {
  const details = extractServiceDetails(booking.specialRequests);

  const detailSlots = details?.visitSlots
    ?.filter((slot) => slot.date === dateKey)
    .map((slot) => ({
      date: slot.date,
      startTime: slot.startTime,
      duration: slot.duration,
    })) || [];

  if (detailSlots.length > 0) return detailSlots;

  if (!isHourlyServiceType(booking.serviceType) || !getBookingDateKeys(booking).includes(dateKey)) {
    return [];
  }

  // Ancienne réservation sans heure : elle occupe toute la journée.
  if (!booking.startTime) {
    return [{ date: dateKey, startTime: "00:00", duration: FULL_DAY_MINUTES }];
  }

  return [{
    date: dateKey,
    startTime: booking.startTime,
    duration: getSlotDurationFromTimes(booking.startTime, booking.endTime),
  }];
}

export function getDateRangeBounds(dateKeys: string[]) {
  const sortedDateKeys = [...dateKeys].sort();
  const start = parseUTCDate(sortedDateKeys[0]);
  const end = parseUTCDate(sortedDateKeys[sortedDateKeys.length - 1]);

  start.setUTCHours(0, 0, 0, 0);
  end.setUTCHours(23, 59, 59, 999);

  return { start, end };
}

export function countBookingsByDate(
  bookings: AvailabilityBooking[],
  allowedDateKeys?: Set<string>
) {
  const counts = new Map<string, number>();

  for (const booking of bookings) {
    for (const dateKey of getOccupiedDateKeys(booking)) {
      if (allowedDateKeys && !allowedDateKeys.has(dateKey)) continue;
      counts.set(dateKey, (counts.get(dateKey) || 0) + 1);
    }
  }

  return counts;
}

function slotsOverlap(first: BookingDateSlot, second: BookingDateSlot) {
  if (first.date && second.date && first.date !== second.date) return false;

  const firstStart = timeToMinutes(first.startTime);
  const secondStart = timeToMinutes(second.startTime);
  if (firstStart === null || secondStart === null) return false;

  const firstEnd = firstStart + first.duration;
  const secondEnd = secondStart + second.duration;

  return firstStart < secondEnd && secondStart < firstEnd;
}

export function getHourlyBookingConflicts(
  bookings: AvailabilityBooking[],
  requestedSlots: BookingDateSlot[]
) {
  return requestedSlots.filter((requestedSlot) =>
    Boolean(requestedSlot.date) &&
    bookings.some((booking) =>
      getBookingSlotsForDate(booking, requestedSlot.date || "").some((bookingSlot) =>
        slotsOverlap(bookingSlot, requestedSlot)
      )
    )
  );
}

export type AvailabilityBlock = {
  date: Date;
  available: boolean;
  maxSlots: number;
};

/** OTHER_SERVICE : jour pris par l'autre service (hébergement face à garderie). */
export type UnavailableReason = "BLOCKED" | "OTHER_SERVICE" | "BOOKED" | "SLOT_TAKEN";

/**
 * Hébergement : la date refuse aussi un départ. Une nuit déjà prise n'empêche
 * pas de repartir ce jour-là ; un blocage manuel ou une garderie, oui.
 */
export function isDepartureRefused(reason: UnavailableReason): boolean {
  return reason === "BLOCKED" || (reason === "OTHER_SERVICE" && BOARDING_DEPARTURE_DAY_BLOCKS);
}

export type UnavailableDate = {
  date: string;
  reason: UnavailableReason;
};

export type AvailabilityRequest = {
  serviceType: string;
  /** Jours touchés par la garde : les blocages manuels et le mode vacances s'y appliquent. */
  dayKeys: string[];
  /** Jours (ou nuits, pour l'hébergement) qui consomment la capacité du service. */
  occupiedKeys: string[];
  /** Passages demandés (visites et promenades). */
  slots: BookingDateSlot[];
};

export function getAvailabilityRequest(booking: AvailabilityBooking): AvailabilityRequest {
  const dayKeys = getBookingDateKeys(booking);
  return {
    serviceType: booking.serviceType,
    dayKeys,
    occupiedKeys: getOccupiedDateKeys(booking),
    slots: isHourlyServiceType(booking.serviceType)
      ? dayKeys.flatMap((dateKey) =>
          getBookingSlotsForDate(booking, dateKey).map((slot) => ({ ...slot, date: dateKey }))
        )
      : [],
  };
}

/**
 * Jours de la demande pris par l'autre service (hébergement face à garderie),
 * qu'un blocage manuel soit posé ou non ce jour-là.
 */
export function getOtherServiceDateKeys(request: AvailabilityRequest, existingBookings: AvailabilityBooking[]): string[] {
  const otherService = getBlockingOtherService(request.serviceType);
  if (!otherService) return [];
  const takenDays = new Set(
    existingBookings.filter((booking) => booking.serviceType === otherService).flatMap(getPresenceDateKeys)
  );
  return (BOARDING_DEPARTURE_DAY_BLOCKS ? request.dayKeys : request.occupiedKeys).filter((dateKey) => takenDays.has(dateKey));
}

/**
 * Règle de disponibilité unique, partagée par la vérification du tunnel, la
 * création de la demande et l'acceptation (en ligne ou réservation directe).
 *
 * - Blocage manuel ou mode vacances : chaque jour touché est refusé.
 * - Hébergement : un seul animal par nuit, nuits en [arrivée, départ).
 * - Garderie, garde à domicile : une seule par jour (capacité réglable par date).
 * - Visites et promenades : pas deux passages qui se chevauchent ; un passage
 *   sans heure occupe la journée entière.
 *
 * - Hébergement et garderie : un hébergement bloque la garderie chaque jour de
 *   présence, arrivée et départ compris, et inversement, quelle que soit la
 *   capacité réglée (voir DAY_CARE_BLOCKS_BOARDING et
 *   BOARDING_DEPARTURE_DAY_BLOCKS).
 *
 * Aucun autre blocage entre services différents. `existingBookings` doit donc
 * contenir le service demandé et celui de `getBlockingOtherService`.
 */
export function findUnavailableDates(
  request: AvailabilityRequest,
  existingBookings: AvailabilityBooking[],
  availabilities: AvailabilityBlock[]
): UnavailableDate[] {
  const sameService = existingBookings.filter((booking) => booking.serviceType === request.serviceType);
  const blockByDate = new Map(availabilities.map((availability) => [toDateKey(availability.date), availability]));
  const reasons = new Map<string, UnavailableReason>();

  for (const dateKey of request.dayKeys) {
    const block = blockByDate.get(dateKey);
    if (block && (!block.available || block.maxSlots <= 0)) reasons.set(dateKey, "BLOCKED");
  }

  for (const dateKey of getOtherServiceDateKeys(request, existingBookings)) {
    if (!reasons.has(dateKey)) reasons.set(dateKey, "OTHER_SERVICE");
  }

  if (isHourlyServiceType(request.serviceType)) {
    for (const slot of getHourlyBookingConflicts(sameService, request.slots)) {
      if (slot.date && !reasons.has(slot.date)) reasons.set(slot.date, "SLOT_TAKEN");
    }
  } else {
    const counts = countBookingsByDate(sameService, new Set(request.occupiedKeys));
    for (const dateKey of request.occupiedKeys) {
      if (reasons.has(dateKey)) continue;
      if ((counts.get(dateKey) || 0) >= (blockByDate.get(dateKey)?.maxSlots ?? 1)) {
        reasons.set(dateKey, "BOOKED");
      }
    }
  }

  return [...reasons.entries()]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([date, reason]) => ({ date, reason }));
}
