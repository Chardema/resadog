import { createTranslator, type Locale, type Translator } from "@/lib/i18n-core";

// Dictionnaires chargés à la demande (un chunk JS par langue) : un visiteur
// français n'en télécharge aucun.
const loaders: Record<Exclude<Locale, "fr">, () => Promise<Record<string, string>>> = {
  en: () => import("@/lib/i18n.en").then((module) => module.enDictionary),
  es: () => import("@/lib/i18n.es").then((module) => module.esDictionary),
  de: () => import("@/lib/i18n.de").then((module) => module.deDictionary),
};

const translators = new Map<Exclude<Locale, "fr">, Promise<Translator>>();

export function loadTranslator(locale: Exclude<Locale, "fr">): Promise<Translator> {
  let translator = translators.get(locale);
  if (!translator) {
    translator = loaders[locale]().then((dictionary) => createTranslator(dictionary, locale));
    translators.set(locale, translator);
    // Échec réseau : permettre un nouvel essai au prochain changement de langue.
    translator.catch(() => translators.delete(locale));
  }
  return translator;
}
