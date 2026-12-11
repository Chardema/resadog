import type { Payment } from "@prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/db/prisma";
import { stripe } from "@/lib/stripe/config";
import { readCheckoutDepositRecord } from "@/lib/checkout-payment-plan";

// Rattachement de l'empreinte bancaire (PaymentIntent en capture manuelle) à
// la demande. Le webhook checkout.session.completed n'est plus la seule voie :
// l'acceptation et les annulations relisent la session Checkout chez Stripe
// quand l'identifiant manque. Les deux voies passent par la même écriture,
// idempotente, pour qu'un webhook en retard, en double ou concurrent ne
// change rien à un état déjà rattrapé.

export function getBookingIds(metadata: Stripe.Metadata | null | undefined): string[] {
  if (!metadata) return [];
  if (metadata.bookingIds) return metadata.bookingIds.split(",");
  if (metadata.bookingId) return [metadata.bookingId];
  return [];
}

/**
 * Enregistre une session Checkout de réservation terminée : PaymentIntent,
 * plan acompte (le cas échéant) et coupon. Ne remplace jamais un PaymentIntent
 * déjà rattaché, donc ne fait jamais reculer un paiement déjà capturé ou
 * remboursé. Renvoie l'identifiant du PaymentIntent de la session.
 */
export async function recordCompletedBookingCheckout(
  session: Stripe.Checkout.Session,
  bookingIds: string[],
): Promise<string> {
  const paymentIntentId = typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id;
  if (!paymentIntentId) {
    throw new Error("PaymentIntent absent de la session Checkout terminée");
  }

  // Plan acompte + solde (spec 07) : la session porte les conditions acceptées.
  // On les fige sur la réservation avec la carte enregistrée pour le solde.
  // Sans métadonnées de plan (FULL, ou drapeau désactivé), rien ne change.
  const record = readCheckoutDepositRecord(session.metadata);
  if (record && bookingIds.length !== 1) {
    throw new Error(`Plan acompte sur ${bookingIds.length} réservations pour la session ${session.id}`);
  }
  let paymentMethodId: string | undefined;
  if (record) {
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    paymentMethodId = typeof paymentIntent.payment_method === "string"
      ? paymentIntent.payment_method
      : paymentIntent.payment_method?.id;
    if (!paymentMethodId) {
      throw new Error(`Carte absente du PaymentIntent ${paymentIntentId} (plan acompte)`);
    }
  }

  await prisma.checkoutAttempt.updateMany({
    where: { stripeSessionId: session.id },
    data: { status: "COMPLETED" },
  });

  // Seulement sur la session encore enregistrée : une session remplacée depuis
  // (nouvelle tentative de paiement) ne rattache jamais son ancien PaymentIntent.
  const attachWhere = { bookingId: { in: bookingIds }, stripePaymentId: null, stripeCheckoutSessionId: session.id };
  const attachData = {
    stripePaymentId: paymentIntentId,
    stripeCheckoutSessionId: session.id,
    stripeCustomerId: typeof session.customer === "string" ? session.customer : session.customer?.id,
    status: "PROCESSING" as const,
  };
  if (!record) {
    await prisma.payment.updateMany({ where: attachWhere, data: attachData });
  } else {
    // Une seule transaction : un PaymentIntent rattaché implique un plan
    // enregistré, et le plan n'est écrit que si ce PaymentIntent est rattaché.
    await prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({ where: attachWhere, data: attachData });
      const withCard = await tx.payment.updateMany({
        where: { bookingId: bookingIds[0], stripePaymentId: paymentIntentId },
        data: { stripePaymentMethodId: paymentMethodId },
      });
      if (withCard.count !== 1) return;
      await tx.booking.updateMany({
        where: { id: bookingIds[0] },
        data: {
          paymentPlan: "DEPOSIT_BALANCE",
          depositAmount: record.terms.depositAmount,
          balanceAmount: record.terms.balanceAmount,
          balanceDueAt: record.balanceDueAt,
          mandateAcceptedAt: record.mandateAcceptedAt,
          mandateLegalVersion: record.mandateLegalVersion,
        },
      });
    });
  }

  // Incrémenter le coupon si utilisé (le code est stocké dans les metadata)
  const promoCode = session.metadata?.promoCode;
  if (promoCode) {
    await prisma.$transaction(async (tx) => {
      const redeemed = await tx.booking.updateMany({
        where: { id: { in: bookingIds }, couponRedeemedAt: null },
        data: { couponRedeemedAt: new Date() },
      });
      if (redeemed.count > 0) {
        await tx.coupon.updateMany({
          where: { code: promoCode.toUpperCase(), isActive: true },
          data: { currentUses: { increment: redeemed.count } },
        });
      }
    });
  }

  return paymentIntentId;
}

