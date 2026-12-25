import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { isLatePickupEnabled } from "@/lib/retard-reprise";
import {
  chargeLatePickup,
  getLatePickupState,
  LatePickupError,
  previewLatePickup,
  resendLatePickupEmail,
  verifyLatePickup,
  waiveLatePickup,
} from "@/lib/retard-reprise-server";

// L'appel à Stripe doit pouvoir finir avant la coupure de la fonction.
export const maxDuration = 60;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide.");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure invalide.");
const input = z.object({
  pickupDate: date,
  actualDate: date,
  actualTime: time,
  agreedDate: date.nullish(),
  agreedTime: time.nullish(),
  agreedNote: z.string().trim().max(500, "Note trop longue.").nullish(),
});
const schema = z.discriminatedUnion("action", [
  input.extend({ action: z.literal("preview") }),
  input.extend({ action: z.literal("charge"), expectedAmountCents: z.number().int().positive() }),
  input.extend({ action: z.literal("waive") }),
  z.object({ action: z.literal("waive_refused"), pickupDate: date }),
  z.object({ action: z.literal("verify"), pickupDate: date }),
  z.object({ action: z.literal("email"), pickupDate: date }),
]);

type Context = { params: Promise<{ bookingId: string }> };

async function requireTeam() {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) return null;
  return session.user;
}

function errorResponse(error: unknown) {
  if (error instanceof LatePickupError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
  }
  console.error("Retard à la reprise :", error);
  return NextResponse.json({ error: "Traitement non confirmé. Rouvrez la fiche avant de recommencer." }, { status: 500 });
}

const disabled = () => NextResponse.json({ error: "Retard à la reprise désactivé" }, { status: 404 });

// Reprises et décisions déjà prises, sans rien modifier.
export async function GET(_request: NextRequest, { params }: Context) {
  if (!(await requireTeam())) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  if (!isLatePickupEnabled()) return disabled();
  try {
    return NextResponse.json(await getLatePickupState((await params).bookingId));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  const user = await requireTeam();
  if (!user) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  if (!isLatePickupEnabled()) return disabled();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Demande invalide" }, { status: 400 });

  const { bookingId } = await params;
  const actor = { id: user.id!, name: user.name };
  const body = parsed.data;
  try {
    switch (body.action) {
      case "preview":
        return NextResponse.json({ preview: await previewLatePickup(bookingId, body) });
      case "charge":
        return NextResponse.json({ fee: await chargeLatePickup(bookingId, body, actor) });
      case "waive":
      case "waive_refused":
        return NextResponse.json({ fee: await waiveLatePickup(bookingId, body, actor) });
      case "verify":
        return NextResponse.json({ fee: await verifyLatePickup(bookingId, body.pickupDate) });
      case "email":
        return NextResponse.json({ fee: await resendLatePickupEmail(bookingId, body.pickupDate) });
    }
  } catch (error) {
    return errorResponse(error);
  }
}
