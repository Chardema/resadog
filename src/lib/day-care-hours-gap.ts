import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import type { RefundStatus } from "@prisma/client";
import { getBookingDateKeys } from "@/lib/booking-availability";
import { hasOtherServiceConflictInDb, lockCapacityDates } from "@/lib/booking-availability-server";
import { formatClockTime } from "@/lib/booking-locale-format";
import { planDayCareHoursChange } from "@/lib/day-care-hours-change";
import { prisma } from "@/lib/db/prisma";
import {
  getAppUrl,
  sendDayCareHoursGapEmail,
  sendDayCareHoursGapTeamEmail,
  type DayCareHoursGapEmailInput,
  type DayCareHoursGapEmailKind,
  type DayCareHoursGapTeamKind,
} from "@/lib/email";
import {
  getHoursGapDeadline,
  hoursGapCheckoutKey,
  HOURS_GAP_CHECKOUT_MAX_MINUTES,
  HOURS_GAP_CHECKOUT_MIN_MINUTES,
  HOURS_GAP_TYPE,
  HOURS_PROPOSAL_SYSTEM_NAME,
  isHoursGapCallAlert,
  isHoursGapMetadata,
  isHoursGapReminderDue,
} from "@/lib/day-care-hours-gap-rules";
import { getBookingStartsAt } from "@/lib/payment-plan";
import { stripe } from "@/lib/stripe/config";

// Garderie : écart de prix quand l'équipe allonge les horaires d'une garde
// confirmée (proposition validée, sections 1 et 3).
//
// Parcours : l'équipe propose (AWAITING_PAYMENT) → le client paie l'écart dans
// son espace client, par Stripe Checkout (PAID), ou refuse (REFUSED) ; sans
// paiement à la limite (veille de la garde, 20 h, Paris) : EXPIRED ; l'équipe
// peut annuler tant que rien n'est payé (CANCELLED).
//
// Garanties :
// - les horaires d'origine restent ceux de la réservation tant que l'écart
//   n'est pas payé ; seul le webhook (événement Stripe signé) applique les
//   nouveaux horaires et le nouveau prix, une seule fois (verrou sur la
//   réservation + passage conditionnel AWAITING_PAYMENT → PAID) ;
// - montant toujours lu en base et recalculé côté serveur, jamais reçu du
//   navigateur ;
// - une seule modification en attente par réservation (index unique partiel) ;
// - un paiement qui ne peut plus être appliqué (modification refusée, expirée
//   ou annulée, réservation changée, montant différent, hébergement accepté le
//   même jour) n'est jamais appliqué en silence : il est remboursé en entier et l'équipe est alertée ;
// - aucune tâche planifiée : expiration et relance sont constatées quand une
//   fiche est ouverte (client ou équipe), au chargement de « À faire » ou lors
//   d'une action ; c'est là aussi que partent les e-mails à l'équipe « délai
//   passé » (T3) et « moins de 24 h » (T4, une fois) ; moins de 24 h avant la
//   garde, pas de relance : « À faire » affiche l'alerte « Mégane appelle ».

export {
  getHoursGapDeadline,
  HOURS_GAP_CALL_ALERT_HOURS,
  isHoursGapCallAlert,
  getHoursGapProposalBlocker,
  hoursGapCheckoutKey,
  HOURS_GAP_CHECKOUT_MAX_MINUTES,
  HOURS_GAP_CHECKOUT_MIN_MINUTES,
  HOURS_GAP_DEADLINE_TIME,
  HOURS_GAP_REMINDER_AFTER_HOURS,
  HOURS_GAP_REMINDER_MIN_LEAD_HOURS,
  HOURS_GAP_TYPE,
  HOURS_PROPOSAL_SYSTEM_NAME,
  hoursProposalClosure,
  isHoursGapMetadata,
  isHoursGapReminderDue,
} from "@/lib/day-care-hours-gap-rules";

const SWEEP_LIMIT = 20;
const SYSTEM_NAME = HOURS_PROPOSAL_SYSTEM_NAME;
const MINUTE_MS = 60_000;

const toCents = (amount: number) => Math.round(amount * 100);
const toDateKey = (date: Date) => date.toISOString().slice(0, 10);
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

const petSelect = { id: true, name: true, species: true, age: true, birthDate: true } as const;

export const hoursProposalInclude = {
  booking: {
    include: {
      client: { select: { id: true, name: true, email: true, phone: true } },
      pets: { select: petSelect },
      pet: { select: petSelect },
      payment: { select: { status: true, stripeCustomerId: true } },
    },
  },
} as const;

export type HoursProposal = Prisma.BookingHoursProposalGetPayload<{ include: typeof hoursProposalInclude }>;

type ProposalClient = Pick<typeof prisma, "bookingHoursProposal">;

const petsOf = (booking: HoursProposal["booking"]) =>
  booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [];

// La réservation est-elle restée telle que la proposition l'a vue ?
function bookingMatches(proposal: HoursProposal) {
  const { booking } = proposal;
  return booking.status === "CONFIRMED"
    && booking.startTime === proposal.previousStartTime
    && booking.endTime === proposal.previousEndTime
    && toCents(booking.totalPrice) === proposal.previousTotalCents;
}

