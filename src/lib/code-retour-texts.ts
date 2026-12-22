import type { Locale } from "@/lib/i18n-core";
import { BOOKING_DATE_LOCALES, formatClockTime, formatEuroAmount, formatLetterDate } from "@/lib/booking-locale-format";
import { extraNightText } from "@/lib/extra-night-texts";

// Textes du code de retour (ticket 6). Français : C1 à C4 du document v2/25,
// tels quels. Anglais, espagnol, allemand : C1 à C4 relus (v2/26), repris sans
// changement ; libellés réutilisés des documents v2/22 (parrainage, remise
// longue durée, total à régler). Seule phrase nouvelle, provisoire et à
// relire : nightPrice.

// Nom du code (choisi le 22/12) : les e-mails disent « avec le code [CODE] », sans
// nom concurrent. Seul endroit où ce nom est écrit (libellé admin et notes) ;
// C1 le reprend tel que traduit en v2/26.
export const RETURN_CODE_NAME = "Code Bon retour";

export const RETURN_CODE_TEXTS = {
  fr: {
    c1: "Code Bon retour appliqué",
    codeLine: "Code Bon retour (−10 %)",
    c2: "Crédit utilisé : {utilise}. Il vous reste {reste} jusqu’au {expiration}.",
    c3: "Ce code ne s’applique pas à cette réservation.",
    c4: "L’offre retenue est plus avantageuse. Votre code reste disponible jusqu’au {expiration}.",
    code: "Code",
    apply: "Appliquer",
    continueWithout: "Continuer sans code",
    nightPrice: "Prix de la nuit",
    longStay: "Remise long hébergement (−10 %)",
    creditLine: "Crédit de parrainage ({montant})",
    p4: "Votre crédit de {montant} reste disponible jusqu’au {expiration}.",
    total: "Total à régler",
  },
  en: {
    c1: "Welcome-back code applied",
    codeLine: "Welcome-back code (−10%)",
    c2: "Credit used: {utilise}. You have {reste} left until {expiration}.",
    c3: "This code does not apply to this booking.",
    c4: "The offer applied is better value. Your code stays available until {expiration}.",
    code: "Code",
    apply: "Apply",
    continueWithout: "Continue without a code",
    nightPrice: "Night price",
    longStay: "Long-stay discount (−10%)",
    creditLine: "Referral credit ({montant})",
    p4: "Your credit of {montant} stays available until {expiration}.",
    total: "Total to pay",
  },
  es: {
    c1: "Código de regreso aplicado",
    codeLine: "Código de regreso (−10 %)",
    c2: "Crédito utilizado: {utilise}. Le quedan {reste} hasta el {expiration}.",
    c3: "Este código no se aplica a esta reserva.",
    c4: "La oferta aplicada es más ventajosa. Su código sigue disponible hasta el {expiration}.",
    code: "Código",
    apply: "Aplicar",
    continueWithout: "Continuar sin código",
    nightPrice: "Precio de la noche",
    longStay: "Descuento por larga estancia (−10 %)",
    creditLine: "Crédito por recomendación ({montant})",
    p4: "Su crédito de {montant} sigue disponible hasta el {expiration}.",
    total: "Total a pagar",
  },
  de: {
    c1: "Wiederkehr-Code angewendet",
    codeLine: "Wiederkehr-Code (−10 %)",
    c2: "Verwendetes Guthaben: {utilise}. Es verbleiben {reste} bis {expiration}.",
    c3: "Dieser Code gilt nicht für diese Buchung.",
    c4: "Das angewendete Angebot ist günstiger. Ihr Code bleibt bis {expiration} verfügbar.",
    code: "Code",
    apply: "Anwenden",
    continueWithout: "Ohne Code fortfahren",
    nightPrice: "Preis der Nacht",
    longStay: "Langzeitrabatt (−10 %)",
    creditLine: "Empfehlungsguthaben ({montant})",
    p4: "Ihr Guthaben von {montant} bleibt bis {expiration} verfügbar.",
    total: "Zu zahlender Gesamtbetrag",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type ReturnCodeTextKey = keyof (typeof RETURN_CODE_TEXTS)["fr"];

export function getReturnCodeText(locale: Locale, key: ReturnCodeTextKey, values: Record<string, string> = {}) {
  return Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    RETURN_CODE_TEXTS[locale][key]
  );
}

export const returnCodePrice = (cents: number, locale: Locale) => formatEuroAmount(cents / 100, locale);

/**
 * Échéance exacte, heure de Paris, localisée, sans arrondi à minuit :
 * « 20 janvier 2027 à 14 h 30 (Paris) », « 20 January 2027 at 2:30 pm (Paris
 * time) », « 20 de enero de 2027 a las 14:30 (hora de París) », « 20. Januar
 * 2027 um 14:30 Uhr (Pariser Zeit) ». Jonction reprise de la nuit
 * supplémentaire (atParis).
 */
export function formatReturnCodeDeadline(value: string | Date, locale: Locale) {
  const date = new Date(value);
  const day = formatLetterDate(date, BOOKING_DATE_LOCALES[locale], {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
  const time = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Paris",
  }).format(date);
  return extraNightText(locale, "atParis", { date: day, heure: formatClockTime(time, locale) });
}
