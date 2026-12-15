import type { Locale } from "@/lib/i18n-core";
import { BOOKING_DATE_LOCALES } from "@/lib/booking-locale-format";

// Note sur 5, une seule écriture sur le site : « 5,0 / 5 » (« 5.0 / 5 » en
// anglais, comme les autres décimales anglaises du site), espaces insécables
// autour de « / » pour que la note ne se coupe jamais.
export const RATING_SCALE_SUFFIX = "\u00a0/\u00a05";

/** Note à une décimale : « 5,0 », « 4,8 » ; « 5.0 » en anglais. */
export function formatRating(value: number, locale: Locale) {
  return value.toLocaleString(BOOKING_DATE_LOCALES[locale], { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** « 5,0 / 5 » (« 5.0 / 5 » en anglais), espaces insécables. */
export function formatRatingOutOfFive(value: number, locale: Locale) {
  return `${formatRating(value, locale)}${RATING_SCALE_SUFFIX}`;
}

// Nombre d'avis affiché sur l'accueil. Origine : fiche Google Business, relevé du
// 14 et du 15/12/2026, 5,0 / 5 et 30 avis. Constante unique, à mettre à jour à la
// main tant que la lecture automatique de Google n'alimente pas ce texte.
export const GOOGLE_REVIEW_COUNT = 30;

/** Ligne sous la note des avis : « sur Google · 30 avis » (quatre langues). */
export function formatGoogleReviewsLine(locale: Locale) {
  switch (locale) {
    case "en":
      return `on Google · ${GOOGLE_REVIEW_COUNT} reviews`;
    case "es":
      return `en Google · ${GOOGLE_REVIEW_COUNT} opiniones`;
    case "de":
      return `auf Google · ${GOOGLE_REVIEW_COUNT} Bewertungen`;
    default:
      return `sur Google · ${GOOGLE_REVIEW_COUNT} avis`;
  }
}

/** Étiquette pour lecteur d'écran : « 5,0 sur 5 sur Google, 30 avis » (quatre langues). */
export function formatGoogleRatingLabel(value: number, locale: Locale) {
  const rating = formatRating(value, locale);
  switch (locale) {
    case "en":
      return `${rating} out of 5 on Google, ${GOOGLE_REVIEW_COUNT} reviews`;
    case "es":
      return `${rating} sobre 5 en Google, ${GOOGLE_REVIEW_COUNT} opiniones`;
    case "de":
      return `${rating} von 5 auf Google, ${GOOGLE_REVIEW_COUNT} Bewertungen`;
    default:
      return `${rating} sur 5 sur Google, ${GOOGLE_REVIEW_COUNT} avis`;
  }
}
