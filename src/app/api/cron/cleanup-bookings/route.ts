import { NextRequest, NextResponse } from "next/server";
import { groupNearbyBookings } from "@/lib/booking-completion";
import { prisma } from "@/lib/db/prisma";
import { getBookingCompletionDate, sendGoogleReviewForBookings } from "@/lib/google-review-requests";
import { scanBookingAuthorizations } from "@/lib/authorization-expiry";
import { sweepHoursProposals } from "@/lib/day-care-hours-gap";
import { reconcileBookingCheckout } from "@/lib/booking-checkout-sync";

const REVIEW_REQUEST_DELAY_MS = 24 * 60 * 60 * 1000;
const ABANDONED_CHECKOUT_DELAY_MS = 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  // Vérification de sécurité (Vercel Cron envoie un header spécifique)
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const abandonedBefore = new Date(Date.now() - ABANDONED_CHECKOUT_DELAY_MS);

    // Le webhook d'expiration est le chemin normal. Ce nettoyage est le filet de
    // sécurité si Stripe n'a pas pu joindre le webhook. Les Checkout de
    // réservation expirent au bout de 31 minutes, donc une heure laisse une marge.
    // Une session Checkout connue est relue chez Stripe avant toute suppression :
    // seule une session expirée sans paiement prouve l'absence d'empreinte. Une
    // session terminée est rattachée, une session illisible garde la demande.
    const withSession = await prisma.booking.findMany({
      where: {
        status: "PENDING",
        depositPaid: false,
        createdAt: { lt: abandonedBefore },
        payment: {
          is: {
            stripePaymentId: null,
            status: { not: "SUCCEEDED" },
            stripeCheckoutSessionId: { not: null },
          },
        },
      },
      select: { id: true, payment: { select: { stripePaymentId: true, stripeCheckoutSessionId: true } } },
    });
    const expiredSessionIds: string[] = [];
    for (const booking of withSession) {
      if (!booking.payment?.stripeCheckoutSessionId) continue;
      try {
        const reconciliation = await reconcileBookingCheckout(booking.id, booking.payment);
        if (reconciliation.outcome === "NO_AUTHORIZATION") {
          expiredSessionIds.push(booking.payment.stripeCheckoutSessionId);
        }
      } catch (error) {
        // Session illisible : la demande est conservée jusqu'au prochain passage.
        console.error("Erreur Cron Cleanup:", booking.id, error);
      }
    }
    const deletablePayment = {
      stripePaymentId: null,
      status: { not: "SUCCEEDED" as const },
      OR: [
        { stripeCheckoutSessionId: null },
        { stripeCheckoutSessionId: { in: expiredSessionIds } },
      ],
    };

    const deletedAbandoned = await prisma.$transaction(async (tx) => {
      const candidates = await tx.booking.findMany({
        where: {
          status: "PENDING",
          depositPaid: false,
          createdAt: { lt: abandonedBefore },
          OR: [
            { payment: { is: null } },
            { payment: { is: deletablePayment } },
          ],
        },
        select: { id: true },
      });

      const candidateIds = candidates.map((booking) => booking.id);
      if (candidateIds.length === 0) return 0;

      // Payment n'a pas de cascade SQL : le supprimer d'abord est obligatoire.
      // Les gardes empêchent toute suppression si un webhook vient d'ajouter un
      // PaymentIntent ou de réussir le paiement entre-temps.
      await tx.payment.deleteMany({
        where: {
          bookingId: { in: candidateIds },
          ...deletablePayment,
        },
      });

      const deletedBookings = await tx.booking.deleteMany({
        where: {
          id: { in: candidateIds },
          status: "PENDING",
          depositPaid: false,
          payment: { is: null },
        },
      });

      return deletedBookings.count;
    });

    const now = new Date();
    const reviewEligibleBefore = new Date(now.getTime() - REVIEW_REQUEST_DELAY_MS);
    const completionCandidates = await prisma.booking.findMany({
      where: {
        status: { in: ["CONFIRMED", "IN_PROGRESS"] },
        endDate: { lte: reviewEligibleBefore },
      },
      include: {
        client: true,
        pets: true,
        pet: true,
      },
    });

    let completedBookings = 0;
    const reviewEmailErrors: string[] = [];

    const completed = [];
    for (const booking of completionCandidates) {
      if (getBookingCompletionDate(booking).getTime() + REVIEW_REQUEST_DELAY_MS > now.getTime()) continue;

      const updated = await prisma.booking.updateMany({
        where: {
          id: booking.id,
          status: { in: ["CONFIRMED", "IN_PROGRESS"] },
        },
        data: { status: "COMPLETED" },
      });

      if (updated.count === 0) continue;
      completedBookings += 1;

      completed.push(booking);
    }

    for (const group of groupNearbyBookings(completed)) {
      try {
        await sendGoogleReviewForBookings(group);
      } catch (emailError) {
        const message = emailError instanceof Error ? emailError.message : "Email de demande d'avis non envoyé";
        reviewEmailErrors.push(`${group.map(b => b.id).join(",")}: ${message}`);
        console.error("Réservation terminée automatiquement, mais email d'avis non envoyé:", emailError);
      }
    }

    // Autorisations expirées avant acceptation (spec 07, lot 4) : null quand
    // isPaymentPlanEnabled() est faux (production), la réponse reste alors identique.
    const authorizationExpiry = await scanBookingAuthorizations({ now });

    // Modifications d’horaires en attente : l’expiration est aussi constatée à
    // l’ouverture des pages. Ce passage quotidien garantit que l’écart non payé
    // expire et que l’e-mail « délai passé » part au plus tard le lendemain à
    // 5 h (heure de Paris), même si personne n’ouvre rien. Sans relance : elle
    // reste déclenchée par l’ouverture des pages. N’échoue jamais.
    const hoursProposals = await sweepHoursProposals({ now, remind: false });

    return NextResponse.json({
      success: true,
      deletedPending: deletedAbandoned,
      deletedAbandoned,
      completedBookings,
      reviewEmailErrors,
      ...(authorizationExpiry ? { authorizationExpiry } : {}),
      hoursProposals,
      message: `Nettoyage effectué : ${deletedAbandoned} réservation(s) abandonnée(s) supprimée(s), ${completedBookings} prestation(s) terminée(s).`
    });
  } catch (error) {
    console.error("Erreur Cron Cleanup:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
