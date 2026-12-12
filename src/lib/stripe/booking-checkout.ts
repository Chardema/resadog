import type { Booking, Payment } from "@prisma/client";
import type Stripe from "stripe";
import { readCheckoutDepositRecord, readDepositPlanTerms, toStripeCents } from "@/lib/checkout-payment-plan";
import { prisma } from "@/lib/db/prisma";
import { stripe } from "@/lib/stripe/config";

type CheckoutBooking = Pick<Booking, "id" | "clientId" | "status" | "totalPrice"> & { payment: Payment | null };

export class BookingCheckoutError extends Error {
  constructor(public readonly statusCode: 409 | 502 = 409) {
    super("Aucune autorisation Stripe n'est rattachée à cette réservation");
  }
}

function stripeId(value: string | { id: string } | null) {
  return typeof value === "string" ? value : value?.id;
}

function matchesBooking(metadata: Stripe.Metadata | null, booking: CheckoutBooking) {
  return (metadata?.bookingIds ?? metadata?.bookingId) === booking.id
    && metadata?.userId === booking.clientId && !metadata?.type;
}

export function validBookingIntent(booking: CheckoutBooking, intent: Stripe.PaymentIntent, cancelling = false) {
  const payment = booking.payment;
  if (!payment || !intent.id || !matchesBooking(intent.metadata, booking)
    || (payment.stripePaymentId && payment.stripePaymentId !== intent.id)
    || (payment.stripeCustomerId && payment.stripeCustomerId !== stripeId(intent.customer))
    || intent.capture_method !== "manual" || intent.currency !== payment.currency
    || intent.amount <= 0 || intent.amount !== toStripeCents(payment.amount)
    || (payment.status !== "PROCESSING" && payment.status !== "SUCCEEDED"
      && !(payment.status === "PENDING" && !payment.stripePaymentId)
      // Un ancien échec n'efface pas l'autorisation valide de ce PaymentIntent.
      && !(payment.status === "FAILED" && payment.stripePaymentId === intent.id))
    || payment.stripeRefundId || payment.refundStatus) return false;

  if (intent.status === "canceled") return cancelling && !payment.capturedAmount && payment.status !== "SUCCEEDED";
  if (intent.status === "requires_capture") {
    return payment.status !== "SUCCEEDED" && intent.amount_capturable === intent.amount;
  }
  const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
  return intent.status === "succeeded" && intent.amount_received === intent.amount
    && !charge?.amount_refunded && !charge?.disputed;
}

// Les anciens paiements groupés (plusieurs réservations, une virgule dans
// bookingIds) ne sont plus réconciliés : ils relèvent d'un traitement manuel.
export function isSharedPayment(metadata: Stripe.Metadata | null | undefined) {
  return Boolean(metadata?.bookingIds?.includes(","));
}

export function logSharedPayment(objectId: string) {
  console.warn(`Stripe ${objectId} : paiement groupé, traitement manuel`);
}

// Une seule publication de l'identifiant, du mandat et de la carte. Ni une
// ancienne session ni un rejeu ne peuvent remplacer un paiement déjà rattaché.
// Le webhook rattache aussi l'empreinte d'une session remplacée, et son rejeu
// complète le plan d'un rattachement interrompu (même session, même PaymentIntent).
export async function recordBookingCheckout(
  session: Stripe.Checkout.Session,
  bookingId: string,
  intentId: string,
  intent?: Stripe.PaymentIntent,
  webhook = false,
) {
  const clientId = session.metadata?.userId;
  if (!clientId || !session.id || !intentId || session.mode !== "payment") throw new BookingCheckoutError();
  const record = readCheckoutDepositRecord(session.metadata);
  if (record && session.amount_total !== toStripeCents(record.terms.depositAmount)) {
    throw new BookingCheckoutError();
  }
  const method = record
    ? stripeId((intent ?? await stripe.paymentIntents.retrieve(intentId)).payment_method)
    : null;
  if (record && !method) throw new Error(`Carte absente du PaymentIntent ${intentId} (plan acompte)`);

  await prisma.$transaction(async tx => {
    const linked = await tx.payment.updateMany({
      where: {
        bookingId,
        ...(webhook
          ? { OR: [{ stripePaymentId: null }, { stripePaymentId: intentId, stripeCheckoutSessionId: session.id }] }
          : { stripeCheckoutSessionId: session.id, stripePaymentId: null }),
        status: { in: intent?.status === "succeeded" ? ["PENDING", "PROCESSING", "SUCCEEDED"] : ["PENDING", "PROCESSING"] },
        booking: { is: { clientId, status: { in: ["PENDING", "ACCEPTING", "CONFIRMED", "CANCELLING"] } } },
      },
      data: {
        stripePaymentId: intentId,
        stripeCheckoutSessionId: session.id,
        stripeCustomerId: stripeId(session.customer),
        ...(method && { stripePaymentMethodId: method }),
        ...(intent?.status === "succeeded"
          ? { status: "SUCCEEDED", capturedAmount: intent.amount_received / 100, paidAt: new Date() }
          : { status: "PROCESSING" }),
      },
    });
    if (linked.count !== 1) return;

    await tx.checkoutAttempt.updateMany({
      where: { bookingId, stripeSessionId: session.id },
      data: { status: "COMPLETED" },
    });
    if (record) {
      await tx.booking.updateMany({
        where: { id: bookingId },
        data: {
          paymentPlan: "DEPOSIT_BALANCE",
          depositAmount: record.terms.depositAmount,
          balanceAmount: record.terms.balanceAmount,
          balanceDueAt: record.balanceDueAt,
          mandateAcceptedAt: record.mandateAcceptedAt,
          mandateLegalVersion: record.mandateLegalVersion,
        },
      });
    }
    const promoCode = session.metadata?.promoCode;
    if (promoCode) {
      const redeemed = await tx.booking.updateMany({
        where: { id: bookingId, couponRedeemedAt: null },
        data: { couponRedeemedAt: new Date() },
      });
      if (redeemed.count) {
        await tx.coupon.updateMany({
          where: { code: promoCode.toUpperCase(), isActive: true },
          data: { currentUses: { increment: redeemed.count } },
        });
      }
    }
  });
}

