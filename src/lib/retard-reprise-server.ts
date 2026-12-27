import type { LatePickupConsent, LatePickupFee, Prisma } from "@prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/db/prisma";
import { sendLatePickupEmail } from "@/lib/email";
import type { LatePickupReminder } from "@/lib/booking-attendance";
import type { Locale } from "@/lib/i18n-core";
import { LATE_PICKUP_CLAUSE_ARCHIVE } from "@/lib/legal-late-pickup";
import {
  calculateLatePickup,
  getLatePickupCap,
  getLatePickupDates,
  isLatePickupEnabled,
  isLatePickupLegalVersion,
  isLatePickupService,
  isOverlappingPickup,
  isSamePickup,
  LATE_PICKUP_CAP_CENTS,
  resolveLatePickupTimes,
  shareLatePickup,
  type LatePickupCap,
  type LatePickupInput,
  type LatePickupPeriod,
} from "@/lib/retard-reprise";
import { getLatePickupConsentText, getLatePickupEmailContent, isLatePickupLocale } from "@/lib/retard-reprise-texts";
import { stripe } from "@/lib/stripe/config";

// Retard à la reprise, côté serveur : accord et carte de la réservation, débit
// décidé par l'équipe, offre, vérification et e-mail. Rien n'est lu ni écrit
// ici tant que le réglage est éteint (sauf l'issue d'un débit déjà lancé et la
// protection des réservations décidées contre la suppression).

const METADATA_TYPE = "late_pickup_fee";
const EMAIL_LOCK_MS = 2 * 60_000;
// Au-delà, un débit introuvable chez Stripe n'a jamais été créé (l'API de
// l'équipe est coupée à 60 s).
const LOST_CHARGE_MS = 10 * 60_000;

export const isLatePickupMetadata = (metadata: Stripe.Metadata | null | undefined) => metadata?.type === METADATA_TYPE;

export class LatePickupError extends Error {
  constructor(message: string, readonly status = 409, readonly code = "LATE_PICKUP_REVIEW") {
    super(message);
  }
}

const isCap = (value: unknown): value is LatePickupCap => typeof value === "string" && Object.hasOwn(LATE_PICKUP_CAP_CENTS, value);

// --- Accord donné à la réservation -----------------------------------------

type ConsentBooking = { id: string; serviceType: string; pets: { species: string }[]; pet?: { species: string } | null };

/** Accord à enregistrer, null si la prestation n'est pas concernée, "MISSING" sans accord valable. */
export function readLatePickupConsent(booking: ConsentBooking, body: unknown) {
  if (!isLatePickupEnabled() || !isLatePickupService(booking.serviceType)) return null;
  const cap = getLatePickupCap(booking.pets.length ? booking.pets : booking.pet ? [booking.pet] : []);
  // Autre animal : aucun plafond prévu, donc ni case ni supplément.
  if (!cap) return null;
  const consent = body as { accepted?: unknown; locale?: unknown; cap?: unknown } | null | undefined;
  // Le plafond affiché doit être celui de la réservation : jamais un accord sur un autre montant.
  if (consent?.accepted !== true || !isLatePickupLocale(consent.locale) || consent.cap !== cap) return "MISSING" as const;
  return { cap, locale: consent.locale };
}

/** Preuve de l'accord. La carte est remise à zéro : seul le paiement à venir la donne. */
export async function saveLatePickupConsent(
  bookingId: string,
  consent: { cap: LatePickupCap; locale: Locale },
  { legalVersion, acceptedAt }: { legalVersion: string; acceptedAt: string }
) {
  const data = {
    locale: consent.locale,
    consentText: getLatePickupConsentText(consent.cap, consent.locale),
    clauseText: LATE_PICKUP_CLAUSE_ARCHIVE,
    legalVersion,
    cap: consent.cap,
    acceptedAt: new Date(acceptedAt),
    stripeCustomerId: null,
    stripePaymentMethodId: null,
    cardLast4: null,
  };
  await prisma.latePickupConsent.upsert({ where: { bookingId }, update: data, create: { bookingId, ...data } });
}

