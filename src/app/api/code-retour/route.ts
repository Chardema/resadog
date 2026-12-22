import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isReturnCodeEnabled } from "@/lib/code-retour";
import { checkReturnCodeForUser } from "@/lib/code-retour-server";

// Code de retour : validation pour l'aperçu du calculateur. Lecture seule :
// rien n'est consommé ici. Réglage CODE_RETOUR_ACTIF absent : 404. Refus sans
// détail (C3) : l'historique du client n'est jamais exposé. Le serveur
// recalcule le code à la création de la demande et au Checkout.

export async function GET(request: Request) {
  if (!isReturnCodeEnabled()) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const code = new URL(request.url).searchParams.get("code")?.trim() ?? "";
  const headers = { "Cache-Control": "no-store" };
  if (!code || code.length > 40) return NextResponse.json({ status: "REFUSED" }, { headers });
  try {
    const check = await checkReturnCodeForUser(session.user.id, code, new Date());
    if (!check.ok) return NextResponse.json({ status: "REFUSED" }, { headers });
    return NextResponse.json({
      status: "VALID",
      codeExpiresAt: check.code.expiresAt.toISOString(),
      credit: check.credit
        ? { cents: check.credit.remainingCents, expiresAt: check.credit.expiresAt.toISOString() }
        : null,
    }, { headers });
  } catch (error) {
    console.error("Code de retour indisponible :", error);
    return NextResponse.json(null, { status: 503 });
  }
}
