"use client";

import type { Dispatch, SetStateAction } from "react";
import { FIRST_BOOKING_OFFER_CHANGED_CODE, PRICE_CHANGED_CODE } from "@/lib/coupon-codes";
import { ISOLATED_NIGHT_CHANGED_CODE, ISOLATED_NIGHT_LOST_CODE } from "@/lib/nuit-isolee";
import { REFERRAL_LOST_CODE } from "@/lib/parrainage";
import { RESIDENT_LOST_CODE } from "@/lib/residents";
import { RETURN_CODE_LOST_CODE } from "@/lib/code-retour";
import { getCouponRefusal, getCouponSubmission, hasUnvalidatedCode } from "@/lib/coupon-recalc";
import { getLegalDocumentVersion } from "@/lib/legal";
import type { LatePickupCap } from "@/lib/retard-reprise";
import type { BalanceMandateTerms } from "@/lib/payment-plan";
import type { ExtraNightSide } from "@/lib/pricing";
import { getBalanceMandateRequiredError, type toPaymentPlanLocale } from "@/lib/payment-plan-text";
import { getUniqueVisitDates, getValidVisitSlots, isHourlyService } from "./bookingShared";
import type { useCouponCodes } from "./useCouponCodes";
import type { BookingFormData, DateConfig, Pet, ServerDepositPlan, VisitSlot } from "./types";

type CouponCodes = ReturnType<typeof useCouponCodes>;