/** Carte du paiement de la réservation, rattachée à son accord (sans accord : rien). */
export async function storeLatePickupCard(paymentIntentId: string, bookingIds: string[]) {
  const consents = await prisma.latePickupConsent.findMany({
    where: { bookingId: { in: bookingIds }, stripePaymentMethodId: null },
    select: { id: true },
  });
  if (!consents.length) return null;
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["payment_method"] });
  const method = intent.payment_method;
  const stripeCustomerId = typeof intent.customer === "string" ? intent.customer : intent.customer?.id;
  if (!method || !stripeCustomerId) return null;
  const card = {
    stripeCustomerId,
    stripePaymentMethodId: typeof method === "string" ? method : method.id,
    cardLast4: typeof method === "string" ? null : method.card?.last4 ?? null,
  };
  await prisma.latePickupConsent.updateMany({ where: { id: { in: consents.map(({ id }) => id) } }, data: card });
  return card;
}

/** Accords valables pour le rappel de la veille. Une panne ne bloque jamais les rappels. */
export async function getLatePickupReminders(bookingIds: string[]) {
  const reminders = new Map<string, LatePickupReminder>();
  try {
    const consents = await prisma.latePickupConsent.findMany({
      where: { bookingId: { in: bookingIds } },
      select: { bookingId: true, cap: true, locale: true, legalVersion: true },
    });
    for (const { bookingId, cap, locale, legalVersion } of consents) {
      if (isLatePickupLegalVersion(legalVersion) && isCap(cap) && isLatePickupLocale(locale)) reminders.set(bookingId, { cap, locale });
    }
  } catch (error) {
    console.error("Accords du retard à la reprise non lus pour les rappels :", error);
  }
  return reminders;
}

// --- Suppression d'une réservation -------------------------------------------

export const LATE_PICKUP_DELETE_ERROR =
  "Suppression impossible : une décision de supplément de retard est enregistrée pour cette réservation. Elle doit être conservée avec son accord.";

/**
 * Réservations portant une décision (débit, refus ou offre) : jamais supprimées,
 * même réglage éteint. La base le refuse aussi (ON DELETE RESTRICT). À lire hors
 * transaction : avant la migration, la table manque et il n'y a rien à protéger.
 */
export async function findLatePickupDecidedBookings(where: Prisma.LatePickupFeeWhereInput) {
  try {
    const fees = await prisma.latePickupFee.findMany({ where, select: { bookingId: true }, distinct: ["bookingId"] });
    return fees.map(({ bookingId }) => bookingId);
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2021") return [];
    throw error;
  }
}

// --- Calcul montré à l'équipe -----------------------------------------------

export type LatePickupDecisionInput = LatePickupInput & { agreedNote?: string | null };

const formatDay = (dateKey: string) => dateKey.split("-").reverse().join("/");

const loadBooking = (bookingId: string) =>
  prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true, clientId: true, status: true, serviceType: true, startDate: true, endDate: true, endTime: true,
      client: { select: { name: true, email: true, phone: true } },
      pets: { select: { name: true } },
      pet: { select: { name: true } },
      payment: { select: { stripePaymentId: true } },
      latePickupConsent: true,
      latePickupFees: true,
      hoursProposals: { where: { status: "AWAITING_PAYMENT" }, select: { id: true } },
    },
  });
type LatePickupBooking = NonNullable<Awaited<ReturnType<typeof loadBooking>>>;

const petNamesOf = (booking: LatePickupBooking) =>
  booking.pets.length ? booking.pets.map(({ name }) => name) : booking.pet?.name ? [booking.pet.name] : [];

async function requireBooking(bookingId: string) {
  const booking = await loadBooking(bookingId);
  if (!booking) throw new LatePickupError("Réservation introuvable", 404, "NOT_FOUND");
  return booking;
}

/** Pourquoi le barème ne s'applique pas ; null s'il s'applique. */
function getBlockingReason(booking: LatePickupBooking) {
  if (!isLatePickupService(booking.serviceType)) return "Supplément réservé à la garderie et à l’hébergement.";
  const consent = booking.latePickupConsent;
  if (!consent) return "Aucun accord de retard pour cette réservation : aucun supplément possible.";
  if (!isLatePickupLegalVersion(consent.legalVersion) || !isCap(consent.cap)) return "Version des conditions douteuse : aucun supplément possible.";
  if (!["CONFIRMED", "IN_PROGRESS", "COMPLETED"].includes(booking.status)) return "Réservation non confirmée ou annulée : aucun supplément possible.";
  if (booking.hoursProposals.length) return "Calcul suspendu, à examiner. Un changement d’horaires attend son paiement.";
  return null;
}

