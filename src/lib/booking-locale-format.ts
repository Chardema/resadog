import { dateKeyToLocalDate, localDateToDateKey } from "@/lib/booking-dates";
import type { Locale } from "@/lib/i18n-core";

// Formats d'affichage du tunnel de réservation selon la langue : point
// décimal en anglais (13.80 €), virgule en français
// (13,80 €), en espagnol (13,80 €, 1121,50 €) et en allemand (13,80 €,
// 1.121,50 €, « um »).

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

// Signe de multiplication entouré d'espaces insécables, dans toutes les
// langues : « 2 visites × 24 € », « 2 × 1 h ».
export const MULTIPLICATION_SIGN = "\u00a0×\u00a0";

// Date courte d'un seul tenant : « 13 déc. », « 5 déc. », « 1er déc. »,
// « 13 Dec », « 13 dic » (jour sans zéro, espace insécable entre le jour et
// le mois).
export function formatShortBookingDate(dateKey: string, localeCode: (typeof BOOKING_DATE_LOCALES)[Locale]) {
  return formatLetterDate(dateKeyToLocalDate(dateKey), localeCode, { day: "numeric", month: "short" }).replace(/[ \u202f]/g, "\u00a0");
}

// Date courte avec l'année, d'un seul tenant, dans la langue affichée :
// « 3 févr. 2026 », « 1er févr. 2026 », « 3 Feb 2026 », « 3 feb 2026 »,
// « 3. Feb. 2026 ». `date` : AAAA-MM-JJ ou date ISO ; seul le jour écrit
// compte (« 2026-02-03T00:00:00.000Z » reste le 3 février dans tout fuseau).
export function formatShortDateWithYear(date: string, locale: Locale) {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  return formatLetterDate(new Date(year, month - 1, day, 12), BOOKING_DATE_LOCALES[locale], {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).replace(/[  ]/g, " ");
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

// Dates d'une réservation dans la langue affichée, comme le reste du
// récapitulatif : « 12 déc. au 13 déc. », « 12 Dec to 13 Dec », « 12 dic al
// 13 dic » (formatShortBookingDate : jour sans zéro, chaque date d'un seul
// tenant) ; en allemand « 12.–13. Dez. 2026 » (formatGermanDateRange). Une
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
  const short = (date: Date) => formatShortBookingDate(localDateToDateKey(date), BOOKING_DATE_LOCALES[locale]);
  return sorted.length === 1 ? short(first) : `${short(first)} ${DATE_RANGE_WORDS[locale]} ${short(last)}`;
}

// Dates concernées par une ligne du détail du prix, jours consécutifs
// regroupés : « 12 déc. au 13 déc., 20 déc. », « 12 Dec to 13 Dec », « 12 dic
// al 13 dic » ; en allemand « 12.–13. Dez., 20. Dez. » (formatGermanDateRange,
// sans l'année, déjà donnée plus haut dans le récapitulatif).
export function formatBookingDateRanges(dateKeys: string[] | undefined, locale: Locale) {
  const sortedKeys = [...new Set(dateKeys || [])].sort();
  if (sortedKeys.length === 0) return "";
  const short = (dateKey: string) => formatShortBookingDate(dateKey, BOOKING_DATE_LOCALES[locale]);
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

// Nombre de nuits d'un hébergement et dates d'arrivée et de départ :
// « 2 nuits, du 19 déc. au 21 déc. », « 1 nuit, du 19 déc. au 20 déc. »,
// « 2 nights, 19 Dec to 21 Dec », « 2 noches, del 19 dic al 21 dic »,
// « 2 Nächte, 19.–21. Dez. » (formatGermanDateRange). Espace insécable entre
// le nombre et le mot, et dans chaque date : la coupure tombe sur « au / to / al ».
// `nightKeys` (AAAA-MM-JJ) : les nuits d'une ligne du détail du prix ; le
// départ est le lendemain de la dernière nuit. `departureKey` : date de départ
// du séjour, qui plafonne le départ (une ligne facturée en périodes de 24 h
// peut compter plus de jours que le séjour). Le nombre de nuits vient des
// dates (départ moins arrivée), jamais d'une quantité facturée. "" si les nuits
// ne se suivent pas ou s'il n'y en a aucune : l'appelant garde alors son affichage.
const NIGHT_WORDS = {
  fr: { one: "nuit", many: "nuits", from: "du", to: "au" },
  en: { one: "night", many: "nights", from: "", to: "to" },
  es: { one: "noche", many: "noches", from: "del", to: "al" },
  de: { one: "Nacht", many: "Nächte", from: "", to: "" },
} as const satisfies Record<Locale, { one: string; many: string; from: string; to: string }>;

export function formatBookingNightsSpan(nightKeys: string[] | undefined, locale: Locale, departureKey?: string) {
  const sorted = [...new Set((nightKeys || []).filter(Boolean))].sort();
  if (sorted.length === 0) return "";
  const nextDay = (dateKey: string) => {
    const next = dateKeyToLocalDate(dateKey);
    next.setDate(next.getDate() + 1);
    return localDateToDateKey(next);
  };
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index] !== nextDay(sorted[index - 1])) return "";
  }
  const arrival = sorted[0];
  let departure = nextDay(sorted[sorted.length - 1]);
  const stayDeparture = departureKey?.slice(0, 10);
  if (stayDeparture && stayDeparture < departure) departure = stayDeparture;
  const nights = Math.round((dateKeyToLocalDate(departure).getTime() - dateKeyToLocalDate(arrival).getTime()) / 86400000);
  if (nights < 1) return "";
  const words = NIGHT_WORDS[locale];
  const count = `${nights}\u00a0${nights > 1 ? words.many : words.one}`;
  if (locale === "de") return `${count}, ${formatGermanDateRange(dateKeyToLocalDate(arrival), dateKeyToLocalDate(departure), false)}`;
  const short = (dateKey: string) => formatShortBookingDate(dateKey, BOOKING_DATE_LOCALES[locale]);
  return `${count}, ${words.from ? `${words.from} ` : ""}${short(arrival)} ${words.to} ${short(departure)}`;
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

