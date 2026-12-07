import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import type { AutoCouponReasonCode } from "@/lib/coupon-codes";

// Aucun coupon automatique : reasonCode pour l'équipe, jamais affiché au
// client. Journal sans donnée personnelle (ni compte, ni e-mail, ni code) ;
// le cas courant « aucun coupon assigné » n'est pas journalisé.
function noAutoCoupon(reasonCode: AutoCouponReasonCode) {
  if (reasonCode !== "NONE_ASSIGNED") console.info("[coupons/auto] coupon automatique non appliqué", { reasonCode });
  return NextResponse.json({ autoCoupon: null, reasonCode });
}

// Récupérer le coupon auto-appliqué de l'utilisateur connecté
export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Vous devez être connecté" },
        { status: 401 }
      );
    }

    // Charger l'utilisateur avec son coupon auto
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      include: {
        autoApplyCoupon: true,
      },
    });

    if (!user || !user.autoApplyCoupon) {
      return noAutoCoupon("NONE_ASSIGNED");
    }

    const coupon = user.autoApplyCoupon;

    // Vérifier si le coupon est toujours valide
    if (!coupon.isActive) {
      return noAutoCoupon("INACTIVE");
    }

    const now = new Date();
    if ((coupon.validFrom && now < coupon.validFrom) || (coupon.validUntil && now > coupon.validUntil)) {
      return noAutoCoupon("NOT_YET_VALID_OR_EXPIRED");
    }

    if (coupon.maxUses && coupon.currentUses >= coupon.maxUses) {
      return noAutoCoupon("MAX_USES");
    }

    const userEmail = session.user.email?.toLowerCase() || "";
    if (coupon.restrictedTo.length > 0 && !coupon.restrictedTo.map((email) => email.toLowerCase()).includes(userEmail)) {
      return noAutoCoupon("ACCOUNT_RESTRICTED");
    }

    return NextResponse.json({
      autoCoupon: {
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        minAmount: coupon.minAmount,
      },
    });
  } catch (error) {
    console.error("Erreur lors du chargement du coupon auto:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}
