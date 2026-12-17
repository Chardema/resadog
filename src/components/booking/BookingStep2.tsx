"use client";

import { motion } from "framer-motion";
import { AlertCircle, Check, CheckCircle2, LoaderCircle } from "lucide-react";
import type { Dispatch, JSX, SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatShortBookingDate, labelColon } from "@/lib/booking-locale-format";
import type { getCouponTexts, PriceUpdateVariant } from "@/lib/coupon-messages";
import type { DayCarePickupChoice, DayCarePricingPet } from "@/lib/day-care-pickup";
import { type DiscountSource, FIRST_BOOKING_VISITOR_NOTICE } from "@/lib/offers";
import { CAT_VISIT_PRICING_DESCRIPTION } from "@/lib/pricing";
import { DateSelector } from "./DateSelector";
import { RETOUR_TEXTS, RetourNotice } from "./RetourNotice";
import { isHourlyService } from "./bookingShared";
import type { BookingFormData, DateConfig, Pet, VisitSlot } from "./types";

const toDayCarePricingPet = (pet: { id: string; species?: string | null; age?: number | null; birthDate?: Date | string | null }): DayCarePricingPet => ({
  id: pet.id,
  species: pet.species === "CAT" ? "CAT" : "DOG",
  age: pet.age,
  birthDate: pet.birthDate,
});

type BookingStep2Props = {
  t: (value: string) => string;
  locale: "fr" | "en" | "es" | "de";
  localeCode: "fr-FR" | "en-GB" | "es-ES" | "de-DE";
  direction: number;
  stepTitleRef: (title: HTMLHeadingElement | null) => void;
  useSameDates: true;
  formData: BookingFormData;
  setFormData: Dispatch<SetStateAction<BookingFormData>>;
  visitSlots: VisitSlot[];
  setVisitSlots: Dispatch<SetStateAction<VisitSlot[]>>;
  activePets: Pet[];
  activePetIds: string[];
  petConfigs: Record<string, DateConfig>;
  setPetConfigs: Dispatch<SetStateAction<Record<string, DateConfig>>>;
  dayCarePickup: Record<string, DayCarePickupChoice | undefined>;
  setDayCarePickup: Dispatch<SetStateAction<Record<string, DayCarePickupChoice | undefined>>>;
  addressNotRestored: boolean;
  pastDatesNotice: boolean;
  addressNoticeRef: (notice: HTMLDivElement | null) => void;
  couponPriceUpdate: { before: number; after: number; code: string; variant: PriceUpdateVariant; bannerOpen: boolean; } | null;
  availabilityStatus: { checking: boolean; available: boolean; message: string; unavailableDates: string[]; };
  calculateTotalPrice: () => number;
  formatAmount: (value: number | null | undefined) => string;
  couponTexts: ReturnType<typeof getCouponTexts>;
  couponPriceStale: boolean;
  originalDisplayedTotal: number;
  selectedPricing: { source: DiscountSource; originalAmount: number; finalAmount: number; discountAmount: number; appliedCouponCode: string | null; premiumDiscount: { discountAmount: number; finalAmount: number; capped: boolean; } | null; hasMultipleAdvantages: boolean; couponNotUsed: boolean; };
  lastMinuteTotal: number;
  finalDisplayedTotal: number;
  showFirstBookingVisitorNotice: boolean;
  visitorFirstBookingEstimate: number | null;
  goNext: () => void;
  goBack: () => void;
  dayCarePickupMissing: boolean;
  step2CanContinue: boolean;
  step2AddressOnlyBlocker: boolean;
  renderCouponField: (variant: "dark" | "light") => JSX.Element;
  renderCouponBanner: (placement: "bar" | "inline") => JSX.Element | null;
  renderStaleTotal: (id: string, size: "bar" | "box" | "recap") => JSX.Element;
  variants: { enter: (direction: number) => { x: number; opacity: number; }; center: { x: number; opacity: number; }; exit: (direction: number) => { x: number; opacity: number; }; };
  onAwaitingEndChange: (awaitingEnd: boolean) => void;
  // Reprise d'une garde (?garde=) : durée reprise et T13 tant que les dates manquent.
  keepDuration?: number;
  resumeNotice?: boolean;
};

