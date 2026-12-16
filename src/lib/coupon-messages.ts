import { BOOKING_DATE_LOCALES, formatEuroAmount } from "@/lib/booking-locale-format";
import {
  isCouponMessageCode,
  isCouponReasonCode,
  type CouponMessageParams,
  type CouponReasonCode,
  type CouponReasonParams,
} from "@/lib/coupon-codes";
import type { Locale } from "@/lib/i18n-core";
import { COUPON_NOT_USED_NOTICE } from "@/lib/offers";

/**
 * Textes du code promo sur la page de réservation, écrits dans les quatre
 * langues (brief coupon-recalcul, parties 6, 7 et 15). La page les affiche
 * dans un bloc `data-no-translate` : le traducteur du DOM n'y touche pas.
 * Montants : formatEuroAmount de la langue (espace insécable avant « € »,
 * entiers sans décimales). Allemand des parties 6 et 7 relu le 6/12 : à
 * reprendre tel quel.
 */

const NBSP = " ";

// Raisons d'un refus (partie 6). `min` : montant déjà formaté. Chaque raison
// se termine par un point.
const REASONS: Record<Locale, Record<CouponReasonCode, (min: string) => string>> = {
  fr: {
    COUPON_INVALID: () => "Ce code n'existe pas.",
    COUPON_INACTIVE: () => "Ce code n'est plus actif.",
    COUPON_NOT_YET_VALID: () => "Ce code n'est pas encore valable.",
    COUPON_EXPIRED: () => "Ce code a expiré.",
    COUPON_MAX_USES: () => "Ce code a atteint sa limite d'utilisation.",
    COUPON_MIN_AMOUNT: (min) => `Un montant minimum de ${min} est requis.`,
    COUPON_ACCOUNT_RESTRICTED: () => "Ce code n'est pas valable pour votre compte.",
    COUPON_SERVICE_NOT_APPLICABLE: () => "Ce code n'est pas valable pour ce service.",
    COUPON_COMMON_DATES_REQUIRED: () => "Un code promo nécessite des dates communes à tous les animaux.",
  },
  en: {
    COUPON_INVALID: () => "This code does not exist.",
    COUPON_INACTIVE: () => "This code is no longer active.",
    COUPON_NOT_YET_VALID: () => "This code is not valid yet.",
    COUPON_EXPIRED: () => "This code has expired.",
    COUPON_MAX_USES: () => "This code has reached its usage limit.",
    COUPON_MIN_AMOUNT: (min) => `A minimum booking amount of ${min} is required.`,
    COUPON_ACCOUNT_RESTRICTED: () => "This code is not valid for your account.",
    COUPON_SERVICE_NOT_APPLICABLE: () => "This code is not valid for this service.",
    COUPON_COMMON_DATES_REQUIRED: () => "A promo code requires the same dates for all pets.",
  },
  es: {
    COUPON_INVALID: () => "Este código no existe.",
    COUPON_INACTIVE: () => "Este código ya no está activo.",
    COUPON_NOT_YET_VALID: () => "Este código aún no es válido.",
    COUPON_EXPIRED: () => "Este código ha caducado.",
    COUPON_MAX_USES: () => "Este código ha alcanzado su límite de uso.",
    COUPON_MIN_AMOUNT: (min) => `Se requiere un importe mínimo de ${min}.`,
    COUPON_ACCOUNT_RESTRICTED: () => "Este código no es válido para su cuenta.",
    COUPON_SERVICE_NOT_APPLICABLE: () => "Este código no es válido para este servicio.",
    COUPON_COMMON_DATES_REQUIRED: () => "Un código promocional requiere fechas comunes para todos los animales.",
  },
  de: {
    COUPON_INVALID: () => "Dieser Code ist ungültig.",
    COUPON_INACTIVE: () => "Dieser Code ist nicht mehr aktiv.",
    COUPON_NOT_YET_VALID: () => "Dieser Code ist noch nicht gültig.",
    COUPON_EXPIRED: () => "Dieser Code ist abgelaufen.",
    COUPON_MAX_USES: () => "Das Nutzungslimit dieses Codes ist erreicht.",
    COUPON_MIN_AMOUNT: (min) => `Dieser Code gilt erst ab einem Buchungswert von ${min}.`,
    COUPON_ACCOUNT_RESTRICTED: () => "Dieser Code gilt nicht für Ihr Konto.",
    COUPON_SERVICE_NOT_APPLICABLE: () => "Dieser Code gilt nicht für diese Leistung.",
    COUPON_COMMON_DATES_REQUIRED: () => "Der Code gilt nur, wenn alle Tiere dieselben Termine haben.",
  },
};

