import { isDirectPayment } from "@/lib/direct-booking";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { assertCancellationCheckoutUnchanged, BookingCheckoutError, isSharedPayment, logSharedPayment, reconcileBookingCheckout, validBookingIntent } from "@/lib/stripe/booking-checkout";
import { stripe } from "@/lib/stripe/config";
import {
  sendBookingConfirmationEmail,
  sendBookingRefundCompletedEmail,
  sendBookingTeamCancellationEmail,
} from "@/lib/email";
import { z } from "zod";
import {
  BookingConfirmationError,
  claimBookingForConfirmation,
  releaseBookingConfirmationClaim,
} from "@/lib/booking-confirmation";
import { awardBookingLoyalty, reverseBookingLoyalty } from "@/lib/loyalty-ledger";
import { getBookingEmailDetails } from "@/lib/booking-email-details";
import { completeBookings } from "@/lib/complete-bookings";
import type { BookingStatus } from "@prisma/client";
import {
  processTeamCancellationPayment,
  TeamCancellationPaymentError,
  type TeamCancellationPaymentResult,
} from "@/lib/team-booking-cancellation";
import {
  ensureBalanceInstallment,
  isDepositBalanceBooking,
  sendDepositConfirmationEmail,
} from "@/lib/booking-balance";
import { expireBookingAuthorization, isAuthorizationExpiryEnabled } from "@/lib/authorization-expiry";
import { assertPaymentPlanStripeTestMode } from "@/lib/payment-plan-stripe-guard";
import {
  claimBalanceForCancellation,
  DepositCancellationError,
  restoreBalanceAfterFailedCancellation,
  type BalanceCancellationClaim,
} from "@/lib/deposit-cancellation";