export type BookingCheckoutReconciliation =
  // PaymentIntent rattaché (déjà connu, ou retrouvé à l'instant chez Stripe).
  | { outcome: "ATTACHED"; paymentIntentId: string }
  // Session expirée sans paiement : aucune empreinte n'existe chez Stripe.
  | { outcome: "NO_AUTHORIZATION" }
  // Le client est encore sur la page de paiement.
  | { outcome: "CHECKOUT_OPEN" }
  // Aucune session connue : impossible de vérifier chez Stripe.
  | { outcome: "UNKNOWN" };

/**
 * Rattrape l'état d'un paiement dont le webhook checkout.session.completed
 * manque, en relisant la session Checkout chez Stripe. Aucune capture ni
 * libération ici : l'appelant relit la réservation puis agit sur le
 * PaymentIntent avec ses propres clés d'idempotence.
 *
 * closeOpenSession (annulations) : une session encore ouverte est expirée pour
 * qu'aucune empreinte ne puisse naître sur une demande en cours d'annulation.
 */
export async function reconcileBookingCheckout(
  bookingId: string,
  payment: Pick<Payment, "stripePaymentId" | "stripeCheckoutSessionId">,
  { closeOpenSession = false }: { closeOpenSession?: boolean } = {},
): Promise<BookingCheckoutReconciliation> {
  if (payment.stripePaymentId) return { outcome: "ATTACHED", paymentIntentId: payment.stripePaymentId };
  if (!payment.stripeCheckoutSessionId) return { outcome: "UNKNOWN" };

  let session = await stripe.checkout.sessions.retrieve(payment.stripeCheckoutSessionId);
  const bookingIds = getBookingIds(session.metadata);
  if (session.mode !== "payment" || !bookingIds.includes(bookingId)) {
    throw new Error(`Session Checkout ${session.id} sans lien avec la réservation ${bookingId}`);
  }

  if (session.status === "open" && closeOpenSession) {
    try {
      session = await stripe.checkout.sessions.expire(session.id);
    } catch (error) {
      // Le client a pu terminer le paiement entre la lecture et l'expiration.
      session = await stripe.checkout.sessions.retrieve(session.id);
      if (session.status === "open") throw error;
    }
  }

  if (session.status === "complete") {
    const paymentIntentId = await recordCompletedBookingCheckout(session, bookingIds);
    const attached = await prisma.payment.findFirst({
      where: { bookingId, stripePaymentId: paymentIntentId },
      select: { id: true },
    });
    // Session remplacée entre-temps : son PaymentIntent n'est pas celui de la
    // réservation, l'appelant ne doit ni le capturer ni conclure sans empreinte.
    if (!attached) {
      throw new Error(`Session Checkout ${session.id} remplacée : PaymentIntent ${paymentIntentId} non rattaché à ${bookingId}`);
    }
    return { outcome: "ATTACHED", paymentIntentId };
  }
  if (session.status === "expired") return { outcome: "NO_AUTHORIZATION" };
  return { outcome: "CHECKOUT_OPEN" };
}
