import type { Prisma } from "@prisma/client";
import { parseUTCDate, toDateKey } from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { getTodayDateKey } from "@/lib/booking-dates";
import {
  buildPublicCalendarRequest,
  getPublicCalendarBounds,
  type PublicCalendarResponse,
  type PublicCalendarServiceType,
} from "@/lib/public-calendar";

/** Même fonction que la vérification de la demande : `findUnavailableDatesInDb`. */
export async function getPublicCalendar(
  db: Prisma.TransactionClient,
  serviceType: PublicCalendarServiceType,
  today = getTodayDateKey()
): Promise<PublicCalendarResponse> {
  const { from, to } = getPublicCalendarBounds(today);
  const unavailable = await findUnavailableDatesInDb(db, buildPublicCalendarRequest(serviceType, from, to));
  return {
    serviceType,
    from,
    to,
    // Seules les dates sortent, jamais la raison. Le blocage s'applique aussi au
    // jour du départ (dayKeys), la nuit prise non : voir findUnavailableDates.
    unavailableDates: unavailable.map(({ date }) => toDateKey(parseUTCDate(date))),
    noDepartureDates: unavailable
      .filter(({ reason }) => reason === "BLOCKED")
      .map(({ date }) => toDateKey(parseUTCDate(date))),
  };
}
