import { addCalendarDays, getTodayDateKey, isCompleteDateKey } from "@/lib/booking-dates";
import { endForDuration } from "@/lib/calendar-grid";
import { PUBLIC_CALENDAR_HORIZON_DAYS } from "@/lib/public-calendar";

/**
 * Date de départ passée dans l'adresse (`/booking?service=BOARDING&date=2026-12-05`),
 * par exemple depuis le bloc « Prochaines dates libres » de l'accueil.
 *
 * Seules les prestations à calendrier (hébergement : une nuit ; garderie et garde
 * à domicile : un jour) la reprennent ; les visites et promenades se règlent par
 * créneau. Une date invalide, passée ou au-delà du calendrier public est ignorée :
 * la page s'ouvre alors comme avant, sans message.
 */
export function resolveBookingDateParam(
  rawDate: string | null | undefined,
  serviceType: string | null | undefined,
  today = getTodayDateKey()
): { startDate: string; endDate: string } | null {
  const date = rawDate?.trim() ?? "";
  if (!isCompleteDateKey(date)) return null;
  if (date < today || date > addCalendarDays(today, PUBLIC_CALENDAR_HORIZON_DAYS)) return null;
  if (serviceType === "BOARDING") return { startDate: date, endDate: endForDuration("nights", date, 1) };
  if (serviceType === "DAY_CARE" || serviceType === "HOUSE_SITTING") {
    return { startDate: date, endDate: endForDuration("days", date, 1) };
  }
  return null;
}
