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

// Paire affichée quand Google ne répond pas. Origine : fiche Google Business,
// relevé du 14 et du 15/12/2026, 5,0 / 5 et 30 avis. À mettre à jour à la main,
// la note et le nombre ensemble, jamais l'un sans l'autre.
export const GOOGLE_RATING_FALLBACK = 5.0;
export const GOOGLE_REVIEW_COUNT = 30;

export type GoogleRatingPair = { rating: number; reviewCount: number; live: boolean };

/**
 * Note et nombre d'avis affichés à côté de « sur Google », toujours ensemble :
 * la paire de Google quand il répond, sinon la paire fixe du relevé du 15/12.
 * La moyenne des avis Rover ou AlloVoisins n'est jamais utilisée ici.
 */
export function resolveGoogleRatingPair(
  place: { rating: number; reviewCount: number } | null | undefined,
): GoogleRatingPair {
  if (place && place.rating > 0 && place.reviewCount > 0) {
    return { rating: place.rating, reviewCount: place.reviewCount, live: true };
  }
  return { rating: GOOGLE_RATING_FALLBACK, reviewCount: GOOGLE_REVIEW_COUNT, live: false };
}

/** Ligne sous la note des avis : « sur Google · 30 avis » (quatre langues). */
export function formatGoogleReviewsLine(locale: Locale, reviewCount: number = GOOGLE_REVIEW_COUNT) {
  const count = reviewCount.toLocaleString(BOOKING_DATE_LOCALES[locale]);
  switch (locale) {
    case "en":
      return `on Google · ${count} reviews`;
    case "es":
      return `en Google · ${count} opiniones`;
    case "de":
      return `auf Google · ${count} Bewertungen`;
    default:
      return `sur Google · ${count} avis`;
  }
}

/** Étiquette pour lecteur d'écran : « 5,0 sur 5 sur Google, 30 avis » (quatre langues). */
export function formatGoogleRatingLabel(value: number, locale: Locale, reviewCount: number = GOOGLE_REVIEW_COUNT) {
  const rating = formatRating(value, locale);
  const count = reviewCount.toLocaleString(BOOKING_DATE_LOCALES[locale]);
  switch (locale) {
    case "en":
      return `${rating} out of 5 on Google, ${count} reviews`;
    case "es":
      return `${rating} sobre 5 en Google, ${count} opiniones`;
    case "de":
      return `${rating} von 5 auf Google, ${count} Bewertungen`;
    default:
      return `${rating} sur 5 sur Google, ${count} avis`;
  }
}
