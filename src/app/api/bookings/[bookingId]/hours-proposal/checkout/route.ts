import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { createHoursGapCheckout, hoursProposalPath } from "@/lib/day-care-hours-gap";
import { getStripeCheckoutLocale, getStripeReturnBaseUrl } from "@/lib/stripe/checkout";

// Paiement de l'écart d'une garderie (horaires modifiés, prix en hausse).
// Formulaire POST de la fiche de l'espace client : la session Checkout est
// créée ici, pour le client connecté propriétaire de la réservation, avec un
// montant lu en base. Aucun montant n'est accepté depuis le navigateur.
export async function POST(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const baseUrl = getStripeReturnBaseUrl(request);
  const page = `${baseUrl}${hoursProposalPath(bookingId)}`;

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.redirect(`${baseUrl}/auth/signin?callbackUrl=${encodeURIComponent(hoursProposalPath(bookingId))}`, 303);
  }

  try {
    const result = await createHoursGapCheckout({
      bookingId,
      userId: session.user.id,
      returnBaseUrl: baseUrl,
      locale: getStripeCheckoutLocale(request),
    });
    if (result.ok) return NextResponse.redirect(result.url, 303);
    return NextResponse.redirect(`${page}?error=${result.reason}`, 303);
  } catch (error) {
    console.error(`hours-proposal checkout ${bookingId}:`, error);
    return NextResponse.redirect(`${page}?error=STRIPE`, 303);
  }
}
