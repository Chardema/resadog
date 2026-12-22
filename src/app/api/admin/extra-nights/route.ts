import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isExtraNightEnabled } from "@/lib/extra-night";
import { acknowledgeExtraNightTodo, listExtraNightTodo } from "@/lib/extra-night-server";

// Nuits supplémentaires isolées (solde négatif, solde autorisé, garde
// modifiée, montant inattendu) : à traiter à la main par l'équipe. Aucun
// débit ni remboursement automatique.

const isTeam = (role: string | undefined) => role === "ADMIN" || role === "SITTER";

export async function GET() {
  if (!isExtraNightEnabled()) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const session = await auth();
  if (!session?.user?.id || !isTeam(session.user.role)) {
    return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  }
  return NextResponse.json({ items: await listExtraNightTodo() });
}

/** Acquittement d'un cas traité : { id }. */
export async function POST(request: NextRequest) {
  if (!isExtraNightEnabled()) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const session = await auth();
  if (!session?.user?.id || !isTeam(session.user.role)) {
    return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Identifiant manquant" }, { status: 400 });
  const acknowledged = await acknowledgeExtraNightTodo(id);
  if (!acknowledged) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  return NextResponse.json({ success: true });
}