const summarizeFee = (fee: LatePickupFee) => ({
  pickupDate: fee.pickupDate,
  status: fee.status,
  amountCents: fee.amountCents,
  decidedByName: fee.decidedByName,
  decidedAt: fee.decidedAt.toISOString(),
  emailSent: Boolean(fee.emailSentAt),
});

export async function getLatePickupState(bookingId: string) {
  const booking = await requireBooking(bookingId);
  return {
    petNames: petNamesOf(booking),
    clientName: booking.client.name,
    clientPhone: booking.client.phone,
    expectedTime: booking.endTime,
    pickupDates: getLatePickupDates(booking),
    blocked: getBlockingReason(booking),
    fees: booking.latePickupFees.map(summarizeFee),
  };
}

/** Après un report ou plusieurs jours de garderie : une seule décision par reprise réelle. */
function requireSinglePickup(fees: LatePickupFee[], pickupDate: string, times: LatePickupPeriod) {
  const other = fees.find((fee) => fee.pickupDate !== pickupDate && isOverlappingPickup(fee, times));
  if (other) throw new LatePickupError(`Ce retard est déjà traité avec la reprise du ${formatDay(other.pickupDate)} de cette réservation.`);
}

function calculate(booking: LatePickupBooking, input: LatePickupDecisionInput, now: Date) {
  const blocked = getBlockingReason(booking);
  if (blocked) throw new LatePickupError(blocked);
  if ((input.agreedDate || input.agreedTime) && !input.agreedNote?.trim()) {
    throw new LatePickupError("Précisez le report convenu ou la période déjà réglée.", 400);
  }
  const times = resolveLatePickupTimes(booking, input, now);
  if ("error" in times) throw new LatePickupError(times.error);
  requireSinglePickup(booking.latePickupFees, input.pickupDate, times);
  const consent = booking.latePickupConsent!;
  const cap = consent.cap as LatePickupCap;
  return { times, consent, cap, calculation: calculateLatePickup(times.expectedAt, times.actualAt, cap) };
}

/** Carte de l'accord ; relue dans le paiement de la réservation si le webhook l'a manquée. */
async function resolveCard(booking: LatePickupBooking, consent: LatePickupConsent) {
  if (consent.stripePaymentMethodId && consent.stripeCustomerId) return consent;
  if (!booking.payment?.stripePaymentId) return null;
  try {
    return await storeLatePickupCard(booking.payment.stripePaymentId, [booking.id]);
  } catch (error) {
    console.error("Carte du retard à la reprise non relue :", booking.id, error);
    return null;
  }
}

type SharedPickup = { id: string; clientId: string };

/**
 * Décisions de la même reprise réelle sur les autres réservations du client,
 * en garderie comme en hébergement (un seul lieu). Le jour prévu à la
 * réservation ne suffit pas : un report a pu le déplacer.
 */
async function findSharedFees(db: Prisma.TransactionClient, booking: SharedPickup, period: LatePickupPeriod) {
  const fees = await db.latePickupFee.findMany({
    where: { bookingId: { not: booking.id }, booking: { clientId: booking.clientId } },
  });
  return fees.filter((fee) => isSamePickup(fee, period)).map((fee) => ({ ...fee, cap: fee.cap as LatePickupCap }));
}

/** Calcul seul : rien n'est débité ni enregistré. */
export async function previewLatePickup(bookingId: string, input: LatePickupDecisionInput, now = new Date()) {
  const booking = await requireBooking(bookingId);
  const { times, consent, cap, calculation } = calculate(booking, input, now);
  const shared = shareLatePickup(calculation, cap, await findSharedFees(prisma, booking, times));
  const card = shared.amountCents ? await resolveCard(booking, consent) : null;
  return {
    ...shared,
    expectedDate: times.expectedDate,
    expectedTime: times.expectedTime,
    hasCard: Boolean(card),
    cardLast4: card?.cardLast4 ?? null,
  };
}

