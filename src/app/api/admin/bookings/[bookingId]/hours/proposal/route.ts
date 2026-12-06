import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { cancelHoursProposal } from "@/lib/day-care-hours-gap";

const MESSAGES: Record<string, { status: number; error: string }> = {
  NOT_FOUND: { status: 404, error: "Aucune modification en attente de paiement pour cette réservation." },
  CLOSED: { status: 409, error: "Cette modification n'est plus en attente." },
  IN_PROGRESS: { status: 409, error: "Le client vient de payer l'écart : le paiement est en cours de traitement, la modification ne peut plus être annulée." },
  BUSY: { status: 409, error: "Une page de paiement est ouverte pour le client. Réessayez dans quelques minutes." },
};

// Annulation par l'équipe d'une modification en attente de paiement : la
// session Checkout encore ouverte est expirée d'abord ; horaires d'origine conservés.
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
    return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  }
  const { bookingId } = await params;
  try {
    const result = await cancelHoursProposal({ bookingId, userName: session.user.name || session.user.email || "Équipe" });
    if (result.ok) return NextResponse.json({ success: true, message: "Modification annulée : les horaires d'origine restent valables." });
    const { status, error } = MESSAGES[result.reason];
    return NextResponse.json({ error }, { status });
  } catch (error) {
    console.error(`Annulation de la modification d'horaires ${bookingId} impossible:`, error);
    return NextResponse.json({ error: "Annulation impossible pour le moment." }, { status: 500 });
  }
}
