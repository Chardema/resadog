import { NextRequest, NextResponse } from "next/server";
import { groupNearbyBookings } from "@/lib/booking-completion";
import { prisma } from "@/lib/db/prisma";
import { getBookingCompletionDate, sendGoogleReviewForBookings } from "@/lib/google-review-requests";
import { scanBookingAuthorizations } from "@/lib/authorization-expiry";
import { sweepHoursProposals } from "@/lib/day-care-hours-gap";
import { sendMorningRecap } from "@/lib/admin-morning-recap-server";
import { purgeExpiredRateLimitBuckets } from "@/lib/rate-limit";
import { creditReferralAfterEvent } from "@/lib/parrainage-server";
import { releaseEndedReturnCodes } from "@/lib/code-retour-server";
import { findLatePickupDecidedBookings } from "@/lib/retard-reprise-server";
import { purgeExpiredAvailabilityAlerts } from "@/lib/availability-alert-server";

const REVIEW_REQUEST_DELAY_MS = 24 * 60 * 60 * 1000;
const ABANDONED_CHECKOUT_DELAY_MS = 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  // Vérification de sécurité (Vercel Cron envoie un header spécifique)
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Alertes de date libre dont le début est atteint, même réglage coupé.
  // En premier et à part : un échec ici ou plus loin ne bloque pas l'autre.
  let purgedAvailabilityAlerts = 0;
  try {
    purgedAvailabilityAlerts = await purgeExpiredAvailabilityAlerts(new Date());
  } catch (purgeError) {
    console.error("Erreur Cron Cleanup:", purgeError);
  }

  try {
    const abandonedBefore = new Date(Date.now() - ABANDONED_CHECKOUT_DELAY_MS);

    // Le webhook d'expiration est le chemin normal. Ce nettoyage est le filet de
    // sécurité si Stripe n'a pas pu joindre le webhook. Les Checkout de
    // réservation expirent au bout de 31 minutes, donc une heure laisse une marge.
    // Une demande portant une décision de supplément de retard est conservée.
    const keptIds = await findLatePickupDecidedBookings({ booking: { status: "PENDING" } });
    const deletedAbandoned = await prisma.$transaction(async (tx) => {
      const candidates = await tx.booking.findMany({
        where: {
          id: { notIn: keptIds },
          status: "PENDING",
          depositPaid: false,
          createdAt: { lt: abandonedBefore },
          OR: [
            { payment: { is: null } },
            {
              payment: {
                is: {
                  stripePaymentId: null,
                  status: { not: "SUCCEEDED" },
                },
              },
            },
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
          stripePaymentId: null,
          status: { not: "SUCCEEDED" },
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
      await creditReferralAfterEvent(booking.id);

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
    // isPaymentPlanEnabled() est faux. En production il vaut true
    // (PAYMENT_PLAN_ENABLED_IN_PRODUCTION) : le passage s'exécute, relance E6 et
    // e-mail E7 compris.
    const authorizationExpiry = await scanBookingAuthorizations({ now });

    // Demandes refusées, annulées ou expirées : crédit de parrainage rendu.
    const releasedReturnCodes = await releaseEndedReturnCodes();

    // Modifications d’horaires en attente : l’expiration est aussi constatée à
    // l’ouverture des pages. Ce passage quotidien garantit que l’écart non payé
    // expire et que l’e-mail « délai passé » part au plus tard le lendemain à
    // 5 h (heure de Paris), même si personne n’ouvre rien. Sans relance : elle
    // reste déclenchée par l’ouverture des pages. N’échoue jamais.
    const hoursProposals = await sweepHoursProposals({ now, remind: false });

    // Récapitulatif du matin de l'équipe (spec 09, R2) : un e-mail par date de
    // Paris, seulement s'il y a quelque chose à signaler. N'échoue jamais.
    const morningRecap = await sendMorningRecap({ now });

    // Compteurs du limiteur finis depuis plus de 24 h (anciennes clés en clair
    // comprises). Un échec ne bloque pas le reste de la tâche.
    let purgedRateLimits = 0;
    try {
      purgedRateLimits = await purgeExpiredRateLimitBuckets(now);
    } catch (purgeError) {
      console.error("Erreur Cron Cleanup:", purgeError);
    }

    return NextResponse.json({
      success: true,
      purgedRateLimits,
      purgedAvailabilityAlerts,
      deletedPending: deletedAbandoned,
      deletedAbandoned,
      completedBookings,
      releasedReturnCodes,
      reviewEmailErrors,
      ...(authorizationExpiry ? { authorizationExpiry } : {}),
      hoursProposals,
      morningRecap,
      message: `Nettoyage effectué : ${deletedAbandoned} réservation(s) abandonnée(s) supprimée(s), ${completedBookings} prestation(s) terminée(s).`
    });
  } catch (error) {
    console.error("Erreur Cron Cleanup:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