// --- Décision : une seule par réservation et reprise --------------------------
//
// Toutes les décisions d'un client partagent un verrou (après un report, le jour
// prévu ne dit plus quelles reprises sont communes) : le montant dû est recalculé
// et la décision écrite sous ce verrou, avant tout appel à Stripe.

type Actor = { id: string; name?: string | null };

const feeKey = (bookingId: string, pickupDate: string) => ({ bookingId_pickupDate: { bookingId, pickupDate } });

const requireFee = async (bookingId: string, pickupDate: string) => {
  const fee = await prisma.latePickupFee.findUnique({ where: feeKey(bookingId, pickupDate) });
  if (!fee) throw new LatePickupError("Aucune décision enregistrée pour cette reprise.", 404, "NOT_FOUND");
  return fee;
};

const NO_FEE = "Aucun supplément : les 15 premières minutes sont gratuites.";
const TO_VERIFY = "Ne relancez pas le débit. Vérifiez d’abord le paiement.";
const SHARED_TO_VERIFY = "Un paiement refusé pour cette reprise, sur une autre réservation du client, n’est pas encore fermé. Vérifiez-le d’abord.";

function requireAmount({ amountCents, alreadyCents, alreadyWaived }: ReturnType<typeof shareLatePickup>) {
  if (amountCents) return;
  if (alreadyWaived) throw new LatePickupError("Supplément déjà offert pour cette reprise, sur une autre réservation du client.");
  if (alreadyCents) throw new LatePickupError("Supplément déjà compté pour cette reprise, sur une autre réservation du client.");
  throw new LatePickupError(NO_FEE);
}