// Texte français du serveur en repli : phrase terminée par un point, pour
// le modèle de M-B (« … {Raison} Le prix affiché… »).
function withFinalPeriod(text: string) {
  const trimmed = text.trim();
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Raison d'un refus dans la langue de la page. Code inconnu (nouvelle raison,
 * ancien serveur) : texte français `error` du serveur (`translated: false`).
 */
export function getCouponReasonText(
  locale: Locale,
  reasonCode: unknown,
  reasonParams: CouponReasonParams | undefined,
  serverError: string,
): { text: string; translated: boolean } {
  if (!isCouponReasonCode(reasonCode)) return { text: withFinalPeriod(serverError), translated: false };
  if (reasonCode === "COUPON_MIN_AMOUNT" && typeof reasonParams?.min !== "number") {
    return { text: withFinalPeriod(serverError), translated: false };
  }
  return { text: REASONS[locale][reasonCode](formatEuroAmount(reasonParams?.min ?? 0, locale)), translated: true };
}

// Pourcentage au format de la langue (« 12,5 » en français, « 12.5 » en anglais).
function formatRate(value: number, locale: Locale) {
  return value.toLocaleString(BOOKING_DATE_LOCALES[locale], { maximumFractionDigits: 2 });
}

/**
 * Message de succès sous le champ (partie 15.2). Code inconnu ou paramètre
 * manquant : texte français `message` du serveur (`translated: false`).
 */
export function getCouponSuccessText(
  locale: Locale,
  messageCode: unknown,
  messageParams: CouponMessageParams | undefined,
  serverMessage: string,
): { text: string; translated: boolean } {
  const fallback = { text: withFinalPeriod(serverMessage), translated: false };
  if (!isCouponMessageCode(messageCode)) return fallback;
  if (messageCode === "COUPON_PERCENT") {
    if (typeof messageParams?.value !== "number") return fallback;
    const value = formatRate(messageParams.value, locale);
    const text = {
      fr: `Réduction de ${value}${NBSP}% appliquée.`,
      en: `${value}% discount applied.`,
      es: `Descuento del ${value}${NBSP}% aplicado.`,
      de: `Rabatt von ${value}${NBSP}% angewendet.`,
    }[locale];
    return { text, translated: true };
  }
  if (typeof messageParams?.amount !== "number") return fallback;
  const amount = formatEuroAmount(messageParams.amount, locale);
  const texts = {
    COUPON_FIXED: {
      fr: `Réduction de ${amount} appliquée.`,
      en: `${amount} discount applied.`,
      es: `Descuento de ${amount} aplicado.`,
      de: `Rabatt von ${amount} angewendet.`,
    },
    COUPON_CAPPED: {
      fr: `Réduction plafonnée à ${amount}.`,
      en: `Discount capped at ${amount}.`,
      es: `Descuento limitado a ${amount}.`,
      de: `Rabatt auf ${amount} begrenzt.`,
    },
    COUPON_CUSTOM_TOTAL: {
      fr: `Tarif personnalisé appliqué${NBSP}: ${amount}.`,
      en: `Custom price applied: ${amount}.`,
      es: `Tarifa personalizada aplicada: ${amount}.`,
      de: `Sonderpreis angewendet: ${amount}.`,
    },
  } as const;
  return { text: texts[messageCode][locale], translated: true };
}

export type PriceUpdateVariant = "A1" | "A2" | "A3";