/** Modification en attente de paiement pour cette réservation (au plus une). */
export async function findAwaitingHoursProposal(client: ProposalClient, bookingId: string) {
  return client.bookingHoursProposal.findFirst({ where: { bookingId, status: "AWAITING_PAYMENT" } });
}

/** Dernière modification proposée d'une réservation du client (contrôle d'accès). */
export async function findClientHoursProposal(bookingId: string, userId: string) {
  return prisma.bookingHoursProposal.findFirst({
    where: { bookingId, booking: { clientId: userId } },
    include: hoursProposalInclude,
    orderBy: { createdAt: "desc" },
  });
}

// ---------------------------------------------------------------------------
// E-mails
// ---------------------------------------------------------------------------

export const hoursProposalPath = (bookingId: string) => `/dashboard/bookings/${encodeURIComponent(bookingId)}/hours`;

// Lien des e-mails : l'adresse du client préremplit la connexion (maquette
// H1-F). Elle est dans le fragment (#), jamais envoyé au serveur : le
// navigateur le garde à travers la redirection vers la connexion, qui le lit
// puis l'efface.
export const hoursProposalEmailUrl = (bookingId: string, email: string) =>
  getAppUrl(`${hoursProposalPath(bookingId)}#email=${encodeURIComponent(email)}`);

function clientEmailInput(proposal: HoursProposal): DayCareHoursGapEmailInput {
  const { booking } = proposal;
  return {
    clientName: booking.client.name || "",
    petName: petsOf(booking).map((pet) => pet.name).join(", "),
    startDate: toDateKey(booking.startDate),
    endDate: toDateKey(booking.endDate),
    before: { startTime: proposal.previousStartTime, endTime: proposal.previousEndTime, total: proposal.previousTotalCents / 100 },
    after: { startTime: proposal.newStartTime, endTime: proposal.newEndTime, total: proposal.newTotalCents / 100 },
    gap: proposal.gapCents / 100,
    deadlineAt: proposal.deadlineAt,
    accountUrl: hoursProposalEmailUrl(booking.id, booking.client.email),
    note: proposal.clientNote,
  };
}

const sendClientEmail = (kind: DayCareHoursGapEmailKind, proposal: HoursProposal, idempotencyKey: string) =>
  sendDayCareHoursGapEmail(kind, proposal.booking.client.email, clientEmailInput(proposal), proposal.clientLocale, idempotencyKey);

/**
 * Renvoi, par l'équipe, de la confirmation d'un écart payé dont le premier
 * envoi n'est pas parti (même contenu que l'e-mail « PAID »).
 */
export async function resendHoursGapPaidEmail(proposalId: string, idempotencyKey: string) {
  const proposal = await prisma.bookingHoursProposal.findUnique({ where: { id: proposalId }, include: hoursProposalInclude });
  if (!proposal || proposal.status !== "PAID") return null;
  return sendClientEmail("PAID", proposal, idempotencyKey);
}

// E-mails à l’équipe (maquette H6) : ni téléphone ni adresse du client.
function sendTeamEmail(kind: DayCareHoursGapTeamKind, proposal: HoursProposal, idempotencyKey: string, extra: { note?: string; receiptSent?: boolean } = {}) {
  const { startDate, endDate, petName, before, after, gap, deadlineAt } = clientEmailInput(proposal);
  return sendDayCareHoursGapTeamEmail(kind, {
    bookingId: proposal.booking.id,
    clientName: proposal.booking.client.name || "Le client",
    startDate, endDate, petName, before, after, gap, deadlineAt,
    ...extra,
  }, idempotencyKey);
}

// ---------------------------------------------------------------------------
// Proposition par l'équipe
// ---------------------------------------------------------------------------

export class HoursProposalPendingError extends Error {
  constructor() {
    super("Une modification attend déjà le paiement du client. Annulez-la avant d’en proposer une autre.");
    this.name = "HoursProposalPendingError";
  }
}

export const isAwaitingProposalConflict = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

type ProposeInput = {
  booking: { id: string; startDate: Date; totalPrice: number };
  plan: { before: { startTime: string; endTime: string }; after: { startTime: string; endTime: string; total: number } };
  user: { id: string; name: string };
  note: string | null;
};

/**
 * Crée la modification en attente (dans la transaction de la route, réservation
 * verrouillée). Ne touche ni aux horaires ni au prix de la réservation.
 */
export async function createHoursProposal(client: ProposalClient, input: ProposeInput) {
  const previousTotalCents = toCents(input.booking.totalPrice);
  const newTotalCents = toCents(input.plan.after.total);
  const gapCents = newTotalCents - previousTotalCents;
  if (gapCents <= 0) throw new Error(`Écart non positif (${gapCents}) pour ${input.booking.id}`);
  return client.bookingHoursProposal.create({
    data: {
      bookingId: input.booking.id,
      proposedById: input.user.id,
      proposedByName: input.user.name,
      previousStartTime: input.plan.before.startTime,
      previousEndTime: input.plan.before.endTime,
      newStartTime: input.plan.after.startTime,
      newEndTime: input.plan.after.endTime,
      previousTotalCents,
      newTotalCents,
      gapCents,
      clientNote: input.note,
      deadlineAt: getHoursGapDeadline(input.booking.startDate),
    },
  });
}