// Envoi de la demande : /api/bookings, puis /api/stripe/checkout. Aucun hook
// React ici : la page l'appelle une fois tous les montants calculés, et
// `handleSubmit` lit les valeurs du rendu en cours, comme avant.
export function useBookingSubmit({
  reviewTotalPending,
  showNewTotal,
  couponPriceStale,
  formData,
  appliedCouponCode,
  couponRefusal,
  setCouponHint,
  focusPromoInput,
  legalAccepted,
  setError,
  balanceMandateMissing,
  planLocale,
  setIsLoading,
  useSameDates,
  finalDisplayedTotal,
  visitSlots,
  calculateLastMinuteTotal,
  firstBookingApplies,
  extraNightSide,
  isolatedNightStartDate,
  setIsolatedNightDeclined,
  onReferralLost,
  residentAddress,
  onResidentLost,
  returnCode,
  onReturnCodeLost,
  calculateTotalPrice,
  couponStatus,
  petConfigs,
  pets,
  calculatePriceDetailForPet,
  pendingDepositPlan,
  setBookingConflict,
  retryCouponRevalidation,
  setFirstBookingEligible,
  setReviewTotalPending,
  setPricingNow,
  setCouponStatus,
  setCouponRefusal,
  depositTerms,
  balanceMandateAccepted,
  setServerDepositPlan,
  depositFormKey,
  latePickupEnabled,
  latePickup,
  onLatePickupMissing,
}: {
  reviewTotalPending: boolean;
  showNewTotal: () => void;
  couponPriceStale: boolean;
  formData: BookingFormData;
  appliedCouponCode: string | null;
  couponRefusal: CouponCodes["couponRefusal"];
  setCouponHint: CouponCodes["setCouponHint"];
  focusPromoInput: () => void;
  legalAccepted: boolean;
  setError: Dispatch<SetStateAction<string>>;
  balanceMandateMissing: boolean;
  planLocale: ReturnType<typeof toPaymentPlanLocale>;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  useSameDates: boolean;
  finalDisplayedTotal: number;
  visitSlots: VisitSlot[];
  calculateLastMinuteTotal: () => number;
  firstBookingApplies: boolean;
  extraNightSide: ExtraNightSide | null;
  // Date de la nuit isolée affichée avec sa remise (null sinon).
  isolatedNightStartDate: string | null;
  setIsolatedNightDeclined: (declined: { startDate: string; previousTotal: number }) => void;
  // Parrainage perdu au paiement (code expiré ou première garde consommée).
  onReferralLost: (reason: "EXPIRED" | "NOT_FIRST") => void;
  // Offre résidents affichée : adresse déclarée, revérifiée par le serveur.
  residentAddress: string | null;
  // Offre résidents consommée par une autre demande avant le paiement.
  onResidentLost: () => void;
  // Code de retour validé : bénéficiaire, code et crédit revérifiés par le serveur.
  returnCode: string | null;
  // Code de retour refusé à la création ou perdu avant le paiement (C3).
  onReturnCodeLost: () => void;
  calculateTotalPrice: () => number;
  couponStatus: CouponCodes["couponStatus"];
  petConfigs: Record<string, DateConfig>;
  pets: Pet[];
  calculatePriceDetailForPet: (config: DateConfig, pet: Pet) => { total: number; surchargeTotal: number };
  pendingDepositPlan: ServerDepositPlan | null;
  setBookingConflict: CouponCodes["setBookingConflict"];
  retryCouponRevalidation: () => void;
  setFirstBookingEligible: Dispatch<SetStateAction<boolean>>;
  setReviewTotalPending: CouponCodes["setReviewTotalPending"];
  setPricingNow: Dispatch<SetStateAction<Date>>;
  setCouponStatus: CouponCodes["setCouponStatus"];
  setCouponRefusal: CouponCodes["setCouponRefusal"];
  depositTerms: BalanceMandateTerms | null;
  balanceMandateAccepted: boolean;
  setServerDepositPlan: Dispatch<SetStateAction<ServerDepositPlan | null>>;
  depositFormKey: string;
  // Retard à la reprise : réglage reçu de la page, puis accord (null si la
  // prestation n'est pas concernée).
  latePickupEnabled: boolean;
  latePickup: { cap: LatePickupCap; accepted: boolean } | null;
  onLatePickupMissing: () => void;
}) {
  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (reviewTotalPending) {
      showNewTotal();
      return;
    }
    // Prix en calcul (M-E) ou à vérifier (M-F) : bouton grisé, rien n'est créé.
    if (couponPriceStale) return;
    // Code tapé sans « OK » : jamais envoyé ni perdu en silence (M-D).
    if (hasUnvalidatedCode({ fieldCode: formData.promoCode, appliedCode: appliedCouponCode, refusedCode: couponRefusal?.code ?? null })) {
      setCouponHint(true);
      focusPromoInput();
      return;
    }
    if (!legalAccepted) {
      setError("Vous devez accepter les conditions contractuelles avant de continuer.");
      return;
    }
    if (balanceMandateMissing) {
      setError(getBalanceMandateRequiredError(planLocale));
      return;
    }
    if (latePickup && !latePickup.accepted) {
      onLatePickupMissing();
      return;
    }
    setIsLoading(true);
    setError("");

    const bookingsToCreate = [];

    if (useSameDates) {
        const price = finalDisplayedTotal;

        let startDate = formData.startDate;
        let endDate = formData.endDate;
        if (isHourlyService(formData.serviceType)) {
            const valid = getUniqueVisitDates(visitSlots);
            if (valid.length > 0) { startDate = valid[0]; endDate = valid[valid.length - 1]; }
        }

        bookingsToCreate.push({
            petIds: formData.petIds,
            pricingPetIds: formData.petIds,
            startDate,
            endDate,
            startTime: formData.startTime,
            endTime: formData.endTime,
            serviceType: formData.serviceType,
            expectedLastMinuteFee: calculateLastMinuteTotal(),
            expectFirstBookingOffer: firstBookingApplies,
            // Dates déjà prolongées : le serveur recalcule la remise de la nuit.
            ...(extraNightSide ? { extraNight: extraNightSide } : {}),
            // Remise affichée : le serveur reste seul juge de la nuit isolée.
            ...(isolatedNightStartDate ? { expectIsolatedNight: true } : {}),
            // Offre résidents : commune et usage unique décidés par le serveur.
            ...(residentAddress ? { residentAddress } : {}),
            // Code de retour : le serveur compare et retient la meilleure offre.
            ...(returnCode ? { returnCode } : {}),
            ...(latePickup ? { latePickupAccepted: true } : {}),
            totalPrice: price,
            depositAmount: price,
            notes: formData.notes,
            // Code validé seulement, et total affiché (409 PRICE_CHANGED s'il diffère).
            ...getCouponSubmission({ appliedCode: appliedCouponCode, displayedTotal: price }),
            serviceDetails: isHourlyService(formData.serviceType)
              ? { visitSlots: getValidVisitSlots(visitSlots), serviceAddress: formData.serviceAddress }
              : undefined,
        });
    } else {
        const totalRaw = calculateTotalPrice();
        const discountRatio = (couponStatus.applied && couponStatus.data) ? (couponStatus.data.finalAmount / totalRaw) : 1;

        for (const petId of formData.petIds) {
            const config = petConfigs[petId];
            const pet = pets.find(p => p.id === petId);
            if (!pet || !config) continue;

            const details = calculatePriceDetailForPet(config, pet);
            const finalPrice = details.total * discountRatio;

            let startDate = config.startDate;
            let endDate = config.endDate;
            if (isHourlyService(formData.serviceType)) {
                const valid = getUniqueVisitDates(config.visitSlots);
                if (valid.length > 0) { startDate = valid[0]; endDate = valid[valid.length - 1]; }
            }

            bookingsToCreate.push({
                petIds: [petId],
                pricingPetIds: formData.petIds,
                startDate,
                endDate,
                startTime: config.startTime,
                endTime: config.endTime,
                serviceType: formData.serviceType,
                expectedLastMinuteFee: details.surchargeTotal,
                expectFirstBookingOffer: firstBookingApplies,
                totalPrice: finalPrice,
                depositAmount: finalPrice,
                notes: formData.notes,
                promoCode: appliedCouponCode ?? undefined,
                ...(latePickup ? { latePickupAccepted: true } : {}),
                serviceDetails: isHourlyService(formData.serviceType)
                  ? { visitSlots: getValidVisitSlots(config.visitSlots), serviceAddress: formData.serviceAddress }
                  : undefined,
            });
        }
    }

    try {
        const createdBookingIds: string[] = pendingDepositPlan ? [...pendingDepositPlan.bookingIds] : [];
        for (const bookingData of pendingDepositPlan ? [] : bookingsToCreate) {
             const res = await fetch("/api/bookings", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(bookingData),
             });
             const data = await res.json();
             if (!res.ok && (data.code === PRICE_CHANGED_CODE || data.code === FIRST_BOOKING_OFFER_CHANGED_CODE || data.code === ISOLATED_NIGHT_CHANGED_CODE)) {
               // Rien n'est créé. Le serveur fait foi : le récapitulatif est
               // recalculé, un seul message (collé à la barre) et le bouton
               // devient « Voir le nouveau total ».
               if (data.code === PRICE_CHANGED_CODE) {
                 setBookingConflict({ code: PRICE_CHANGED_CODE, newTotal: Number(data.newTotal) || 0 });
                 retryCouponRevalidation();
               } else if (data.code === ISOLATED_NIGHT_CHANGED_CODE) {
                 // Voisine libérée : la remise ne s'applique plus, nouveau total
                 // affiché et accord redemandé.
                 if (isolatedNightStartDate) setIsolatedNightDeclined({ startDate: isolatedNightStartDate, previousTotal: finalDisplayedTotal });
                 setBookingConflict({ code: ISOLATED_NIGHT_CHANGED_CODE, message: "", newTotal: Number(data.newTotal) || 0 });
               } else {
                 setFirstBookingEligible(data.firstBookingEligible === true);
                 setBookingConflict({ code: FIRST_BOOKING_OFFER_CHANGED_CODE, message: typeof data.error === "string" ? data.error : "" });
               }
               setReviewTotalPending(true);
               setPricingNow(new Date());
               setIsLoading(false);
               return;
             }
             if (!res.ok && data.code === RETURN_CODE_LOST_CODE) {
               // Rien n'est créé : C3, prix sans le code, le client revalide.
               onReturnCodeLost();
               setIsLoading(false);
               return;
             }
             const refusal = !res.ok && appliedCouponCode ? getCouponRefusal(res.status, data) : null;
             if (refusal && appliedCouponCode) {
               // Coupon refusé à la création : M-B, code gardé, prix sans le code.
               setCouponStatus(p => ({ applied: false, loading: false, isAuto: p.isAuto, data: null, error: "" }));
               setCouponRefusal({ ...refusal, code: appliedCouponCode, wasApplied: true });
               setIsLoading(false);
               return;
             }
             if (!res.ok) throw new Error(data.error);
             createdBookingIds.push(data.booking.id);
        }

        const resCheckout = await fetch("/api/stripe/checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bookingIds: createdBookingIds,
              promoCode: appliedCouponCode ?? undefined,
              legalAccepted: true,
              legalVersion: getLegalDocumentVersion(latePickupEnabled),
              ...(latePickup ? { latePickupConsent: { accepted: true, cap: latePickup.cap, locale: planLocale } } : {}),
              ...(depositTerms ? {
                balanceMandate: {
                  accepted: balanceMandateAccepted,
                  balanceAmount: depositTerms.balanceAmount,
                  balanceDueDate: depositTerms.balanceDueDate,
                },
              } : {}),
            }),
        });
        const dataCheckout = await resCheckout.json();
        if (!resCheckout.ok && dataCheckout.code === "BALANCE_MANDATE_REQUIRED" && dataCheckout.paymentPlan) {
          // Conditions recalculées par le serveur : on les affiche et on
          // redemande l'autorisation, sans recréer la réservation.
          setServerDepositPlan({
            formKey: depositFormKey,
            bookingIds: createdBookingIds,
            terms: {
              depositAmount: dataCheckout.paymentPlan.depositAmount,
              balanceAmount: dataCheckout.paymentPlan.balanceAmount,
              balanceDueDate: dataCheckout.paymentPlan.balanceDueDate,
            },
          });
          setError(dataCheckout.error);
          setIsLoading(false);
          return;
        }
        if (!resCheckout.ok && dataCheckout.code === "FIRST_BOOKING_OFFER_LOST") {
          // Droit perdu avant paiement : nouveau prix affiché, le client revalide
          // (une nouvelle demande est créée au prix sans l'offre).
          setFirstBookingEligible(false);
          setServerDepositPlan(null);
        }
        if (!resCheckout.ok && dataCheckout.code === ISOLATED_NIGHT_LOST_CODE) {
          // Voisine libérée avant paiement : prix sans la remise, le client revalide.
          if (isolatedNightStartDate) setIsolatedNightDeclined({ startDate: isolatedNightStartDate, previousTotal: finalDisplayedTotal });
          setServerDepositPlan(null);
        }
        if (!resCheckout.ok && dataCheckout.code === REFERRAL_LOST_CODE) {
          // Avantage du filleul perdu avant paiement : prix sans la remise, le
          // client revalide (une nouvelle demande est créée).
          onReferralLost(dataCheckout.reason === "EXPIRED" ? "EXPIRED" : "NOT_FIRST");
          setServerDepositPlan(null);
        }
        if (!resCheckout.ok && dataCheckout.code === RESIDENT_LOST_CODE) {
          // Offre résidents déjà utilisée : prix sans la remise, le client
          // revalide (une nouvelle demande est créée).
          onResidentLost();
          setServerDepositPlan(null);
        }
        if (!resCheckout.ok && dataCheckout.code === RETURN_CODE_LOST_CODE) {
          // Code ou crédit pris par une autre demande : rien n'est débité, prix
          // sans le code, le client revalide (une nouvelle demande est créée).
          onReturnCodeLost();
          setServerDepositPlan(null);
        }
        if (!resCheckout.ok) throw new Error(dataCheckout.error);
        window.location.href = dataCheckout.checkoutUrl;

    } catch (e: unknown) {
        setPricingNow(new Date());
        setError(e instanceof Error ? e.message : "Erreur de connexion");
        setIsLoading(false);
    }
  };

  return handleSubmit;
}
