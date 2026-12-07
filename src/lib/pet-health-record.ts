import { BOOKING_DATE_LOCALES, formatShortDateWithYear } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Valeurs du carnet de santé (/pets/[id]/health) écrites directement dans la
// langue de la page, puis affichées en data-no-translate : le traducteur du
// DOM les traduirait morceau par morceau (« kg » donnait « kilos » en espagnol).

// Poids avec le séparateur décimal de la langue et une espace insécable avant
// « kg » : « 6,2 kg » (FR, DE, ES), « 6.2 kg » (EN).
export function formatPetWeight(weight: number, locale: Locale) {
  return `${weight.toLocaleString(BOOKING_DATE_LOCALES[locale], { maximumFractionDigits: 2 })} kg`;
}

const VACCINE_DATES: Record<Locale, { given: string; booster: string }> = {
  fr: { given: "Fait le {given}", booster: "Fait le {given}, rappel le {booster}" },
  en: { given: "Given on {given}", booster: "Given on {given}, booster due {booster}" },
  es: { given: "Administrada el {given}", booster: "Administrada el {given}, refuerzo el {booster}" },
  de: { given: "Verabreicht am {given}", booster: "Verabreicht am {given}, Auffrischung am {booster}" },
};

// Ligne de date d'un vaccin : une phrase par langue (et non « Fait le »
// traduit seul, qui donnait « Do it »), dates au format de la page.
export function formatVaccineDates(dateGiven: string, expiryDate: string | null | undefined, locale: Locale) {
  const template = VACCINE_DATES[locale];
  const given = formatShortDateWithYear(dateGiven, locale);
  if (!expiryDate) return template.given.replace("{given}", given);
  return template.booster.replace("{given}", given).replace("{booster}", formatShortDateWithYear(expiryDate, locale));
}
