import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isPhotoPackPlacement } from "@/lib/photo-pack";
import {
  declinePhotoPack,
  getPhotoPackView,
  recordPhotoPackShown,
  startPhotoPackCheckout,
} from "@/lib/photo-pack-server";
import { getStripeCheckoutLocale, getStripeReturnBaseUrl } from "@/lib/stripe/checkout";

// Pack photos, côté client : état, ajout, « Non merci » et mesure d'affichage.
// Éligibilité, prix et animal sont relus côté serveur ; ce que le navigateur
// envoie d'autre est ignoré. L'adresse du transfert ne sort jamais d'ici.

export const maxDuration = 60;

const json = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

type Context = { params: Promise<{ bookingId: string }> };

/** ?sync=1 : retour de la page de paiement, qui peut précéder le webhook. */
export async function GET(request: NextRequest, { params }: Context) {
  const session = await auth();
  if (!session?.user?.id) return json({ error: "Non connecté" }, 401);
  const { bookingId } = await params;
  try {
    const view = await getPhotoPackView(bookingId, session.user.id, { sync: request.nextUrl.searchParams.get("sync") === "1" });
    return view ? json({ photoPack: view }) : json({ error: "Réservation introuvable" }, 404);
  } catch (error) {
    console.error("[pack-photos] lecture impossible", { bookingId, error: error instanceof Error ? error.message : String(error) });
    return json({ error: "Pack photos indisponible" }, 500);
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  const session = await auth();
  if (!session?.user?.id) return json({ error: "Non connecté" }, 401);
  const { bookingId } = await params;
  const body = await request.json().catch(() => null);
  const placement = body?.placement;
  if (!isPhotoPackPlacement(placement)) return json({ error: "Demande invalide" }, 400);

  try {
    if (body.action === "shown" || body.action === "decline") {
      const record = body.action === "shown" ? recordPhotoPackShown : declinePhotoPack;
      return (await record(bookingId, session.user.id, placement)) ? json({ success: true }) : json({ error: "Réservation introuvable" }, 404);
    }
    if (body.action !== "checkout") return json({ error: "Demande invalide" }, 400);

    const locale = getStripeCheckoutLocale(request);
    const result = await startPhotoPackCheckout({
      bookingId,
      userId: session.user.id,
      consent: body.consent === true,
      placement,
      locale: locale === "auto" ? "fr" : locale,
      baseUrl: getStripeReturnBaseUrl(request),
    });
    if (result.ok) return json({ url: result.url });
    return json({ error: result.error }, result.error === "NOT_FOUND" ? 404 : result.error === "CONSENT" ? 400 : 409);
  } catch (error) {
    console.error("[pack-photos] traitement impossible", { bookingId, error: error instanceof Error ? error.message : String(error) });
    return json({ error: "FAILED" }, 502);
  }
}
