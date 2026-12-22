import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isResidentOfferEnabled } from "@/lib/residents";
import { getResidentOfferUsageForUser } from "@/lib/residents-server";

// Offre résidents : usage unique déjà consommé ou non (aperçu du calculateur).
// Lecture seule : rien n'est consommé ici. Réglage RESIDENTS_BUSSY_ACTIF
// absent : 404. Le serveur recalcule l'offre à la création de la demande et au
// Checkout.

export async function GET() {
  if (!isResidentOfferEnabled()) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    const usage = await getResidentOfferUsageForUser(session.user.id);
    return NextResponse.json({ usage }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Offre résidents indisponible :", error);
    return NextResponse.json(null, { status: 503 });
  }
}
