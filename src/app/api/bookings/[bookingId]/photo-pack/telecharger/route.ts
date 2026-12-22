import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { photoPackPath } from "@/lib/photo-pack";
import { openPhotoPackDownload } from "@/lib/photo-pack-server";
import { getStripeReturnBaseUrl } from "@/lib/stripe/checkout";

// Bouton « Télécharger mes photos » : propriété et validité vérifiées à chaque
// clic, puis redirection vers le transfert. L'adresse n'est ni mise en cache,
// ni journalisée, ni présente dans la page.
const HEADERS = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };

export async function GET(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  const baseUrl = getStripeReturnBaseUrl(request);
  const page = photoPackPath(bookingId);
  const redirectTo = (url: string) => NextResponse.redirect(url, { status: 302, headers: HEADERS });

  const session = await auth();
  if (!session?.user?.id) return redirectTo(`${baseUrl}/auth/signin?callbackUrl=${encodeURIComponent(page)}`);

  const download = await openPhotoPackDownload(bookingId, session.user.id);
  if (download.ok) return redirectTo(download.url);
  // Lien expiré : la page du pack l'explique. Sinon, rien à dire de plus.
  if (download.reason === "EXPIRED") return redirectTo(`${baseUrl}${page}`);
  return new NextResponse(null, { status: 404, headers: HEADERS });
}
