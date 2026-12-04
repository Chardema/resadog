import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { loadTranslator } from "@/lib/i18n-client";
import { supportedLocales, type Locale } from "@/lib/i18n-core";
import { deDictionary, untranslatedDeSources } from "@/lib/i18n.de";
import { enDictionary, untranslatedEnSources } from "@/lib/i18n.en";
import { esDictionary, untranslatedEsSources } from "@/lib/i18n.es";

const catalogues: Record<Exclude<Locale, "fr">, { dictionary: Record<string, string>; sources: readonly string[] }> = {
  de: { dictionary: deDictionary, sources: untranslatedDeSources },
  en: { dictionary: enDictionary, sources: untranslatedEnSources },
  es: { dictionary: esDictionary, sources: untranslatedEsSources },
};

// Relevées par La Patte Dorée dans les catalogues générés EN et ES.
const reported = [
  "Stripe",
  "Google Maps Platform",
  "AlloVoisins",
  "Resend",
  "Rover",
  "UploadThing",
  "__stripe_mid / __stripe_sid",
  "next-auth.session-token",
  "site-locale",
  "la-patte-doree-google-consent-v2",
  "la-patte-doree-google-maps-session",
  "Statut: PAST_DUE",
  "pension-chien-77",
  "visite-chat-domicile-77",
  "nav-pill-mobile",
  "current-password",
  "one-time-code",
  "currentColor",
];

// Toute clé en forme de slug, d'identifiant, de nom de cookie ou de chemin SVG.
const technicalKey = (key: string) =>
  /^M\d/.test(key) || (/^[a-z0-9_.-]+$/.test(key) && /[-_]|\w\.\w/.test(key)) || /^__|^[a-z]+\.[a-z-]+\.[a-z-]+$/.test(key);

describe("noms propres et chaînes techniques (EN, ES)", () => {
  const locales = supportedLocales.filter((locale): locale is Exclude<Locale, "fr"> => locale !== "fr");

  it("couvre chaque langue prise en charge", () => {
    expect(Object.keys(catalogues).sort()).toEqual([...locales].sort());
  });

  it.each(locales)("ressortent identiques côté serveur et côté client (%s)", async (locale) => {
    const translate = await loadTranslator(locale);
    for (const source of [...reported, ...catalogues[locale].sources]) {
      expect(translateFrenchText(source, locale), source).toBe(source);
      expect(translate(source), source).toBe(source);
    }
    // Dans un texte traduit, le nom propre reste intact (lien « Tarifs Stripe » de l'admin).
    expect(translate("Tarifs Stripe")).toMatch(/ Stripe$/);
  });

  it.each(locales)("aucune clé en forme de slug ou de chemin SVG n'est traduite (%s)", (locale) => {
    const translated = Object.entries(catalogues[locale].dictionary).filter(([key, value]) => technicalKey(key) && value !== key);
    expect(translated).toEqual([]);
  });
});
