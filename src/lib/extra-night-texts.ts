import { dateKeyToLocalDate } from "@/lib/booking-dates";
import { BOOKING_DATE_LOCALES, formatClockTime, formatEuroAmount, formatLetterDate } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Textes de la nuit supplémentaire (planche 18). Français : textes N1 à N5 et
// libellés de la planche, tels quels. Anglais, espagnol, allemand : traductions
// relues (documents v2/22 et v2/24). Écran, tunnel et e-mail lisent ce seul
// dictionnaire, hors traduction automatique de la page.
// Retirés à la demande (v2/24) : « Aucun débit au clic… » et « Complément
// débité 0 € », dans toutes les langues.

export const EXTRA_NIGHT_TEXTS = {
  fr: {
    n1: "Ajouter la nuit du {debut} au {fin} pour {prix} au lieu de {tarif}",
    n2: "La nuit du {debut} au {fin} est encore libre. Vous pouvez l’ajouter pour {prix}. Vous verrez le nouveau total avant de confirmer.",
    n3: "Votre réservation reste inchangée. Cette nuit n’est plus disponible.",
    n4: "Le paiement n’a pas abouti. Votre réservation reste inchangée.",
    n4b: "Paiement en cours de vérification",
    n5: "La remise long hébergement vous fait économiser davantage. Votre nouveau total est de {total}.",
    summary: "Votre récapitulatif",
    title: "Une nuit en plus ?",
    hint: "Une seule période de 24 h, juste avant ou juste après votre garde.",
    before: "Avant",
    after: "Après",
    badge: "−20\u00a0% sur cette nuit",
    addButton: "Ajouter cette nuit (+{prix})",
    // Sans montant (différence nulle ou négative) : addButton sans « (+{prix}) ».
    addPlain: "Ajouter cette nuit",
    updatedSummary: "Récapitulatif mis à jour",
    arrival: "Arrivée",
    departure: "Départ",
    atParis: "{date} à {heure} (Paris)",
    originalPeriodsOne: "1 période initiale",
    originalPeriods: "{n} périodes initiales",
    nightLine: "Nuit du {debut} au {fin} (−20\u00a0%)",
    nightLineFull: "Nuit du {debut} au {fin} (plein tarif)",
    savings: "Économie sur le total initial",
    newTotal: "Nouveau total",
    remove: "Retirer la nuit ajoutée",
    removeNote: "Vous pouvez la retirer librement avant de valider. Une seule nuit à tarif réduit par garde.",
    emailSubject: "Garde confirmée · Ajouter la nuit du {debut} au {fin} (−20\u00a0%)",
    emailConfirmed: "Votre garde pour {animal} est confirmée.",
    emailFree: "La nuit du {debut} au {fin} est encore libre",
    periodOnly: "(−20\u00a0% sur cette période seule)",
    newDeparture: "Nouveau départ : {date} à {heure} (Paris).",
    newArrival: "Nouvelle arrivée : {date} à {heure} (Paris).",
    seeOffer: "Voir la proposition",
    placeChecked: "Place vérifiée · Libre",
    proposalTitle: "Ajouter la nuit du {debut} au {fin}",
    linkedBooking: "Garde liée",
    newTimes: "Nouveaux horaires",
    addedNight: "Nuit ajoutée (−20\u00a0%)",
    complement: "Complément à régler",
    payButton: "Valider et payer {prix}",
    keepOriginal: "Conserver ma réservation initiale",
    unavailableBadge: "Nuit indisponible",
    unchangedTitle: "Votre réservation initiale reste inchangée",
    keptBooking: "Réservation conservée",
    viewBooking: "Voir ma réservation",
    bestBenefit: "Avantage le plus favorable",
    longStay: "Remise long hébergement (−10\u00a0%)",
    totalApplied: "Total retenu",
    nonCumul: "Remises non cumulables : la plus avantageuse s’applique automatiquement.",
    // Ajoutés (absents des planches et des traductions relues) : bouton quand
    // l'écart n'est pas un paiement, extension transmise à l'équipe.
    requestButton: "Demander cette nuit",
    isolated: "Votre demande est envoyée à Mégane. Votre réservation reste inchangée en attendant sa réponse.",
  },
  en: {
    n1: "Add the night of {debut} to {fin} for {prix} instead of {tarif}",
    n2: "The night of {debut} to {fin} is still available. You can add it for {prix}. You will see the new total before you confirm.",
    n3: "Your booking is unchanged. This night is no longer available.",
    n4: "The payment did not go through. Your booking is unchanged.",
    n4b: "Payment being checked",
    n5: "The long-stay discount saves you more. Your new total is {total}.",
    summary: "Your summary",
    title: "One more night?",
    hint: "Only one 24 h period, right before or right after your stay.",
    before: "Before",
    after: "After",
    badge: "−20% on this night",
    addButton: "Add this night (+{prix})",
    addPlain: "Add this night",
    updatedSummary: "Updated summary",
    arrival: "Arrival",
    departure: "Departure",
    atParis: "{date} at {heure} (Paris time)",
    originalPeriodsOne: "1 original period",
    originalPeriods: "{n} original periods",
    nightLine: "Night of {debut} to {fin} (−20%)",
    nightLineFull: "Night from {debut} to {fin} (full price)",
    savings: "Saving on the original total",
    newTotal: "New total",
    remove: "Remove the added night",
    removeNote: "You can remove it freely before you confirm. Only one discounted night per stay.",
    emailSubject: "Booking confirmed · Add the night of {debut} to {fin} (−20%)",
    emailConfirmed: "Your booking for {animal} is confirmed.",
    emailFree: "The night of {debut} to {fin} is still available",
    periodOnly: "(−20% on this period only)",
    newDeparture: "New departure: {date} at {heure} (Paris time).",
    newArrival: "New arrival: {date} at {heure} (Paris time).",
    seeOffer: "See the offer",
    placeChecked: "Availability checked · Free",
    proposalTitle: "Add the night of {debut} to {fin}",
    linkedBooking: "Linked booking",
    newTimes: "New times",
    addedNight: "Added night (−20%)",
    complement: "Additional amount to pay",
    payButton: "Confirm and pay {prix}",
    keepOriginal: "Keep my original booking",
    unavailableBadge: "Night not available",
    unchangedTitle: "Your original booking is unchanged",
    keptBooking: "Booking kept",
    viewBooking: "View my booking",
    bestBenefit: "Best available benefit",
    longStay: "Long-stay discount (−10%)",
    totalApplied: "Total applied",
    nonCumul: "Discounts cannot be combined: the best one is applied automatically.",
    requestButton: "Request this night",
    isolated: "Your request has been sent to Mégane. Your booking is unchanged until Mégane replies.",
  },
  es: {
    n1: "Añadir la noche del {debut} al {fin} por {prix} en lugar de {tarif}",
    n2: "La noche del {debut} al {fin} sigue libre. Puede añadirla por {prix}. Verá el nuevo total antes de confirmar.",
    n3: "Su reserva no ha cambiado. Esta noche ya no está disponible.",
    n4: "El pago no se ha completado. Su reserva no ha cambiado.",
    n4b: "Pago en proceso de verificación",
    n5: "El descuento por larga estancia le ahorra más. Su nuevo total es {total}.",
    summary: "Su resumen",
    title: "¿Una noche más?",
    hint: "Un solo período de 24 h justo antes o después de su cuidado.",
    before: "Antes",
    after: "Después",
    badge: "−20\u00a0% en esta noche",
    addButton: "Añadir esta noche (+{prix})",
    addPlain: "Añadir esta noche",
    updatedSummary: "Resumen actualizado",
    arrival: "Llegada",
    departure: "Salida",
    atParis: "{date} a las {heure} (hora de París)",
    originalPeriodsOne: "1 período inicial",
    originalPeriods: "{n} períodos iniciales",
    nightLine: "Noche del {debut} al {fin} (−20\u00a0%)",
    nightLineFull: "Noche del {debut} al {fin} (tarifa completa)",
    savings: "Ahorro sobre el total inicial",
    newTotal: "Nuevo total",
    remove: "Quitar la noche añadida",
    removeNote: "Puede quitarla sin coste antes de confirmar. Solo una noche con descuento por cuidado.",
    emailSubject: "Reserva confirmada · Añada la noche del {debut} al {fin} (−20\u00a0%)",
    emailConfirmed: "Su reserva para {animal} está confirmada.",
    emailFree: "La noche del {debut} al {fin} sigue libre",
    periodOnly: "(−20\u00a0% solo en este período)",
    newDeparture: "Nueva salida: {date} a las {heure} (hora de París).",
    newArrival: "Nueva llegada: {date} a las {heure} (hora de París).",
    seeOffer: "Ver la propuesta",
    placeChecked: "Plaza comprobada · Libre",
    proposalTitle: "Añadir la noche del {debut} al {fin}",
    linkedBooking: "Reserva vinculada",
    newTimes: "Nuevos horarios",
    addedNight: "Noche añadida (−20\u00a0%)",
    complement: "Complemento a pagar",
    payButton: "Confirmar y pagar {prix}",
    keepOriginal: "Mantener mi reserva inicial",
    unavailableBadge: "Noche no disponible",
    unchangedTitle: "Su reserva inicial no ha cambiado",
    keptBooking: "Reserva mantenida",
    viewBooking: "Ver mi reserva",
    bestBenefit: "Ventaja más favorable",
    longStay: "Descuento por larga estancia (−10\u00a0%)",
    totalApplied: "Total aplicado",
    nonCumul: "Los descuentos no son acumulables: se aplica automáticamente el más ventajoso.",
    requestButton: "Solicitar esta noche",
    isolated: "Su solicitud se ha enviado a Mégane. Su reserva no cambia hasta su respuesta.",
  },
  de: {
    n1: "Die Nacht vom {debut} bis {fin} für {prix} statt {tarif} hinzufügen",
    n2: "Die Nacht vom {debut} bis {fin} ist noch frei. Sie können sie für {prix} hinzufügen. Den neuen Gesamtbetrag sehen Sie, bevor Sie bestätigen.",
    n3: "Ihre Buchung bleibt unverändert. Diese Nacht ist nicht mehr verfügbar.",
    n4: "Die Zahlung ist nicht zustande gekommen. Ihre Buchung bleibt unverändert.",
    n4b: "Zahlung wird geprüft",
    n5: "Der Langzeitrabatt spart Ihnen mehr. Ihr neuer Gesamtbetrag beträgt {total}.",
    summary: "Ihre Zusammenfassung",
    title: "Eine Nacht mehr?",
    hint: "Nur ein Zeitraum von 24 Std., direkt vor oder nach Ihrer Betreuung.",
    before: "Davor",
    after: "Danach",
    badge: "−20\u00a0% auf diese Nacht",
    addButton: "Diese Nacht hinzufügen (+{prix})",
    addPlain: "Diese Nacht hinzufügen",
    updatedSummary: "Aktualisierte Zusammenfassung",
    arrival: "Anreise",
    departure: "Abholung",
    atParis: "{date} um {heure} (Pariser Zeit)",
    originalPeriodsOne: "1 ursprünglicher Zeitraum",
    originalPeriods: "{n} ursprüngliche Zeiträume",
    nightLine: "Nacht vom {debut} bis {fin} (−20\u00a0%)",
    nightLineFull: "Nacht vom {debut} auf den {fin} (voller Preis)",
    savings: "Ersparnis gegenüber dem ursprünglichen Gesamtbetrag",
    newTotal: "Neuer Gesamtbetrag",
    remove: "Hinzugefügte Nacht entfernen",
    removeNote: "Vor der Bestätigung können Sie sie jederzeit entfernen. Pro Betreuung gibt es nur eine rabattierte Nacht.",
    emailSubject: "Buchung bestätigt · Nacht vom {debut} bis {fin} hinzufügen (−20\u00a0%)",
    emailConfirmed: "Ihre Buchung für {animal} ist bestätigt.",
    emailFree: "Die Nacht vom {debut} bis {fin} ist noch frei",
    periodOnly: "(−20\u00a0% nur auf diesen Zeitraum)",
    newDeparture: "Neue Abholung: {date} um {heure} (Pariser Zeit).",
    newArrival: "Neue Anreise: {date} um {heure} (Pariser Zeit).",
    seeOffer: "Angebot ansehen",
    placeChecked: "Platz geprüft · Frei",
    proposalTitle: "Nacht vom {debut} bis {fin} hinzufügen",
    linkedBooking: "Verknüpfte Buchung",
    newTimes: "Neue Zeiten",
    addedNight: "Hinzugefügte Nacht (−20\u00a0%)",
    complement: "Zusatzbetrag zu zahlen",
    payButton: "Bestätigen und {prix} zahlen",
    keepOriginal: "Ursprüngliche Buchung behalten",
    unavailableBadge: "Nacht nicht verfügbar",
    unchangedTitle: "Ihre ursprüngliche Buchung bleibt unverändert",
    keptBooking: "Buchung beibehalten",
    viewBooking: "Meine Buchung ansehen",
    bestBenefit: "Günstigster Vorteil",
    longStay: "Langzeitrabatt (−10\u00a0%)",
    totalApplied: "Berechneter Gesamtbetrag",
    nonCumul: "Rabatte sind nicht kombinierbar: Der günstigste wird automatisch angewendet.",
    requestButton: "Diese Nacht anfragen",
    isolated: "Ihre Anfrage wurde an Mégane weitergeleitet. Ihre Buchung bleibt bis zur Antwort unverändert.",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type ExtraNightTextKey = keyof (typeof EXTRA_NIGHT_TEXTS)["fr"];

export function extraNightText(locale: Locale, key: ExtraNightTextKey, values: Record<string, string> = {}) {
  return Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    EXTRA_NIGHT_TEXTS[locale][key]
  );
}

export const extraNightPrice = (cents: number, locale: Locale) => formatEuroAmount(cents / 100, locale);

const letterDate = (dateKey: string, locale: Locale, options: Intl.DateTimeFormatOptions) =>
  formatLetterDate(dateKeyToLocalDate(dateKey), BOOKING_DATE_LOCALES[locale], options).replace(/[  ]/g, " ");

/**
 * Nuit du {debut} au {fin} : « 12 » et « 13 janv. » dans le même mois,
 * sinon « 31 janv. » et « 1er févr. ».
 */
export function formatNightDates(nightStart: string, nightEnd: string, locale: Locale) {
  const sameMonth = nightStart.slice(0, 7) === nightEnd.slice(0, 7);
  // En allemand, le jour seul reste un ordinal : « vom 23. bis 24. Apr. ».
  const dayOnly = () => `${letterDate(nightStart, locale, { day: "numeric" })}${locale === "de" ? "." : ""}`;
  return {
    debut: sameMonth ? dayOnly() : letterDate(nightStart, locale, { day: "numeric", month: "short" }),
    fin: letterDate(nightEnd, locale, { day: "numeric", month: "short" }),
  };
}

/** « 13 janv. », « 13 Jan », pour les horaires (Paris). */
export const formatExtraNightDay = (dateKey: string, locale: Locale) =>
  letterDate(dateKey, locale, { day: "numeric", month: "short" });

export type ExtraNightEmailBlock = {
  heading: string;
  offer: string;
  times: string;
  button: string;
};

/**
 * Bloc de l'e-mail de confirmation, dans une langue. {prix} est le
 * complément réellement dû (jamais la nuit remisée si une autre remise
 * l'emporte), {tarif} le prix de la nuit sans remise.
 */
export function buildExtraNightEmailBlock(input: {
  locale: Locale;
  side: "BEFORE" | "AFTER";
  nightStart: string;
  nightEnd: string;
  newStartDate: string;
  newEndDate: string;
  startTime: string | null;
  endTime: string | null;
  amountDueCents: number;
  nightFullCents: number;
  nightDiscounted: boolean;
}): ExtraNightEmailBlock {
  const { locale } = input;
  const nights = formatNightDates(input.nightStart, input.nightEnd, locale);
  const t = (key: ExtraNightTextKey, values?: Record<string, string>) => extraNightText(locale, key, values);
  const before = input.side === "BEFORE";
  const date = formatExtraNightDay(before ? input.newStartDate : input.newEndDate, locale);
  const time = before ? input.startTime : input.endTime;
  const offer = t("n1", { ...nights, prix: extraNightPrice(input.amountDueCents, locale), tarif: extraNightPrice(input.nightFullCents, locale) });
  return {
    heading: t("emailFree", nights),
    offer: input.nightDiscounted ? `${offer} ${t("periodOnly")}` : offer,
    times: time
      ? t(before ? "newArrival" : "newDeparture", { date, heure: formatClockTime(time, locale) })
      : "",
    button: t("seeOffer"),
  };
}