const withPickupLock = <T>(booking: SharedPickup, run: (tx: Prisma.TransactionClient) => Promise<T>) =>
  prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`late-pickup:${booking.clientId}`}, 0))`;
    return run(tx);
  });

/**
 * Paiements refusés de la même reprise : fermés chez Stripe avant toute autre
 * décision, sinon ils pourraient encore aboutir en plus. Renvoie les décisions
 * dont le paiement est définitivement annulé.
 */
async function closeSharedRefusals(booking: SharedPickup, period: LatePickupPeriod) {
  const closed = new Set<string>();
  for (const fee of await findSharedFees(prisma, booking, period)) {
    if (fee.status !== "REFUSED" || !fee.stripePaymentIntentId) continue;
    let intent: Stripe.PaymentIntent;
    try {
      intent = await closeIntent(fee.stripePaymentIntentId);
    } catch (error) {
      console.error("Paiement refusé du retard à la reprise non fermé :", fee.id, error);
      throw new LatePickupError(SHARED_TO_VERIFY, 409, "TO_VERIFY");
    }
    if (intent.status === "canceled") closed.add(fee.id);
    else await settleLatePickupIntent(intent);
  }
  return closed;
}

/** Vrai si cet appel a créé la décision ; faux si elle existait déjà (double clic). */
async function createDecision(
  booking: LatePickupBooking,
  input: LatePickupDecisionInput,
  { times, cap, calculation }: ReturnType<typeof calculate>,
  actor: Actor,
  status: "PROCESSING" | "WAIVED",
  now: Date,
  expectedAmountCents?: number
) {
  const { pickupDate } = input;
  const closed = await closeSharedRefusals(booking, times);
  return withPickupLock(booking, async (tx) => {
    const own = await tx.latePickupFee.findMany({ where: { bookingId: booking.id } });
    if (own.some((fee) => fee.pickupDate === pickupDate)) return false;
    requireSinglePickup(own, pickupDate, times);
    const others = await findSharedFees(tx, booking, times);
    if (others.some((fee) => fee.status === "REFUSED" && fee.stripePaymentIntentId && !closed.has(fee.id))) {
      throw new LatePickupError(SHARED_TO_VERIFY, 409, "TO_VERIFY");
    }
    const shared = shareLatePickup(calculation, cap, others);
    requireAmount(shared);
    if (expectedAmountCents !== undefined && shared.amountCents !== expectedAmountCents) {
      throw new LatePickupError("Le montant a changé. Vérifiez à nouveau le calcul.", 409, "AMOUNT_CHANGED");
    }
    const { count } = await tx.latePickupFee.createMany({
      data: [{
        bookingId: booking.id,
        pickupDate,
        expectedAt: times.expectedAt,
        actualAt: times.actualAt,
        agreedNote: input.agreedNote?.trim() || null,
        billableMinutes: shared.billableMinutes,
        startedHours: shared.startedHours,
        grossCents: shared.grossCents,
        amountCents: status === "WAIVED" ? 0 : shared.amountCents,
        cap: shared.cap,
        status,
        decidedById: actor.id,
        decidedByName: actor.name ?? null,
        decidedAt: now,
      }],
      skipDuplicates: true,
    });
    return count === 1;
  });
}

/** Débit validé par l'équipe. Une décision déjà prise est renvoyée telle quelle. */
export async function chargeLatePickup(
  bookingId: string,
  input: LatePickupDecisionInput & { expectedAmountCents: number },
  actor: Actor,
  now = new Date()
) {
  const booking = await requireBooking(bookingId);
  const existing = booking.latePickupFees.find((fee) => fee.pickupDate === input.pickupDate);
  if (existing) return summarizeFee(existing);
  const result = calculate(booking, input, now);
  if (!result.calculation.amountCents) throw new LatePickupError(NO_FEE);
  const card = await resolveCard(booking, result.consent);
  if (!card?.stripePaymentMethodId || !card.stripeCustomerId) {
    throw new LatePickupError("Carte absente. Aucun débit effectué.", 409, "CARD_MISSING");
  }

  const created = await createDecision(booking, input, result, actor, "PROCESSING", now, input.expectedAmountCents);
  const fee = await requireFee(bookingId, input.pickupDate);
  if (!created) return summarizeFee(fee);

  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe.paymentIntents.create(
      {
        amount: fee.amountCents,
        currency: "eur",
        customer: card.stripeCustomerId,
        payment_method: card.stripePaymentMethodId,
        payment_method_types: ["card"],
        off_session: true,
        confirm: true,
        description: `Retard à la reprise du ${formatDay(input.pickupDate)}, réservation #${bookingId.slice(-8).toUpperCase()}`,
        // Jamais « bookingId » : ce débit ne touche ni la réservation ni son paiement.
        metadata: { type: METADATA_TYPE, latePickupFeeId: fee.id, latePickupBookingId: bookingId },
      },
      { idempotencyKey: `late-pickup:${bookingId}:${input.pickupDate}` }
    );
  } catch (error) {
    const stripeError = error as { type?: string; code?: string; decline_code?: string; payment_intent?: { id: string } };
    if (stripeError?.type === "StripeCardError" || stripeError?.type === "StripeInvalidRequestError") {
      await refuse(fee.id, stripeError.decline_code || stripeError.code || "refused", stripeError.payment_intent?.id);
    } else {
      // Issue inconnue (réseau, API) : la décision reste en attente, à vérifier.
      // Jamais de second débit à l'aveugle.
      console.error("Débit du retard à la reprise incertain :", fee.id, error);
    }
    return summarizeFee(await requireFee(bookingId, input.pickupDate));
  }
  await settleLatePickupIntent(intent);
  return summarizeFee(await requireFee(bookingId, input.pickupDate));
}

/**
 * Supplément offert : plus aucun débit possible pour cette reprise. Après un
 * débit refusé, le jour de reprise suffit (le calcul est déjà enregistré).
 */
