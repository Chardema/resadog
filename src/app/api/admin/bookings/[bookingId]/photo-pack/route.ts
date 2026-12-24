import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isPhotoPackRefundReason } from "@/lib/photo-pack";
import {
  acknowledgePhotoPack,
  refundPhotoPack,
  resendPhotoPackDelivery,
  savePhotoPackLink,
  type PhotoPackTeamError,
} from "@/lib/photo-pack-server";

// Pack photos, côté équipe : livrer, remplacer le lien, renvoyer l'e-mail,
// rembourser, acquitter un signalement. Toujours actif, même sans proposition.

export const maxDuration = 60;

const MESSAGES: Record<PhotoPackTeamError, string> = {
  LINK: "Seuls les liens en https://swisstransfer.com ou https://www.swisstransfer.com sont acceptés. Vérifiez qu'il a bien été copié en entier.",
  CHECKS: "Cochez les deux vérifications avant de livrer.",
  NOT_FOUND: "Pack photos introuvable.",
  NOT_PAID: "Ce pack n'est pas payé, ou il a déjà été livré ou remboursé.",
  NOT_DELIVERED: "Ce pack n'est pas livré, ou son lien a expiré.",
  RESEND_USED: "Un nouveau lien a déjà été donné après l'expiration : les conditions n'en prévoient qu'un seul.",
  RESEND_REQUEST: "Indiquez la date de la demande du client : elle doit être dans le mois suivant l'expiration, et pas dans le futur.",
  BOOKING_CLOSED: "Cette garde est annulée : le pack ne peut plus être livré.",
  REFUND_FAILED: "Le remboursement n'a pas abouti. Il est à reprendre dans Stripe.",
  EMAIL_FAILED: "L'e-mail n'a pas pu partir. Réessayez dans un instant.",
};

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function POST(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
    return NextResponse.json({ error: "Accès non autorisé" }, { status: 403, headers: NO_STORE });
  }
  const { bookingId } = await params;
  const body = await request.json().catch(() => null);

  try {
    let result: { ok: true } | { ok: false; error: PhotoPackTeamError };
    switch (body?.action) {
      case "deliver":
      case "replace":
        result = await savePhotoPackLink(bookingId, {
          link: body.link,
          hasPassword: body.hasPassword,
          sharpPhotosConfirmed: body.sharpPhotosConfirmed,
          noGpsConfirmed: body.noGpsConfirmed,
          replace: body.action === "replace",
          requestedOn: body.requestedOn,
        }, session.user.id);
        break;
      case "resend":
        result = await resendPhotoPackDelivery(bookingId);
        break;
      case "refund":
        if (!isPhotoPackRefundReason(body.reason)) {
          return NextResponse.json({ error: "Motif manquant" }, { status: 400, headers: NO_STORE });
        }
        result = await refundPhotoPack(bookingId, body.reason);
        break;
      case "acknowledge":
        result = (await acknowledgePhotoPack(bookingId)) ? { ok: true } : { ok: false, error: "NOT_FOUND" };
        break;
      default:
        return NextResponse.json({ error: "Action inconnue" }, { status: 400, headers: NO_STORE });
    }
    if (result.ok) return NextResponse.json({ success: true }, { headers: NO_STORE });
    const status = { LINK: 400, RESEND_REQUEST: 400, CHECKS: 400, NOT_FOUND: 404, REFUND_FAILED: 502, EMAIL_FAILED: 502 }[result.error as string] ?? 409;
    return NextResponse.json({ error: MESSAGES[result.error], code: result.error }, { status, headers: NO_STORE });
  } catch (error) {
    // Le message seulement : le corps de la demande contient l'adresse du transfert.
    console.error("[pack-photos] action équipe non faite", { bookingId, action: body?.action, error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ error: "Action non faite. Réessayez dans un instant." }, { status: 500, headers: NO_STORE });
  }
}
