import { formatLetterDate } from "@/lib/booking-locale-format";

/**
 * Écran « à faire aujourd'hui » de l'équipe (lot 3, R1 de la spec 09).
 * Règles pures, sans accès à la base : textes T2 à T5, tri des demandes,
 * motifs de refus T9. Textes en français seul, comme l'espace équipe.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// T4 : fin de carte connue et à moins de 48 h, ou demande de plus de 5 jours.
export const URGENT_CARD_HOURS = 48;
export const URGENT_REQUEST_AGE_DAYS = 5;
// Durée de réservation de la carte quand Stripe ne l'a pas donnée (T2, T28).
export const ESTIMATED_CARD_HOLD_DAYS = 7;

export const TODAY_TEXTS = {
  heading: "À faire aujourd’hui",
  toAnswer: "À répondre",
  today: "Aujourd’hui",
  toFollow: "À suivre",
  nothingToDo: "Rien à faire aujourd’hui.",
  urgentKnown: "Il reste moins de 48 h pour répondre.",
  urgentOld: "Demande de plus de 5 jours. Répondez vite.",
  wholeDay: "journée entière",
} as const;

// T9 : motifs de refus, envoyés au client tels quels (cancellationReason).
// Liste validée par Christopher le 17/12. « Autre » demande un texte libre,
// qui est alors envoyé à la place du mot « Autre ».
export const REFUSAL_OTHER = "Autre";
export const REFUSAL_REASONS = [
  "Dates indisponibles",
  "Dossier incomplet",
  "Je ne peux pas accueillir cet animal",
  REFUSAL_OTHER,
] as const;

/** Motif écrit dans cancellationReason ; null tant qu'il manque. */
export function getRefusalReason(choice: string, otherText: string) {
  if (!(REFUSAL_REASONS as readonly string[]).includes(choice)) return null;
  if (choice !== REFUSAL_OTHER) return choice;
  const text = otherText.trim();
  return text ? text.slice(0, 500) : null;
}

export type TodayRequestTiming = {
  createdAt: Date;
  authorizationExpiresAt: Date | null;
};

const parisDate = (date: Date) =>
  formatLetterDate(date, "fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" });

const parisTime = (date: Date) =>
  new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris" }).format(date);

