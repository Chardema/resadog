"use client";

import { motion } from "framer-motion";
import { Check, CheckCircle2, Info, MessageCircleQuestion } from "lucide-react";
import type { useSession } from "next-auth/react";
import Link from "next/link";
import type { Dispatch, JSX, ReactNode, RefObject, SetStateAction } from "react";
import AuthLink from "@/components/auth/AuthLink";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LatePickupConsentBox } from "@/components/retard-reprise/LatePickupConsentBox";
import { useLatePickupEnabled } from "@/components/retard-reprise/LatePickupFlag";
import { ATTENDANCE_DROP_OFF_SUMMARY, ATTENDANCE_SUMMARY } from "@/lib/booking-attendance";
import { dateKeyToLocalDate, getInclusiveCalendarDayCount } from "@/lib/booking-dates";
import { formatGermanLegalVersion, GERMAN_ATTENDANCE_DROP_OFF_SUMMARY, GERMAN_ATTENDANCE_SUMMARY, GERMAN_DEPOSIT_CANCELLATION_SUMMARY, GERMAN_FULL_CANCELLATION_SUMMARY, GERMAN_LEGAL_CONSENT, GERMAN_PREMIUM_POSTPONEMENT } from "@/lib/booking-legal-de";
import { formatBookingDateRanges, formatBookingDateSpan, formatBookingNightsSpan, formatDailyDuration, formatPawCount, formatTimeRange, MINUS_SIGN, MULTIPLICATION_SIGN, pawsLabel } from "@/lib/booking-locale-format";
import { getMergedVisitLine, getPetSubtotalBeforeDiscounts } from "@/lib/booking-recap-lines";
import { countUnit } from "@/lib/count-units";
import type { getCouponTexts, PriceUpdateVariant } from "@/lib/coupon-messages";
import { getLegalDocumentVersion, getLegalDocumentVersionLabel, LEGAL_INFORMATION } from "@/lib/legal";
import { BEST_ADVANTAGE_NOTICE, DAY_PACK_DAYS, DAY_PACK_OFFER_NOTICE, type DiscountSource, type GridDiscountSource, WEEKDAY_EXCLUSION_LABELS } from "@/lib/offers";
import type { BalanceMandateTerms } from "@/lib/payment-plan";
import { getBalanceMandateLabel, getPaymentPlanSummary, type PaymentPlanLocale } from "@/lib/payment-plan-text";
import { calculateSameDayDurationMinutes, type DayPackStatus, EXTENDED_DAY_CARE_NOTICE, getDayPackHint, getHouseSittingDurationTier, isExtendedDayCareDuration, isValidDayCareSchedule, LAST_MINUTE_DESCRIPTION, LAST_MINUTE_LABEL, type OfferPeriod } from "@/lib/pricing";
import type { LatePickupCap } from "@/lib/retard-reprise";
import { isOvernightServiceType } from "@/lib/services";
import { ResidentCatsNotice } from "./ResidentCatsNotice";
import { RETOUR_TEXTS, RetourNotice } from "./RetourNotice";
import { formatVisitDuration, getValidVisitSlots, isHourlyService, type LocaleCode } from "./bookingShared";
import type { BookingFormData, DateConfig, DisplayPriceLine, Pet, VisitSlot } from "./types";

// Rappel du barème dans la case CGV : celui du paiement en deux fois quand la
// réservation relève du plan acompte + solde (spec 07).
const FULL_CANCELLATION_SUMMARY = "L'annulation est gratuite au moins 48 h avant le début de la garde. Passé ce délai, 50 % du montant est retenu, sous réserve des droits légaux.";
const DEPOSIT_CANCELLATION_SUMMARY = "Pour cette réservation payée en deux fois, l'annulation est gratuite au moins 7 jours avant le début de la garde ; ensuite l'acompte est conservé et, à moins de 48 h, 50 % du montant total est retenu, sous réserve des droits légaux.";