// Après l'attente éventuelle du verrou Booking, relire la session publiée
// par la transaction Checkout qui vient de se terminer.
export async function assertCancellationCheckoutUnchanged(booking: CheckoutBooking) {
  if (booking.payment?.stripePaymentId) return;
  const current = await prisma.booking.findUnique({
    where: { id: booking.id },
    select: { payment: { select: { id: true, stripePaymentId: true, stripeCheckoutSessionId: true } } },
  });
  if (!current || current.payment?.id !== booking.payment?.id || current.payment?.stripePaymentId
    || current.payment?.stripeCheckoutSessionId !== booking.payment?.stripeCheckoutSessionId) {
    throw new BookingCheckoutError();
  }
}

// Toutes les lectures réseau précèdent la transaction. Un autre appel ou le
// webhook peut gagner la course : relire alors le même paiement et son plan.
export async function reconcileBookingCheckout<T extends CheckoutBooking>(
  booking: T,
  action: "reconcile" | "cancel-client" | "cancel-team" | "cleanup" | "checkout" = "reconcile",
): Promise<T> {
  const cancelling = action === "cancel-client" || action === "cancel-team";
  const payment = booking.payment;
  if (!payment || payment.stripePaymentId) return booking;
  const sessionId = payment.stripeCheckoutSessionId;
  if (!sessionId) {
    if (payment.status === "PROCESSING") throw new BookingCheckoutError();
    return booking;
  }

  let session: Stripe.Checkout.Session;
  let intent: Stripe.PaymentIntent;
  try {
    const retrieve = () => stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] });
    const checkSession = (value: Stripe.Checkout.Session) => {
      if (value.id !== sessionId || value.mode !== "payment" || !matchesBooking(value.metadata, booking)
        || (payment.stripeCustomerId && stripeId(value.customer) !== payment.stripeCustomerId)
        || value.amount_total !== toStripeCents(payment.amount) || value.currency !== payment.currency) {
        throw new BookingCheckoutError();
      }
    };
    session = await retrieve();
    checkSession(session);
    // Avant une nouvelle session, l'ancienne ne doit plus pouvoir aboutir.
    if ((cancelling || action === "checkout") && session.status === "open") {
      // Si Checkout s'est terminé pendant l'expiration, traiter son empreinte.
      session = await stripe.checkout.sessions.expire(sessionId).catch(retrieve);
      checkSession(session);
    }
    // Une empreinte expirée chez Stripe n'empêche pas une nouvelle session.
    if (((action !== "reconcile" && session.status === "expired") || (action === "checkout" && session.status === "complete"))
      && !payment.capturedAmount && payment.status !== "SUCCEEDED") {
      if (!session.payment_intent) return booking;
      const expiredIntent = typeof session.payment_intent === "string"
        ? await stripe.paymentIntents.retrieve(session.payment_intent) : session.payment_intent;
      if (expiredIntent.status === "canceled" && !expiredIntent.amount_received) return booking;
    }
    if (session.status !== "complete" || !session.payment_intent) throw new BookingCheckoutError();
    intent = typeof session.payment_intent === "string"
      ? await stripe.paymentIntents.retrieve(session.payment_intent, { expand: ["latest_charge"] })
      : session.payment_intent;
  } catch (error) {
    if (error instanceof BookingCheckoutError) throw error;
    throw new BookingCheckoutError(502);
  }
  // Montant dû par la réservation (acompte du plan ou total), pas seulement le paiement local.
  const terms = readDepositPlanTerms(session.metadata);
  const dueCents = terms ? toStripeCents(terms.depositAmount) : toStripeCents(booking.totalPrice);
  if (intent.id !== stripeId(session.payment_intent)
    || toStripeCents(payment.amount) !== dueCents
    || (terms && toStripeCents(terms.depositAmount) + toStripeCents(terms.balanceAmount) !== toStripeCents(booking.totalPrice))
    || intent.metadata?.paymentPlan !== session.metadata?.paymentPlan
    || !validBookingIntent(booking, intent, cancelling)) {
    throw new BookingCheckoutError();
  }
  await recordBookingCheckout(session, booking.id, intent.id, intent);
  const current = await prisma.booking.findUnique({ where: { id: booking.id }, include: { payment: true } });
  if (!current || current.status !== booking.status || current.clientId !== booking.clientId
    || current.payment?.stripePaymentId !== intent.id || current.payment.stripeCheckoutSessionId !== sessionId) {
    throw new BookingCheckoutError();
  }
  return { ...booking, ...current };
}
