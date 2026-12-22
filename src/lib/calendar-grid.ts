import { addCalendarDays, dateKeyToLocalDate, getCalendarDayDifference } from "@/lib/booking-dates";

/** Hébergement : on choisit des nuits, le jour du départ n'en consomme pas. */
export type CalendarSelectionMode = "nights" | "days";

export type CalendarSelection = {
  start: string;
  end: string;
  /** Vrai entre le choix de l'arrivée et celui du départ. */
  awaitingEnd: boolean;
};

export type CalendarRules = {
  mode: CalendarSelectionMode;
  /** Première date choisissable (aujourd'hui, ou la borne du calendrier si elle est plus tard). */
  min: string;
  /** Dernière date du calendrier. */
  max: string;
  unavailable: ReadonlySet<string>;
  /** Dates où l'on ne peut pas non plus repartir (jour bloqué). Hébergement seulement. */
  noDeparture?: ReadonlySet<string>;
};

export const monthKeyOf = (dateKey: string) => dateKey.slice(0, 7);

export const addMonths = (monthKey: string, count: number) => {
  const [year, month] = monthKey.split("-").map(Number);
  const index = year * 12 + (month - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
};

export const firstDayOfMonth = (monthKey: string) => `${monthKey}-01`;

/** Semaines du mois, lundi en premier ; `null` pour les cases hors du mois. */
export function buildMonthWeeks(monthKey: string): (string | null)[][] {
  const first = dateKeyToLocalDate(firstDayOfMonth(monthKey));
  const dayCount = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const cells: (string | null)[] = [
    ...Array<null>(offset).fill(null),
    ...Array.from({ length: dayCount }, (_, index) => `${monthKey}-${String(index + 1).padStart(2, "0")}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

export const isInWindow = (date: string, rules: CalendarRules) => date >= rules.min && date <= rules.max;

export const isFreeDate = (date: string, rules: CalendarRules) =>
  isInWindow(date, rules) && !rules.unavailable.has(date);

/** Dates qui doivent être libres pour que [start, end] soit valable. */
function requiredFreeDates(mode: CalendarSelectionMode, start: string, end: string) {
  const days = getCalendarDayDifference(start, end);
  // Hébergement : nuits en [arrivée, départ). Le départ peut tomber un jour pris.
  const count = mode === "nights" ? days : days + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, index) => addCalendarDays(start, index));
}

export function isValidEnd(rules: CalendarRules, start: string, end: string) {
  if (!isInWindow(end, rules)) return false;
  // Un jour bloqué est refusé par le serveur même comme jour de départ.
  if (rules.mode === "nights" && rules.noDeparture?.has(end)) return false;
  if (rules.mode === "nights" ? end <= start : end < start) return false;
  return requiredFreeDates(rules.mode, start, end).every((date) => isFreeDate(date, rules));
}

/**
 * Une date peut-elle être une arrivée ? Hébergement : le départ pré-rempli est le
 * lendemain, qui ne peut pas être un jour bloqué (refusé par le serveur). La veille
 * d'un jour bloqué reste choisissable comme départ, pas comme arrivée.
 */
export function isValidStart(rules: CalendarRules, date: string) {
  if (!isFreeDate(date, rules)) return false;
  return !(rules.mode === "nights" && rules.noDeparture?.has(addCalendarDays(date, 1)));
}

/** Séjour complet valable : arrivée et départ, comme deux clics dans le calendrier. */
export const isValidStay = (rules: CalendarRules, start: string, end: string) =>
  isValidStart(rules, start) && isValidEnd(rules, start, end);

/**
 * Départ à poser pour une arrivée choisie hors calendrier (raccourcis) : le départ
 * déjà choisi s'il reste valable, sinon le lendemain, sinon `null` (arrivée refusée).
 */
export function resolveStayEnd(rules: CalendarRules, start: string, currentEnd: string) {
  if (!isValidStart(rules, start)) return null;
  if (currentEnd && isValidEnd(rules, start, currentEnd)) return currentEnd;
  const next = addCalendarDays(start, 1);
  return isValidEnd(rules, start, next) ? next : null;
}

/** Une date peut-elle être cliquée dans l'état courant ? */
export function isSelectable(rules: CalendarRules, selection: CalendarSelection, date: string) {
  if (selection.awaitingEnd && isValidEnd(rules, selection.start, date)) return true;
  return isValidStart(rules, date);
}

/**
 * Clic sur une date : arrivée, puis départ. Un clic qui ne peut pas être un
 * départ valable recommence une sélection. `null` si la date n'est pas choisissable.
 */
export function selectDate(rules: CalendarRules, selection: CalendarSelection, date: string): CalendarSelection | null {
  if (!isSelectable(rules, selection, date)) return null;
  if (selection.awaitingEnd && isValidEnd(rules, selection.start, date)) {
    return { start: selection.start, end: date, awaitingEnd: false };
  }
  return {
    start: date,
    end: rules.mode === "nights" ? addCalendarDays(date, 1) : date,
    awaitingEnd: true,
  };
}

/**
 * Clic refusé sur une période dont au moins une date est prise : la période
 * demandée (arrivée et départ, ou le seul jour), pour proposer une alerte de
 * disponibilité. `null` hors du calendrier ou si rien n'est pris.
 */
export function refusedRange(rules: CalendarRules, selection: CalendarSelection, date: string) {
  if (!isInWindow(date, rules)) return null;
  const candidate = selection.awaitingEnd && date > selection.start
    ? { start: selection.start, end: date }
    : { start: date, end: rules.mode === "nights" ? addCalendarDays(date, 1) : date };
  if (candidate.end > rules.max) return null;
  const taken = requiredFreeDates(rules.mode, candidate.start, candidate.end).some((day) => rules.unavailable.has(day));
  return taken ? candidate : null;
}

/** Départ d'une sélection de `duration` nuits (hébergement) ou jours (garderie, garde à domicile). */
export function endForDuration(mode: CalendarSelectionMode, start: string, duration: number) {
  return addCalendarDays(start, mode === "nights" ? duration : duration - 1);
}

/**
 * Reprise d'une garde, 1er toucher (C16) : le départ suit avec la durée
 * reprise. Si elle traverse un jour indisponible, rien n'est rempli d'office :
 * deux touchers, comme d'habitude.
 */
export function selectDateKeepingDuration(rules: CalendarRules, date: string, duration: number): CalendarSelection | null {
  const empty = { start: "", end: "", awaitingEnd: false };
  if (!isFreeDate(date, rules)) return null;
  if (Number.isInteger(duration) && duration >= 1) {
    const end = endForDuration(rules.mode, date, duration);
    if (isValidEnd(rules, date, end)) return { start: date, end, awaitingEnd: false };
  }
  return selectDate(rules, empty, date);
}

/**
 * Reprise, toucher suivant la sélection remplie d'office : un jour après
 * l'arrivée remplace le départ, un jour avant déplace l'arrivée avec la même
 * durée. Sinon, comportement habituel.
 */
export function adjustKeptSelection(rules: CalendarRules, selection: CalendarSelection, date: string): CalendarSelection | null {
  if (date < selection.start) {
    const end = addCalendarDays(date, getCalendarDayDifference(selection.start, selection.end));
    if (isValidEnd(rules, date, end)) return { start: date, end, awaitingEnd: false };
  } else if (isValidEnd(rules, selection.start, date)) {
    return { start: selection.start, end: date, awaitingEnd: false };
  }
  return selectDate(rules, { ...selection, awaitingEnd: false }, date);
}

/** Dates de la grille, dans l'ordre, pour déplacer le focus au clavier. */
export function moveFocusDate(date: string, key: string): string | null {
  switch (key) {
    case "ArrowLeft": return addCalendarDays(date, -1);
    case "ArrowRight": return addCalendarDays(date, 1);
    case "ArrowUp": return addCalendarDays(date, -7);
    case "ArrowDown": return addCalendarDays(date, 7);
    case "Home": return addCalendarDays(date, -(((dateKeyToLocalDate(date).getDay() + 6) % 7)));
    case "End": return addCalendarDays(date, 6 - ((dateKeyToLocalDate(date).getDay() + 6) % 7));
    case "PageUp": return shiftMonth(date, -1);
    case "PageDown": return shiftMonth(date, 1);
    default: return null;
  }
}

function shiftMonth(date: string, count: number) {
  const month = addMonths(monthKeyOf(date), count);
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(Math.min(Number(date.slice(8)), lastDay)).padStart(2, "0")}`;
}