export function BookingStep2({
  t,
  locale,
  localeCode,
  direction,
  stepTitleRef,
  useSameDates,
  formData,
  setFormData,
  visitSlots,
  setVisitSlots,
  activePets,
  activePetIds,
  petConfigs,
  setPetConfigs,
  dayCarePickup,
  setDayCarePickup,
  addressNotRestored,
  pastDatesNotice,
  addressNoticeRef,
  couponPriceUpdate,
  availabilityStatus,
  calculateTotalPrice,
  formatAmount,
  couponTexts,
  couponPriceStale,
  originalDisplayedTotal,
  selectedPricing,
  lastMinuteTotal,
  finalDisplayedTotal,
  showFirstBookingVisitorNotice,
  visitorFirstBookingEstimate,
  goNext,
  goBack,
  dayCarePickupMissing,
  step2CanContinue,
  step2AddressOnlyBlocker,
  renderCouponField,
  renderCouponBanner,
  renderStaleTotal,
  variants,
  onAwaitingEndChange,
  keepDuration,
  resumeNotice = false,
}: BookingStep2Props) {
  return (
              <motion.div
                key={2}
                custom={direction}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.3 }}
                className="space-y-8"
              >
                 <div className="flex justify-between items-center">
                    <h2 ref={stepTitleRef} tabIndex={-1} className="text-2xl font-bold text-gray-900 rounded-lg scroll-mt-28 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">2. Quand ? 📅</h2>
                 </div>
                 {pastDatesNotice && <RetourNotice>{RETOUR_TEXTS.T3}</RetourNotice>}
                 {resumeNotice && <RetourNotice>{t("Nous avons repris cette garde. Il reste à choisir vos dates.")}</RetourNotice>}

                 <div className="space-y-6 sm:rounded-3xl sm:bg-gray-50 sm:p-6">
                     {useSameDates ? (
                         <DateSelector
                            config={{ startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }}
                            onChange={(c) => {
                                setFormData(p => ({ ...p, startDate: c.startDate, endDate: c.endDate, startTime: c.startTime, endTime: c.endTime }));
                                setVisitSlots(c.visitSlots);
                            }}
                            serviceType={formData.serviceType}
                            pricingPets={activePets.filter((pet) => activePetIds.includes(pet.id)).map(toDayCarePricingPet)}
                            dayCarePickup={dayCarePickup.all}
                            onDayCarePickupChange={(choice) => setDayCarePickup((p) => ({ ...p, all: choice }))}
                            onAwaitingEndChange={onAwaitingEndChange}
                            keepDuration={keepDuration}
                         />
                     ) : (
                         <div className="space-y-6">
                             {activePetIds.map(id => {
                                 const pet = activePets.find(p => p.id === id);
                                 const config = petConfigs[id];
                                 if (!pet || !config) return null;
                                 return (
                                     <div key={id} className="bg-white p-4 rounded-2xl border border-gray-200">
                                         <h4 className="font-bold text-gray-900 mb-3 flex items-center gap-2">🐾 Dates pour {pet.name}</h4>
                                         <DateSelector
                                            config={config}
                                            onChange={(c) => setPetConfigs(p => ({...p, [id]: c}))}
                                            serviceType={formData.serviceType}
                                            pricingPets={[toDayCarePricingPet(pet)]}
                                            dayCarePickup={dayCarePickup[id]}
                                            onDayCarePickupChange={(choice) => setDayCarePickup((p) => ({ ...p, [id]: choice }))}
                                         />
                                     </div>
                                 );
                             })}
                         </div>
                     )}

                     {isHourlyService(formData.serviceType) && (
                       <div className="space-y-2">
                         {addressNotRestored && !formData.serviceAddress.trim() && (
                           <RetourNotice
                             ref={addressNoticeRef}
                             tabIndex={-1}
                             className="mb-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-600"
                           >
                             {RETOUR_TEXTS.T6a}
                           </RetourNotice>
                         )}
                         <Label htmlFor="service-address">Adresse de la prestation</Label>
                         <Input
                           id="service-address"
                           autoComplete="street-address"
                           value={formData.serviceAddress}
                           onChange={(e) => setFormData({ ...formData, serviceAddress: e.target.value })}
                           placeholder="Numéro, rue, code postal et ville"
                           className="h-12 bg-white"
                         />
                         {step2AddressOnlyBlocker && (
                           <p className="text-sm leading-5 text-gray-700 md:hidden">Saisissez l&apos;adresse de la prestation pour continuer.</p>
                         )}
                         <p className="text-xs text-gray-500">Utilisée uniquement pour organiser cette visite ou promenade.</p>
                         {formData.serviceType === "DROP_IN" && (
                           <p className="text-sm leading-6 text-orange-800">{CAT_VISIT_PRICING_DESCRIPTION} Choisissez un planning commun pour les passages partagés.</p>
                         )}
                       </div>
                     )}

                     {!dayCarePickupMissing && (availabilityStatus.checking || availabilityStatus.message) && (
                       <div role="status" aria-live="polite" className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm ${availabilityStatus.checking
                         ? "border-blue-200 bg-blue-50 text-blue-900"
                         : availabilityStatus.available
                           ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                           : "border-red-200 bg-red-50 text-red-800"}`}>
                         {availabilityStatus.checking
                           ? <LoaderCircle className="mt-0.5 size-5 shrink-0 animate-spin" />
                           : availabilityStatus.available
                             ? <CheckCircle2 className="mt-0.5 size-5 shrink-0" />
                             : <AlertCircle className="mt-0.5 size-5 shrink-0" />}
                         <div>
                           <p className="font-bold">{t(availabilityStatus.checking ? "Vérification des disponibilités…" : availabilityStatus.message)}</p>
                           {!availabilityStatus.checking && availabilityStatus.unavailableDates.length > 0 && (
                             <p className="mt-1 font-normal">{t("Dates concernées")}{labelColon(locale)} {availabilityStatus.unavailableDates.map((date) => formatShortBookingDate(date, localeCode)).join(", ")}</p>
                           )}
                         </div>
                       </div>
                     )}
                 </div>

                 {/* Total Price Bar */}
                 {calculateTotalPrice() > 0 && !dayCarePickupMissing && (
                     <div className="bg-gradient-to-r from-gray-900 to-gray-800 text-white p-5 sm:p-6 rounded-3xl grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
                         <div>
                             <p className="text-gray-400 text-sm">Total estimé</p>
                             {couponPriceStale ? renderStaleTotal("coupon-price-status-box", "box") : (
                             <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                {couponPriceUpdate ? (
                                  <>
                                    {/* M-A : ancien total barré, nouveau total, « Mis à jour ». */}
                                    <span data-no-translate className="text-lg text-gray-500 line-through decoration-2">
                                      {formatAmount(couponPriceUpdate.before)}
                                    </span>
                                    <span className="text-3xl font-bold text-green-400">
                                      {formatAmount(finalDisplayedTotal)}
                                    </span>
                                    <span data-no-translate className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                                      <Check className="size-3" aria-hidden="true" />
                                      {couponTexts.updatedBadge}
                                    </span>
                                  </>
                                ) : selectedPricing.discountAmount > 0 ? (
                                  <>
                                    <span className="text-lg text-gray-500 line-through decoration-red-500/50 decoration-2">
                                      {formatAmount(originalDisplayedTotal + lastMinuteTotal)}
                                    </span>
                                    <span className="text-3xl font-bold text-green-400">
                                      {formatAmount(finalDisplayedTotal)}
                                    </span>
                                  </>
                                ) : (
                                  <div className="text-3xl font-bold">{formatAmount(finalDisplayedTotal)}</div>
                                )}
                             </div>
                             )}
                             {showFirstBookingVisitorNotice && (
                               <div className="mt-2 text-xs leading-5 text-emerald-200">
                                 <p className="font-semibold">{FIRST_BOOKING_VISITOR_NOTICE}</p>
                                 {visitorFirstBookingEstimate !== null && visitorFirstBookingEstimate < finalDisplayedTotal && (
                                   <p>Prix estimé avec l’offre : {formatAmount(visitorFirstBookingEstimate)} (non déduit du total)</p>
                                 )}
                               </div>
                             )}
                         </div>
                             {renderCouponField("dark")}
                     </div>
                 )}

                 {/* Ordinateur : 32 px entre le bandeau et les boutons, donnés par le
                     space-y-8 du parent ; une marge sur ce conteneur (mb-3) la
                     remplacerait (space-y passe par :where) et la réduirait à 12 px.
                     Vide : display none, aucun espace. */}
                 <div className="hidden md:block empty:hidden">{renderCouponBanner("inline")}</div>

                 {/* Sous 480 px, comme l'étape 1 : bouton principal en pleine largeur, « Retour »
                     dessous (44 px de haut). À côté de « Retour », « Voir le récapitulatif → »
                     dépassait de la carte à 320 px (103 px de bouton). Au-dessus, libellé
                     sur deux lignes plutôt que hors de la carte. */}
                 <div className="flex gap-4 max-[479px]:flex-col-reverse max-[479px]:gap-2">
                  <Button type="button" variant="outline" onClick={goBack} className="flex-1 h-14 rounded-xl max-[479px]:flex-none max-[479px]:h-11">Retour</Button>
                  {/* Sans reprise choisie, sur mobile, un seul bouton grisé : celui de la barre du bas.
                      Bouton et phrase sur l'adresse dans un même bloc : la phrase reste
                      sous le bouton, y compris en flex-col-reverse sous 480 px. */}
                  {/* Sous 768 px la barre du bas porte déjà « Voir le récapitulatif » : ce bouton et sa phrase ne s'affichent qu'à partir de md
                      (sous md, la phrase est sous le champ adresse). */}
                  <div className="flex-1 min-w-0 max-[479px]:flex-none max-md:hidden">
                    <Button type="button" onClick={goNext} disabled={!step2CanContinue} className="w-full min-w-0 h-auto min-h-14 whitespace-normal leading-tight rounded-xl bg-gray-900 hover:bg-orange-800">{dayCarePickupMissing ? <>Choisissez une heure de reprise</> : <>Voir le récapitulatif →</>}</Button>
                    {step2AddressOnlyBlocker && (
                      <p className="mt-2 text-sm leading-5 text-gray-700">Saisissez l&apos;adresse de la prestation pour continuer.</p>
                    )}
                  </div>
                </div>
              </motion.div>
  );
}
