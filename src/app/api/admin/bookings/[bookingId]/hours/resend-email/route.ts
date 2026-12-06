import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { hoursChangeEmailInput } from "@/lib/day-care-hours-change";
import { resendHoursGapPaidEmail } from "@/lib/day-care-hours-gap";
import { sendDayCareHoursChangedEmail } from "@/lib/email";

// Un identifiant par clic : un double envoi du même clic n'envoie qu'un e-mail.
const schema = z.object({ changeId: z.string().min(1), requestId: z.string().uuid() });

const HOURS_EMAIL_NOT_SENT = "E-mail d’horaires non envoyé (hors production ou erreur d’envoi) : prévenez le client directement.";

/**
 * Renvoie l'e-mail d'horaires de la dernière modification (pas la
 * confirmation), quand le premier envoi n'est pas parti. Modification payée
 * (écart) : la confirmation du paiement, jamais « 0 €, prix inchangé ».
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
    return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Demande invalide." }, { status: 400 });
  const { bookingId } = await params;

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      pets: { select: { name: true } },
      pet: { select: { name: true } },
      client: { select: { name: true, email: true } },
      hoursChanges: { orderBy: { createdAt: "desc" }, take: 1, include: { proposal: { select: { id: true } } } },
    },
  });
  if (!booking) return NextResponse.json({ error: "Réservation non trouvée" }, { status: 404 });
  const change = booking.hoursChanges[0];
  if (booking.serviceType !== "DAY_CARE" || booking.status !== "CONFIRMED" || !change) {
    return NextResponse.json({ error: "Aucun changement d’horaires à renvoyer pour cette garde." }, { status: 409 });
  }
  if (change.id !== parsed.data.changeId || change.newStartTime !== booking.startTime || change.newEndTime !== booking.endTime) {
    return NextResponse.json({ error: "Les horaires ont changé depuis : rechargez la fiche." }, { status: 409 });
  }
  if (change.clientNotifiedAt) {
    return NextResponse.json({ error: "Le client a déjà reçu l’e-mail de ces horaires." }, { status: 409 });
  }

  const pets = booking.pets.length > 0 ? booking.pets : booking.pet?.name ? [{ name: booking.pet.name }] : [];
  let sent = false;
  try {
    const idempotencyKey = `day-care-hours-${change.id}-resend-${parsed.data.requestId}`;
    sent = Boolean(change.proposal
      ? await resendHoursGapPaidEmail(change.proposal.id, idempotencyKey)
      : await sendDayCareHoursChangedEmail(booking.client.email, hoursChangeEmailInput({ ...booking, pets }, change), idempotencyKey));
  } catch (error) {
    console.error("Renvoi de l'e-mail d'horaires impossible:", error);
  }
  if (!sent) return NextResponse.json({ error: HOURS_EMAIL_NOT_SENT }, { status: 502 });

  await prisma.bookingHoursChange.update({ where: { id: change.id }, data: { clientNotifiedAt: new Date() } });
  return NextResponse.json({ success: true, message: "E-mail d’horaires renvoyé au client." });
}
