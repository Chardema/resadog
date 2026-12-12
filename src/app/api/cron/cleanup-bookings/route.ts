import { NextRequest, NextResponse } from "next/server";
import { reconcileBookingCheckout } from "@/lib/stripe/booking-checkout";
import { groupNearbyBookings } from "@/lib/booking-completion";
import { prisma } from "@/lib/db/prisma";
import { getBookingCompletionDate, sendGoogleReviewForBookings } from "@/lib/google-review-requests";
import { scanBookingAuthorizations } from "@/lib/authorization-expiry";
import { sweepHoursProposals } from "@/lib/day-care-hours-gap";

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
    const candidates = await prisma.booking.findMany({
      where: {
        status: "PENDING",
        depositPaid: false,
        createdAt: { lt: abandonedBefore },
        OR: [
          { payment: { is: null } },
          { payment: { is: { stripePaymentId: null, status: { not: "SUCCEEDED" } } } },
        ],
      },
      select: { id: true, clientId: true, status: true, totalPrice: true, payment: true },
    });

    let deletedAbandoned = 0;
    for (const candidate of candidates) {
      const { id, payment } = candidate;
      if (payment?.stripeCheckoutSessionId || payment?.status === "PROCESSING") {
        try {
          const checked = await reconcileBookingCheckout(candidate, "cleanup");
          if (checked.payment?.stripePaymentId) continue;
        } catch {
          // Session ouverte, incohérente ou indisponible : conserver la demande.
          continue;
        }
      }
      deletedAbandoned += await prisma.$transaction(async tx => {
        if (payment) {
          const deleted = await tx.payment.deleteMany({
            where: {
              id: payment.id, bookingId: id, stripeCheckoutSessionId: payment.stripeCheckoutSessionId,
              stripePaymentId: null, status: { not: "SUCCEEDED" },
              booking: { is: { status: "PENDING", depositPaid: false } },
            },
          });
          if (!deleted.count) return 0;
        }
        const deleted = await tx.booking.deleteMany({
          where: { id, status: "PENDING", depositPaid: false, payment: { is: null } },
        });
        return deleted.count;
      });
    }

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