export async function waiveLatePickup(bookingId: string, input: LatePickupDecisionInput | { pickupDate: string }, actor: Actor, now = new Date()) {
  const booking = await requireBooking(bookingId);
  let fee = booking.latePickupFees.find((item) => item.pickupDate === input.pickupDate);
  if (!fee) {
    if (!("actualTime" in input)) throw new LatePickupError("Aucune décision enregistrée pour cette reprise.", 404, "NOT_FOUND");
    const result = calculate(booking, input, now);
    if (!result.calculation.amountCents) throw new LatePickupError(NO_FEE);
    await createDecision(booking, input, result, actor, "WAIVED", now);
    fee = await requireFee(bookingId, input.pickupDate);
  }
  if (fee.status === "PROCESSING") {
    throw new LatePickupError(TO_VERIFY, 409, "TO_VERIFY");
  }
  if (fee.status === "REFUSED") {
    // Le paiement refusé est fermé avant d'offrir : il ne doit plus pouvoir aboutir.
    if (fee.stripePaymentIntentId) {
      const intent = await closeIntent(fee.stripePaymentIntentId);
      if (intent.status !== "canceled") {
        await settleLatePickupIntent(intent);
        return summarizeFee(await requireFee(bookingId, input.pickupDate));
      }
    }
    const { id, expectedAt, actualAt } = fee;
    const cap = fee.cap as LatePickupCap;
    await withPickupLock(booking, async (tx) => {
      // Rien à offrir si le supplément est entièrement compté sur l'autre réservation.
      requireAmount(shareLatePickup(calculateLatePickup(expectedAt, actualAt, cap), cap, await findSharedFees(tx, booking, { expectedAt, actualAt })));
      await tx.latePickupFee.updateMany({
        where: { id, status: "REFUSED" },
        data: { status: "WAIVED", amountCents: 0, decidedById: actor.id, decidedByName: actor.name ?? null, decidedAt: now },
      });
    });
  }
  await deliverLatePickupEmail(fee.id);
  return summarizeFee(await requireFee(bookingId, input.pickupDate));
}

/** Débit incertain : lecture chez Stripe, jamais de nouveau débit. */
export async function verifyLatePickup(bookingId: string, pickupDate: string, now = new Date()) {
  const fee = await requireFee(bookingId, pickupDate);
  if (fee.status !== "PROCESSING") return summarizeFee(fee);
  const consent = await prisma.latePickupConsent.findUnique({ where: { bookingId } });
  let intent: Stripe.PaymentIntent | undefined;
  if (fee.stripePaymentIntentId) {
    intent = await stripe.paymentIntents.retrieve(fee.stripePaymentIntentId);
  } else if (consent?.stripeCustomerId) {
    // Toutes les pages sont lues avant de conclure que le débit n'existe pas.
    let page: Stripe.ApiList<Stripe.PaymentIntent> | undefined;
    do {
      page = await stripe.paymentIntents.list({
        customer: consent.stripeCustomerId,
        created: { gte: Math.floor(fee.decidedAt.getTime() / 1000) - 60 },
        limit: 100,
        ...(page ? { starting_after: page.data.at(-1)!.id } : {}),
      });
      intent = page.data.find(({ metadata }) => metadata.latePickupFeeId === fee.id);
    } while (!intent && page.has_more && page.data.length);
    if (!intent && !page.has_more && now.getTime() - fee.decidedAt.getTime() > LOST_CHARGE_MS) {
      await refuse(fee.id, "not_found");
    }
  }
  if (intent) await settleLatePickupIntent(intent);
  return summarizeFee(await requireFee(bookingId, pickupDate));
}

export async function resendLatePickupEmail(bookingId: string, pickupDate: string) {
  const fee = await requireFee(bookingId, pickupDate);
  await deliverLatePickupEmail(fee.id);
  return summarizeFee(await requireFee(bookingId, pickupDate));
}

// --- Issue du débit (réponse de Stripe, vérification ou webhook) ---------------

/** Ferme un paiement non abouti ; renvoie son état réel si Stripe refuse de l'annuler. */
async function closeIntent(paymentIntentId: string) {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (["succeeded", "processing", "canceled"].includes(intent.status)) return intent;
  return stripe.paymentIntents.cancel(paymentIntentId);
}

async function refuse(feeId: string, failureCode: string, paymentIntentId?: string) {
  const { count } = await prisma.latePickupFee.updateMany({
    where: { id: feeId, status: "PROCESSING" },
    data: { status: "REFUSED", failureCode, ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}) },
  });
  if (!count || !paymentIntentId) return;
  try {
    await closeIntent(paymentIntentId);
  } catch (error) {
    console.error("Paiement refusé du retard à la reprise non fermé :", feeId, error);
  }
}