// Deux-points après un libellé traduit : espace insécable avant en français
// (« Fermeture du parc le lundi 7 décembre : 22 h 00 »), aucune espace en
// anglais, en espagnol et en allemand (« Park closing on Monday 7 December: 10 pm »).
export function labelColon(locale: Locale) {
  return locale === "fr" ? "\u00a0:" : ":";
}

// Date de l'étape 2 du tunnel, écrite telle quelle (aucune majuscule
// ajoutée par le CSS) : « jeudi 1er avril », « Thursday 1 April », « jueves
// 1 de abril » (sans la virgule d'es-ES après le jour de la semaine),
// « Donnerstag, 1. April » (majuscules de l'allemand, espace insécable après
// « 1. »). Jour sans zéro et « 1er » en français : formatLongBookingDate.
export function formatTunnelDate(dateKey: string, locale: Locale) {
  const text = formatLongBookingDate(dateKeyToLocalDate(dateKey), locale);
  return locale === "es" ? text.replace(/^(\p{L}+), /u, "$1 ") : text;
}

// Mot de liaison collé à l'heure par des espaces insécables : à 320 px la
// coupure tombe avant (« jeudi 1er avril / à 18 h → »), jamais « à / 18 h ».
// L'allemand n'a pas de mot de liaison, seulement la virgule.
const STAY_MOMENT_JOINS = { fr: " à\u00a0", en: " at\u00a0", es: " a\u00a0las\u00a0", de: ", " } as const satisfies Record<Locale, string>;

// Arrivée ou départ d'un séjour (étape 2), heure écrite par formatClockTime :
// « samedi 6 mars à 18 h », « Saturday 6 March at 6 pm », « sábado 6 de marzo
// a las 18:00 », « Samstag, 6. März, 18:00 Uhr ».
export function formatStayMoment(dateKey: string, time: string, locale: Locale) {
  return `${formatTunnelDate(dateKey, locale)}${STAY_MOMENT_JOINS[locale]}${formatClockTime(time, locale)}`;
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

// Durée d'une journée de garderie ou d'un séjour : « 14 h » ou « 14 h 30 »,
// « 14 Std. » ou « 14 Std. 30 Min. » en allemand (comme « 10 Std. » dans les
// textes relus, espace insécable entre le nombre et l'unité).
export function formatDailyDuration(durationMinutes: number, locale: Locale) {
  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;
  if (locale === "de") {
    if (hours === 0) return `${minutes}\u00a0Min.`;
    return minutes === 0 ? `${hours}\u00a0Std.` : `${hours}\u00a0Std. ${minutes}\u00a0Min.`;
  }
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${String(minutes).padStart(2, "0")}`;
}