const statusUpdateSchema = z.object({
  status: z.enum(["CONFIRMED", "CANCELLED", "COMPLETED"]),
  reason: z.string().trim().max(500).optional(),
  confirmed: z.boolean().optional(),
  bookingIds: z.array(z.string().min(1)).min(1).max(50).optional(),
}).superRefine((data, ctx) => {
  if (data.status === "CANCELLED" && !data.reason) {
    ctx.addIssue({
      code: "custom",
      path: ["reason"],
      message: "Le motif de l'annulation est requis pour informer le client",
    });
  }
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  let cancellationClaim: { bookingId: string; previousStatus: BookingStatus } | null = null;
  let balanceClaim: BalanceCancellationClaim | null = null;

  try {
    const session = await auth();

    // Vérifier si l'utilisateur est admin ou sitter
    if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
      return NextResponse.json(
        { error: "Accès non autorisé" },
        { status: 403 }
      );
    }

    const { bookingId } = await params;
    const { status, reason, confirmed, bookingIds } = statusUpdateSchema.parse(await request.json());

    if (status !== "COMPLETED") {
      const direct = await prisma.booking.findUnique({ where: { id: bookingId }, select: { payment: { select: { paymentMethod: true } } } });
      if (isDirectPayment(direct?.payment?.paymentMethod)) return NextResponse.json({ error: "Utilisez les actions de la réservation directe pour suivre le paiement ou l’annuler." }, { status: 409 });
    }

    if (status === "COMPLETED") {
      try { return NextResponse.json(await completeBookings(bookingId, bookingIds || [bookingId])); }
      catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Impossible de terminer la sélection." }, { status: 409 }); }
    }

    if (status === "CANCELLED" && confirmed !== true) {
      return NextResponse.json(
        { error: "Confirmation de l'annulation requise" },
        { status: 400 }
      );
    }

    let booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { 
        payment: true,
        client: true,
        pets: true,
        pet: true
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: "Réservation non trouvée" },
        { status: 404 }
      );
    }

    if (booking.status === status) {
      return NextResponse.json({ success: true, booking, unchanged: true });
    }

    if (booking.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Une réservation annulée ne peut pas être réactivée" },
        { status: 409 }
      );
    }

    if (status === "CANCELLED" && booking.status === "ACCEPTING") {
      return NextResponse.json(
        { error: "Une opération de paiement est déjà en cours sur cette réservation." },
        { status: 409 }
      );
    }

    if (
      status === "CANCELLED" &&
      booking.status === "CANCELLING" &&
      booking.cancellationOrigin !== "TEAM"
    ) {
      return NextResponse.json(
        { error: "Une annulation client est déjà en cours sur cette réservation." },
        { status: 409 }
      );
    }

    if (
      status === "CANCELLED" &&
      !(["PENDING", "CONFIRMED", "CANCELLING"] as BookingStatus[]).includes(booking.status)
    ) {
      return NextResponse.json(
        { error: "Cette réservation ne peut plus être annulée depuis l'administration." },
        { status: 409 }
      );
    }

    booking = await reconcileBookingCheckout(booking, status === "CANCELLED" ? "cancel-team" : "reconcile");

    // Une réservation payante ne doit jamais être confirmée sans autorisation Stripe.
    if (
      status === "CONFIRMED" &&
      (!booking.payment || !booking.payment.stripePaymentId)
    ) {
      return NextResponse.json(
        { error: "Aucune autorisation Stripe n'est rattachée à cette réservation" },
        { status: 409 }
      );
    }

    // Capture de l'acompte : jamais avec une clé Stripe autre que de test.
    // Refus avant le verrou de confirmation : la demande reste intacte.
    if (status === "CONFIRMED" && isDepositBalanceBooking(booking)) {
      try {
        assertPaymentPlanStripeTestMode("capture-acompte");
      } catch {
        return NextResponse.json(
          { error: "Capture de l'acompte refusée : la clé Stripe n'est pas une clé de test. Aucune opération Stripe n'a été faite." },
          { status: 503 }
        );
      }
    }

    if (status === "CONFIRMED") {
      try {
        const claim = await claimBookingForConfirmation(bookingId);
        if (claim.unchanged) {
          return NextResponse.json({ success: true, booking: claim.booking, unchanged: true });
        }
        // La session ou le plan ne doivent pas changer pendant le verrouillage.
        if (claim.booking.payment?.stripePaymentId !== booking.payment?.stripePaymentId
          || claim.booking.paymentPlan !== booking.paymentPlan) {
          await releaseBookingConfirmationClaim(booking.id);
          return NextResponse.json({ error: "La réservation vient d'être modifiée. Rechargez la page." }, { status: 409 });
        }
        booking = claim.booking;
      } catch (error) {
        if (error instanceof BookingConfirmationError) {
          if (error.code === "FIRST_BOOKING_CONFLICT") {
            // Signalement conservé pour la liste admin ; le prix n'est pas modifié.
            await prisma.booking.updateMany({
              where: { id: bookingId, firstBookingConflictAt: null },
              data: { firstBookingConflictAt: new Date() },
            });
          }
          return NextResponse.json(
            { error: error.message, blockedDates: error.blockedDates },
            { status: error.code === "NOT_FOUND" ? 404 : 409 }
          );
        }
        throw error;
      }
    }

    let confirmationEmailSent: boolean | null = null;
    let confirmationEmailError: string | null = null;
    let rejectionEmailSent: boolean | null = null;
    let rejectionEmailError: string | null = null;
    let refundCompletionEmailSent: boolean | null = null;
    let refundCompletionEmailError: string | null = null;
    let cancellationPayment: TeamCancellationPaymentResult | null = null;

    let updatedBooking = null;

    // Gestion de la CONFIRMATION (capture de l'argent puis validation atomique)
    if (status === "CONFIRMED") {
      if (!booking.payment?.stripePaymentId) {
        await releaseBookingConfirmationClaim(booking.id);
        return NextResponse.json({ error: "Aucune autorisation Stripe n'est rattachée à cette réservation" }, { status: 409 });
      }
      let paymentIntent = null;
      try {
        paymentIntent = await stripe.paymentIntents.retrieve(booking.payment.stripePaymentId, { expand: ["latest_charge"] });
        if (isSharedPayment(paymentIntent.metadata)) {
          logSharedPayment(paymentIntent.id);
          await releaseBookingConfirmationClaim(booking.id);
          return NextResponse.json({ error: "Impossible de capturer le paiement" }, { status: 409 });
        }

        if (paymentIntent.status === 'requires_capture' && validBookingIntent(booking, paymentIntent)) {
          // Plan acompte : le PaymentIntent n'autorise que l'acompte, c'est lui seul qui est capturé.
          paymentIntent = await stripe.paymentIntents.capture(
            booking.payment.stripePaymentId,
            {},
            { idempotencyKey: `booking:${booking.id}:confirmation-capture` }
          );
        } else if (paymentIntent.status === "canceled" && isAuthorizationExpiryEnabled()) {
          // Autorisation expirée : la demande ne peut plus être acceptée, elle
          // passe en « Demande expirée » et le client est prévenu.
          await releaseBookingConfirmationClaim(booking.id);
          const expiry = await expireBookingAuthorization(paymentIntent);
          if (expiry.notifyErrors.length > 0) {
            console.error(`Demande ${booking.id} expirée, e-mails non envoyés :`, expiry.notifyErrors);
          }
          return NextResponse.json(
            {
              error: "L'autorisation bancaire de cette demande a expiré : elle ne peut plus être acceptée. La demande est passée en « Demande expirée ».",
              expired: expiry.outcome === "EXPIRED" || expiry.outcome === "ALREADY_EXPIRED",
            },
            { status: 409 }
          );
        } else if (paymentIntent.status !== 'succeeded' && paymentIntent.status !== "processing") {
          await releaseBookingConfirmationClaim(booking.id);
          return NextResponse.json(
            { error: `Le paiement Stripe ne peut pas être capturé (statut: ${paymentIntent.status})` },
            { status: 409 }
          );
        }
      } catch (err) {
        console.error("Erreur capture Stripe:", err);
        // Une coupure réseau peut masquer une capture réussie. On relit Stripe
        // avant de libérer la capacité afin d'éviter un paiement encaissé mais PENDING.
        paymentIntent = await stripe.paymentIntents
          .retrieve(booking.payment.stripePaymentId, { expand: ["latest_charge"] })
          .catch(() => null);
        if (paymentIntent?.status !== "succeeded" && paymentIntent?.status !== "processing") {
          await releaseBookingConfirmationClaim(booking.id);
          return NextResponse.json({ error: "Impossible de capturer le paiement" }, { status: 502 });
        }
      }

      // Capture en cours chez Stripe : la place reste tenue (ACCEPTING).
      // payment_intent.succeeded confirme, payment_intent.payment_failed libère.
      if (paymentIntent.status === "processing") {
        return NextResponse.json({ error: "Une opération de paiement est déjà en cours sur cette réservation." }, { status: 409 });
      }
      if (paymentIntent.status !== "succeeded" || !validBookingIntent(booking, paymentIntent)) {
        await releaseBookingConfirmationClaim(booking.id);
        return NextResponse.json({ error: "Impossible de capturer le paiement" }, { status: 409 });
      }

      const capturedAmount = paymentIntent.amount_received / 100;
      updatedBooking = await prisma.$transaction(async (tx) => {
        const confirmedBooking = await tx.booking.updateMany({
          where: {
            id: booking.id, status: "ACCEPTING",
            // FAILED : ancien échec local d'un PaymentIntent pourtant autorisé puis capturé.
            payment: { is: { stripePaymentId: paymentIntent.id, status: { in: ["PROCESSING", "SUCCEEDED", "FAILED"] }, refundStatus: null } },
          },
          data: { status: "CONFIRMED", cancellationReason: null, depositPaid: true },
        });
        // Le webhook de capture peut avoir terminé la confirmation entre-temps.
        if (confirmedBooking.count !== 1) return null;
        await tx.payment.update({
          where: {
            id: booking.payment!.id, stripePaymentId: paymentIntent.id,
            status: { in: ["PROCESSING", "SUCCEEDED", "FAILED"] }, refundStatus: null,
          },
          data: {
            status: "SUCCEEDED",
            paidAt: booking.payment!.paidAt || new Date(),
            capturedAmount,
          },
        });
        // Plan acompte : le solde devient une échéance programmée à J-7.
        await ensureBalanceInstallment(tx, booking);
        return tx.booking.findUniqueOrThrow({ where: { id: booking.id } });
      });
      if (!updatedBooking) {
        const current = await prisma.booking.findUnique({ where: { id: booking.id } });
        if (current?.status === "CONFIRMED") return NextResponse.json({ success: true, booking: current, unchanged: true });
        return NextResponse.json({ error: "La réservation vient d'être modifiée. Rechargez la page." }, { status: 409 });
      }
    }

    if (status === "CANCELLED") {
      const claimed = await prisma.booking.updateMany({
        where: {
          id: booking.id, status: booking.status,
          payment: { is: booking.payment ? {
            id: booking.payment.id, stripePaymentId: booking.payment.stripePaymentId,
            stripeCheckoutSessionId: booking.payment.stripeCheckoutSessionId,
          } : null },
          ...(booking.status === "CANCELLING" && { updatedAt: booking.updatedAt, cancellationOrigin: "TEAM" }),
        },
        data: { status: "CANCELLING", cancellationOrigin: "TEAM" },
      });
      if (claimed.count !== 1) {
        return NextResponse.json(
          { error: "La réservation vient d'être modifiée. Rechargez la page." },
          { status: 409 }
        );
      }
      if (booking.status !== "CANCELLING") {
        cancellationClaim = { bookingId: booking.id, previousStatus: booking.status };
      }

      await assertCancellationCheckoutUnchanged(booking);

      // Plan acompte : l'échéance du solde est fermée avant tout appel Stripe
      // (ni cron ni reprise Checkout pendant l'annulation), puis acompte et
      // solde encaissé sont remboursés chacun sur leur PaymentIntent.
      let depositPlan: { booking: typeof booking; balance: BalanceCancellationClaim } | undefined;
      if (isDepositBalanceBooking(booking)) {
        try {
          balanceClaim = await claimBalanceForCancellation(booking.id);
        } catch (error) {
          if (error instanceof DepositCancellationError) throw new TeamCancellationPaymentError(error.message, error.statusCode);
          throw error;
        }
        depositPlan = { booking, balance: balanceClaim };
      }
      cancellationPayment = await processTeamCancellationPayment(booking.id, booking.payment, depositPlan);

      updatedBooking = await prisma.$transaction(async (tx) => {
        if (booking.payment && cancellationPayment?.paymentUpdate) {
          await tx.payment.update({
            where: { id: booking.payment.id },
            data: cancellationPayment.paymentUpdate,
          });
        }
        if (cancellationPayment?.installmentUpdate) {
          await tx.bookingInstallment.update({
            where: { id: cancellationPayment.installmentUpdate.id },
            data: cancellationPayment.installmentUpdate.data,
          });
        }

        const cancelled = await tx.booking.updateMany({
          where: { id: bookingId, status: "CANCELLING", cancellationOrigin: "TEAM" },
          data: {
            status: "CANCELLED",
            cancellationReason: reason,
            cancellationOrigin: "TEAM",
            cancelledAt: new Date(),
          },
        });
        if (cancelled.count !== 1) throw new Error(`Verrou d'annulation perdu pour ${bookingId}`);

        await reverseBookingLoyalty(bookingId, "Réservation annulée par l'équipe", tx);
        return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
      });
      cancellationClaim = null;
      balanceClaim = null;
    }

    if (status === "CONFIRMED") {
      await awardBookingLoyalty(bookingId);
      try {
        if (isDepositBalanceBooking(booking)) {
          await sendDepositConfirmationEmail(booking);
        } else {
          const bookingDetails = getBookingEmailDetails(booking);
          await sendBookingConfirmationEmail(
            booking.client.email,
            booking.client.name || "Client",
            bookingDetails,
            { idempotencyKey: `booking-confirmation-${booking.id}` }
          );
        }
        confirmationEmailSent = true;
      } catch (emailError) {
        confirmationEmailSent = false;
        confirmationEmailError = emailError instanceof Error ? emailError.message : "Email de confirmation non envoyé";
        console.error("Réservation confirmée, mais email de confirmation non envoyé:", emailError);
      }
    } else if (status === "CANCELLED") {
      const bookingDetails = getBookingEmailDetails(booking);
      const isRefund = cancellationPayment?.action === "REFUND_PENDING" || cancellationPayment?.action === "REFUND_SUCCEEDED";
      try {
        await sendBookingTeamCancellationEmail(
          booking.client.email,
          booking.client.name || "Client",
          reason as string,
          bookingDetails,
          {
            idempotencyKey: `booking-team-cancellation-${booking.id}`,
            paymentAction: cancellationPayment?.action === "REFUND_SUCCEEDED"
              ? "REFUND_PENDING"
              : cancellationPayment?.action || "NO_PAYMENT",
            amountRefunded: cancellationPayment?.amountRefunded || 0,
          }
        );
        if (booking.payment && isRefund) {
          await prisma.payment.update({
            where: { id: booking.payment.id },
            data: { refundStartedEmailSentAt: new Date() },
          });
        }
        rejectionEmailSent = true;
      } catch (emailError) {
        rejectionEmailSent = false;
        rejectionEmailError = emailError instanceof Error ? emailError.message : "Email d'annulation non envoyé";
        console.error("Réservation annulée, mais email d'annulation non envoyé:", emailError);
      }

      if (
        rejectionEmailSent &&
        cancellationPayment?.refundStatus === "SUCCEEDED" &&
        cancellationPayment.refundId &&
        booking.payment
      ) {
        try {
          await sendBookingRefundCompletedEmail(
            booking.client.email,
            booking.client.name || "Client",
            bookingDetails,
            {
              amount: cancellationPayment.amountRefunded,
              refundId: cancellationPayment.refundId,
            },
            { idempotencyKey: `booking-refund-completed-${booking.id}` }
          );
          await prisma.payment.update({
            where: { id: booking.payment.id },
            data: { refundCompletedEmailSentAt: new Date() },
          });
          refundCompletionEmailSent = true;
        } catch (emailError) {
          refundCompletionEmailSent = false;
          refundCompletionEmailError = emailError instanceof Error
            ? emailError.message
            : "Email de remboursement finalisé non envoyé";
          console.error("Remboursement finalisé, mais email client non envoyé:", emailError);
        }
      }
    }

    return NextResponse.json({
      success: true,
      booking: updatedBooking,
      confirmationEmailSent,
      confirmationEmailError,
      rejectionEmailSent,
      rejectionEmailError,
      refundCompletionEmailSent,
      refundCompletionEmailError,
      cancellationPayment: cancellationPayment && {
        action: cancellationPayment.action,
        amountRefunded: cancellationPayment.amountRefunded,
        refundStatus: cancellationPayment.refundStatus,
      },
    });
  } catch (error) {
    if (cancellationClaim) {
      await prisma.booking.updateMany({
        where: { id: cancellationClaim.bookingId, status: "CANCELLING" },
        data: { status: cancellationClaim.previousStatus, cancellationOrigin: null },
      }).catch((recoveryError) => console.error("Annulation admin non restaurée:", recoveryError));
    }
    if (balanceClaim) await restoreBalanceAfterFailedCancellation(balanceClaim);
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Données invalides" },
        { status: 400 }
      );
    }

    if (error instanceof TeamCancellationPaymentError || error instanceof BookingCheckoutError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }

    console.error("Erreur lors de la mise à jour du statut:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
      return NextResponse.json({ error: "Interdit" }, { status: 403 });
    }
    const { bookingId } = await params;

    await reverseBookingLoyalty(bookingId, "Réservation supprimée par l'équipe");
    
    // Supprimer d'abord les paiements liés et charges additionnelles
    await prisma.payment.deleteMany({ where: { bookingId } });
    await prisma.additionalCharge.deleteMany({ where: { bookingId } });

    // Puis supprimer la réservation
    await prisma.booking.delete({ where: { id: bookingId } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erreur suppression:", error);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}
