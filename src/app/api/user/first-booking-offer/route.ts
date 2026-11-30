import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getFirstBookingEligibility } from "@/lib/first-booking-offer";

// Aperçu du calculateur seulement : le serveur recalcule l'éligibilité à la
// création de la demande et au Checkout.
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    const eligibility = await getFirstBookingEligibility({ userId: session.user.id });
    return NextResponse.json(eligibility, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Éligibilité offre 1re réservation indisponible :", error);
    return NextResponse.json({ eligible: false, reason: null }, { status: 503 });
  }
}