/** E-mail de proposition (lien vers l'espace client). Vrai si envoyé. */
export async function notifyHoursProposal(proposalId: string, now = new Date()) {
  const proposal = await prisma.bookingHoursProposal.findUnique({ where: { id: proposalId }, include: hoursProposalInclude });
  if (!proposal || proposal.status !== "AWAITING_PAYMENT") return false;
  const sent = await sendClientEmail("PROPOSED", proposal, `day-care-hours-gap-proposed-${proposal.id}`);
  if (!sent) return false;
  await prisma.bookingHoursProposal.updateMany({ where: { id: proposal.id, clientNotifiedAt: null }, data: { clientNotifiedAt: now } });
  return true;
}

// ---------------------------------------------------------------------------
// Session Checkout ouverte : expirée avant toute clôture
// ---------------------------------------------------------------------------

type CheckoutLock = "FREE" | "OPEN" | "COMPLETE";

async function releaseHoursGapCheckout(sessionId: string | null): Promise<CheckoutLock> {
  if (!sessionId) return "FREE";
  let session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.status === "open") {
    session = await stripe.checkout.sessions.expire(sessionId).catch(() => stripe.checkout.sessions.retrieve(sessionId));
  }
  if (session.status === "complete") return "COMPLETE";
  if (session.status === "open") return "OPEN";
  return "FREE";
}

export type HoursProposalCloseResult = "CLOSED" | "PAYMENT_IN_PROGRESS" | "BUSY" | "ALREADY_CLOSED";

type ClosedStatus = "REFUSED" | "EXPIRED" | "CANCELLED";

async function closeHoursProposal(
  proposal: HoursProposal,
  status: ClosedStatus,
  { now, byName, reason, team, client = null }: {
    now: Date;
    byName: string;
    reason: string;
    team: DayCareHoursGapTeamKind | null;
    // E-mail M4 au client (refus ou délai passé), s'il a reçu la proposition.
    client?: "REFUSED" | "EXPIRED" | null;
  }
): Promise<HoursProposalCloseResult> {
  // Une session payée (avant la limite) attend son webhook : on ne clôt pas.
  const lock = await releaseHoursGapCheckout(proposal.stripeCheckoutSessionId);
  if (lock === "COMPLETE") return "PAYMENT_IN_PROGRESS";
  if (lock === "OPEN") return "BUSY";

  const updated = await prisma.bookingHoursProposal.updateMany({
    // checkoutAttempt : une session ouverte entre-temps empêche la clôture.
    where: { id: proposal.id, status: "AWAITING_PAYMENT", checkoutAttempt: proposal.checkoutAttempt },
    data: {
      status,
      closedAt: now,
      closedByName: byName,
      closeReason: reason,
      ...(team ? { teamAttentionAt: now, teamAcknowledgedAt: null } : {}),
    },
  });
  if (updated.count !== 1) {
    const current = await prisma.bookingHoursProposal.findUnique({ where: { id: proposal.id }, select: { status: true } });
    return current?.status === "AWAITING_PAYMENT" ? "BUSY" : "ALREADY_CLOSED";
  }
  if (team) {
    try {
      await sendTeamEmail(team, proposal, `day-care-hours-gap-team-${status.toLowerCase()}-${proposal.id}`);
    } catch (error) {
      // « À faire » reste la trace : la clôture n'est pas annulée.
      console.error(`Information équipe (${status}) non envoyée pour ${proposal.id}:`, error);
    }
  }
  if (client && proposal.clientNotifiedAt) {
    try {
      await sendClientEmail(client, proposal, `day-care-hours-gap-${client.toLowerCase()}-${proposal.id}`);
    } catch (error) {
      // La fiche du client affiche déjà l'état : la clôture n'est pas annulée.
      console.error(`E-mail client (${status}) non envoyé pour ${proposal.id}:`, error);
    }
  }
  return "CLOSED";
}

// ---------------------------------------------------------------------------
// Expiration et relance, constatées à l'ouverture d'une fiche (aucun cron)
// ---------------------------------------------------------------------------

export type HoursProposalSettlement = "EXPIRED" | "CANCELLED" | "REMINDED" | "NONE";

/**
 * Alerte T4 à l’équipe (moins de 24 h avant la garde, écart non payé), une
 * seule fois. Non partie : retentée à la prochaine ouverture ; « À faire »
 * l’affiche de toute façon.
 */
async function sendHoursGapCallAlert(proposal: HoursProposal, now: Date) {
  const claimed = await prisma.bookingHoursProposal.updateMany({
    where: { id: proposal.id, status: "AWAITING_PAYMENT", teamCallAlertSentAt: null },
    data: { teamCallAlertSentAt: now },
  });
  if (claimed.count !== 1) return;
  let sent = false;
  try {
    sent = Boolean(await sendTeamEmail("CALL", proposal, `day-care-hours-gap-team-call-${proposal.id}`));
  } catch (error) {
    console.error(`Alerte équipe (moins de 24 h) non envoyée pour ${proposal.id}:`, error);
  }
  if (!sent) {
    await prisma.bookingHoursProposal.updateMany({ where: { id: proposal.id, teamCallAlertSentAt: now }, data: { teamCallAlertSentAt: null } });
  }
}