// Date de début d'une période de 24 h, avec le jour : « mer. 13/01 ».
const formatPeriodDate = (dateKey: string, localeCode: LocaleCode) =>
  dateKeyToLocalDate(dateKey).toLocaleDateString(localeCode, {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

// « 13/01/2027 à 09:00 ».
const timeWords: Record<LocaleCode, string> = { "fr-FR": "à", "en-GB": "at", "es-ES": "a las", "de-DE": "um" };

type BookingStep3Props = {
  status: ReturnType<typeof useSession>["status"];
  locale: "fr" | "en" | "es" | "de";
  t: (value: string) => string;
  localeCode: "fr-FR" | "en-GB" | "es-ES" | "de-DE";
  direction: number;
  stepTitleRef: (title: HTMLHeadingElement | null) => void;
  pets: Pet[];
  isLoading: boolean;
  useSameDates: true;
  legalAccepted: boolean;
  setLegalAccepted: Dispatch<SetStateAction<boolean>>;
  setAcceptedMandateKey: Dispatch<SetStateAction<string | null>>;
  setPriceIssueOpen: Dispatch<SetStateAction<boolean>>;
  setPriceIssueSent: Dispatch<SetStateAction<boolean>>;
  setPriceIssueError: Dispatch<SetStateAction<string>>;
  formData: BookingFormData;
  setFormData: Dispatch<SetStateAction<BookingFormData>>;
  visitSlots: VisitSlot[];
  setIsSimulationManual: Dispatch<SetStateAction<boolean>>;
  eligiblePets: Pet[];
  activePets: Pet[];
  activePetIds: string[];
  petConfigs: Record<string, DateConfig>;
  notesNotRestored: boolean;
  isPremium: boolean;
  recapTitleRef: RefObject<HTMLHeadingElement | null>;
  couponRecalc: { kind: "idle"; } | { kind: "pending"; } | { kind: "failed"; previousTotal: number | null; };
  couponPendingText: string;
  calendarAwaitingEnd: boolean;
  couponPriceUpdate: { before: number; after: number; code: string; variant: PriceUpdateVariant; bannerOpen: boolean; } | null;
  bookingConflict: { code: "PRICE_CHANGED"; newTotal: number; } | { code: "FIRST_BOOKING_OFFER_CHANGED"; message: string; } | { code: "ISOLATED_NIGHT_CHANGED"; message: string; newTotal: number } | null;
  reviewTotalPending: boolean;
  calculatePriceDetailForPet: (config: DateConfig, pet: Pet) => { total: number; breakdown: string; isPuppy: boolean; surchargeTotal: number; quantity: number; unitPrice: number; priceLines: DisplayPriceLine[]; discountTotal: number; gridSource: "NONE" | GridDiscountSource; offerPeriods: OfferPeriod[]; dayPack: DayPackStatus; };
  formatAmount: (value: number | null | undefined) => string;
  couponTexts: ReturnType<typeof getCouponTexts>;
  getHourlyDurationSummary: () => string;
  getDurationCounts: (slots: VisitSlot[]) => string;
  appliedCouponCode: string | null;
  couponPriceStale: boolean;
  originalDisplayedTotal: number;
  standardPricing: { source: DiscountSource; originalAmount: number; finalAmount: number; discountAmount: number; appliedCouponCode: string | null; premiumDiscount: { discountAmount: number; finalAmount: number; capped: boolean; } | null; hasMultipleAdvantages: boolean; couponNotUsed: boolean; };
  selectedPricing: { source: DiscountSource; originalAmount: number; finalAmount: number; discountAmount: number; appliedCouponCode: string | null; premiumDiscount: { discountAmount: number; finalAmount: number; capped: boolean; } | null; hasMultipleAdvantages: boolean; couponNotUsed: boolean; };
  premiumPricing: { discountAmount: number; finalAmount: number; capped: boolean; } | null;
  customTotalKeptWithPremium: boolean;
  selectedDiscountLabel: string | JSX.Element | null;
  lastMinuteTotal: number;
  finalDisplayedTotal: number;
  // Nuit supplémentaire (réglage actif seulement), sous le total.
  extraNightSlot?: ReactNode;
  estimatedPaws: number;
  standardPaws: number;
  premiumPreviewTotal: number;
  premiumPreviewSavings: number;
  premiumPreviewPaws: number;
  planLocale: PaymentPlanLocale;
  depositTerms: BalanceMandateTerms | null;
  depositTermsKey: string | null;
  balanceMandateAccepted: boolean;
  balanceMandateMissing: boolean;
  // Retard à la reprise (réglage actif, garderie ou hébergement) : case distincte.
  latePickup: { cap: LatePickupCap; accepted: boolean; missing: boolean; onChange: (accepted: boolean) => void } | null;
  goBack: () => void;
  canConfirmAndPay: boolean;
  payBlocked: boolean;
  renderCouponField: (variant: "dark" | "light") => JSX.Element;
  renderCouponBanner: (placement: "bar" | "inline") => JSX.Element | null;
  renderStaleTotal: (id: string, size: "bar" | "box" | "recap") => JSX.Element;
  variants: { enter: (direction: number) => { x: number; opacity: number; }; center: { x: number; opacity: number; }; exit: (direction: number) => { x: number; opacity: number; }; };
};

export function BookingStep3({
  status,
  locale,
  t,
  localeCode,
  direction,
  stepTitleRef,
  pets,
  isLoading,
  useSameDates,
  legalAccepted,
  setLegalAccepted,
  setAcceptedMandateKey,
  setPriceIssueOpen,
  setPriceIssueSent,
  setPriceIssueError,
  formData,
  setFormData,
  visitSlots,
  setIsSimulationManual,
  eligiblePets,
  activePets,
  activePetIds,
  petConfigs,
  notesNotRestored,
  isPremium,
  recapTitleRef,
  couponRecalc,
  couponPendingText,
  calendarAwaitingEnd,
  couponPriceUpdate,
  bookingConflict,
  reviewTotalPending,
  calculatePriceDetailForPet,
  formatAmount,
  couponTexts,
  getHourlyDurationSummary,
  getDurationCounts,
  appliedCouponCode,
  couponPriceStale,
  originalDisplayedTotal,
  standardPricing,
  selectedPricing,
  premiumPricing,
  customTotalKeptWithPremium,
  selectedDiscountLabel,
  lastMinuteTotal,
  finalDisplayedTotal,
  extraNightSlot,
  estimatedPaws,
  standardPaws,
  premiumPreviewTotal,
  premiumPreviewSavings,
  premiumPreviewPaws,
  planLocale,
  depositTerms,
  depositTermsKey,
  balanceMandateAccepted,
  balanceMandateMissing,
  latePickup,
  goBack,
  canConfirmAndPay,
  payBlocked,
  renderCouponField,
  renderCouponBanner,
  renderStaleTotal,
  variants,
}: BookingStep3Props) {
  const latePickupEnabled = useLatePickupEnabled();
  return (
              <motion.div
                key={3}
                custom={direction}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.3 }}
                className="space-y-6"
              >
                    <h2 ref={stepTitleRef} tabIndex={-1} className="text-2xl font-bold text-gray-900 rounded-lg scroll-mt-28 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">Derniers détails 📝</h2>
                    {canConfirmAndPay && renderCouponField("light")}
                    {/* Refus 409 : récapitulatif à jour, entouré en doré. */}
                    <div className={`bg-orange-50 p-6 rounded-3xl border ${bookingConflict ? "border-amber-500 ring-2 ring-amber-400" : "border-orange-100"}`}>
                        <h3 ref={recapTitleRef} tabIndex={-1} className="font-bold text-orange-900 mb-4 scroll-mt-32 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">Récapitulatif</h3>
                        {isHourlyService(formData.serviceType) && (
                          <div className="mb-4 rounded-xl border border-orange-200 bg-white/80 px-4 py-3 text-sm text-gray-700">
                            <span className="font-bold text-gray-900">Adresse : </span>
                            {formData.serviceAddress}
                          </div>
                        )}
                        {formData.serviceType === "HOUSE_SITTING" && (() => {
                          const durationMinutes = calculateSameDayDurationMinutes(formData);
                          const durationTier = getHouseSittingDurationTier(durationMinutes);
                          const dayCount = getInclusiveCalendarDayCount(formData.startDate, formData.endDate);
                          if (!durationTier) return null;
                          return (
                            <div className="mb-4 rounded-xl border border-emerald-200 bg-white/80 px-4 py-3 text-sm text-gray-700">
                              <p><span className="font-bold text-gray-900">Journées : </span>{dayCount} · {formatBookingDateSpan([formData.startDate, formData.endDate], locale)}</p>
                              <p className="mt-1"><span className="font-bold text-gray-900">Horaires quotidiens : </span>{formatTimeRange(formData.startTime, formData.endTime, locale)} · {formatDailyDuration(durationMinutes, locale)} · <span data-no-translate>{t(durationTier.label)}</span></p>
                              <p className="mt-1 text-xs text-gray-500">Aucune nuitée incluse.</p>
                            </div>
                          );
                        })()}
                        {formData.serviceType === "DAY_CARE" && (() => {
                          const durationMinutes = calculateSameDayDurationMinutes(formData);
                          const dayCount = getInclusiveCalendarDayCount(formData.startDate, formData.endDate);
                          if (!isValidDayCareSchedule(formData)) return null;
                          return (
                            <div className="mb-4 rounded-xl border border-emerald-200 bg-white/80 px-4 py-3 text-sm text-gray-700">
                              <p><span className="font-bold text-gray-900">{t("Journées :")}</span> {dayCount} · {formatBookingDateSpan([formData.startDate, formData.endDate], locale)}</p>
                              <p className="mt-1"><span className="font-bold text-gray-900">{t("Horaires quotidiens :")}</span> {formatTimeRange(formData.startTime, formData.endTime, locale)} · {formatDailyDuration(durationMinutes, locale)}</p>
                              {isExtendedDayCareDuration(durationMinutes) && <p className="mt-1 text-xs font-semibold text-amber-800">{t(EXTENDED_DAY_CARE_NOTICE)}</p>}
                              <p className="mt-1 text-xs text-gray-500">{t("Aucune nuitée incluse.")}</p>
                            </div>
                          );
                        })()}
                        {(formData.serviceType === "BOARDING" || formData.serviceType === "DAY_CARE") && (
                          <div className="mb-4">
                            <ResidentCatsNotice compact />
                          </div>
                        )}
                        <div aria-busy={(couponRecalc.kind === "pending" && !calendarAwaitingEnd) || undefined} className={`space-y-4 text-sm text-gray-700 ${couponPriceStale ? "[&_.text-gray-900]:text-gray-500 [&_.text-green-600]:text-gray-500" : ""}`}>
                            {activePetIds.map(id => {
                                const pet = activePets.find(p => p.id === id);
                                const config = useSameDates
                                    ? { startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }
                                    : petConfigs[id];
                                if(!pet || !config) return null;

                                const details = calculatePriceDetailForPet(config, pet);
                                const selectedSlots = getValidVisitSlots(config.visitSlots);
                                const rateLines = details.priceLines?.filter((line) => line.type === "base") || [];
                                const durationExtraTotal = details.priceLines?.find((line) => line.label === "Durée prolongée")?.amount || 0;
                                const otherSurchargeLines = details.priceLines?.filter((line) =>
                                  line.type === "surcharge" &&
                                  line.label !== "Durée prolongée" &&
                                  line.label !== LAST_MINUTE_LABEL
                                ) || [];
                                // Sous-total avant remise : la remise unique et la dernière minute
                                // apparaissent une seule fois, dans le total.
                                const petSubtotalBeforeDiscounts = getPetSubtotalBeforeDiscounts(details);
                                // Même durée : une ligne « n × prix unitaire », hors dernière minute et remises.
                                const mergedVisitLine = isHourlyService(formData.serviceType)
                                  ? getMergedVisitLine({
                                      priceLines: details.priceLines,
                                      durationExtraTotal,
                                      slotDurations: selectedSlots.map((slot) => slot.duration),
                                    })
                                  : null;
                                const uniformVisitDuration = mergedVisitLine !== null;
                                const mergedHourlyDateSummary = uniformVisitDuration
                                  ? formatBookingDateRanges(selectedSlots.map((slot) => slot.date), locale)
                                  : "";

                                return (
                                    <div key={id} className="border-b border-orange-200 pb-4">
                                        <div className="flex justify-between items-center mb-3">
                                            <div className="font-bold text-gray-900">🐾 {pet.name}</div>
                                            <div className="font-bold text-gray-900">{formatAmount(petSubtotalBeforeDiscounts)}</div>
                                        </div>

                                        <div className="rounded-2xl bg-white/80 border border-orange-100 p-4 space-y-2">
                                          <div className="flex items-center justify-between gap-4 text-xs font-bold uppercase tracking-wide text-orange-800">
                                            <span>Détail du prix</span>
                                            {isHourlyService(formData.serviceType) && selectedSlots.length > 0 && (
                                              <span className="text-xs font-semibold normal-case tracking-normal text-gray-500">{getDurationCounts(selectedSlots)}</span>
                                            )}
                                          </div>

                                          {mergedVisitLine ? (
                                            <div className="flex items-start justify-between gap-4 text-xs text-gray-700">
                                              <div className="min-w-0">
                                                <p className="font-semibold text-gray-900">
                                                  {t(pet.species === "CAT" ? "Visite chat de" : "Visite chien de")} {formatVisitDuration(selectedSlots[0].duration)}
                                                </p>
                                                <p className="mt-0.5 text-gray-500">
                                                  {mergedVisitLine.quantity} {t(mergedVisitLine.quantity > 1 ? "visites" : "visite")}{MULTIPLICATION_SIGN}{formatAmount(mergedVisitLine.unitPrice)}
                                                </p>
                                                {mergedHourlyDateSummary && (
                                                  <p className="mt-0.5 text-orange-700">
                                                    Dates concernées : {mergedHourlyDateSummary}
                                                  </p>
                                                )}
                                              </div>
                                              <span className="shrink-0 font-semibold text-gray-900">{formatAmount(mergedVisitLine.total)}</span>
                                            </div>
                                          ) : rateLines.map((line, idx) => {
                                            const dateSummary = formatBookingDateRanges(line.dateKeys, locale);
                                            // Hébergement : nuits comptées sur les dates (arrivée, départ), pas sur les périodes de 24 h facturées.
                                            const nightsSummary = isOvernightServiceType(formData.serviceType) ? formatBookingNightsSpan(line.dateKeys, locale, config.endDate) : "";
                                            return (
                                              <div key={`${line.label}-${idx}`} className="flex items-start justify-between gap-4 text-xs text-gray-700">
                                                <div className="min-w-0">
                                                  <p className="font-semibold text-gray-900">{line.label}</p>
                                                  <p className="mt-0.5 text-gray-500">
                                                    {line.quantity || 1} {countUnit(details.breakdown, line.quantity || 1)}{MULTIPLICATION_SIGN}{formatAmount(line.unitPrice || 0)}
                                                  </p>
                                                  {nightsSummary ? (
                                                    <p data-no-translate className="mt-0.5 text-orange-700">{nightsSummary}</p>
                                                  ) : dateSummary && (
                                                    <p className="mt-0.5 text-orange-700">
                                                      Dates concernées : {dateSummary}
                                                    </p>
                                                  )}
                                                </div>
                                                <span className="shrink-0 font-semibold text-gray-900">{formatAmount(line.total || line.amount)}</span>
                                              </div>
                                            );
                                          })}

                                          {isHourlyService(formData.serviceType) && getHourlyDurationSummary() && (
                                            <div className="text-xs text-gray-500">
                                              {getHourlyDurationSummary()}
                                            </div>
                                          )}

                                          {!uniformVisitDuration && durationExtraTotal > 0 && (
                                            <div className="flex justify-between gap-4 text-xs text-orange-700">
                                              <span>Supplément durée prolongée</span>
                                              <span>+{formatAmount(durationExtraTotal)}</span>
                                            </div>
                                          )}

                                          {otherSurchargeLines.map((line, idx) => (
                                            <div key={idx} className="flex justify-between gap-4 text-xs text-orange-700">
                                              <span>{line.label}</span>
                                              <span>+{formatAmount(line.amount)}</span>
                                            </div>
                                          ))}

                                          <div className="flex justify-between gap-4 pt-2 border-t border-orange-100 text-sm font-bold text-gray-900">
                                            <span>Sous-total {pet.name}</span>
                                            <span>{formatAmount(petSubtotalBeforeDiscounts)}</span>
                                          </div>
                                        </div>

                                        {details.offerPeriods.length > 0 && (
                                          <div className="mt-3 rounded-xl bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-1">
                                            <p className="font-bold">Offre semaine -15 % : détail par période de 24 h</p>
                                            {details.offerPeriods.map((period) => (
                                              <div key={period.dateKey} className="flex justify-between gap-3">
                                                <span>{formatPeriodDate(period.dateKey, localeCode)}</span>
                                                <span className={period.eligible ? "font-semibold" : "text-gray-600"}>
                                                  {period.eligible ? "-15 %" : `${t("Plein tarif")} (${t(WEEKDAY_EXCLUSION_LABELS[period.reason!])})`}
                                                </span>
                                              </div>
                                            ))}
                                            {selectedPricing.source !== "WEEKDAY" && details.offerPeriods.some((period) => period.eligible) && (
                                              <p className="pt-1 text-gray-600">L’offre semaine n’est pas appliquée : une autre remise est plus intéressante pour vous.</p>
                                            )}
                                          </div>
                                        )}

                                        {(() => {
                                          // Forfait garderie (offre 3) : seulement pour un chien, offre active.
                                          if ((pet.species || "DOG") !== "DOG") return null;
                                          const dayPackHint = getDayPackHint(details.dayPack, details.isPuppy);
                                          const dayPackNotRetained = details.gridSource === "DAY_PACK" && selectedPricing.source !== "DAY_PACK";
                                          if (!dayPackHint && !dayPackNotRetained) return null;
                                          return (
                                            <div className="mt-3 rounded-xl bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-1">
                                              {dayPackHint?.kind === "OFFER" && <p className="font-semibold">{DAY_PACK_OFFER_NOTICE}</p>}
                                              {dayPackHint?.kind === "NEXT_DAY" && (
                                                <p className="font-semibold">
                                                  {dayPackHint.day === DAY_PACK_DAYS
                                                    ? "Le 5e jour consécutif porte le total à"
                                                    : "Un jour consécutif de plus porte le total à"}{" "}
                                                  {formatAmount(dayPackHint.totalAtNextDay)}
                                                </p>
                                              )}
                                              {dayPackNotRetained && (
                                                <p className="text-gray-600">Le forfait garderie n’est pas appliqué : une autre remise est plus intéressante pour vous.</p>
                                              )}
                                            </div>
                                          );
                                        })()}

                                        {isHourlyService(formData.serviceType) && selectedSlots.length > 0 && (
                                          <div className="mt-3 rounded-xl bg-white/70 p-3 text-xs text-gray-600 space-y-1">
                                            {selectedSlots.slice(0, 6).map((slot, idx) => (
                                              <div key={`${slot.date}-${slot.startTime}-${idx}`} className="flex justify-between gap-3">
                                                <span>{dateKeyToLocalDate(slot.date).toLocaleDateString(localeCode)} {timeWords[localeCode]} {slot.startTime}</span>
                                                <span className="font-medium">{slot.duration} min</span>
                                              </div>
                                            ))}
                                            {selectedSlots.length > 6 && (
                                              <div className="font-medium text-gray-500">+ {selectedSlots.length - 6} {t(selectedSlots.length - 6 > 1 ? "autres" : "autre")}</div>
                                            )}
                                          </div>
                                        )}
                                    </div>
                                )
                            })}

                            {/* Prix avant remise, une seule remise, dernière minute, total */}
                            {(selectedPricing.discountAmount > 0 || lastMinuteTotal > 0) && (
                                <div className="flex justify-between pt-2 text-gray-500">
                                    <span>{selectedPricing.discountAmount > 0 ? "Prix avant remise" : "Prix de base"}</span>
                                    <span>{formatAmount(originalDisplayedTotal)}</span>
                                </div>
                            )}

                            {selectedDiscountLabel && selectedPricing.discountAmount > 0 && (
                                <div className={`flex justify-between font-bold ${premiumPricing ? "text-orange-700" : "text-green-600"}`}>
                                    <span data-discount-label>{selectedDiscountLabel}</span>
                                    {/* Remise : vrai signe moins dans toutes les langues (« −9 € »).
                                        Pendant le recalcul, aucun montant périmé : ligne grisée. */}
                                    {couponPriceStale
                                      ? <span aria-hidden="true" className="mt-1 inline-block h-3.5 w-12 rounded-full bg-gray-200" />
                                      : <span>{MINUS_SIGN}{formatAmount(selectedPricing.discountAmount)}</span>}
                                </div>
                            )}

                            {selectedPricing.hasMultipleAdvantages && (
                                <p className="text-xs font-medium text-green-700">{BEST_ADVANTAGE_NOTICE}</p>
                            )}

                            {lastMinuteTotal > 0 && (
                                <div className="flex justify-between text-orange-700">
                                    <span>{LAST_MINUTE_LABEL}</span>
                                    <span>+{formatAmount(lastMinuteTotal)}</span>
                                </div>
                            )}

                            {appliedCouponCode && selectedPricing.couponNotUsed && !couponPriceStale && (
                                <p data-no-translate className="flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
                                  <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                  <span>{couponTexts.couponNotUsed(appliedCouponCode)}</span>
                                </p>
                            )}

                            <p data-no-translate className="text-xs leading-5 text-gray-600">{t(LAST_MINUTE_DESCRIPTION)} {t("Le supplément de dernière minute est ajouté après les remises.")}</p>

                            <div id="recap-total" className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-2 border-t border-orange-200 mt-2 scroll-mt-32">
                                <span className="font-bold text-xl text-gray-900">Total à payer</span>
                                {couponPriceStale ? renderStaleTotal("coupon-price-status-recap", "recap") : couponPriceUpdate ? (
                                  <span className="inline-flex items-baseline gap-2">
                                    <s data-no-translate className="text-base font-semibold text-gray-500">{formatAmount(couponPriceUpdate.before)}</s>
                                    <strong className="text-xl text-green-600">{formatAmount(finalDisplayedTotal)}</strong>
                                  </span>
                                ) : (
                                  <strong className="text-xl text-green-600">{formatAmount(finalDisplayedTotal)}</strong>
                                )}
                            </div>
                            {couponPriceUpdate && !couponPriceStale && (
                                <span data-no-translate className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                                  <Check className="size-3" aria-hidden="true" />
                                  {couponTexts.updatedBadge}
                                </span>
                            )}

                            {extraNightSlot}

                            <div className="overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-white via-orange-50 to-amber-50 text-sm text-gray-800 shadow-sm">
                                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold uppercase tracking-wide text-orange-700">
                                          {isPremium ? "Premium actif" : "Fidélité & Premium"}
                                        </p>
                                        {couponPriceStale ? (
                                          <p data-no-translate className="mt-1 text-lg font-extrabold text-gray-500">
                                            {couponRecalc.kind === "pending" ? couponPendingText : couponTexts.priceToCheck}
                                          </p>
                                        ) : (
                                        <>
                                        <p className="mt-1 text-lg font-extrabold text-gray-950">
                                          {formatPawCount(estimatedPaws, locale)} {pawsLabel(estimatedPaws, locale, "Pattes sur cette réservation")}
                                        </p>
                                        <p className="mt-1 text-xs leading-5 text-gray-600">
                                            {isPremium
                                              ? premiumPricing
                                                ? `Votre remise Premium est de ${formatAmount(premiumPricing.discountAmount)} et vos Pattes sont doublées.`
                                                : "La remise la plus avantageuse est conservée et vos Pattes restent doublées."
                                              : customTotalKeptWithPremium
                                                ? `Avec Premium : ${formatPawCount(premiumPreviewPaws, locale)} Pattes. Le tarif personnalisé reste à ${formatAmount(standardPricing.finalAmount + lastMinuteTotal)}.`
                                                : premiumPreviewSavings > 0
                                                  ? `Avec Premium : ${formatAmount(premiumPreviewSavings)} économisés et ${formatPawCount(premiumPreviewPaws, locale)} Pattes.`
                                                  : `Avec Premium : la meilleure remise reste inchangée et vous gagnez ${formatPawCount(premiumPreviewPaws, locale)} Pattes.`}
                                        </p>
                                        </>
                                        )}
                                    </div>

                                    {!isPremium && (
                                      <Link href="/subscriptions" className="shrink-0 rounded-xl bg-gray-950 px-4 py-3 text-center text-sm font-bold text-white shadow-sm hover:bg-orange-800">
                                        Passer Premium
                                      </Link>
                                    )}
                                </div>

                                {!couponPriceStale && (
                                <div className="grid border-t border-amber-200/70 bg-white/70 text-xs sm:grid-cols-2">
                                  <div className="p-4">
                                    <p className="font-bold text-gray-500">Sans Premium</p>
                                    <p className="mt-1 text-base font-extrabold text-gray-950">{formatAmount(standardPricing.finalAmount + lastMinuteTotal)}</p>
                                    <p className="mt-1 text-gray-600">{formatPawCount(standardPaws, locale)} {pawsLabel(standardPaws, locale)}</p>
                                  </div>
                                  <div className="border-t border-amber-200/70 p-4 sm:border-l sm:border-t-0">
                                    <p className="font-bold text-orange-700">Avec Premium</p>
                                    <p className="mt-1 text-base font-extrabold text-gray-950">
                                      {formatAmount(premiumPreviewTotal)}
                                      {!customTotalKeptWithPremium && premiumPreviewSavings > 0 && (
                                        <>
                                          {/* Français et allemand : « 121,50 € −13,50 € » lu d’un bloc (lecteur d’écran, copie), pas « 121,50 €−13,50 € ». */}
                                          {(locale === "fr" || locale === "de") && " "}
                                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                                            {MINUS_SIGN}{formatAmount(premiumPreviewSavings)}
                                          </span>
                                        </>
                                      )}
                                    </p>
                                    <p className="mt-1 text-gray-600">{formatPawCount(premiumPreviewPaws, locale)} {pawsLabel(premiumPreviewPaws, locale)}</p>
                                  </div>
                                </div>
                                )}
                            </div>

                            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <p className="font-bold">Un doute sur ce tarif ?</p>
                                        <p className="mt-1 text-xs leading-5 text-amber-800">
                                            Envoyez le récapitulatif à l&apos;équipe avant de payer. La réservation ne sera pas validée tant que vous ne cliquez pas sur le paiement.
                                        </p>
                                    </div>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      onClick={() => {
                                        setPriceIssueOpen(true);
                                        setPriceIssueSent(false);
                                        setPriceIssueError("");
                                      }}
                                      className="h-11 shrink-0 border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                                    >
                                      <MessageCircleQuestion className="h-4 w-4" />
                                      Question tarif
                                    </Button>
                                </div>
                            </div>

                        </div>
                    </div>

                    <div>
                      {notesNotRestored && !formData.notes.trim() && (
                        <RetourNotice className="mb-3">{RETOUR_TEXTS.T6b}</RetourNotice>
                      )}
                      <Label>Instructions spéciales</Label>
                      <textarea className="w-full p-4 bg-gray-50 border-gray-200 rounded-2xl h-32 mt-2" placeholder="Allergies, habitudes..." value={formData.notes} onChange={(e) => setFormData({...formData, notes: e.target.value})} />
                    </div>

                    {status !== "authenticated" ? (
                      <div className="space-y-4">
                        <div className="rounded-3xl border-2 border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-orange-50 p-6 shadow-sm">
                          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-900">
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                            <span>Vos dates sont disponibles</span>
                          </div>
                          <h4 className="mt-3 text-xl font-extrabold text-gray-900">
                            Créez votre compte gratuit en 1 minute pour enregistrer votre compagnon et confirmer ces dates
                          </h4>
                          <p className="mt-2 text-sm leading-6 text-gray-600">
                            {RETOUR_TEXTS.T4}
                          </p>
                          <div className="mt-5 flex flex-col sm:flex-row gap-3">
                            <AuthLink
                              href="/auth/signup?callbackUrl=/booking"
                              className="flex-1 inline-flex items-center justify-center rounded-xl bg-gray-950 px-6 py-4 text-center text-base font-bold text-white shadow-md hover:bg-orange-800 transition-colors"
                            >
                              Créer mon compte &amp; continuer →
                            </AuthLink>
                            <AuthLink
                              href="/auth/signin?callbackUrl=/booking"
                              className="inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-6 py-4 text-center text-base font-bold text-gray-900 hover:bg-gray-50 transition-colors"
                            >
                              J&apos;ai déjà un compte
                            </AuthLink>
                          </div>
                        </div>
                        <div className="flex">
                          <Button type="button" variant="outline" onClick={goBack} className="w-full sm:w-auto px-8 h-12 rounded-xl">
                            Retour
                          </Button>
                        </div>
                      </div>
                    ) : !canConfirmAndPay ? (
                      <div className="space-y-4">
                        <div className="rounded-3xl border-2 border-orange-200 bg-gradient-to-br from-orange-50 via-white to-amber-50 p-6 shadow-sm">
                          <div className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-900">
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                            <span>Vos dates sont disponibles</span>
                          </div>
                          {eligiblePets.length > 0 ? (
                            <>
                              <h4 className="mt-3 text-xl font-extrabold text-gray-900">
                                Sélectionnez votre compagnon enregistré pour confirmer ces dates
                              </h4>
                              <p className="mt-2 text-sm leading-6 text-gray-600">
                                Vous êtes actuellement en mode simulation rapide. Basculez sur votre compagnon validé pour accéder au paiement sécurisé.
                              </p>
                              <div className="mt-5 flex flex-col sm:flex-row gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsSimulationManual(false);
                                    if (formData.petIds.length === 0) {
                                      setFormData((prev) => ({ ...prev, petIds: [eligiblePets[0].id] }));
                                    }
                                  }}
                                  className="flex-1 inline-flex items-center justify-center rounded-xl bg-gray-950 px-6 py-4 text-center text-base font-bold text-white shadow-md hover:bg-orange-800 transition-colors"
                                >
                                  Utiliser mon compagnon enregistré →
                                </button>
                                <Link
                                  href="/pets/new?returnTo=/booking"
                                  className="inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-6 py-4 text-center text-base font-bold text-gray-900 hover:bg-gray-50 transition-colors"
                                >
                                  Ajouter un compagnon
                                </Link>
                              </div>
                            </>
                          ) : (
                            <>
                              <h4 className="mt-3 text-xl font-extrabold text-gray-900">
                                Enregistrez ou complétez la fiche de votre compagnon pour confirmer ces dates
                              </h4>
                              <p className="mt-2 text-sm leading-6 text-gray-600">
                                Vos dates et votre tarif estimé restent sauvegardés. Dès que la fiche de votre compagnon est complète et validée, vous pourrez finaliser la réservation.
                              </p>
                              <div className="mt-5 flex flex-col sm:flex-row gap-3">
                                {pets.length > 0 ? (
                                  <Link
                                    href={`/pets/${pets[0].id}/edit`}
                                    className="flex-1 inline-flex items-center justify-center rounded-xl bg-gray-950 px-6 py-4 text-center text-base font-bold text-white shadow-md hover:bg-orange-800 transition-colors"
                                  >
                                    Compléter la fiche de mon compagnon →
                                  </Link>
                                ) : null}
                                <Link
                                  href="/pets/new?returnTo=/booking"
                                  className={`${pets.length === 0 ? "flex-1 bg-gray-950 text-white hover:bg-orange-800 shadow-md" : "border border-gray-300 bg-white text-gray-900 hover:bg-gray-50"} inline-flex items-center justify-center rounded-xl px-6 py-4 text-center text-base font-bold transition-colors`}
                                >
                                  Ajouter mon compagnon →
                                </Link>
                              </div>
                            </>
                          )}
                        </div>
                        <div className="flex">
                          <Button type="button" variant="outline" onClick={goBack} className="w-full sm:w-auto px-8 h-12 rounded-xl">
                            Retour
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Validation légale */}
                        <div className="flex items-start gap-3 p-4 bg-gray-50 rounded-xl border border-gray-200">
                            <input
                                type="checkbox"
                                id="legal-checkbox"
                                checked={legalAccepted}
                                onChange={(e) => setLegalAccepted(e.target.checked)}
                                className="mt-1 w-5 h-5 accent-orange-600 rounded cursor-pointer"
                            />
                            {locale === "de" ? (
                              <label data-no-translate lang="de" htmlFor="legal-checkbox" className="text-sm text-gray-600 cursor-pointer">
                                {GERMAN_LEGAL_CONSENT.before}
                                <Link href="/legal/cgv" target="_blank" className="underline text-orange-700 hover:text-orange-800">{GERMAN_LEGAL_CONSENT.terms(LEGAL_INFORMATION.commercialName)}</Link>
                                {GERMAN_LEGAL_CONSENT.version(formatGermanLegalVersion(getLegalDocumentVersion(latePickupEnabled)))}
                                <Link href="/legal/confidentialite" target="_blank" className="underline text-orange-700 hover:text-orange-800">{GERMAN_LEGAL_CONSENT.privacy}</Link>
                                {GERMAN_LEGAL_CONSENT.after} {depositTerms ? GERMAN_DEPOSIT_CANCELLATION_SUMMARY : GERMAN_FULL_CANCELLATION_SUMMARY} {latePickup ? GERMAN_ATTENDANCE_DROP_OFF_SUMMARY : GERMAN_ATTENDANCE_SUMMARY} {GERMAN_PREMIUM_POSTPONEMENT}
                              </label>
                            ) : (
                            <label data-no-translate htmlFor="legal-checkbox" className="text-sm text-gray-600 cursor-pointer">
                                J&apos;accepte les <Link href="/legal/cgv" target="_blank" className="underline text-orange-700 hover:text-orange-800">Conditions générales de vente de {LEGAL_INFORMATION.commercialName}</Link> dans leur version du {getLegalDocumentVersionLabel(latePickupEnabled)}, et je reconnais avoir pris connaissance de la <Link href="/legal/confidentialite" target="_blank" className="underline text-orange-700 hover:text-orange-800">Politique de confidentialité</Link>. {depositTerms ? DEPOSIT_CANCELLATION_SUMMARY : FULL_CANCELLATION_SUMMARY} {latePickup ? ATTENDANCE_DROP_OFF_SUMMARY : ATTENDANCE_SUMMARY} Premium permet de demander en priorité un report, au moins 24 h avant, sous réserve de disponibilité.
                            </label>
                            )}
                        </div>

                        {depositTerms && depositTermsKey && (() => {
                          const summary = getPaymentPlanSummary(depositTerms, planLocale);
                          return (
                            <div data-no-translate className="space-y-3 p-4 bg-orange-50 rounded-xl border border-orange-200">
                              <p className="font-bold text-gray-900">{summary.title}</p>
                              <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
                                {summary.lines.map((line) => <li key={line}>{line}</li>)}
                              </ul>
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  id="balance-mandate-checkbox"
                                  checked={balanceMandateAccepted}
                                  onChange={(e) => setAcceptedMandateKey(e.target.checked ? depositTermsKey : null)}
                                  className="mt-1 w-5 h-5 accent-orange-600 rounded cursor-pointer"
                                />
                                <label htmlFor="balance-mandate-checkbox" className="text-sm text-gray-700 cursor-pointer">
                                  {getBalanceMandateLabel(depositTerms, planLocale)}
                                </label>
                              </div>
                            </div>
                          );
                        })()}

                        {latePickup && <LatePickupConsentBox {...latePickup} locale={locale} />}

                        {/* Téléphone : boutons l'un sous l'autre (paiement en haut), sur
                            toute la largeur du cadre ; le libellé peut passer à la ligne.
                            Côte à côte, ils sortaient du cadre de 320 à 390 px. */}
                        {/* Ordinateur : 24 px avant les boutons, donnés par le space-y-6 du
                            parent (voir l'étape 2) ; vide : display none, aucun espace. */}
                        <div className="hidden md:block empty:hidden">{renderCouponBanner("inline")}</div>
                        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:gap-4">
                          <Button type="button" variant="outline" onClick={goBack} className="h-14 rounded-xl sm:flex-1">Retour</Button>
                          <Button
                            type="submit"
                            disabled={isLoading || !legalAccepted || balanceMandateMissing}
                            aria-disabled={payBlocked || undefined}
                            aria-describedby={payBlocked ? "coupon-price-status-recap" : undefined}
                            className={`h-auto min-h-14 whitespace-normal rounded-xl bg-green-700 py-2 text-center leading-tight text-white shadow-lg hover:bg-green-800 disabled:bg-green-100 disabled:text-green-800 disabled:opacity-100 disabled:shadow-none sm:flex-1 ${payBlocked ? "cursor-not-allowed bg-green-100 text-green-800 shadow-none hover:bg-green-100" : ""}`}
                          >
                              {/* DE « Zahlungspflichtig buchen 💳 » : à faire valider par un
                                  juriste (voir « Payer & confirmer » dans i18n.de.ts). */}
                              {isLoading ? "Chargement..." : reviewTotalPending ? <span data-no-translate>{couponTexts.checkNewTotal}</span> : "Payer & confirmer 💳"}
                          </Button>
                        </div>
                      </>
                    )}
              </motion.div>
  );
}
