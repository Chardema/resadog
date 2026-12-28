import { isDepartureRefused, type UnavailableDate } from "@/lib/booking-availability";
import { addCalendarDays, getCalendarDayDifference, getTodayDateKey, parisAppointment } from "@/lib/booking-dates";
import { getIsolatedNightDiscount, type Species } from "@/lib/pricing";

// Nuit isolée (hébergement, un seul animal). Une nuit libre entre deux nuits
// occupées est remisée de 15 % si elle est réservée seule, de 7 jours avant
// son début jusqu'au jour même (jours du calendrier de Paris), avec un début
// encore à venir. Règles pures : l'horloge et l'état des nuits voisines sont
// injectés (voir nuit-isolee-server.ts pour la lecture de la base), ce qui
// rend chaque borne testable sans réseau.
//
// Prix : une seule source, resolveBookingTotal, la remise de la nuit étant un
// candidat du non-cumul. Le supplément de dernière minute s'ajoute après la
// remise, une seule fois, comme pour toute réservation.

export const ISOLATED_NIGHT_WINDOW_DAYS = 7;

// Codes renvoyés au navigateur.
export const ISOLATED_NIGHT_CHANGED_CODE = "ISOLATED_NIGHT_CHANGED";
export const ISOLATED_NIGHT_LOST_CODE = "ISOLATED_NIGHT_LOST";
export const ISOLATED_NIGHT_TAKEN_CODE = "ISOLATED_NIGHT_TAKEN";

/** Réglage serveur NUIT_ISOLEE_ACTIVE : absent ou autre que "true" = désactivé. */
export function isIsolatedNightEnabled(env: Record<string, string | undefined> = process.env) {
  return env.NUIT_ISOLEE_ACTIVE === "true";
}

/**
 * Fenêtre de réservation : le début est le jour même ou l'un des sept jours
 * suivants (jours de Paris), et reste postérieur à l'instant présent.
 */
export function isInIsolatedNightWindow(input: {
  startDate: string;
  startTime?: string | null;
  now: Date;
}) {
  const today = getTodayDateKey(input.now);
  const distance = getCalendarDayDifference(today, input.startDate);
  if (distance < 0 || distance > ISOLATED_NIGHT_WINDOW_DAYS) return false;
  const start = parisAppointment(input.startDate, input.startTime);
  return start !== null && start > input.now;
}

/**
 * États des trois nuits (veille, nuit choisie, lendemain) lus dans le
 * calendrier. Une nuit « occupée » est prise par un hébergement ; un
 * blocage manuel de l'équipe ou une garderie n'est pas une nuit occupée (même
 * lecture que `noDeparture` côté navigateur).
 */
export type IsolatedNightNeighbourhood = {
  previousOccupied: boolean;
  nightFree: boolean;
  nextOccupied: boolean;
};

export function readNeighbourhood(nightKey: string, entries: readonly Pick<UnavailableDate, "date" | "reason">[]): IsolatedNightNeighbourhood {
  const reasonOf = (key: string) => entries.find((entry) => entry.date === key)?.reason;
  const occupied = (key: string) => {
    const reason = reasonOf(key);
    return reason !== undefined && !isDepartureRefused(reason);
  };
  return {
    previousOccupied: occupied(addCalendarDays(nightKey, -1)),
    nightFree: reasonOf(nightKey) === undefined,
    nextOccupied: occupied(addCalendarDays(nightKey, 1)),
  };
}

export const isIsolated = (state: IsolatedNightNeighbourhood) =>
  state.nightFree && state.previousOccupied && state.nextOccupied;

/** Même règle sur les dates du calendrier public (côté navigateur et pour le repère). */
export function isIsolatedNightDay(
  day: string,
  unavailable: ReadonlySet<string>,
  noDeparture: ReadonlySet<string>
) {
  const occupied = (key: string) => unavailable.has(key) && !noDeparture.has(key);
  return !unavailable.has(day) && occupied(addCalendarDays(day, -1)) && occupied(addCalendarDays(day, 1));
}

