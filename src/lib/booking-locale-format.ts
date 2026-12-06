import { dateKeyToLocalDate } from "@/lib/booking-dates";
import type { Locale } from "@/lib/i18n-core";

// Formats d'affichage du tunnel de réservation selon la langue : point
// décimal en anglais et en espagnol (13.80 €, dates en majuscules CSS),
// virgule en français (13,80 €) et en allemand (13,80 €, « um »).

export const BOOKING_DATE_LOCALES = { fr: "fr-FR", en: "en-GB", es: "es-ES", de: "de-DE" } as const satisfies Record<Locale, string>;

// Signe de multiplication entouré d'espaces insécables, dans toutes les
// langues : « 2 visites × 24 € », « 2 × 1 h ».
export const MULTIPLICATION_SIGN = "\u00a0×\u00a0";

// Date courte d'un seul tenant : « 13 déc. », « 13 Dec », « 13 dic »
// (espace insécable entre le jour et le mois).
export function formatShortBookingDate(dateKey: string, localeCode: (typeof BOOKING_DATE_LOCALES)[Locale]) {
  return dateKeyToLocalDate(dateKey)
    .toLocaleDateString(localeCode, { day: "2-digit", month: "short" })
    .replace(/[ \u202f]/g, "\u00a0");
}

export function formatBookingPrice(value: number | undefined | null, locale: Locale) {
  if (value === undefined || value === null || isNaN(value)) return "0";
  const text = value % 1 === 0 ? value.toFixed(0) : value.toFixed(2);
  return locale === "fr" || locale === "de" ? text.replace(".", ",") : text;
}

// Montant suivi de « € » après une espace insécable, dans toutes les langues :
// « 9,99 € » et « −13,50 € » (vrai signe moins) en français, « 13,80 € » en
// allemand, « 13.80 € » en anglais et en espagnol, comme la barre du total.
export function formatBookingAmount(value: number | undefined | null, locale: Locale) {
  const price = formatBookingPrice(value, locale);
  return `${locale === "fr" ? price.replace("-", "\u2212") : price}\u00a0€`;
}

// Deux-points après un libellé traduit : espace insécable avant en français
// (« Fermeture du parc le lundi 7 décembre : 22 h 00 »), aucune espace en
// anglais, en espagnol et en allemand (« Park closing on Monday 7 December: 10 pm »).
export function labelColon(locale: Locale) {
  return locale === "fr" ? "\u00a0:" : ":";
}

// Intl écrit déjà jours et mois allemands avec la majuscule voulue : la
// classe CSS mettrait aussi une majuscule à « um ».
export function bookingDateCaseClass(locale: Locale) {
  return locale === "de" ? "" : "capitalize";
}

// « Freitag, 15. Januar um 18:00 » ; `at` est le mot « à » traduit.
export function formatStayMoment(dateKey: string, time: string, locale: Locale, at: string) {
  const date = dateKeyToLocalDate(dateKey).toLocaleDateString(BOOKING_DATE_LOCALES[locale], { weekday: "long", day: "numeric", month: "long" });
  return `${date} ${at} ${time}`;
}

// Heure lisible, sans coupure de ligne : « 19 h 30 » (espaces insécables) en
// français, « 7:30 pm » en anglais, « 19:30 » en espagnol, « 19:30 Uhr » en
// allemand. `time` est au format HH:mm. `alwaysMinutes` : « 22 h 00 » plutôt
// que « 22 h » en français, pour les heures de fermeture listées près de « 22 h 30 ».
export function formatClockTime(time: string, locale: Locale, alwaysMinutes = false) {
  const [hours, minutes] = time.split(":").map(Number);
  const mm = String(minutes).padStart(2, "0");
  if (locale === "fr") return minutes === 0 && !alwaysMinutes ? `${hours} h` : `${hours} h ${mm}`;
  if (locale === "en") {
    const suffix = hours >= 12 ? "pm" : "am";
    const h12 = hours % 12 || 12;
    return minutes === 0 ? `${h12} ${suffix}` : `${h12}:${mm} ${suffix}`;
  }
  if (locale === "de") return `${String(hours).padStart(2, "0")}:${mm} Uhr`;
  return `${hours}:${mm}`;
}

// Durée d'une journée de garderie : « 14 h » ou « 14 h 30 », « 14 Std. » ou
// « 14 Std. 30 Min. » en allemand (comme « 10 Std. » dans les textes relus).
export function formatDailyDuration(durationMinutes: number, locale: Locale) {
  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;
  if (locale === "de") {
    if (hours === 0) return `${minutes} Min.`;
    return minutes === 0 ? `${hours} Std.` : `${hours} Std. ${minutes} Min.`;
  }
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${String(minutes).padStart(2, "0")}`;
}
