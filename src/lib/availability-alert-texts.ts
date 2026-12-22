import { dateKeyToLocalDate } from "@/lib/booking-dates";
import { BOOKING_DATE_LOCALES, formatLetterDate } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";
import type { AlertSpecies } from "@/lib/availability-alert";
import type { PublicCalendarServiceType } from "@/lib/public-calendar";

// Textes de l'alerte de disponibilité (planche 17). Français : textes A1 à A10
// fournis, tels quels. Anglais, espagnol, allemand : propositions à relire.
// Écran et e-mails lisent ce seul dictionnaire, dans la langue du client.

export const AVAILABILITY_ALERT_TEXTS = {
  fr: {
    fullRange: "Du {debut} au {fin} : complet",
    fullDay: "Le {date} : complet",
    fullHint: "Une place peut se libérer en cas d’annulation.",
    notifyMe: "Prévenez-moi",
    service: "Service",
    petLabel: "Animal",
    dates: "Dates",
    search: "Recherche",
    emailLabel: "Votre adresse e-mail",
    consent: "Je souhaite recevoir un e-mail si ces dates se libèrent.",
    formNote: "Aucun abonnement commercial. Une seule alerte par adresse pour cette recherche.",
    submit: "Activer l’alerte",
    sent: "Consultez votre messagerie pour confirmer votre alerte.",
    tooMany: "Trop de demandes. Réessayez plus tard.",
    error: "Une erreur est survenue. Réessayez plus tard.",
    loading: "Chargement…",
    confirmSubject: "Confirmez votre alerte pour la période du {debut} au {fin}",
    confirmBody: "Bonjour, confirmez votre adresse pour recevoir une alerte si toute la période se libère. Vous ne recevrez qu’une seule alerte pour cette recherche.",
    confirmButton: "Confirmer mon adresse",
    unsubscribeLink: "Me désinscrire en un clic",
    confirmNote: "Sans confirmation, aucun e-mail ne sera envoyé. Ce lien ne vous inscrit à aucune lettre d’information.",
    confirmedTitle: "Alerte activée",
    confirmedBody: "Vous ne recevrez qu’une seule alerte pour cette recherche.",
    alertSubject: "Du {debut} au {fin}, vos dates sont à nouveau disponibles",
    alertBody: "Bonjour, vous pouvez à nouveau réserver pour toute la période demandée. Aucune place n’est bloquée. Ce lien est valable jusqu’au {expiration}.",
    alertButton: "Voir les disponibilités",
    alertNote: "C’est l’unique envoi pour cette alerte. Vos coordonnées pour cette alerte sont supprimées après envoi.",
    expiredTitle: "Ce lien a expiré",
    expiredBody: "Ce lien a expiré. Consultez le calendrier pour voir si vos dates sont encore libres.",
    takenTitle: "Ces dates ne sont plus libres",
    takenBody: "Ces dates viennent d’être réservées. Vous pouvez créer une nouvelle alerte.",
    viewCalendar: "Voir le calendrier",
    newAlert: "Créer une nouvelle alerte",
    unsubscribedPill: "Désinscription confirmée",
    unsubscribedTitle: "Alerte supprimée",
    unsubscribedBody: "Votre alerte est supprimée. Vous ne recevrez plus de message pour cette recherche.",
    noLogin: "Aucune connexion requise.",
    backToSite: "Retour au site",
  },
  en: {
    fullRange: "{debut} to {fin}: full",
    fullDay: "{date}: full",
    fullHint: "A place may become free if there is a cancellation.",
    notifyMe: "Notify me",
    service: "Service",
    petLabel: "Pet",
    dates: "Dates",
    search: "Search",
    emailLabel: "Your email address",
    consent: "I would like to receive an email if these dates become available.",
    formNote: "No marketing subscription. One alert per address for this search.",
    submit: "Turn on the alert",
    sent: "Check your inbox to confirm your alert.",
    tooMany: "Too many requests. Try again later.",
    error: "Something went wrong. Try again later.",
    loading: "Loading…",
    confirmSubject: "Confirm your alert for the period {debut} to {fin}",
    confirmBody: "Hello, please confirm your address to receive an alert if the whole period becomes available. You will receive only one alert for this search.",
    confirmButton: "Confirm my address",
    unsubscribeLink: "Unsubscribe in one click",
    confirmNote: "Without confirmation, no email will be sent. This link does not sign you up for any newsletter.",
    confirmedTitle: "Alert turned on",
    confirmedBody: "You will receive only one alert for this search.",
    alertSubject: "{debut} to {fin}: your dates are available again",
    alertBody: "Hello, you can book again for the whole period you asked for. No place is being held for you. This link is valid until {expiration}.",
    alertButton: "See availability",
    alertNote: "This is the only email for this alert. Your details for this alert are deleted after it is sent.",
    expiredTitle: "This link has expired",
    expiredBody: "This link has expired. Check the calendar to see whether your dates are still available.",
    takenTitle: "These dates are no longer available",
    takenBody: "These dates have just been booked. You can create a new alert.",
    viewCalendar: "View the calendar",
    newAlert: "Create a new alert",
    unsubscribedPill: "Unsubscription confirmed",
    unsubscribedTitle: "Alert deleted",
    unsubscribedBody: "Your alert has been deleted. You will no longer receive messages for this search.",
    noLogin: "No sign-in needed.",
    backToSite: "Back to the site",
  },
  es: {
    fullRange: "Del {debut} al {fin}: completo",
    fullDay: "El {date}: completo",
    fullHint: "Puede quedar una plaza libre si hay una cancelación.",
    notifyMe: "Avíseme",
    service: "Servicio",
    petLabel: "Animal",
    dates: "Fechas",
    search: "Búsqueda",
    emailLabel: "Su dirección de correo electrónico",
    consent: "Quiero recibir un correo electrónico si estas fechas quedan libres.",
    formNote: "Sin suscripción comercial. Una sola alerta por dirección para esta búsqueda.",
    submit: "Activar la alerta",
    sent: "Revise su correo para confirmar su alerta.",
    tooMany: "Demasiadas solicitudes. Inténtelo más tarde.",
    error: "Se ha producido un error. Inténtelo más tarde.",
    loading: "Cargando…",
    confirmSubject: "Confirme su alerta para el período del {debut} al {fin}",
    confirmBody: "Hola, confirme su dirección para recibir una alerta si todo el período queda libre. Solo recibirá una alerta para esta búsqueda.",
    confirmButton: "Confirmar mi dirección",
    unsubscribeLink: "Darme de baja con un clic",
    confirmNote: "Sin confirmación, no se enviará ningún correo. Este enlace no le suscribe a ningún boletín.",
    confirmedTitle: "Alerta activada",
    confirmedBody: "Solo recibirá una alerta para esta búsqueda.",
    alertSubject: "Del {debut} al {fin}, sus fechas vuelven a estar disponibles",
    alertBody: "Hola, ya puede volver a reservar para todo el período solicitado. No se bloquea ninguna plaza. Este enlace es válido hasta el {expiration}.",
    alertButton: "Ver disponibilidad",
    alertNote: "Este es el único envío para esta alerta. Sus datos para esta alerta se eliminan después del envío.",
    expiredTitle: "Este enlace ha caducado",
    expiredBody: "Este enlace ha caducado. Consulte el calendario para ver si sus fechas siguen libres.",
    takenTitle: "Estas fechas ya no están libres",
    takenBody: "Estas fechas acaban de reservarse. Puede crear una nueva alerta.",
    viewCalendar: "Ver el calendario",
    newAlert: "Crear una nueva alerta",
    unsubscribedPill: "Baja confirmada",
    unsubscribedTitle: "Alerta eliminada",
    unsubscribedBody: "Su alerta se ha eliminado. Ya no recibirá mensajes para esta búsqueda.",
    noLogin: "No necesita iniciar sesión.",
    backToSite: "Volver al sitio",
  },
  de: {
    fullRange: "{debut} bis {fin}: ausgebucht",
    fullDay: "{date}: ausgebucht",
    fullHint: "Bei einer Stornierung kann ein Platz frei werden.",
    notifyMe: "Benachrichtigen Sie mich",
    service: "Leistung",
    petLabel: "Tier",
    dates: "Termine",
    search: "Suche",
    emailLabel: "Ihre E-Mail-Adresse",
    consent: "Ich möchte eine E-Mail erhalten, wenn diese Termine frei werden.",
    formNote: "Kein Werbe-Abo. Nur eine Benachrichtigung pro Adresse für diese Suche.",
    submit: "Benachrichtigung aktivieren",
    sent: "Bitte prüfen Sie Ihr E-Mail-Postfach, um Ihre Benachrichtigung zu bestätigen.",
    tooMany: "Zu viele Anfragen. Bitte versuchen Sie es später erneut.",
    error: "Ein Fehler ist aufgetreten. Bitte versuchen Sie es später erneut.",
    loading: "Wird geladen…",
    confirmSubject: "Bestätigen Sie Ihre Benachrichtigung für den Zeitraum {debut} bis {fin}",
    confirmBody: "Guten Tag, bitte bestätigen Sie Ihre Adresse, um eine Benachrichtigung zu erhalten, wenn der gesamte Zeitraum frei wird. Für diese Suche erhalten Sie nur eine einzige Benachrichtigung.",
    confirmButton: "Meine Adresse bestätigen",
    unsubscribeLink: "Mit einem Klick abmelden",
    confirmNote: "Ohne Bestätigung wird keine E-Mail gesendet. Dieser Link meldet Sie für keinen Newsletter an.",
    confirmedTitle: "Benachrichtigung aktiviert",
    confirmedBody: "Für diese Suche erhalten Sie nur eine einzige Benachrichtigung.",
    alertSubject: "Vom {debut} bis {fin} sind Ihre Termine wieder verfügbar",
    alertBody: "Guten Tag, Sie können wieder für den gesamten gewünschten Zeitraum buchen. Es wird kein Platz reserviert. Dieser Link ist gültig bis {expiration}.",
    alertButton: "Verfügbarkeit ansehen",
    alertNote: "Dies ist die einzige Nachricht zu dieser Benachrichtigung. Ihre Daten zu dieser Benachrichtigung werden nach dem Versand gelöscht.",
    expiredTitle: "Dieser Link ist abgelaufen",
    expiredBody: "Dieser Link ist abgelaufen. Prüfen Sie im Kalender, ob Ihre Termine noch frei sind.",
    takenTitle: "Diese Termine sind nicht mehr frei",
    takenBody: "Diese Termine wurden gerade gebucht. Sie können eine neue Benachrichtigung anlegen.",
    viewCalendar: "Kalender ansehen",
    newAlert: "Neue Benachrichtigung anlegen",
    unsubscribedPill: "Abmeldung bestätigt",
    unsubscribedTitle: "Benachrichtigung gelöscht",
    unsubscribedBody: "Ihre Benachrichtigung wurde gelöscht. Für diese Suche erhalten Sie keine Nachrichten mehr.",
    noLogin: "Keine Anmeldung erforderlich.",
    backToSite: "Zurück zur Website",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type AvailabilityAlertTextKey = keyof (typeof AVAILABILITY_ALERT_TEXTS)["fr"];

export function alertText(locale: Locale, key: AvailabilityAlertTextKey, values: Record<string, string> = {}) {
  return Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    AVAILABILITY_ALERT_TEXTS[locale][key]
  );
}

const SERVICE_NAMES: Record<Locale, Record<PublicCalendarServiceType, string>> = {
  fr: { BOARDING: "Hébergement", DAY_CARE: "Garderie de jour", HOUSE_SITTING: "Garde à votre domicile" },
  en: { BOARDING: "Boarding", DAY_CARE: "Day care", HOUSE_SITTING: "Care at your home" },
  es: { BOARDING: "Alojamiento", DAY_CARE: "Guardería de día", HOUSE_SITTING: "Cuidado en su domicilio" },
  de: { BOARDING: "Übernachtung bei der Tiersitterin", DAY_CARE: "Tagesbetreuung", HOUSE_SITTING: "Betreuung bei Ihnen zu Hause" },
};

const SPECIES_NAMES: Record<Locale, { DOG: string; CAT: string }> = {
  fr: { DOG: "Chien", CAT: "Chat" },
  en: { DOG: "Dog", CAT: "Cat" },
  es: { DOG: "Perro", CAT: "Gato" },
  de: { DOG: "Hund", CAT: "Katze" },
};

export const alertServiceName = (serviceType: PublicCalendarServiceType, locale: Locale) => SERVICE_NAMES[locale][serviceType];

export function alertSpeciesName(species: AlertSpecies, locale: Locale) {
  const names = SPECIES_NAMES[locale];
  return species === "DOG_CAT" ? `${names.DOG} · ${names.CAT}` : names[species];
}

/** Animaux de la recherche : chien et chat, chat seul, sinon chien. */
export function alertSpeciesForPets(pets: readonly { species: string }[]): AlertSpecies {
  const dog = pets.some((pet) => pet.species === "DOG");
  const cat = pets.some((pet) => pet.species === "CAT");
  if (dog && cat) return "DOG_CAT";
  return cat ? "CAT" : "DOG";
}

/**
 * Dates d'une recherche dans la langue du client, chaque date d'un seul
 * tenant : début sans l'année si elle est la même que celle de la fin
 * (« 10 janv. » au « 12 janv. 2027 »). Une seule date si la plage tient en un jour.
 */
export function formatAlertDates(startDate: string, endDate: string, locale: Locale, month: "long" | "short" = "long") {
  const format = (dateKey: string, withYear: boolean) =>
    formatLetterDate(dateKeyToLocalDate(dateKey), BOOKING_DATE_LOCALES[locale], {
      day: "numeric",
      month,
      ...(withYear ? { year: "numeric" as const } : {}),
    }).replace(/[  ]/g, " ");
  return {
    debut: format(startDate, startDate.slice(0, 4) !== endDate.slice(0, 4)),
    fin: format(endDate, true),
    singleDay: startDate === endDate,
  };
}

/** « 10 janv. au 12 janv. 2027 », « 10 Jan to 12 Jan 2027 »… pour les récapitulatifs. */
export function formatAlertDateSpan(startDate: string, endDate: string, locale: Locale, month: "long" | "short" = "short") {
  const { debut, fin, singleDay } = formatAlertDates(startDate, endDate, locale, month);
  if (singleDay) return fin;
  return `${debut} → ${fin}`;
}

/** Fin de validité du lien, heure de Paris, dans la langue du client. */
export function formatAlertExpiration(date: Date, locale: Locale) {
  return new Intl.DateTimeFormat(BOOKING_DATE_LOCALES[locale], {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Paris",
  }).format(date);
}
