import type Stripe from "stripe";
import { addCalendarDays, parisAppointment } from "@/lib/booking-dates";
import { formatClockTime } from "@/lib/booking-locale-format";

// Garderie, écart de prix : règles pures (délais, relance, conditions), sans
// base ni Stripe. Utilisées par day-care-hours-gap.ts et check:payments.

export const HOURS_GAP_TYPE = "day_care_hours_gap";
export const HOURS_GAP_DEADLINE_TIME = "20:00";
export const HOURS_GAP_REMINDER_AFTER_HOURS = 24;
export const HOURS_GAP_REMINDER_MIN_LEAD_HOURS = 36;
// Moins de 24 h avant la garde sans paiement : pas de relance, Mégane appelle.
export const HOURS_GAP_CALL_ALERT_HOURS = 24;
// Stripe : une session Checkout vit entre 30 min et 24 h.
export const HOURS_GAP_CHECKOUT_MIN_MINUTES = 31;
export const HOURS_GAP_CHECKOUT_MAX_MINUTES = 23 * 60;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const isHoursGapMetadata = (metadata: Stripe.Metadata | null | undefined) =>
  metadata?.type === HOURS_GAP_TYPE;

export const hoursGapCheckoutKey = (proposalId: string, attempt: number) =>
  `day-care-hours-gap:${proposalId}:checkout:${attempt}`;

const toDateKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Date et heure de Paris pour l’équipe, heure au format du site :
 * « 6 déc., 11 h 15 » (court) ou « vendredi 11 décembre, 20 h » (long).
 */
export function formatParisDateTime(value: Date | string, style: "short" | "long" = "short") {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
    ...(style === "long" ? { weekday: "long", month: "long" } : { month: "short" }),
    day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  const day = style === "long" ? `${parts.weekday} ${parts.day} ${parts.month}` : `${parts.day} ${parts.month}`;
  return `${day}, ${formatClockTime(`${parts.hour}:${parts.minute}`, "fr")}`;
}

// ---------------------------------------------------------------------------
// Règles pures (délais, relance)
// ---------------------------------------------------------------------------

/** Limite de paiement : veille du premier jour de garde, 20 h (heure de Paris). */
export function getHoursGapDeadline(startDate: Date | string): Date {
  const key = typeof startDate === "string" ? startDate.slice(0, 10) : toDateKey(startDate);
  const deadline = parisAppointment(addCalendarDays(key, -1), HOURS_GAP_DEADLINE_TIME);
  if (!deadline) throw new Error(`Limite de paiement impossible à calculer pour ${key}`);
  return deadline;
}

type ReminderInput = {
  status: string;
  clientNotifiedAt: Date | null;
  reminderSentAt: Date | null;
  deadlineAt: Date;
};

/**
 * Relance unique : au moins 24 h après l'e-mail de proposition, seulement si
 * la garde commence dans plus de 36 h à ce moment, avant la limite.
 */
export function isHoursGapReminderDue(proposal: ReminderInput, startsAt: Date, now: Date) {
  if (proposal.status !== "AWAITING_PAYMENT" || !proposal.clientNotifiedAt || proposal.reminderSentAt) return false;
  const time = now.getTime();
  if (time >= proposal.deadlineAt.getTime()) return false;
  if (time - proposal.clientNotifiedAt.getTime() < HOURS_GAP_REMINDER_AFTER_HOURS * HOUR_MS) return false;
  return startsAt.getTime() - time > HOURS_GAP_REMINDER_MIN_LEAD_HOURS * HOUR_MS;
}

/**
 * Alerte « Mégane appelle » de « À faire » : modification toujours en attente
 * alors que la garde commence dans moins de 24 h (aucune relance n'est faite).
 */
export function isHoursGapCallAlert(proposal: { status: string }, startsAt: Date, now: Date) {
  if (proposal.status !== "AWAITING_PAYMENT") return false;
  return startsAt.getTime() - now.getTime() < HOURS_GAP_CALL_ALERT_HOURS * HOUR_MS;
}

type ProposalBlockerInput = {
  paymentPlan: string;
  startDate: Date;
  payment: { status: string } | null;
};

/** Raison de ne pas proposer d'écart à payer, ou null. */
export function getHoursGapProposalBlocker(booking: ProposalBlockerInput, now: Date): string | null {
  if (booking.paymentPlan !== "FULL") {
    return "Paiement en deux fois : la modification avec un écart à payer n’est pas encore possible. Les horaires ne changent pas.";
  }
  if (booking.payment?.status !== "SUCCEEDED") {
    return "Le paiement de la réservation n’est pas encaissé : la modification avec un écart à payer n’est pas possible. Les horaires ne changent pas.";
  }
  const deadline = getHoursGapDeadline(booking.startDate);
  if (deadline.getTime() - now.getTime() < HOURS_GAP_CHECKOUT_MIN_MINUTES * MINUTE_MS) {
    return "Trop tard pour un paiement en ligne (limite : la veille de la garde à 20 h). Les horaires ne changent pas : prévenez le client par téléphone.";
  }
  return null;
}

// Nom de clôture des modifications fermées par le site (délai passé,
// réservation annulée ou horaires changés par un autre chemin).
export const HOURS_PROPOSAL_SYSTEM_NAME = "Système";

type ClosedProposalInput = { status: string; closedByName: string | null; previousStartTime: string; previousEndTime: string };

/**
 * Fiche du client : Mégane a-t-elle retiré la modification (la garde reste
 * confirmée), et les horaires d’origine sont-ils encore ceux de la réservation ?
 * Une modification fermée par le site parce que la garde est annulée n’est pas
 * « retirée par Mégane ».
 */
export function hoursProposalClosure(proposal: ClosedProposalInput, booking: { status: string; startTime: string | null; endTime: string | null }) {
  return {
    cancelledBySitter: proposal.status === "CANCELLED" && proposal.closedByName !== HOURS_PROPOSAL_SYSTEM_NAME,
    originalValid: booking.status === "CONFIRMED"
      && booking.startTime === proposal.previousStartTime
      && booking.endTime === proposal.previousEndTime,
  };
}
