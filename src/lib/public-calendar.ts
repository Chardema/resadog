import {
  getDateKeysInRange,
  parseUTCDate,
  type AvailabilityRequest,
} from "@/lib/booking-availability";
import { addCalendarDays, getTodayDateKey } from "@/lib/booking-dates";

/**
 * Services dont le calendrier public se lit date par date. Visites et
 * promenades dépendent des heures demandées : elles gardent leur saisie.
 */
export const PUBLIC_CALENDAR_SERVICE_TYPES = ["BOARDING", "DAY_CARE", "HOUSE_SITTING"] as const;
export type PublicCalendarServiceType = (typeof PUBLIC_CALENDAR_SERVICE_TYPES)[number];

/**
 * Horizon du calendrier. La simulation actuelle n'a aucune date maximale
 * (seulement `min` = aujourd'hui) : un calendrier doit en avoir une pour
 * borner la réponse en cache. Un an et un jour d'avance.
 */
export const PUBLIC_CALENDAR_HORIZON_DAYS = 366;

/** Durée de cache côté serveur (secondes) et de relecture en arrière-plan. */
export const PUBLIC_CALENDAR_CACHE_SECONDS = 300;
export const PUBLIC_CALENDAR_STALE_SECONDS = 600;

export type PublicCalendarResponse = {
  serviceType: PublicCalendarServiceType;
  from: string;
  to: string;
  /** Dates indisponibles. Jamais la raison, jamais une réservation. */
  unavailableDates: string[];
  /**
   * Parmi elles, les dates où un départ est aussi refusé (jour bloqué ou,
   * pour l'hébergement, jour de garderie). Une nuit déjà prise n'empêche pas
   * de repartir ce jour-là.
   */
  noDepartureDates: string[];
};

export function isPublicCalendarServiceType(value: unknown): value is PublicCalendarServiceType {
  return PUBLIC_CALENDAR_SERVICE_TYPES.includes(value as PublicCalendarServiceType);
}

export function getPublicCalendarBounds(today = getTodayDateKey()) {
  return { from: today, to: addCalendarDays(today, PUBLIC_CALENDAR_HORIZON_DAYS) };
}

/**
 * Chaque date de la fenêtre est interrogée comme une demande d'un jour :
 * pour l'hébergement, une date est « libre » si la nuit qui commence ce
 * jour-là l'est (un départ libère la nuit).
 */
export function buildPublicCalendarRequest(
  serviceType: PublicCalendarServiceType,
  from: string,
  to: string
): AvailabilityRequest {
  const dayKeys = getDateKeysInRange(parseUTCDate(from), parseUTCDate(to));
  return { serviceType, dayKeys, occupiedKeys: dayKeys, slots: [] };
}
