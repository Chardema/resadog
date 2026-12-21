import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { extraNightPath, isExtraNightEnabled, isExtraNightSide } from "@/lib/extra-night";
import { startClientExtraNightCheckout } from "@/lib/extra-night-server";
import { getStripeCheckoutLocale, getStripeReturnBaseUrl } from "@/lib/stripe/checkout";

// Nuit supplémentaire : accord du client sur la page de proposition
// (formulaire POST, champ « side »). Montant, dates et place recalculés côté
// serveur ; la session Checkout n'est créée qu'ici, jamais à l'ouverture du
// lien de l'e-mail. Réglage absent : 404.
export async function POST(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  if (!isExtraNightEnabled()) return new NextResponse(null, { status: 404 });
  const { bookingId } = await params;
  const baseUrl = getStripeReturnBaseUrl(request);
  const path = extraNightPath(bookingId);
  const page = `${baseUrl}${path}`;

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.redirect(`${baseUrl}/auth/signin?callbackUrl=${encodeURIComponent(path)}`, 303);
  }

  const form = await request.formData().catch(() => null);
  const side = form?.get("side");
  if (!isExtraNightSide(side)) return NextResponse.redirect(`${page}?etat=refusee`, 303);

  try {
    const result = await startClientExtraNightCheckout({
      bookingId,
      userId: session.user.id,
      side,
      locale: getStripeCheckoutLocale(request),
      returnBaseUrl: baseUrl,
    });
    switch (result.kind) {
      case "REDIRECT": return NextResponse.redirect(result.url, 303);
      case "PAYMENT_PENDING": return NextResponse.redirect(`${page}?etat=verification`, 303);
      case "ISOLATED": return NextResponse.redirect(`${page}?etat=transmise`, 303);
      case "UNAVAILABLE": return NextResponse.redirect(`${page}?etat=indisponible`, 303);
      case "ALREADY_PAID": return NextResponse.redirect(page, 303);
      default: return NextResponse.redirect(`${page}?etat=refusee`, 303);
    }
  } catch (error) {
    console.error(`extra-night checkout ${bookingId}:`, error);
    return NextResponse.redirect(`${page}?etat=echec`, 303);
  }
}