export async function settleLatePickupIntent(intent: Stripe.PaymentIntent) {
  const feeId = intent.metadata.latePickupFeeId;
  if (!feeId) return;
  if (intent.status === "processing") {
    await prisma.latePickupFee.updateMany({ where: { id: feeId, status: "PROCESSING" }, data: { stripePaymentIntentId: intent.id } });
    return;
  }
  if (intent.status !== "succeeded") {
    await refuse(feeId, intent.last_payment_error?.decline_code || intent.last_payment_error?.code || intent.status, intent.id);
    return;
  }
  // Un débit confirmé l'emporte sur un refus reçu avant lui, jamais sur une offre.
  const { count } = await prisma.latePickupFee.updateMany({
    where: { id: feeId, status: { in: ["PROCESSING", "REFUSED"] }, amountCents: intent.amount_received },
    data: { status: "CHARGED", stripePaymentIntentId: intent.id, failureCode: null, chargedAt: new Date() },
  });
  if (!count) {
    const fee = await prisma.latePickupFee.findUnique({ where: { id: feeId } });
    if (fee?.status !== "CHARGED" || fee.stripePaymentIntentId !== intent.id) {
      console.error("Débit du retard à la reprise à examiner (décision ou montant différent) :", feeId, intent.id);
      return;
    }
  }
  await deliverLatePickupEmail(feeId);
}

// --- E-mail : un seul, après débit confirmé ou supplément offert ----------------

const parisClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const parisDateTime = (at: Date) => parisClock.format(at).split(" ") as [string, string];

/** Un échec d'envoi est journalisé et peut être renvoyé ; il ne touche jamais au paiement. */
export async function deliverLatePickupEmail(feeId: string) {
  try {
    const now = new Date();
    const { count } = await prisma.latePickupFee.updateMany({
      where: {
        id: feeId,
        status: { in: ["CHARGED", "WAIVED"] },
        emailSentAt: null,
        OR: [{ emailLockedUntil: null }, { emailLockedUntil: { lt: now } }],
      },
      data: { emailLockedUntil: new Date(now.getTime() + EMAIL_LOCK_MS) },
    });
    if (!count) return;
    let sent = false;
    try {
      const fee = await prisma.latePickupFee.findUniqueOrThrow({
        where: { id: feeId },
        include: {
          booking: {
            select: {
              id: true, clientId: true,
              client: { select: { name: true, email: true } },
              pets: { select: { name: true } },
              pet: { select: { name: true } },
              latePickupConsent: { select: { locale: true } },
            },
          },
        },
      });
      const { booking } = fee;
      const cap = fee.cap as LatePickupCap;
      const locale = booking.latePickupConsent?.locale;
      const [expectedDate, expectedTime] = parisDateTime(fee.expectedAt);
      const [actualDate, actualTime] = parisDateTime(fee.actualAt);
      const outcome = fee.status === "CHARGED" ? "CHARGED" : "WAIVED";
      const safeLocale = isLatePickupLocale(locale) ? locale : "fr";
      const calculation = calculateLatePickup(fee.expectedAt, fee.actualAt, cap);
      // Part déjà comptée sur l'autre réservation. Le débit enregistré la donne ;
      // pour une offre (0 €), elle est relue et ne peut plus augmenter.
      const alreadyCents = outcome === "CHARGED"
        ? calculation.amountCents - fee.amountCents
        : shareLatePickup(calculation, cap, (await findSharedFees(prisma, booking, fee)).filter(({ status }) => status !== "WAIVED")).alreadyCents;
      const content = getLatePickupEmailContent({
        ...calculation,
        ...(outcome === "CHARGED" ? { amountCents: fee.amountCents } : {}),
        alreadyCents,
        locale: safeLocale,
        cap,
        petNames: booking.pets.length ? booking.pets.map(({ name }) => name) : booking.pet?.name ? [booking.pet.name] : [],
        pickupDate: fee.pickupDate,
        expectedDate, expectedTime, actualDate, actualTime,
        outcome,
        clientName: booking.client.name,
      });
      // Null hors production : rien n'est parti, l'envoi n'est donc pas marqué.
      sent = Boolean(await sendLatePickupEmail({ id: fee.id, to: booking.client.email, locale: safeLocale, outcome, content }));
    } finally {
      await prisma.latePickupFee.update({
        where: { id: feeId },
        data: { emailLockedUntil: null, ...(sent ? { emailSentAt: new Date() } : {}) },
      });
    }
  } catch (error) {
    console.error("E-mail du retard à la reprise non envoyé :", feeId, error);
  }
}