/** Dates du calendrier public qui portent l'offre aujourd'hui, début compris dans la fenêtre. */
export function getIsolatedNightDays(input: {
  unavailable: ReadonlySet<string>;
  noDeparture: ReadonlySet<string>;
  now: Date;
  startTime?: string | null;
}) {
  const today = getTodayDateKey(input.now);
  const days: string[] = [];
  for (let offset = 0; offset <= ISOLATED_NIGHT_WINDOW_DAYS; offset += 1) {
    const day = addCalendarDays(today, offset);
    if (
      isInIsolatedNightWindow({ startDate: day, startTime: input.startTime ?? "10:00", now: input.now })
      && isIsolatedNightDay(day, input.unavailable, input.noDeparture)
    ) days.push(day);
  }
  return days;
}

export type IsolatedNightPet = { id: string; species: Species };

/**
 * Une seule nuit, un seul animal, hébergement : la garde dure exactement une
 * période de 24 h et couvre la seule nuit commençant à `startDate`.
 */
export function isSingleNightStay(input: {
  serviceType: string;
  petCount: number;
  startDate: string;
  endDate: string;
  quantity: number;
}) {
  return input.serviceType === "BOARDING"
    && input.petCount === 1
    && input.quantity === 1
    && input.endDate === addCalendarDays(input.startDate, 1);
}

export type IsolatedNightAssessment =
  | { eligible: true; discount: number }
  | { eligible: false; reason: "DISABLED" | "NOT_SINGLE_NIGHT" | "OUT_OF_WINDOW" | "NOT_ISOLATED" };

/**
 * Éligibilité décidée par le serveur uniquement. `entries` : nuits indisponibles
 * parmi la veille, la nuit choisie et le lendemain (null si non lues).
 */
export function assessIsolatedNight(input: {
  enabled: boolean;
  serviceType: string;
  pets: readonly IsolatedNightPet[];
  startDate: string;
  endDate: string;
  startTime?: string | null;
  quantity: number;
  now: Date;
  entries: readonly Pick<UnavailableDate, "date" | "reason">[] | null;
}): IsolatedNightAssessment {
  if (!input.enabled) return { eligible: false, reason: "DISABLED" };
  if (!isSingleNightStay({ ...input, petCount: input.pets.length })) return { eligible: false, reason: "NOT_SINGLE_NIGHT" };
  if (!isInIsolatedNightWindow(input)) return { eligible: false, reason: "OUT_OF_WINDOW" };
  if (!input.entries || !isIsolated(readNeighbourhood(input.startDate, input.entries))) {
    return { eligible: false, reason: "NOT_ISOLATED" };
  }
  return { eligible: true, discount: getIsolatedNightDiscount(input.pets[0].species) };
}

/**
 * Le navigateur affichait la remise mais le serveur ne l'accorde plus (une
 * nuit voisine s'est libérée) : un nouvel accord n'est demandé que si le prix
 * change vraiment. Le cas inverse (remise accordée en plus) passe par le
 * contrôle du total attendu.
 */
export function hasIsolatedNightChanged(input: {
  browserExpects: boolean;
  eligible: boolean;
  totalWith: number;
  totalWithout: number;
}) {
  return input.browserExpects && !input.eligible && input.totalWith !== input.totalWithout;
}

export type IsolatedNightCheckout = "OK" | "TAKEN" | "LOST";

/**
 * Recontrôle au paiement : nuit choisie prise (paiement interrompu), voisine
 * libérée (la remise ne s'applique plus, nouvel accord).
 */
export function recheckIsolatedNight(nightKey: string, entries: readonly Pick<UnavailableDate, "date" | "reason">[]): IsolatedNightCheckout {
  const state = readNeighbourhood(nightKey, entries);
  if (!state.nightFree) return "TAKEN";
  return state.previousOccupied && state.nextOccupied ? "OK" : "LOST";
}
