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