async function settleHoursProposal(proposal: HoursProposal, { now, remind }: { now: Date; remind: boolean }): Promise<HoursProposalSettlement> {
  if (!bookingMatches(proposal)) {
    // Réservation annulée ou horaires changés par un autre chemin : la
    // proposition n'a plus d'objet. L'équipe connaît déjà la cause.
    const result = await closeHoursProposal(proposal, "CANCELLED", {
      now, byName: SYSTEM_NAME, reason: "Réservation annulée ou modifiée avant le paiement de l’écart", team: null,
    });
    return result === "CLOSED" ? "CANCELLED" : "NONE";
  }
  if (now.getTime() >= proposal.deadlineAt.getTime()) {
    const result = await closeHoursProposal(proposal, "EXPIRED", {
      now, byName: SYSTEM_NAME, reason: "Écart non payé avant la limite (veille de la garde, 20 h)", team: "EXPIRED", client: "EXPIRED",
    });
    return result === "CLOSED" ? "EXPIRED" : "NONE";
  }
  const startsAt = getBookingStartsAt(proposal.booking.startDate, proposal.previousStartTime);
  if (isHoursGapCallAlert(proposal, startsAt, now)) {
    await sendHoursGapCallAlert(proposal, now);
    return "NONE";
  }
  if (!remind || !isHoursGapReminderDue(proposal, startsAt, now)) return "NONE";
  // Hébergement accepté le même jour : l'écart n'est pas payable, pas de relance.
  if (await hasOtherServiceConflictInDb(prisma, proposal.booking)) return "NONE";

  const claimed = await prisma.bookingHoursProposal.updateMany({
    where: { id: proposal.id, status: "AWAITING_PAYMENT", reminderSentAt: null },
    data: { reminderSentAt: now },
  });
  if (claimed.count !== 1) return "NONE";
  try {
    const sent = await sendClientEmail("REMINDER", proposal, `day-care-hours-gap-reminder-${proposal.id}`);
    if (!sent) throw new Error("e-mail de relance non envoyé");
  } catch (error) {
    // Relance non partie : elle sera retentée à la prochaine ouverture.
    await prisma.bookingHoursProposal.updateMany({ where: { id: proposal.id, reminderSentAt: now }, data: { reminderSentAt: null } });
    throw error;
  }
  return "REMINDED";
}

export type HoursProposalSweep = { expired: number; cancelled: number; reminded: number; errors: string[] };

/**
 * Passe sur les modifications en attente (toutes, d'une réservation ou d'un
 * client) : expiration, annulation si la réservation a changé, relance.
 * N'échoue jamais : les erreurs sont renvoyées et journalisées.
 */
export async function sweepHoursProposals({
  now = new Date(),
  bookingId,
  clientId,
  remind = true,
  limit = SWEEP_LIMIT,
}: { now?: Date; bookingId?: string; clientId?: string; remind?: boolean; limit?: number } = {}): Promise<HoursProposalSweep> {
  const sweep: HoursProposalSweep = { expired: 0, cancelled: 0, reminded: 0, errors: [] };
  let proposals: HoursProposal[];
  try {
    proposals = await prisma.bookingHoursProposal.findMany({
      where: {
        status: "AWAITING_PAYMENT",
        ...(bookingId ? { bookingId } : {}),
        ...(clientId ? { booking: { clientId } } : {}),
      },
      include: hoursProposalInclude,
      orderBy: { deadlineAt: "asc" },
      take: limit,
    });
  } catch (error) {
    console.error("Modifications d’horaires en attente illisibles :", error);
    return { ...sweep, errors: [errorMessage(error)] };
  }
  for (const proposal of proposals) {
    try {
      const outcome = await settleHoursProposal(proposal, { now, remind });
      if (outcome === "EXPIRED") sweep.expired++;
      if (outcome === "CANCELLED") sweep.cancelled++;
      if (outcome === "REMINDED") sweep.reminded++;
    } catch (error) {
      console.error(`Modification d’horaires ${proposal.id} : passage impossible`, error);
      sweep.errors.push(`${proposal.id}: ${errorMessage(error)}`);
    }
  }
  return sweep;
}

// ---------------------------------------------------------------------------
// Espace client : paiement et refus
// ---------------------------------------------------------------------------

export type HoursGapCheckoutResult =
  | { ok: true; url: string }
  | { ok: false; reason: "NOT_FOUND" | "CLOSED" | "PAID" | "IN_PROGRESS" | "TOO_LATE" | "BUSY" | "NOT_PAYABLE" };

const CHECKOUT_LOCALES = new Set(["fr", "en", "es", "de"]);

