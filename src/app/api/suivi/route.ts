import { NextResponse } from "next/server";
import { readTrackingView } from "@/lib/booking-tracking-link";

// Page privée de suivi (C29 à C34). Le jeton arrive dans le corps d'un POST,
// jamais dans l'adresse. Lecture seule : aucune modification de la demande,
// aucune session ouverte. Jeton mal formé, inconnu ou expiré : même réponse.

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow" };

export async function POST(request: Request) {
  let token: unknown;
  try {
    token = (await request.json())?.token;
  } catch {
    token = undefined;
  }
  try {
    const view = await readTrackingView(token);
    if (!view) return NextResponse.json({ valid: false }, { headers: NO_STORE });
    return NextResponse.json({ valid: true, view }, { headers: NO_STORE });
  } catch (error) {
    console.error("[suivi]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}
