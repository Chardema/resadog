import { createTranslator, type Locale } from "@/lib/i18n-core";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { deDictionary } from "@/lib/i18n.de";

export { isLocale, localeNames, supportedLocales, type Locale } from "@/lib/i18n-core";

// Traduction synchrone avec tous les dictionnaires chargés : pour le serveur,
// les scripts et les tests. Les composants client passent par
// src/lib/i18n-client.ts (import dynamique, rien pour le français).
const translators = {
  en: createTranslator(enDictionary, "en"),
  es: createTranslator(esDictionary, "es"),
  de: createTranslator(deDictionary, "de"),
};

export function translateFrenchText(value: string, locale: Locale): string {
  if (locale === "fr") return value;
  return translators[locale](value);
}