// Écart recalculé avec les règles de prix du site, depuis la réservation.
function recomputeGapCents(proposal: HoursProposal): number | null {
  const plan = planDayCareHoursChange(
    { ...proposal.booking, pets: petsOf(proposal.booking) },
    { startTime: proposal.newStartTime, endTime: proposal.newEndTime }
  );
  if (!plan.ok || plan.action !== "PROPOSE" || plan.after.total === null) return null;
  return toCents(plan.after.total) - toCents(proposal.booking.totalPrice);
}

async function loadProposal(id: string) {
  return prisma.bookingHoursProposal.findUnique({ where: { id }, include: hoursProposalInclude });
}

/**
 * Session Checkout de l'écart, créée depuis l'espace client connecté. Une
 * tentative = une clé d'idempotence Stripe stable (double clic, nouvel essai
 * réseau : même session). Une nouvelle tentative n'est ouverte qu'après
 * l'expiration de la session précédente.
 */
export async function createHoursGapCheckout(input: {
  bookingId: string;
  userId: string;
  returnBaseUrl: string;
  locale: string;
  now?: Date;
}): Promise<HoursGapCheckoutResult> {
  const now = input.now ?? new Date();
  await sweepHoursProposals({ now, bookingId: input.bookingId, clientId: input.userId, remind: false });

  let proposal = await findClientHoursProposal(input.bookingId, input.userId);
  if (!proposal) return { ok: false, reason: "NOT_FOUND" };
  if (proposal.status === "PAID") return { ok: false, reason: "PAID" };
  if (proposal.status !== "AWAITING_PAYMENT") return { ok: false, reason: "CLOSED" };

  const gapCents = recomputeGapCents(proposal);
  if (gapCents !== proposal.gapCents) {
    console.error(`Écart recalculé différent pour ${proposal.id} : ${gapCents} au lieu de ${proposal.gapCents}`);
    return { ok: false, reason: "NOT_PAYABLE" };
  }
  if (proposal.deadlineAt.getTime() - now.getTime() < HOURS_GAP_CHECKOUT_MIN_MINUTES * MINUTE_MS) {
    return { ok: false, reason: "TOO_LATE" };
  }
  // Le webhook n'appliquerait pas ce paiement : autant ne pas le proposer.
  if (await hasOtherServiceConflictInDb(prisma, proposal.booking)) {
    console.error(`Écart ${proposal.id} non payable : hébergement accepté le même jour`);
    return { ok: false, reason: "NOT_PAYABLE" };
  }

  if (proposal.stripeCheckoutSessionId) {
    const previous = await stripe.checkout.sessions.retrieve(proposal.stripeCheckoutSessionId);
    if (previous.status === "open" && previous.url) return { ok: true, url: previous.url };
    if (previous.status === "complete") return { ok: false, reason: "IN_PROGRESS" };
    await prisma.bookingHoursProposal.updateMany({
      where: { id: proposal.id, stripeCheckoutSessionId: previous.id },
      data: { stripeCheckoutSessionId: null, checkoutExpiresAt: null },
    });
    proposal = { ...proposal, stripeCheckoutSessionId: null, checkoutExpiresAt: null };
  }

  // Tentative en cours réutilisable tant que sa session peut encore vivre 30 min.
  const reusable = proposal.checkoutAttempt > 0 && proposal.checkoutExpiresAt
    && proposal.checkoutExpiresAt.getTime() - now.getTime() >= HOURS_GAP_CHECKOUT_MIN_MINUTES * MINUTE_MS;
  if (!reusable) {
    const expiresAt = new Date(Math.min(now.getTime() + HOURS_GAP_CHECKOUT_MAX_MINUTES * MINUTE_MS, proposal.deadlineAt.getTime()));
    await prisma.bookingHoursProposal.updateMany({
      where: { id: proposal.id, status: "AWAITING_PAYMENT", checkoutAttempt: proposal.checkoutAttempt },
      data: {
        checkoutAttempt: { increment: 1 },
        checkoutExpiresAt: expiresAt,
        stripeCheckoutSessionId: null,
        clientLocale: CHECKOUT_LOCALES.has(input.locale) ? input.locale : null,
      },
    });
    // Gagnée par cette requête ou par une requête concurrente : même tentative.
    const current = await loadProposal(proposal.id);
    if (!current || current.status !== "AWAITING_PAYMENT" || !current.checkoutExpiresAt) return { ok: false, reason: "BUSY" };
    proposal = current;
  }

  const attempt = proposal.checkoutAttempt;
  const expiresAt = proposal.checkoutExpiresAt!;
  const { booking } = proposal;
  const reference = `#${booking.id.slice(-8).toUpperCase()}`;
  const clock = (time: string) => formatClockTime(time, "fr");
  const description = `Écart de prix de la garderie ${reference} : ${clock(proposal.previousStartTime)} à ${clock(proposal.previousEndTime)} → ${clock(proposal.newStartTime)} à ${clock(proposal.newEndTime)}`;
  const metadata: Stripe.MetadataParam = {
    type: HOURS_GAP_TYPE,
    hoursProposalId: proposal.id,
    hoursBookingId: booking.id,
    attempt: String(attempt),
  };
  const returnPage = `${input.returnBaseUrl}${hoursProposalPath(booking.id)}`;
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      ...(booking.payment?.stripeCustomerId ? { customer: booking.payment.stripeCustomerId } : { customer_email: booking.client.email }),
      payment_method_types: ["card"],
      locale: (proposal.clientLocale ?? "auto") as Stripe.Checkout.SessionCreateParams.Locale,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "eur",
            // Montant lu en base, vérifié par recalcul ci-dessus.
            unit_amount: proposal.gapCents,
            product_data: { name: `Écart de prix de la garderie ${reference}`, description },
          },
        },
      ],
      payment_intent_data: { description, metadata },
      metadata,
      success_url: `${returnPage}?paid=1`,
      cancel_url: returnPage,
      expires_at: Math.floor(expiresAt.getTime() / 1000),
    },
    { idempotencyKey: hoursGapCheckoutKey(proposal.id, attempt) }
  );
  if (session.status === "complete") return { ok: false, reason: "IN_PROGRESS" };
  if (session.status !== "open" || !session.url) return { ok: false, reason: "BUSY" };

  const saved = await prisma.bookingHoursProposal.updateMany({
    where: { id: proposal.id, status: "AWAITING_PAYMENT", checkoutAttempt: attempt },
    data: { stripeCheckoutSessionId: session.id },
  });
  if (saved.count !== 1) {
    // Refusée, annulée ou expirée pendant la création : la session ne doit
    // pas rester payable.
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    return { ok: false, reason: "CLOSED" };
  }
  return { ok: true, url: session.url };
}

