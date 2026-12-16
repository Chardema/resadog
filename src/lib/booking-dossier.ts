import { prisma } from "@/lib/db/prisma";
import { buildTrackingView, getTrackingMissingItems } from "@/lib/booking-tracking-view";
import { sendDossierCompleteAdminEmail } from "@/lib/email";

// Dossier d'une demande en attente (lot 2a, E4 et E8) : quand la fiche ou la
// vérification de la date de naissance d'un animal fait passer une demande de
// « dossier à compléter » (B) à « dossier complet », Mégane est prévenue une
// seule fois (E4). Une demande déjà complète à sa confirmation (C) n'envoie pas
// E4 : l'alerte de nouvelle demande dit déjà que le dossier est complet.

const pendingBookingInclude = {
  client: { select: { name: true, email: true, role: true, emailVerified: true } },
  pet: true,
  pets: true,
  payment: { select: { capturedAmount: true, status: true } },
} as const;

type PendingBooking = Awaited<ReturnType<typeof findPendingBookingsForPet>>[number];
type PetSnapshot = PendingBooking["pets"][number];

// Demandes en attente du propriétaire qui portent cet animal, la plus récente d'abord.
export function findPendingBookingsForPet(petId: string, ownerId: string) {
  return prisma.booking.findMany({
    where: {
      clientId: ownerId,
      status: "PENDING",
      OR: [{ petId }, { pets: { some: { id: petId } } }],
    },
    include: pendingBookingInclude,
    orderBy: { createdAt: "desc" },
  });
}

const isDossierComplete = (booking: PendingBooking) => buildTrackingView(booking).state === "COMPLETE";

// La demande avec la fiche de l'animal telle qu'elle était avant le changement.
function withPreviousPet(booking: PendingBooking, previousPet: PetSnapshot): PendingBooking {
  const swap = (pet: PetSnapshot) => (pet.id === previousPet.id ? previousPet : pet);
  return { ...booking, pet: booking.pet ? swap(booking.pet) : null, pets: booking.pets.map(swap) };
}

// E8 : la demande en attente à suivre, avec l'état de son dossier. La première
// dont le dossier est complet, sinon la plus récente (un autre animal reste à
// compléter) ; null quand aucune demande n'est en attente.
export async function findPendingBookingForEmail(petId: string, ownerId: string) {
  const bookings = await findPendingBookingsForPet(petId, ownerId);
  const complete = bookings.find(isDossierComplete);
  if (complete) return { booking: complete, dossierComplete: true };
  return bookings[0] ? { booking: bookings[0], dossierComplete: false } : null;
}

/**
 * E4 : à appeler après un changement de l'animal (fiche enregistrée, date de
 * naissance vérifiée) avec l'animal tel qu'il était avant. N'écrit rien et
 * n'envoie rien si la demande était déjà complète, ou si elle ne l'est pas
 * encore. Une erreur d'envoi n'annule jamais le changement : elle est journalisée
 * et le marqueur est retiré pour un nouvel essai.
 */
export async function alertDossierCompleted(previousPet: PetSnapshot & { ownerId: string }) {
  let sent = 0;
  try {
    const bookings = await findPendingBookingsForPet(previousPet.id, previousPet.ownerId);
    for (const booking of bookings) {
      const wasIncomplete = getTrackingMissingItems(withPreviousPet(booking, previousPet)).length > 0;
      if (!wasIncomplete || !isDossierComplete(booking)) continue;

      // Une seule alerte par demande, même si deux enregistrements arrivent ensemble.
      const claimed = await prisma.booking.updateMany({
        where: { id: booking.id, dossierCompleteAlertSentAt: null },
        data: { dossierCompleteAlertSentAt: new Date() },
      });
      if (claimed.count !== 1) continue;

      try {
        await sendDossierCompleteAdminEmail(
          {
            bookingId: booking.id,
            clientName: booking.client.name || "Client",
            clientEmail: booking.client.email,
            petNames: (booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : []).map((pet) => pet.name),
            startDate: booking.startDate,
            endDate: booking.endDate,
          },
          { idempotencyKey: `dossier-complete-${booking.id}` }
        );
        sent += 1;
      } catch (error) {
        await prisma.booking.updateMany({ where: { id: booking.id }, data: { dossierCompleteAlertSentAt: null } });
        throw error;
      }
    }
  } catch (error) {
    console.error("dossier_complete_alert_failed", { petId: previousPet.id, error: error instanceof Error ? error.message : String(error) });
  }
  return sent;
}
