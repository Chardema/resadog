// Case à cocher de la page Premium (/subscriptions) en anglais, espagnol et
// allemand. Textes fournis par Traduction · Relecture le 16/12/2026, d'après la
// phrase française de src/app/(site)/subscriptions/page.tsx, qui fait foi :
// toute modification du français doit être reportée ici. Hors des dossiers lus
// par scripts/generate-translations.mjs (sinon ces phrases seraient prises pour
// des sources françaises). Le lien vers les CGV et la date de version sont posés
// par la page entre ces morceaux.

import type { Locale } from "@/lib/i18n-core";

export type PremiumConsentLocale = Exclude<Locale, "fr">;

type PremiumLegalConsent = {
  /** Locale de la date de version, ex. « 13 September 2026 ». */
  dateLocale: string;
  /** Avant le lien vers /legal/cgv. */
  before: string;
  /** Texte du lien vers /legal/cgv. */
  terms: (commercialName: string) => string;
  /** Entre le lien et la date. */
  version: string;
  /** Après la date, ponctuation de tête comprise. */
  after: string;
  /** Ligne sous la case : les CGV n'existent qu'en français. */
  frenchOnly: string;
};

export const PREMIUM_LEGAL_CONSENT: Record<PremiumConsentLocale, PremiumLegalConsent> = {
  en: {
    dateLocale: "en-GB",
    before: "I accept the",
    terms: (commercialName) => `Terms and Conditions of Sale of ${commercialName}`,
    version: "in the version dated",
    after:
      ", the initial 3-month commitment billed at 9.99\u00a0€ per month (minimum total amount: 29.97\u00a0€), and I request immediate activation of Premium.",
    frenchOnly: "The Terms and Conditions of Sale are available in French only.",
  },
  es: {
    dateLocale: "es-ES",
    before: "Acepto las",
    terms: (commercialName) => `Condiciones generales de venta de ${commercialName}`,
    version: "en su versión del",
    after:
      ", el compromiso inicial de 3 meses facturado a 9,99\u00a0€ al mes (importe total mínimo: 29,97\u00a0€), y solicito la activación inmediata de Premium.",
    frenchOnly: "Las Condiciones generales de venta solo están disponibles en francés.",
  },
  de: {
    dateLocale: "de-DE",
    before: "Ich akzeptiere die",
    terms: (commercialName) => `AGB von ${commercialName}`,
    version: "in der Fassung vom",
    after:
      " sowie die Mindestlaufzeit von 3 Monaten, die mit 9,99\u00a0€ pro Monat berechnet wird (Mindestgesamtbetrag: 29,97\u00a0€), und beantrage die sofortige Aktivierung von Premium.",
    frenchOnly: "Die AGB sind nur auf Französisch verfügbar.",
  },
};

/** « 2026-09-13 » → « 13 September 2026 », « 13 de septiembre de 2026 », « 13. September 2026 ». */
export function formatPremiumLegalVersion(version: string, locale: PremiumConsentLocale) {
  const [year, month, day] = version.split("-").map(Number);
  return new Intl.DateTimeFormat(PREMIUM_LEGAL_CONSENT[locale].dateLocale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}
