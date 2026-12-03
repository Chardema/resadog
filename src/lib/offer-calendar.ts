/**
 * Calendrier de l'offre semaine (offre 1) : vacances scolaires zone C
 * (académie de Créteil, Bussy-Saint-Georges) et jours fériés de métropole.
 *
 * Fichier versionné : aucun appel réseau pendant le calcul du prix. Mise à jour
 * par PR à partir des mêmes sources. Après `coveredUntil`, aucune date n'est
 * remisée (jamais « hors vacances » par défaut). Un test échoue quand il reste
 * moins de 180 jours de couverture.
 */

export type DateRange = { label: string; start: string; end: string };

export const OFFER_CALENDAR = {
  schoolHolidaysSource:
    "data.education.gouv.fr, jeu fr-en-calendrier-scolaire, location=\"Créteil\" (zone C). Horodatages UTC convertis en dates Europe/Paris ; de start_date incluse à end_date (reprise) exclue ; été : ligne « Élèves ».",
  publicHolidaysSource: "calendrier.api.gouv.fr/jours-feries/metropole",
  consultedOn: "2026-11-30",
  coveredUntil: "2028-07-03",
  // Dates exclues, bornes incluses (dates civiles de Paris).
  schoolHolidays: [
    { label: "Toussaint 2026", start: "2026-10-17", end: "2026-11-01" },
    { label: "Noël 2026", start: "2026-12-19", end: "2027-01-03" },
    { label: "Hiver 2027", start: "2027-02-06", end: "2027-02-21" },
    { label: "Printemps 2027", start: "2027-04-03", end: "2027-04-18" },
    { label: "Ascension 2027", start: "2027-05-07", end: "2027-05-07" },
    { label: "Été 2027", start: "2027-07-03", end: "2027-09-01" },
    { label: "Toussaint 2027", start: "2027-10-23", end: "2027-11-07" },
    { label: "Noël 2027", start: "2027-12-18", end: "2028-01-02" },
    { label: "Hiver 2028", start: "2028-02-12", end: "2028-02-27" },
    { label: "Printemps 2028", start: "2028-04-15", end: "2028-05-01" },
    { label: "Ascension 2028", start: "2028-05-25", end: "2028-05-28" },
    // Été 2028 : à partir du 04/07/2028, fin non publiée (au-delà de la couverture).
  ] satisfies DateRange[],
  // 2026 : à partir du lancement seulement (25/12). Liste complète ensuite.
  publicHolidays: [
    "2026-12-25",
    "2027-01-01", "2027-03-29", "2027-05-01", "2027-05-06", "2027-05-08", "2027-05-17",
    "2027-07-14", "2027-08-15", "2027-11-01", "2027-11-11", "2027-12-25",
    "2028-01-01", "2028-04-17", "2028-05-01", "2028-05-08", "2028-05-25", "2028-06-05",
    "2028-07-14", "2028-08-15", "2028-11-01", "2028-11-11", "2028-12-25",
  ],
} as const;

export type WeekdayOfferExclusion = "WEEKEND" | "OUT_OF_COVERAGE" | "PUBLIC_HOLIDAY" | "SCHOOL_HOLIDAY";

const publicHolidays = new Set<string>(OFFER_CALENDAR.publicHolidays);

/** Jour de la semaine d'une date civile AAAA-MM-JJ (0 = dimanche), sans fuseau. */
export function getDateKeyWeekday(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
}

export function isSchoolHolidayDate(dateKey: string) {
  return OFFER_CALENDAR.schoolHolidays.some((range) => dateKey >= range.start && dateKey <= range.end);
}

export function isPublicHolidayDate(dateKey: string) {
  return publicHolidays.has(dateKey);
}

/**
 * Éligibilité d'une date de début de période à l'offre semaine : lundi à jeudi,
 * hors vacances zone C, hors jour férié, et dans la couverture du calendrier.
 */
export function getWeekdayOfferEligibility(dateKey: string): { eligible: boolean; reason: WeekdayOfferExclusion | null } {
  const weekday = getDateKeyWeekday(dateKey);
  if (weekday === 0 || weekday === 5 || weekday === 6) return { eligible: false, reason: "WEEKEND" };
  if (dateKey > OFFER_CALENDAR.coveredUntil) return { eligible: false, reason: "OUT_OF_COVERAGE" };
  if (isPublicHolidayDate(dateKey)) return { eligible: false, reason: "PUBLIC_HOLIDAY" };
  if (isSchoolHolidayDate(dateKey)) return { eligible: false, reason: "SCHOOL_HOLIDAY" };
  return { eligible: true, reason: null };
}

/** Nombre de jours de couverture restants à une date donnée (Paris). */
export function getOfferCalendarRemainingDays(today: string) {
  const toUtc = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(OFFER_CALENDAR.coveredUntil) - toUtc(today)) / 86_400_000);
}
