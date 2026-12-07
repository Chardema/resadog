import { BOOKING_DATE_LOCALES, formatShortDateWithYear } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";
import { formatPetAge } from "@/lib/pets";

// Valeurs du carnet de santé (/pets/[id]/health) écrites directement dans la
// langue de la page, puis affichées en data-no-translate : le traducteur du
// DOM les traduirait morceau par morceau (« kg » donnait « kilos » en espagnol).

// Poids avec le séparateur décimal de la langue et une espace insécable avant
// « kg » : « 6,2 kg » (FR, DE, ES), « 6.2 kg » (EN).
export function formatPetWeight(weight: number, locale: Locale) {
  return `${weight.toLocaleString(BOOKING_DATE_LOCALES[locale], { maximumFractionDigits: 2 })} kg`;
}

// Âge de la tuile : espace insécable entre chaque nombre et son unité
// (« 4 Jahre », « 3 months », « 3 meses ») ; avec text-wrap: balance dans la
// page, aucun chiffre ne reste seul sur sa ligne.
export function formatHealthRecordAge(age: number, locale: Locale) {
  return formatPetAge(age, locale).replace(/(\d) /g, "$1\u00a0");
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

// Vaccins courants proposés dans le formulaire. Le nom enregistré en base
// reste le nom français ; seul l'affichage est traduit.
export const COMMON_VACCINES_DOG = ["Rage", "CHPPIL (Maladie de Carré)", "Leptospirose", "Piroplasmose", "Toux du chenil"];
export const COMMON_VACCINES_CAT = ["Rage", "Typhus (Panleucopénie)", "Coryza", "Leucose féline (FeLV)", "Chlamydiose"];

// DE : relecteur. EN et ES : termes vétérinaires usuels, à relire par Design.
const VACCINE_NAMES: Record<string, Record<Exclude<Locale, "fr">, string>> = {
  "Rage": { en: "Rabies", es: "Rabia", de: "Tollwut" },
  "Typhus (Panleucopénie)": { en: "Feline panleukopenia", es: "Panleucopenia felina", de: "Katzenseuche (Panleukopenie)" },
  "Coryza": { en: "Cat flu", es: "Coriza felina", de: "Katzenschnupfen" },
  "Leucose féline (FeLV)": { en: "Feline leukaemia (FeLV)", es: "Leucemia felina (FeLV)", de: "Feline Leukose (FeLV)" },
  "Chlamydiose": { en: "Chlamydiosis", es: "Clamidiosis", de: "Chlamydiose" },
  "CHPPIL (Maladie de Carré)": { en: "DHPPiL (distemper)", es: "DHPPiL (moquillo)", de: "SHPPiL (Staupe)" },
  "Leptospirose": { en: "Leptospirosis", es: "Leptospirosis", de: "Leptospirose" },
  "Piroplasmose": { en: "Babesiosis (piroplasmosis)", es: "Babesiosis (piroplasmosis)", de: "Babesiose (Piroplasmose)" },
  "Toux du chenil": { en: "Kennel cough", es: "Tos de las perreras", de: "Zwingerhusten" },
};

// Nom d'un vaccin dans la langue de la page, à afficher en data-no-translate.
// Un nom saisi librement (absent de la liste) s'affiche tel quel.
export function translateVaccineName(name: string, locale: Locale) {
  if (locale === "fr") return name;
  return VACCINE_NAMES[name.trim()]?.[locale] ?? name;
}
