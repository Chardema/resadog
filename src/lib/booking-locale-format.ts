import { dateKeyToLocalDate } from "@/lib/booking-dates";
import type { Locale } from "@/lib/i18n-core";

// Formats d'affichage du tunnel de réservation selon la langue. Le français,
// l'anglais et l'espagnol gardent l'affichage d'origine (13.80€, dates en
// majuscules CSS) ; l'allemand suit sa typographie (13,80 €, « um »).

export const BOOKING_DATE_LOCALES = { fr: "fr-FR", en: "en-GB", es: "es-ES", de: "de-DE" } as const satisfies Record<Locale, string>;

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
  const date = dateKeyToLocalDate(dateKey).toLocaleDateString(BOOKING_DATE_LOCALES[locale], { weekday: "long", day: "numeric", month: "long" });
  return `${date} ${at} ${time}`;
}