export type HoursProposalActionResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" | "CLOSED" | "PAID" | "IN_PROGRESS" | "BUSY" };

const closeResult = (result: HoursProposalCloseResult): HoursProposalActionResult =>
  result === "CLOSED" ? { ok: true }
    : result === "PAYMENT_IN_PROGRESS" ? { ok: false, reason: "IN_PROGRESS" }
    : result === "ALREADY_CLOSED" ? { ok: false, reason: "CLOSED" }
    : { ok: false, reason: "BUSY" };

/**
 * Refus par le client connecté : horaires d'origine conservés, équipe
 * prévenue, e-mail M4 dans la langue du site au moment du refus.
 */
export async function refuseHoursProposal(input: { bookingId: string; userId: string; locale?: string | null; now?: Date }): Promise<HoursProposalActionResult> {
  const now = input.now ?? new Date();
  await sweepHoursProposals({ now, bookingId: input.bookingId, clientId: input.userId, remind: false });
  let proposal = await findClientHoursProposal(input.bookingId, input.userId);
  if (!proposal) return { ok: false, reason: "NOT_FOUND" };
  if (proposal.status === "PAID") return { ok: false, reason: "PAID" };
  if (proposal.status !== "AWAITING_PAYMENT") return { ok: false, reason: "CLOSED" };
  if (input.locale && CHECKOUT_LOCALES.has(input.locale) && input.locale !== proposal.clientLocale) {
    await prisma.bookingHoursProposal.updateMany({ where: { id: proposal.id, status: "AWAITING_PAYMENT" }, data: { clientLocale: input.locale } });
    proposal = { ...proposal, clientLocale: input.locale };
  }
  return closeResult(await closeHoursProposal(proposal, "REFUSED", {
    now, byName: proposal.booking.client.name || proposal.booking.client.email, reason: "Refusée par le client", team: "REFUSED", client: "REFUSED",
  }));
}

/** Annulation par l'équipe tant que l'écart n'est pas payé. */
export async function cancelHoursProposal(input: { bookingId: string; userName: string; now?: Date }): Promise<HoursProposalActionResult> {
  const now = input.now ?? new Date();
  const proposal = await prisma.bookingHoursProposal.findFirst({
    where: { bookingId: input.bookingId, status: "AWAITING_PAYMENT" },
    include: hoursProposalInclude,
  });
  if (!proposal) return { ok: false, reason: "NOT_FOUND" };
  return closeResult(await closeHoursProposal(proposal, "CANCELLED", {
    now, byName: input.userName, reason: "Annulée par l’équipe", team: null,
  }));
}

// ---------------------------------------------------------------------------
// Webhook Stripe (seule source de vérité du paiement)
// ---------------------------------------------------------------------------

export type HoursGapSettlement = "APPLIED" | "DUPLICATE" | "LATE_REFUNDED" | "NOT_PAID" | "IGNORED";

const refundStatusOf = (status: string | null | undefined): RefundStatus =>
  status === "succeeded" ? "SUCCEEDED"
    : status === "failed" ? "FAILED"
    : status === "canceled" ? "CANCELED"
    : status === "requires_action" ? "REQUIRES_ACTION"
    : "PENDING";

const lateRefundKey = (proposalId: string, paymentIntentId: string) =>
  `day-care-hours-gap:${proposalId}:late-refund:${paymentIntentId}`;

/**
 * checkout.session.completed d'une session d'écart. Applique les nouveaux
 * horaires et le nouveau prix une seule fois. Un paiement qui ne peut plus
 * être appliqué est remboursé en entier (clé d'idempotence par paiement) et
 * signalé à l'équipe. Une erreur remonte pour que Stripe rejoue l'événement.
 */
