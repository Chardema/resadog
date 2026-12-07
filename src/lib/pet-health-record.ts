import { BOOKING_DATE_LOCALES } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Valeurs du carnet de santé (/pets/[id]/health) écrites directement dans la
// langue de la page, puis affichées en data-no-translate : le traducteur du
// DOM les traduirait morceau par morceau (« kg » donnait « kilos » en espagnol).

// Poids avec le séparateur décimal de la langue et une espace insécable avant
// « kg » : « 6,2 kg » (FR, DE, ES), « 6.2 kg » (EN).
export function formatPetWeight(weight: number, locale: Locale) {
  return `${weight.toLocaleString(BOOKING_DATE_LOCALES[locale], { maximumFractionDigits: 2 })} kg`;
}
