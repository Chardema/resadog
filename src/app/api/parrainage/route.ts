import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { distributedRateLimit } from "@/lib/rate-limit";
import { isReferralEnabled } from "@/lib/parrainage";
import { attachReferralCode, getRefereeOffer } from "@/lib/parrainage-server";

// Parrainage : avantage du filleul (GET, aperçu du calculateur) et
// rattachement d'un code (POST). Réglage PARRAINAGE_ACTIF absent : 404.
// Le serveur recalcule l'avantage à la création de la demande et au Checkout.

const notFound = () => NextResponse.json({ error: "Introuvable" }, { status: 404 });

export async function GET() {
  if (!isReferralEnabled()) return notFound();
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    const offer = await getRefereeOffer(session.user.id, new Date());
    return NextResponse.json(
      offer ? { active: offer.active, expiresAt: offer.expiresAt.toISOString(), reason: offer.reason } : null,
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Avantage parrainage indisponible :", error);
    return NextResponse.json(null, { status: 503 });
  }
}

const attachSchema = z.object({ code: z.string().trim().min(1).max(40) });

export async function POST(request: NextRequest) {
  if (!isReferralEnabled()) return notFound();
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const { success } = await distributedRateLimit(`referral:${session.user.id}`, { maxRequests: 20, windowSeconds: 3600 });
  if (!success) return NextResponse.json({ error: "Trop de tentatives. Réessayez plus tard." }, { status: 429 });

  const parsed = attachSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, reason: "INVALID" }, { status: 400 });

  const result = await attachReferralCode({ userId: session.user.id, code: parsed.data.code, now: new Date() });
  if (!result.ok) return NextResponse.json(result, { status: result.reason === "INVALID" ? 404 : 409 });
  return NextResponse.json({ ok: true, expiresAt: result.expiresAt.toISOString() });
}
