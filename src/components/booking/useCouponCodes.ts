"use client";

import { useEffect, useRef, useState } from "react";
import type { useSession } from "next-auth/react";
import { ISOLATED_NIGHT_CHANGED_CODE } from "@/lib/nuit-isolee";
import { FIRST_BOOKING_OFFER_CHANGED_CODE, PRICE_CHANGED_CODE, type CouponValidateSuccess } from "@/lib/coupon-codes";
import type { PriceUpdateVariant } from "@/lib/coupon-messages";
import { createCouponRevalidator, type CouponPriceSnapshot, type CouponRefusalInfo } from "@/lib/coupon-recalc";

export function useCouponCodes({
  session,
  status,
}: {
  session: ReturnType<typeof useSession>["data"];
  status: ReturnType<typeof useSession>["status"];
}) {
  // Coupons. `data` : dernière validation acceptée du code appliqué ;
  // `error` : message local du champ (clic sur « OK »).
  const [couponStatus, setCouponStatus] = useState<{
    applied: boolean;
    loading: boolean;
    isAuto: boolean;
    data: CouponValidateSuccess | null;
    error: string;
  }>({
    applied: false,
    loading: false,
    isAuto: false,
    data: null,
    error: "",
  });
  // Refus du serveur pour le code du champ : M-B si le code était appliqué
  // (`wasApplied`), sinon la raison seule sous le champ.
  const [couponRefusal, setCouponRefusal] = useState<(CouponRefusalInfo & { code: string; wasApplied: boolean }) | null>(null);
  // Recalcul du code appliqué après un changement du devis : M-E pendant
  // l'attente et l'appel, M-F s'il échoue (ancien total grisé, code gardé).
  const [couponRecalc, setCouponRecalc] = useState<
    { kind: "idle" } | { kind: "pending" } | { kind: "failed"; previousTotal: number | null }
  >({ kind: "idle" });
  // M-A : la croix ferme le bandeau, l'ancien total barré reste jusqu'au
  // prochain changement du devis.
  const [couponPriceUpdate, setCouponPriceUpdate] = useState<{
    before: number;
    after: number;
    code: string;
    variant: PriceUpdateVariant;
    bannerOpen: boolean;
  } | null>(null);
  // M-D : code tapé, jamais validé (champ quitté ou clic sur « Payer »).
  const [couponHint, setCouponHint] = useState(false);
  // Refus 409 de /api/bookings (M-C ou offre 1re réservation) ; le bouton de
  // paiement devient « Voir le nouveau total » jusqu'au premier appui.
  const [bookingConflict, setBookingConflict] = useState<
    { code: typeof PRICE_CHANGED_CODE; newTotal: number } | { code: typeof FIRST_BOOKING_OFFER_CHANGED_CODE; message: string } | { code: typeof ISOLATED_NIGHT_CHANGED_CODE; message: string; newTotal: number } | null
  >(null);
  const [reviewTotalPending, setReviewTotalPending] = useState(false);
  // Coupon offert au compte : jamais écrit dans le champ avant d'être appliqué.
  const [autoCouponCode, setAutoCouponCode] = useState<string | null>(null);
  // Code automatique déjà essayé : « CODE » après un succès ou un refus,
  // « CODE|devis » après une erreur (nouvel essai au prochain changement).
  const autoCouponTriedRef = useRef("");
  // Jeton de la dernière validation acceptée (revalidation non comptée dans
  // la limite de 20 par heure), lié à un code.
  const acceptedTokenRef = useRef<{ code: string; token: string } | null>(null);
  const [couponRevalidator] = useState(() => createCouponRevalidator());
  // Dernier total stable affiché, et celui d'avant la série de changements (M-A).
  const couponStableRef = useRef<CouponPriceSnapshot | null>(null);
  const couponBeforeRef = useRef<CouponPriceSnapshot | null>(null);
  const couponRevalidatedRef = useRef(false);
  const promoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const fetchAutoCoupon = async () => {
      try {
        const res = await fetch("/api/coupons/auto");
        if (!res.ok) return;
        const data = await res.json();
        // Aucun coupon (reasonCode pour l'équipe, jamais affiché) : rien,
        // champ vide (15.3).
        if (typeof data.autoCoupon?.code !== "string" || !data.autoCoupon.code) return;
        setAutoCouponCode(data.autoCoupon.code.trim().toUpperCase());
      } catch {}
    };

    if (status === "authenticated" && session?.user) fetchAutoCoupon();
  }, [session, status]);

  return {
    couponStatus,
    setCouponStatus,
    couponRefusal,
    setCouponRefusal,
    couponRecalc,
    setCouponRecalc,
    couponPriceUpdate,
    setCouponPriceUpdate,
    couponHint,
    setCouponHint,
    bookingConflict,
    setBookingConflict,
    reviewTotalPending,
    setReviewTotalPending,
    autoCouponCode,
    autoCouponTriedRef,
    acceptedTokenRef,
    couponRevalidator,
    couponStableRef,
    couponBeforeRef,
    couponRevalidatedRef,
    promoInputRef,
  };
}
