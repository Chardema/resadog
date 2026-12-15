"use client";

import type { useSession } from "next-auth/react";
import Link from "next/link";
import type { Dispatch, FormEvent, JSX, SetStateAction } from "react";
import AuthLink from "@/components/auth/AuthLink";
import { Button } from "@/components/ui/button";
import type { getCouponTexts } from "@/lib/coupon-messages";
import { MIN_DISPLAY_PRICE } from "@/lib/pricing";
import type { BookingFormData, Pet } from "./types";

type BookingBottomBarProps = {
  status: ReturnType<typeof useSession>["status"];
  t: (value: string) => string;
  step: number;
  pets: Pet[];
  isLoading: boolean;
  legalAccepted: boolean;
  formData: BookingFormData;
  setFormData: Dispatch<SetStateAction<BookingFormData>>;
  setIsSimulationManual: Dispatch<SetStateAction<boolean>>;
  eligiblePets: Pet[];
  reviewTotalPending: boolean;
  availabilityStatus: { checking: boolean; available: boolean; message: string; unavailableDates: string[]; };
  calculateTotalPrice: () => number;
  formatAmount: (value: number | null | undefined) => string;
  couponTexts: ReturnType<typeof getCouponTexts>;
  couponPriceStale: boolean;
  finalDisplayedTotal: number;
  balanceMandateMissing: boolean;
  handleSubmit: (e?: FormEvent<Element> | undefined) => Promise<void>;
  goNext: () => void;
  step1CanContinue: boolean;
  dayCarePickupMissing: boolean;
  step2CanContinue: boolean;
  canConfirmAndPay: boolean;
  currentServicePreview: { amount: number; unitLabel: string; } | null;
  payBlocked: boolean;
  renderCouponBanner: (placement: "bar" | "inline") => JSX.Element | null;
  renderStaleTotal: (id: string, size: "bar" | "box" | "recap") => JSX.Element;
};

export function BookingBottomBar({
  status,
  t,
  step,
  pets,
  isLoading,
  legalAccepted,
  formData,
  setFormData,
  setIsSimulationManual,
  eligiblePets,
  reviewTotalPending,
  availabilityStatus,
  calculateTotalPrice,
  formatAmount,
  couponTexts,
  couponPriceStale,
  finalDisplayedTotal,
  balanceMandateMissing,
  handleSubmit,
  goNext,
  step1CanContinue,
  dayCarePickupMissing,
  step2CanContinue,
  canConfirmAndPay,
  currentServicePreview,
  payBlocked,
  renderCouponBanner,
  renderStaleTotal,
}: BookingBottomBarProps) {
  return (
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-orange-200/80 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_25px_rgba(31,41,51,0.08)] backdrop-blur-md md:hidden">
        {renderCouponBanner("bar")}
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          {/* Libellé, puis montant et badge sur une même ligne : le badge passe
              sous le montant s'il manque de place (flex-wrap), sans jamais
              glisser sous le bouton. */}
          <div className="min-w-0">
            <span className="block text-[11px] font-bold uppercase leading-tight tracking-wide text-gray-500">
              Total estimé
            </span>
            {couponPriceStale && finalDisplayedTotal > 0 && !dayCarePickupMissing ? (
              <div className="flex flex-wrap items-center gap-x-2">{renderStaleTotal("coupon-price-status-bar", "bar")}</div>
            ) : (
            <div className="flex flex-wrap items-center gap-x-2">
              <p data-no-translate className="min-w-0 truncate text-lg font-extrabold text-gray-950">
                {finalDisplayedTotal > 0 && !dayCarePickupMissing
                  ? formatAmount(finalDisplayedTotal)
                  : currentServicePreview
                    ? `${t("Dès")} ${formatAmount(currentServicePreview.amount)}`
                    : `${t("Dès")} ${formatAmount(MIN_DISPLAY_PRICE)}`}
              </p>
              {dayCarePickupMissing ? null : availabilityStatus.checking ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                  Vérification…
                </span>
              ) : calculateTotalPrice() > 0 ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    availabilityStatus.available
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {availabilityStatus.available ? "Disponible" : "Indisponible"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                  Simulation en direct
                </span>
              )}
            </div>
            )}
          </div>

          <div className="shrink-0">
            {step === 1 && (
              <Button
                type="button"
                onClick={goNext}
                disabled={!step1CanContinue}
                className="h-11 rounded-xl bg-gray-900 px-4 text-sm font-bold text-white hover:bg-orange-800"
              >
                Choisir les dates →
              </Button>
            )}
            {step === 2 && (
              <Button
                type="button"
                onClick={goNext}
                disabled={!step2CanContinue}
                className={`rounded-xl bg-gray-900 px-4 text-sm font-bold text-white hover:bg-orange-800 ${dayCarePickupMissing ? "h-auto min-h-11 max-w-[10.5rem] whitespace-normal py-2 leading-tight" : "h-11"}`}
              >
                {dayCarePickupMissing ? <>Choisissez une heure de reprise</> : <>Voir le récapitulatif →</>}
              </Button>
            )}
            {step === 3 && (
              canConfirmAndPay ? (
                <Button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={isLoading || !legalAccepted || balanceMandateMissing}
                  aria-disabled={payBlocked || undefined}
                  aria-describedby={payBlocked ? "coupon-price-status-bar" : undefined}
                  className={`h-auto min-h-11 min-w-[7.5rem] max-w-[11rem] whitespace-normal rounded-xl bg-green-700 px-4 py-2 text-center text-sm font-bold leading-tight text-white hover:bg-green-800 disabled:bg-green-100 disabled:text-green-800 disabled:opacity-100 ${payBlocked ? "cursor-not-allowed bg-green-100 text-green-800 hover:bg-green-100" : ""}`}
                >
                  {/* DE « Zahlungspflichtig buchen » : libellé à faire valider
                      par un juriste (voir « Payer & confirmer » dans i18n.de.ts). */}
                  {isLoading ? "Chargement..." : reviewTotalPending ? <span data-no-translate>{couponTexts.checkNewTotal}</span> : "Payer & confirmer"}
                </Button>
              ) : status !== "authenticated" ? (
                <AuthLink
                  href="/auth/signup?callbackUrl=/booking"
                  className="inline-flex min-h-11 min-w-[7.5rem] max-w-[11rem] items-center justify-center rounded-xl bg-gray-950 px-4 py-2 text-center text-sm font-bold leading-tight text-white hover:bg-orange-800"
                >
                  Continuer &amp; réserver →
                </AuthLink>
              ) : eligiblePets.length > 0 ? (
                <Button
                  type="button"
                  onClick={() => {
                    setIsSimulationManual(false);
                    if (formData.petIds.length === 0) {
                      setFormData((prev) => ({ ...prev, petIds: [eligiblePets[0].id] }));
                    }
                  }}
                  className="h-auto min-h-11 min-w-[7.5rem] max-w-[11rem] whitespace-normal rounded-xl bg-gray-950 px-4 py-2 text-center text-sm font-bold leading-tight text-white hover:bg-orange-800"
                >
                  Continuer &amp; réserver →
                </Button>
              ) : (
                <Link
                  href={pets.length > 0 ? `/pets/${pets[0].id}/edit` : "/pets/new?returnTo=/booking"}
                  className="inline-flex min-h-11 min-w-[7.5rem] max-w-[11rem] items-center justify-center rounded-xl bg-gray-950 px-4 py-2 text-center text-sm font-bold leading-tight text-white hover:bg-orange-800"
                >
                  Continuer &amp; réserver →
                </Link>
              )
            )}
          </div>
        </div>
      </div>
  );
}
