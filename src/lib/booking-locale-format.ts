import { dateKeyToLocalDate, localDateToDateKey } from "@/lib/booking-dates";
import type { Locale } from "@/lib/i18n-core";

// Formats d'affichage du tunnel de réservation selon la langue. Le français,
// l'anglais et l'espagnol gardent l'affichage d'origine (13.80€, dates en
// majuscules CSS) ; l'allemand suit sa typographie (13,80 €, « um »).

export const BOOKING_DATE_LOCALES = { fr: "fr-FR", en: "en-GB", es: "es-ES", de: "de-DE" } as const satisfies Record<Locale, string>;

// Date écrite comme toLocaleDateString, avec « 1er » pour le premier du mois
// en français quand le mois est en lettres : « 1er janv. », « samedi 1er
// février ». Seule la partie « jour » est remplacée (jamais le « 1 » de « 10 »
// ou d'une année). Dates en chiffres (« 01/03 ») et autres langues inchangées.
export function formatLetterDate(date: Date, localeTag: string, options: Intl.DateTimeFormatOptions) {
  const ordinal = localeTag.startsWith("fr") && (options.month === "long" || options.month === "short");
  return new Intl.DateTimeFormat(localeTag, options)
    .formatToParts(date)
    .map((part) => (ordinal && part.type === "day" && part.value === "1" ? "1er" : part.value))
    .join("");
}

export function formatBookingPrice(value: number | undefined | null, locale: Locale) {
  if (value === undefined || value === null || isNaN(value)) return "0";
  const text = value % 1 === 0 ? value.toFixed(0) : value.toFixed(2);
  return locale === "de" ? text.replace(".", ",") : text;
}

// Montant suivi de « € » : collé (ou séparé par une espace si `spaced`) hors
// allemand, toujours après une espace insécable en allemand.
export function formatBookingAmount(value: number | undefined | null, locale: Locale, spaced = false) {
  const price = formatBookingPrice(value, locale);
  if (locale === "de") return `${price}\u00a0€`;
  return `${price}${spaced ? " " : ""}€`;
}

