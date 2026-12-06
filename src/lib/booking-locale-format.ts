import { dateKeyToLocalDate } from "@/lib/booking-dates";
import type { Locale } from "@/lib/i18n-core";

// Formats d'affichage du tunnel de réservation selon la langue : point
// décimal en anglais (13.80 €, dates en majuscules CSS), virgule en français
// (13,80 €), en espagnol (13,80 €, 1121,50 €) et en allemand (13,80 €,
// 1.121,50 €, « um »).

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
  if (locale === "de" || locale === "es") return formatIntlNumber(value, locale);
  const text = value % 1 === 0 ? value.toFixed(0) : value.toFixed(2);
  return locale === "fr" ? text.replace(".", ",") : text;
}

// Nombre allemand ou espagnol, comme Intl, vrai signe moins (« −13,80 ») :
// « 45 », « 13,80 ». Allemand : point des milliers (« 1.121,50 »). Espagnol
// (es-ES) : aucun séparateur à 4 chiffres (« 1121,50 »), point à partir de 5
// (« 12.345,50 »).
function formatIntlNumber(value: number, locale: "de" | "es") {
  return value
    .toLocaleString(BOOKING_DATE_LOCALES[locale], { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })
    .replace("-", "\u2212");
}

// Montant suivi de « € » après une espace insécable, dans toutes les langues,
// vrai signe moins partout : « 9,99 € » et « −13,50 € » en français,
// « 13,80 € », « 1.121,50 € » et « −13,80 € » en allemand, « 13,80 € »,
// « 1121,50 € » et « −13,50 € » en espagnol (comme formatEuroAmount),
// « 13.80 € » et « −13.50 € » en anglais, comme la barre du total.
export function formatBookingAmount(value: number | undefined | null, locale: Locale) {
  return `${formatBookingPrice(value, locale).replace("-", MINUS_SIGN)}\u00a0€`;
}

// Montant avec séparateur des milliers, espace insécable avant « € » et vrai
// signe moins : « 1 121,50 € » et « 1 105 € » en français, « 1.121,50 € » en
// allemand, « 1,121.50 € » en anglais ; l'espagnol suit es-ES comme
// formatBookingAmount : « 121,50 € », « 1121,50 € » (pas de séparateur à
// 4 chiffres), « 12.345,50 € ».
// Français : espace insécable (U+00A0) entre les milliers ; l'espace fine
// d'Intl (U+202F) ne fait que 2 px dans Geist et ne se voit pas à l'écran.
// Utilisé par tout le tunnel (barre du bas, récapitulatif, total, encart
// Premium, code promo) et l'historique.
export function formatEuroAmount(value: number | undefined | null, locale: Locale) {
  return `${formatEuroPrice(value, locale)}\u00a0€`;
}

// Nombre seul de formatEuroAmount, pour une phrase écrite « … {montant} € … »
// (« Réduction de 3,50 € appliquée ») : « 1 121,50 », « 1,121.50 »,
// « 1.121,50 », « 1121,50 ».
export function formatEuroPrice(value: number | undefined | null, locale: Locale) {
  if (locale === "de" || locale === "es") return formatBookingPrice(value, locale).replace("-", MINUS_SIGN);
  const amount = value === undefined || value === null || isNaN(value) ? 0 : value;
  return amount
    .toLocaleString(BOOKING_DATE_LOCALES[locale], { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })
    .replace("-", MINUS_SIGN)
    .replace(/\u202f/g, "\u00a0");
}

// Nombre de Pattes (points de fidélité), même séparateur des milliers que
// les montants : « 1 121 Pattes » (espace insécable U+00A0, comme
// formatEuroAmount), « 1,121 » en anglais, « 1121 » en espagnol (es-ES : pas
// de séparateur à 4 chiffres, « 12.345 » à partir de 5), « 1.121 » en allemand.
export function formatPawCount(value: number, locale: Locale) {
  return value.toLocaleString(BOOKING_DATE_LOCALES[locale]).replace(/\u202f/g, "\u00a0");
}

// Signe devant une remise : vrai signe moins dans toutes les langues
// (« −13,50 € », « −13.50 € »), jamais le trait d'union.
export const MINUS_SIGN = "\u2212";

// Plage de dates allemande, espaces insécables dans chaque date :
// « 18.–21. Dez. », « 28. Dez. – 2. Jan. » ; avec l'année : « 18.–21. Dez.
// 2026 », « 28. Dez. 2026 – 2. Jan. 2027 ». Une seule date si les deux
// tombent le même jour.
export function formatGermanDateRange(startDate: string | Date, endDate: string | Date, withYear: boolean) {
  const format = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric" });
  const parts = (date: string | Date) => {
    const all = format.formatToParts(new Date(date));
    const part = (type: Intl.DateTimeFormatPartTypes) => all.find((item) => item.type === type)?.value ?? "";
    return { day: part("day"), month: part("month"), year: part("year") };
  };
  const start = parts(startDate);
  const end = parts(endDate);
  const year = (date: typeof start) => (withYear ? `\u00a0${date.year}` : "");
  const full = (date: typeof start) => `${date.day}.\u00a0${date.month}${year(date)}`;
  if (start.year !== end.year) return withYear ? `${full(start)} – ${full(end)}` : `${start.day}.\u00a0${start.month} – ${end.day}.\u00a0${end.month}`;
  if (start.month !== end.month) return `${start.day}.\u00a0${start.month} – ${full(end)}`;
  // Gluon (U+2060) après le tiret : « 23.– » ne reste jamais seul en fin de ligne.
  if (start.day !== end.day) return `${start.day}.–\u2060${full(end)}`;
  return full(end);
}

// Date longue dans la langue affichée : « samedi 12 décembre », « Saturday 12
// December », « sábado, 12 de diciembre », « Samstag, 12. Dezember » (espace
// insécable après « 12. »). Le français garde « 05 » (affichage d'origine).
export function formatLongBookingDate(date: string | Date, locale: Locale) {
  const text = new Date(date).toLocaleDateString(BOOKING_DATE_LOCALES[locale], {
    weekday: "long",
    day: locale === "fr" ? "2-digit" : "numeric",
    month: "long",
  });
  return locale === "de" ? text.replace(/(\d)\. /, "$1. ") : text;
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
  if (locale === "fr") return minutes === 0 && !alwaysMinutes ? `${hours}\u00a0h` : `${hours}\u00a0h\u00a0${mm}`;
  if (locale === "en") {
    const suffix = hours >= 12 ? "pm" : "am";
    const h12 = hours % 12 || 12;
    return minutes === 0 ? `${h12}\u00a0${suffix}` : `${h12}:${mm}\u00a0${suffix}`;
  }
  if (locale === "de") return `${String(hours).padStart(2, "0")}:${mm}\u00a0Uhr`;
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
