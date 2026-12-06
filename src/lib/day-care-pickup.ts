/**
 * Choix de l'heure de reprise de la garderie et prix affiché sur chaque choix.
 * Les prix viennent de calculateBookingPrice (seuil de 10 h, tarif 24 h,
 * supplément chiot) : prix d'une journée avant remises, hors dernière minute.
 */

import { addCalendarDays } from "@/lib/booking-dates";
import { NO_OFFERS } from "@/lib/offers";
import { calculateBookingPrice, type Species } from "@/lib/pricing";

export type DayCarePickupChoice = "PARK_DAY" | "PARK_CLOSING" | "CUSTOM";

export type DayCarePricingPet = {
  id: string;
  species: Species;
  age?: number | null;
  birthDate?: Date | string | null;
};

// Choix 1 : « Journée au parc, jusqu'à 19 h 30 ».
export const PARK_DAY_END_TIME = "19:30";
// Une garderie se termine avant minuit : dernière heure de reprise possible.
export const DAY_CARE_LAST_END_TIME = "23:59";

// Raccourcis sous « Heure de dépôt » : ils ne fixent que le dépôt, sans
// reprise ni prix (le prix n'apparaît que sur les choix de reprise).
export const DAY_CARE_DROP_OFF_TIMES = ["08:00", "09:00", "10:00"] as const;

/** Prix d'une journée de garderie pour ces animaux, 0 si l'horaire n'est pas valable. */
export function getDayCareDayPrice(pets: DayCarePricingPet[], dateKey: string, startTime: string, endTime: string) {
  if (pets.length === 0 || !startTime || !endTime || endTime <= startTime) return 0;
  return calculateBookingPrice({
    serviceType: "DAY_CARE",
    pets,
    startDate: dateKey,
    endDate: dateKey,
    startTime,
    endTime,
    offers: NO_OFFERS,
  }).priceBeforeDiscounts;
}

/** « dès … » pour « Autre heure » : journée courte (jusqu'à 10 h). */
export function getDayCareFromPrice(pets: DayCarePricingPet[], dateKey: string) {
  return getDayCareDayPrice(pets, dateKey, "09:00", "10:00");
}

/**
 * Prix d'une option indisponible (horaire du parc inconnu ou reprise après
 * minuit) : journée jusqu'à la dernière heure possible de la garderie.
 */
export function getDayCareLatePrice(pets: DayCarePricingPet[], dateKey: string, startTime: string) {
  return getDayCareDayPrice(pets, dateKey, startTime, DAY_CARE_LAST_END_TIME);
}

/** Hébergement d'une nuit (période de 24 h) à partir de l'heure de dépôt. */
export function getBoardingNightPrice(pets: DayCarePricingPet[], dateKey: string, startTime: string) {
  if (pets.length === 0 || !startTime) return 0;
  return calculateBookingPrice({
    serviceType: "BOARDING",
    pets,
    startDate: dateKey,
    endDate: addCalendarDays(dateKey, 1),
    startTime,
    endTime: startTime,
    offers: NO_OFFERS,
  }).priceBeforeDiscounts;
}


/**
 * Garderie sans heure de reprise choisie (pour toutes les journées, ou pour
 * chaque animal quand les dates diffèrent) : le tunnel n'affiche alors ni
 * total ni disponibilité, et « Continuer » attend ce choix.
 */
export function isDayCarePickupMissing(
  serviceType: string,
  useSameDates: boolean,
  pickups: Record<string, DayCarePickupChoice | undefined>,
  petIds: string[]
) {
  if (serviceType !== "DAY_CARE") return false;
  return useSameDates ? !pickups.all : petIds.some((id) => !pickups[id]);
}