// Dates de garde : clés de calendrier stockées à minuit UTC.
export const formatStayDate = (date: Date) =>
  formatLetterDate(date, "fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });

export const formatTodayHeading = (now: Date) =>
  formatLetterDate(now, "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

export function formatEuros(amount: number) {
  return amount.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** T2 : fin de réservation de la carte, ou date de la demande. */
export function getCardHoldText(request: TodayRequestTiming) {
  if (request.authorizationExpiresAt) {
    return `Carte réservée jusqu’au ${parisDate(request.authorizationExpiresAt)} à ${parisTime(request.authorizationExpiresAt)}`;
  }
  return `Demande du ${parisDate(request.createdAt)}. Carte réservée environ ${ESTIMATED_CARD_HOLD_DAYS} jours.`;
}

/** T4 : texte d'urgence, ou null si la demande n'est pas urgente. */
export function getUrgencyText(request: TodayRequestTiming, now: Date) {
  if (request.authorizationExpiresAt) {
    return request.authorizationExpiresAt.getTime() - now.getTime() < URGENT_CARD_HOURS * HOUR_MS
      ? TODAY_TEXTS.urgentKnown
      : null;
  }
  return now.getTime() - request.createdAt.getTime() > URGENT_REQUEST_AGE_DAYS * DAY_MS
    ? TODAY_TEXTS.urgentOld
    : null;
}

// Fin de carte connue, sinon estimée à 7 jours après la demande : trier sur
// cette date range les demandes de la fin de carte la plus proche à la plus
// lointaine, et de la plus ancienne à la plus récente quand elle est inconnue.
const cardHoldEnd = (request: TodayRequestTiming) =>
  request.authorizationExpiresAt?.getTime() ?? request.createdAt.getTime() + ESTIMATED_CARD_HOLD_DAYS * DAY_MS;

/** Tri de « À répondre » : lignes urgentes en tête, puis fin de carte la plus proche. */
export function sortRequestsToAnswer<T extends TodayRequestTiming>(requests: T[], now: Date) {
  return [...requests].sort((a, b) => {
    const urgent = Number(getUrgencyText(b, now) !== null) - Number(getUrgencyText(a, now) !== null);
    if (urgent !== 0) return urgent;
    return cardHoldEnd(a) - cardHoldEnd(b) || a.createdAt.getTime() - b.createdAt.getTime();
  });
}

export type AcceptAmount =
  | { plan: "FULL"; now: number }
  | { plan: "DEPOSIT_BALANCE"; now: number; balance: number };

/**
 * Montant de T5, lu sur le paiement enregistré, sans recalcul. Paiement en
 * deux fois : acompte et solde enregistrés à la demande. Sinon, le montant
 * réservé sur la carte (ou le prix de la demande s'il manque).
 */
export function getAcceptAmount(booking: {
  paymentPlan: string;
  totalPrice: number;
  depositAmount: number | null;
  balanceAmount: number | null;
  payment: { amount: number } | null;
}): AcceptAmount {
  if (booking.paymentPlan === "DEPOSIT_BALANCE" && booking.depositAmount !== null && booking.balanceAmount !== null) {
    return { plan: "DEPOSIT_BALANCE", now: booking.depositAmount, balance: booking.balanceAmount };
  }
  return { plan: "FULL", now: booking.payment?.amount ?? booking.totalPrice };
}

const sameDay = (start: Date, end: Date) => start.toISOString().slice(0, 10) === end.toISOString().slice(0, 10);

/** Dates d'une garde : « le {date} » pour un seul jour, sinon « du {début} au {fin} » (T5, E2). */
export function formatStayDates(startDate: Date, endDate: Date) {
  return sameDay(startDate, endDate)
    ? `le ${formatStayDate(startDate)}`
    : `du ${formatStayDate(startDate)} au ${formatStayDate(endDate)}`;
}

/** T5 : confirmation d'acceptation, en une fois ou en deux fois. */
export function getAcceptConfirmationText(input: {
  clientName: string;
  petNames: string;
  startDate: Date;
  endDate: Date;
  amount: AcceptAmount;
}) {
  const question = `Accepter la demande de ${input.clientName} pour ${input.petNames}, ${formatStayDates(input.startDate, input.endDate)} ?`;
  if (input.amount.plan === "DEPOSIT_BALANCE") {
    return `${question} ${formatEuros(input.amount.now)} € sont débités maintenant. Le solde de ${formatEuros(input.amount.balance)} € sera prélevé 7 jours avant le début.`;
  }
  return `${question} ${formatEuros(input.amount.now)} € sont débités maintenant.`;
}

/** Dates et heures d'une garde ; sans heure : « journée entière ». */
export function formatStay(input: { startDate: Date; endDate: Date; startTime: string | null; endTime: string | null }) {
  const start = formatStayDate(input.startDate);
  const end = formatStayDate(input.endDate);
  if (!input.startTime && !input.endTime) {
    return sameDay(input.startDate, input.endDate)
      ? `${start}, ${TODAY_TEXTS.wholeDay}`
      : `du ${start} au ${end}, ${TODAY_TEXTS.wholeDay}`;
  }
  if (sameDay(input.startDate, input.endDate)) {
    return `${start}, de ${input.startTime ?? "?"} à ${input.endTime ?? "?"}`;
  }
  const at = (time: string | null) => (time ? ` à ${time}` : "");
  return `du ${start}${at(input.startTime)} au ${end}${at(input.endTime)}`;
}

/** Étiquette d'état T29 d'une demande en attente. */
export type DossierTag = "ADDRESS" | "TO_COMPLETE" | "COMPLETE";
export const DOSSIER_TAG_LABELS: Record<DossierTag, string> = {
  ADDRESS: "Adresse à confirmer",
  TO_COMPLETE: "Dossier à compléter",
  COMPLETE: "Dossier complet",
};