// Montant typographié en français et en allemand : « 121,50 € », « 135 € »
// (virgule, espace insécable). L'anglais et l'espagnol gardent
// formatBookingAmount. Utilisé par l'encart Premium du tunnel et l'historique.
export function formatEuroAmount(value: number | undefined | null, locale: Locale) {
  if (locale !== "fr" && locale !== "de") return formatBookingAmount(value, locale);
  const amount = value === undefined || value === null || isNaN(value) ? 0 : value;
  const text = amount.toLocaleString(BOOKING_DATE_LOCALES[locale], {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${text}\u00a0€`;
}

// Signe devant une remise : vrai signe moins (« −13,50 € ») en français et en
// allemand, trait d'union ailleurs.
export function minusSign(locale: Locale) {
  return locale === "fr" || locale === "de" ? "\u2212" : "-";
}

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

// Dates d'une réservation dans la langue affichée, comme le reste du
// récapitulatif : « 12 déc. au 13 déc. », « 12 Dec to 13 Dec », « 12 dic al
// 13 dic » ; en allemand « 12.–13. Dez. 2026 » (formatGermanDateRange). Une
// seule date si tout tombe le même jour. `dateKeys` (AAAA-MM-JJ) : début et
// fin d'un séjour, ou les dates des visites ; seules la première et la
// dernière comptent. "" si aucune date.
const DATE_RANGE_WORDS = { fr: "au", en: "to", es: "al", de: "bis" } as const satisfies Record<Locale, string>;

export function formatBookingDateSpan(dateKeys: string[], locale: Locale) {
  const sorted = [...new Set(dateKeys.filter(Boolean))].sort();
  if (sorted.length === 0) return "";
  const first = dateKeyToLocalDate(sorted[0]);
  const last = dateKeyToLocalDate(sorted[sorted.length - 1]);
  if (locale === "de") return formatGermanDateRange(first, last, true);
  const short = (date: Date) => formatLetterDate(date, BOOKING_DATE_LOCALES[locale], { day: "numeric", month: "short" });
  return sorted.length === 1 ? short(first) : `${short(first)} ${DATE_RANGE_WORDS[locale]} ${short(last)}`;
}

// Dates concernées par une ligne du détail du prix, jours consécutifs
// regroupés : « 12 déc. au 13 déc., 20 déc. », « 12 Dec to 13 Dec », « 12 dic
// al 13 dic » ; en allemand « 12.–13. Dez., 20. Dez. » (formatGermanDateRange,
// sans l'année, déjà donnée plus haut dans le récapitulatif).
export function formatBookingDateRanges(dateKeys: string[] | undefined, locale: Locale) {
  const sortedKeys = [...new Set(dateKeys || [])].sort();
  if (sortedKeys.length === 0) return "";
  const short = (dateKey: string) => formatLetterDate(dateKeyToLocalDate(dateKey), BOOKING_DATE_LOCALES[locale], { day: "numeric", month: "short" });
  const formatRange = (first: string, last: string) => {
    if (locale === "de") return formatGermanDateRange(dateKeyToLocalDate(first), dateKeyToLocalDate(last), false);
    return first === last ? short(first) : `${short(first)} ${DATE_RANGE_WORDS[locale]} ${short(last)}`;
  };

  const ranges: string[] = [];
  let start = sortedKeys[0];
  let previous = sortedKeys[0];
  for (const key of sortedKeys.slice(1)) {
    const expectedNext = dateKeyToLocalDate(previous);
    expectedNext.setDate(expectedNext.getDate() + 1);
    if (key !== localDateToDateKey(expectedNext)) {
      ranges.push(formatRange(start, previous));
      start = key;
    }
    previous = key;
  }
  ranges.push(formatRange(start, previous));
  return ranges.join(", ");
}

// Horaires d'une journée : « 08:00–13:00 », « 08:00–13:00 Uhr » en allemand
// (espace insécable comme formatClockTime, gluon U+2060 après le tiret : la
// plage ne se coupe pas en « 08:00– / 13:00 Uhr »). `startTime`, `endTime` : HH:mm.
export function formatTimeRange(startTime: string, endTime: string, locale: Locale) {
  return locale === "de" ? `${startTime}–\u2060${endTime}\u00a0Uhr` : `${startTime}–${endTime}`;
}

// Libellé français affiché après un nombre de Pattes de fidélité (« Pattes »,
// « Pattes avant », « Pattes sur cette réservation »), que le traducteur du
// DOM passe ensuite dans la langue du visiteur. L'allemand accorde au
// singulier pour 1 : clés « Patte… » de i18n.de.ts (« 1 Treuepunkt », « 0 /
// 2 Treuepunkte »). Le français, l'anglais et l'espagnol gardent « Pattes ».
// Le nombre lui-même est affiché à part (séparateur de milliers : PR #52).
export function pawsLabel(count: number, locale: Locale, label = "Pattes") {
  return locale === "de" && count === 1 ? label.replace(/^Pattes\b/, "Patte") : label;
}

// Date longue dans la langue affichée : « samedi 12 décembre », « Saturday 12
// December », « sábado, 12 de diciembre », « Samstag, 12. Dezember » (espace
// insécable après « 12. »). Jour sans zéro : « samedi 5 décembre », « samedi
// 1er février ».
export function formatLongBookingDate(date: string | Date, locale: Locale) {
  const text = formatLetterDate(new Date(date), BOOKING_DATE_LOCALES[locale], {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return locale === "de" ? text.replace(/(\d)\. /, "$1. ") : text;
}

// Deux-points après un libellé traduit : « Ihre Auswahl: » en allemand, sans
// espace avant comme en français.
export function labelColon(locale: Locale) {
  return locale === "de" ? ":" : " :";
}

// Intl écrit déjà jours et mois allemands avec la majuscule voulue : la
// classe CSS mettrait aussi une majuscule à « um ».
export function bookingDateCaseClass(locale: Locale) {
  return locale === "de" ? "" : "capitalize";
}

// « Freitag, 15. Januar um 18:00 » ; `at` est le mot « à » traduit.
export function formatStayMoment(dateKey: string, time: string, locale: Locale, at: string) {
  const date = formatLetterDate(dateKeyToLocalDate(dateKey), BOOKING_DATE_LOCALES[locale], { weekday: "long", day: "numeric", month: "long" });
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