type CouponTexts = {
  // M-A : A1 « s'applique toujours », A2 « n'est plus utilisé », A3 « s'applique maintenant ».
  priceUpdated: (before: string, after: string, code: string, variant: PriceUpdateVariant) => string;
  updatedBadge: string;
  // M-B complet (sous le champ) et court (collé à la barre).
  noLongerApplies: (code: string, reason: string) => string;
  notAppliedShort: (code: string) => string;
  seeReason: string;
  // M-C (409) et bouton commun aux deux 409.
  priceChanged: (amount: string) => string;
  checkNewTotal: string;
  // M-D, M-E, M-F.
  clickOkToApply: string;
  calculating: string;
  // À la place de « Calcul du prix… » tant que le calendrier attend le 2e toucher.
  chooseDeparture: string;
  chooseLastDay: string;
  priceToCheck: string;
  recalcFailed: string;
  retry: string;
  // Avis bleu : code valable mais non retenu (COUPON_NOT_USED_NOTICE).
  couponNotUsed: (code: string) => string;
  // Messages locaux du champ (clic sur « OK »).
  codeRequired: string;
  invalidCode: string;
  selectDatesFirst: string;
  connectionError: string;
  promoCodeLabel: string;
  close: string;
};

const TEXTS: Record<Locale, CouponTexts> = {
  fr: {
    priceUpdated: (before, after, code, variant) => `Le prix est passé de ${before} à ${after}. ${{
      A1: `Votre code ${code} s'applique toujours.`,
      A2: `Votre code ${code} n'est plus utilisé, car une autre remise est plus avantageuse. Il n'est pas consommé.`,
      A3: `Votre code ${code} s'applique maintenant.`,
    }[variant]}`,
    updatedBadge: "Mis à jour",
    noLongerApplies: (code, reason) => `Votre code ${code} ne s'applique plus à cette réservation. ${reason} Le prix affiché est celui sans le code.`,
    notAppliedShort: (code) => `Code ${code} non appliqué. Le prix est sans le code.`,
    seeReason: "Voir la raison",
    priceChanged: (amount) => `Le prix a changé${NBSP}: le total est maintenant de ${amount}.`,
    checkNewTotal: "Voir le nouveau total",
    clickOkToApply: `Cliquez sur «${NBSP}OK${NBSP}» pour appliquer votre code.`,
    calculating: "Calcul du prix…",
    chooseDeparture: "Choisissez votre départ",
    chooseLastDay: "Choisissez le dernier jour",
    priceToCheck: "Prix à vérifier",
    recalcFailed: "Nous n'avons pas pu recalculer le prix.",
    retry: "Réessayer",
    couponNotUsed: (code) => `Le code ${code} ${COUPON_NOT_USED_NOTICE}.`,
    codeRequired: "Code requis",
    invalidCode: "Code invalide",
    selectDatesFirst: "Sélectionnez vos dates d'abord",
    connectionError: "Erreur de connexion",
    promoCodeLabel: "Code promo",
    close: "Fermer",
  },
  en: {
    priceUpdated: (before, after, code, variant) => `The price went from ${before} to ${after}. ${{
      A1: `Your code ${code} still applies.`,
      A2: `Your code ${code} is no longer used because another discount is better. It has not been used up.`,
      A3: `Your code ${code} now applies.`,
    }[variant]}`,
    updatedBadge: "Updated",
    noLongerApplies: (code, reason) => `Your code ${code} no longer applies to this booking. ${reason} The price shown is the price without the code.`,
    notAppliedShort: (code) => `Code ${code} not applied. The price is shown without the code.`,
    seeReason: "See the reason",
    priceChanged: (amount) => `The price has changed: the total is now ${amount}.`,
    checkNewTotal: "Check the new total",
    clickOkToApply: "Click “OK” to apply your code.",
    calculating: "Calculating the price…",
    chooseDeparture: "Choose departure date",
    chooseLastDay: "Choose the last day",
    priceToCheck: "Price to check",
    recalcFailed: "We could not recalculate the price.",
    retry: "Try again",
    couponNotUsed: (code) => `The code ${code} is not used for this booking. It has therefore not been used up.`,
    codeRequired: "Code required",
    invalidCode: "Invalid code",
    selectDatesFirst: "Select your dates first",
    connectionError: "Connection error",
    promoCodeLabel: "Promo code",
    close: "Close",
  },
  es: {
    priceUpdated: (before, after, code, variant) => `El precio ha pasado de ${before} a ${after}. ${{
      A1: `Su código ${code} sigue aplicándose.`,
      A2: `Su código ${code} ya no se usa porque otro descuento es más ventajoso. No se ha consumido.`,
      A3: `Su código ${code} se aplica ahora.`,
    }[variant]}`,
    updatedBadge: "Actualizado",
    noLongerApplies: (code, reason) => `Su código ${code} ya no se aplica a esta reserva. ${reason} El precio mostrado es el precio sin el código.`,
    notAppliedShort: (code) => `Código ${code} no aplicado. El precio se muestra sin el código.`,
    seeReason: "Ver el motivo",
    priceChanged: (amount) => `El precio ha cambiado: el total es ahora de ${amount}.`,
    checkNewTotal: "Ver el nuevo total",
    clickOkToApply: "Pulse «OK» para aplicar su código.",
    calculating: "Calculando el precio…",
    chooseDeparture: "Elija el día de salida",
    chooseLastDay: "Elija el último día",
    priceToCheck: "Precio por comprobar",
    recalcFailed: "No hemos podido recalcular el precio.",
    retry: "Reintentar",
    couponNotUsed: (code) => `El código ${code} no se usa en esta reserva. Por lo tanto, no se consume.`,
    codeRequired: "Código obligatorio",
    invalidCode: "Código no válido",
    selectDatesFirst: "Seleccione primero sus fechas",
    connectionError: "Error de conexión",
    promoCodeLabel: "Código promocional",
    close: "Cerrar",
  },
  de: {
    priceUpdated: (before, after, code, variant) => `Der Preis hat sich von ${before} auf ${after} geändert. ${{
      A1: `Ihr Code ${code} gilt weiterhin.`,
      A2: `Ihr Code ${code} wird nicht mehr verwendet, weil ein anderer Rabatt für Sie günstiger ist. Er wird dabei nicht verbraucht.`,
      A3: `Ihr Code ${code} wird jetzt angewendet.`,
    }[variant]}`,
    updatedBadge: "Aktualisiert",
    noLongerApplies: (code, reason) => `Ihr Code ${code} gilt für diese Buchung nicht mehr. ${reason} Der angezeigte Preis gilt ohne Code.`,
    notAppliedShort: (code) => `Code ${code} nicht angewendet. Der Preis gilt ohne Code.`,
    seeReason: "Grund anzeigen",
    priceChanged: (amount) => `Der Preis hat sich geändert: Die Gesamtsumme beträgt jetzt ${amount}.`,
    checkNewTotal: "Gesamtsumme prüfen",
    clickOkToApply: "Klicken Sie auf „OK“, um Ihren Code anzuwenden.",
    // Espace insécable avant « … » (partie 7).
    calculating: `Preis wird berechnet${NBSP}…`,
    chooseDeparture: "Wählen Sie den Abholtag",
    chooseLastDay: "Wählen Sie den letzten Tag",
    priceToCheck: "Preis nicht aktuell",
    recalcFailed: "Der Preis konnte nicht neu berechnet werden.",
    retry: "Erneut versuchen",
    couponNotUsed: (code) => `Der Code ${code} wird für diese Buchung nicht verwendet. Er wird daher nicht verbraucht.`,
    codeRequired: "Code erforderlich",
    invalidCode: "Ungültiger Code",
    selectDatesFirst: "Wählen Sie zuerst Ihre Termine aus",
    connectionError: "Verbindungsfehler",
    promoCodeLabel: "Gutscheincode",
    close: "Schließen",
  },
};

export function getCouponTexts(locale: Locale): CouponTexts {
  return TEXTS[locale];
}

// M-A avec les montants formatés dans la langue.
export function getPriceUpdatedText(locale: Locale, before: number, after: number, code: string, variant: PriceUpdateVariant) {
  return TEXTS[locale].priceUpdated(formatEuroAmount(before, locale), formatEuroAmount(after, locale), code, variant);
}

// M-C avec le montant formaté dans la langue.
export function getPriceChangedText(locale: Locale, newTotal: number) {
  return TEXTS[locale].priceChanged(formatEuroAmount(newTotal, locale));
}
