import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hoursProposalPath, refuseHoursProposal } from "@/lib/day-care-hours-gap";
import { getStripeCheckoutLocale, getStripeReturnBaseUrl } from "@/lib/stripe/checkout";

// Refus par le client connecté : les horaires d'origine restent valables,
// l'équipe est prévenue (« À faire » et e-mail), le client reçoit l'e-mail M4
// dans la langue du site.
export async function POST(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const baseUrl = getStripeReturnBaseUrl(request);
  const page = `${baseUrl}${hoursProposalPath(bookingId)}`;

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.redirect(`${baseUrl}/auth/signin?callbackUrl=${encodeURIComponent(hoursProposalPath(bookingId))}`, 303);
  }

  try {
    const result = await refuseHoursProposal({ bookingId, userId: session.user.id, locale: getStripeCheckoutLocale(request) });
    return NextResponse.redirect(result.ok ? `${page}?refused=1` : `${page}?error=${result.reason}`, 303);
  } catch (error) {
    console.error(`hours-proposal refuse ${bookingId}:`, error);
    return NextResponse.redirect(`${page}?error=STRIPE`, 303);
  }
}
