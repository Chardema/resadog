/**
 * Fermeture des parcs Disney et heure de reprise « jusqu'à la fermeture du
 * parc » de la garderie. Calculs purs, partagés par le serveur (lecture du
 * planning, voir park-hours-source.ts) et par le tunnel de réservation.
 *
 * Source non officielle (api.themeparks.wiki). Sans réponse, aucune heure
 * n'est proposée : le choix « fermeture » est affiché indisponible, avec sa
 * raison ; les autres choix d'horaire restent, rien n'est bloqué.
 */

import { isCompleteDateKey } from "@/lib/booking-dates";

export const PARK_SCHEDULE_IDS = {
  disneylandPark: "dae968d5-630d-4719-8b06-3d107e944401",
  disneyAdventureWorld: "ca888437-ebb4-4d50-aed2-d227f7096968",
} as const;

// Sortie du parc et trajet : ajoutés à la fermeture avant l'arrondi.
export const PARK_PICKUP_MARGIN_MINUTES = 45;
// Une requête du tunnel couvre au plus ce nombre de journées.
export const PARK_HOURS_MAX_DAYS = 14;

const PARIS_TIME_ZONE = "Europe/Paris";
const DAY_MINUTES = 24 * 60;

type ScheduleEntry = { date?: unknown; type?: unknown; closingTime?: unknown };

export type ParkClosing = {
  // Journée au parc (AAAA-MM-JJ, heure de Paris).
  date: string;
  // Fermeture la plus tardive des deux parcs, en minutes depuis minuit ce
  // jour-là (1 h du matin le lendemain = 25 × 60).
  closingMinutes: number;
  // Même heure en HH:mm (01:00 pour une fermeture à 1 h du matin).
  closingTime: string;
  // Reprise proposée : fermeture + 45 min, arrondie à la demi-heure supérieure.
  pickupMinutes: number;
  pickupTime: string;
  // La reprise tomberait à minuit ou après : la garderie ne peut pas la prendre.
  pickupAfterMidnight: boolean;
};

export type ParkHoursResponse = {
  // UNAVAILABLE : un des parcs n'a pas répondu (panne, délai, format).
  status: "OK" | "UNAVAILABLE";
  // Dates connues seulement : une date absente est hors horizon (ou parc fermé).
  closings: ParkClosing[];
};

export function formatMinutesOfDay(minutes: number) {
  const inDay = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(inDay / 60)).padStart(2, "0")}:${String(inDay % 60).padStart(2, "0")}`;
}

function parisWallClock(instant: Date) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: PARIS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${value.year}-${value.month}-${value.day}`, minutes: Number(value.hour) * 60 + Number(value.minute) };
}

function dayOffset(fromDateKey: string, toDateKey: string) {
  return Math.round((Date.parse(`${toDateKey}T00:00:00Z`) - Date.parse(`${fromDateKey}T00:00:00Z`)) / 86_400_000);
}

/** Minutes depuis minuit (Paris) le jour `date` jusqu'à `closingTime` (ISO). */
export function getClosingMinutes(date: string, closingTime: string): number | null {
  const instant = new Date(closingTime);
  if (!isCompleteDateKey(date) || Number.isNaN(instant.getTime())) return null;
  const wall = parisWallClock(instant);
  const offset = dayOffset(date, wall.date);
  // Une fermeture la veille ou plus d'un jour après n'appartient pas à cette journée.
  if (offset < 0 || offset > 1) return null;
  return offset * DAY_MINUTES + wall.minutes;
}

/** Fermeture + 45 min, arrondie à la demi-heure supérieure (22:30 → 23:30). */
export function computePickupMinutes(closingMinutes: number) {
  return Math.ceil((closingMinutes + PARK_PICKUP_MARGIN_MINUTES) / 30) * 30;
}

export function buildParkClosing(date: string, closingMinutes: number): ParkClosing {
  const pickupMinutes = computePickupMinutes(closingMinutes);
  return {
    date,
    closingMinutes,
    closingTime: formatMinutesOfDay(closingMinutes),
    pickupMinutes,
    pickupTime: formatMinutesOfDay(pickupMinutes),
    pickupAfterMidnight: pickupMinutes >= DAY_MINUTES,
  };
}

/** Fermeture la plus tardive des créneaux OPERATING de la date (null si aucun). */
export function getLatestOperatingClosing(schedules: unknown[], date: string): number | null {
  let latest: number | null = null;
  for (const schedule of schedules) {
    const entries = (schedule as { schedule?: unknown })?.schedule;
    if (!Array.isArray(entries)) continue;
    for (const entry of entries as ScheduleEntry[]) {
      if (entry?.type !== "OPERATING" || entry.date !== date || typeof entry.closingTime !== "string") continue;
      const minutes = getClosingMinutes(date, entry.closingTime);
      if (minutes !== null && (latest === null || minutes > latest)) latest = minutes;
    }
  }
  return latest;
}

export function getClosingsFromSchedules(schedules: unknown[], dates: string[]): ParkClosing[] {
  return dates.flatMap((date) => {
    const closing = getLatestOperatingClosing(schedules, date);
    return closing === null ? [] : [buildParkClosing(date, closing)];
  });
}

export type ParkPickupPlan =
  // Réponse attendue.
  | { kind: "LOADING" }
  // Source muette : pas de suggestion ; le choix reste visible, indisponible.
  | { kind: "UNAVAILABLE" }
  // Au moins une journée hors horizon : aucun horaire inventé.
  | { kind: "UNKNOWN"; closings: ParkClosing[]; unknownDates: string[] }
  // La reprise passerait minuit pour au moins une journée.
  | { kind: "AFTER_MIDNIGHT"; closings: ParkClosing[]; latest: ParkClosing }
  // Une seule reprise pour toutes les journées, sur la fermeture la plus tardive.
  | { kind: "OK"; closings: ParkClosing[]; latest: ParkClosing; pickupTime: string };

/**
 * Reprise « jusqu'à la fermeture » pour les journées choisies : une seule
 * heure pour toutes, calculée sur la fermeture la plus tardive.
 */
export function planParkPickup(dates: string[], response: ParkHoursResponse | null): ParkPickupPlan {
  if (!response) return { kind: "LOADING" };
  if (response.status !== "OK" || dates.length === 0) return { kind: "UNAVAILABLE" };
  const closings = dates.flatMap((date) => response.closings.filter((closing) => closing.date === date).slice(0, 1));
  const unknownDates = dates.filter((date) => !closings.some((closing) => closing.date === date));
  if (unknownDates.length > 0) return { kind: "UNKNOWN", closings, unknownDates };
  const latest = closings.reduce((max, closing) => (closing.closingMinutes > max.closingMinutes ? closing : max));
  if (latest.pickupAfterMidnight) return { kind: "AFTER_MIDNIGHT", closings, latest };
  return { kind: "OK", closings, latest, pickupTime: latest.pickupTime };
}