export async function handleHoursGapCheckoutCompleted(
  session: Stripe.Checkout.Session,
  { now = new Date() }: { now?: Date } = {}
): Promise<HoursGapSettlement> {
  const proposalId = session.metadata?.hoursProposalId;
  if (!isHoursGapMetadata(session.metadata) || !proposalId) return "IGNORED";
  if (session.payment_status !== "paid") {
    console.warn(`Session d’écart ${session.id} terminée sans paiement (${session.payment_status})`);
    return "NOT_PAID";
  }
  const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntentId) throw new Error(`PaymentIntent absent de la session d’écart ${session.id}`);
  const amountCents = session.amount_total ?? 0;

  const located = await prisma.bookingHoursProposal.findUnique({ where: { id: proposalId }, select: { bookingId: true } });
  if (!located) {
    // Réservation supprimée entre-temps : rien à appliquer, on rembourse.
    console.error(`Modification ${proposalId} introuvable : paiement ${paymentIntentId} remboursé`);
    await stripe.refunds.create(
      { payment_intent: paymentIntentId, metadata: { type: HOURS_GAP_TYPE, hoursProposalId: proposalId } },
      { idempotencyKey: lateRefundKey(proposalId, paymentIntentId) }
    );
    return "LATE_REFUNDED";
  }

  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${located.bookingId} FOR UPDATE`;
    const proposal = await tx.bookingHoursProposal.findUnique({ where: { id: proposalId }, include: hoursProposalInclude });
    if (!proposal) throw new Error(`Modification ${proposalId} disparue pendant le paiement`);
    if (proposal.stripePaymentIntentId === paymentIntentId) return { kind: "DUPLICATE" as const, proposal };

    const amountOk = amountCents === proposal.gapCents && session.currency === "eur";
    const applicable = proposal.status === "AWAITING_PAYMENT" && amountOk && bookingMatches(proposal);
    let boardingSameDay = false;
    if (applicable) {
      // Mêmes verrous et même règle que l'acceptation : la proposition et un
      // hébergement du même jour peuvent dater d'avant cette règle.
      await lockCapacityDates(tx, proposal.booking.serviceType, getBookingDateKeys(proposal.booking));
      boardingSameDay = await hasOtherServiceConflictInDb(tx, proposal.booking);
    }
    if (applicable && !boardingSameDay) {
      const change = await tx.bookingHoursChange.create({
        data: {
          bookingId: proposal.bookingId,
          changedById: proposal.proposedById,
          changedByName: proposal.proposedByName,
          previousStartTime: proposal.previousStartTime,
          previousEndTime: proposal.previousEndTime,
          newStartTime: proposal.newStartTime,
          newEndTime: proposal.newEndTime,
          previousTotal: proposal.previousTotalCents / 100,
          newTotal: proposal.newTotalCents / 100,
          clientNote: proposal.clientNote,
        },
      });
      await tx.booking.update({
        where: { id: proposal.bookingId },
        data: { startTime: proposal.newStartTime, endTime: proposal.newEndTime, totalPrice: proposal.newTotalCents / 100 },
      });
      const paid = await tx.bookingHoursProposal.updateMany({
        where: { id: proposal.id, status: "AWAITING_PAYMENT" },
        data: {
          status: "PAID",
          stripePaymentIntentId: paymentIntentId,
          stripeCheckoutSessionId: session.id,
          amountPaidCents: amountCents,
          paidAt: now,
          hoursChangeId: change.id,
          teamAttentionAt: now,
          teamAcknowledgedAt: null,
        },
      });
      if (paid.count !== 1) throw new Error(`Modification ${proposal.id} changée pendant le paiement`);
      return { kind: "APPLIED" as const, proposal, changeId: change.id };
    }

    const reason = proposal.status !== "AWAITING_PAYMENT"
      ? `modification déjà ${proposal.status === "PAID" ? "payée (second paiement)" : proposal.status === "REFUSED" ? "refusée" : proposal.status === "EXPIRED" ? "expirée" : "annulée"}`
      : !amountOk
        ? `montant payé ${amountCents / 100} ${session.currency} au lieu de ${proposal.gapCents / 100} eur`
        : boardingSameDay
          ? "hébergement accepté le même jour (arrivée et départ compris)"
          : "réservation annulée ou modifiée avant le paiement";
    if (proposal.latePaymentIntentId !== paymentIntentId) {
      await tx.bookingHoursProposal.update({
        where: { id: proposal.id },
        data: {
          // Premier paiement tardif conservé ; les suivants sont remboursés aussi.
          ...(proposal.latePaymentIntentId ? {} : { latePaymentIntentId: paymentIntentId, lateAmountCents: amountCents }),
          teamAttentionAt: now,
          teamAcknowledgedAt: null,
          ...(proposal.status === "AWAITING_PAYMENT"
            ? { status: "CANCELLED", closedAt: now, closedByName: SYSTEM_NAME, closeReason: `Paiement non appliqué : ${reason}` }
            : {}),
        },
      });
    }
    return { kind: "LATE" as const, proposal, reason };
  });

  if (outcome.kind === "DUPLICATE") return "DUPLICATE";

  if (outcome.kind === "APPLIED") {
    const { proposal, changeId } = outcome;
    let receiptSent = false;
    try {
      receiptSent = Boolean(await sendClientEmail("PAID", proposal, `day-care-hours-gap-paid-${proposal.id}`));
      if (receiptSent) await prisma.bookingHoursChange.update({ where: { id: changeId }, data: { clientNotifiedAt: now } });
    } catch (error) {
      console.error(`Confirmation d’écart payé non envoyée pour ${proposal.id}:`, error);
    }
    try {
      await sendTeamEmail("PAID", proposal, `day-care-hours-gap-team-paid-${proposal.id}`, { receiptSent });
    } catch (error) {
      console.error(`Information équipe (écart payé) non envoyée pour ${proposal.id}:`, error);
    }
    return "APPLIED";
  }

  const { proposal, reason } = outcome;
  let refund: Stripe.Refund;
  try {
    refund = await stripe.refunds.create(
      { payment_intent: paymentIntentId, metadata: { type: HOURS_GAP_TYPE, hoursProposalId: proposal.id, bookingId: proposal.bookingId } },
      { idempotencyKey: lateRefundKey(proposal.id, paymentIntentId) }
    );
  } catch (error) {
    await prisma.bookingHoursProposal.updateMany({
      where: { id: proposal.id, latePaymentIntentId: paymentIntentId },
      data: { lateRefundStatus: "FAILED" },
    });
    await sendTeamEmail("REFUND_FAILED", proposal, `day-care-hours-gap-refund-failed-${paymentIntentId}`, { note: `${reason} ; ${errorMessage(error)}` })
      .catch((emailError) => console.error("Alerte de remboursement non envoyée :", emailError));
    throw error;
  }
  await prisma.bookingHoursProposal.updateMany({
    where: { id: proposal.id, latePaymentIntentId: paymentIntentId },
    data: { lateRefundId: refund.id, lateRefundStatus: refundStatusOf(refund.status) },
  });
  console.error(`Paiement d’écart ${paymentIntentId} non appliqué (${reason}) : remboursé (${refund.id})`);
  await sendTeamEmail("LATE_PAYMENT", proposal, `day-care-hours-gap-late-${paymentIntentId}`, { note: `${reason} ; remboursement ${refund.status}` });
  return "LATE_REFUNDED";
}

/** checkout.session.expired : libère la session pour une nouvelle tentative. */
export async function handleHoursGapCheckoutExpired(session: Pick<Stripe.Checkout.Session, "id" | "metadata">) {
  const proposalId = session.metadata?.hoursProposalId;
  if (!proposalId) return;
  await prisma.bookingHoursProposal.updateMany({
    where: { id: proposalId, stripeCheckoutSessionId: session.id, status: "AWAITING_PAYMENT" },
    data: { stripeCheckoutSessionId: null, checkoutExpiresAt: null },
  });
}

/** refund.* d'un remboursement d'écart tardif : suivi et alerte en cas d'échec. */
export async function handleHoursGapRefundChanged(refund: Stripe.Refund) {
  const proposalId = refund.metadata?.hoursProposalId;
  if (!proposalId) return;
  const status = refundStatusOf(refund.status);
  await prisma.bookingHoursProposal.updateMany({
    where: { id: proposalId, OR: [{ lateRefundId: refund.id }, { lateRefundId: null }] },
    data: { lateRefundId: refund.id, lateRefundStatus: status },
  });
  if (status !== "FAILED" && status !== "CANCELED") return;
  await prisma.bookingHoursProposal.updateMany({
    where: { id: proposalId },
    data: { teamAttentionAt: new Date(), teamAcknowledgedAt: null },
  });
  const proposal = await loadProposal(proposalId);
  if (!proposal) return;
  await sendTeamEmail("REFUND_FAILED", proposal, `day-care-hours-gap-refund-failed-${refund.id}`, { note: refund.failure_reason || `remboursement ${refund.status}` });
}

// ---------------------------------------------------------------------------
// « À faire » de l'équipe
// ---------------------------------------------------------------------------

/** Début de la garde (premier jour, heure de dépôt d'origine). */
export const hoursProposalStartsAt = (proposal: Pick<HoursProposal, "booking" | "previousStartTime">) =>
  getBookingStartsAt(proposal.booking.startDate, proposal.previousStartTime);

/** Alerte « Mégane appelle » : en attente, garde dans moins de 24 h. */
export const needsHoursProposalCall = (proposal: HoursProposal, now: Date) =>
  isHoursGapCallAlert(proposal, hoursProposalStartsAt(proposal), now);

export async function listHoursProposalTodo() {
  return prisma.bookingHoursProposal.findMany({
    where: { teamAttentionAt: { not: null }, teamAcknowledgedAt: null },
    include: hoursProposalInclude,
    orderBy: { teamAttentionAt: "desc" },
    take: 50,
  });
}

export async function acknowledgeHoursProposalTodo(id: string, now = new Date()) {
  const updated = await prisma.bookingHoursProposal.updateMany({
    where: { id, teamAttentionAt: { not: null }, teamAcknowledgedAt: null },
    data: { teamAcknowledgedAt: now },
  });
  return updated.count === 1;
}
