"use client";

import { motion } from "framer-motion";
import type { useSession } from "next-auth/react";
import Link from "next/link";
import type { useRouter } from "next/navigation";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { labelColon } from "@/lib/booking-locale-format";
import { formatPetAge, getPetProfileCompletion, isPetBirthDateVerified } from "@/lib/pets";
import { EXTENDED_DAY_CARE_NOTICE, EXTRA_DURATION, getServiceDisplayPrice, getServiceDisplayPriceForDuration, HOUSE_SITTING_DURATION_TIERS, LONG_BOARDING_DISCOUNT_RATE, LONG_BOARDING_MIN_PERIODS, YOUNG_ANIMAL_SURCHARGE } from "@/lib/pricing";
import { BOARDING_MAX_PETS_ERROR } from "@/lib/services";
import { ResidentCatsNotice } from "./ResidentCatsNotice";
import { serviceTypes } from "./bookingShared";
import { MAX_SIM_PETS, type SimCounts } from "./simulation";
import { SIMULATOR_PET_CARDS } from "./simulatorPetCards";
import type { BookingFormData, Pet } from "./types";

type BookingStep1Props = {
  status: ReturnType<typeof useSession>["status"];
  router: ReturnType<typeof useRouter>;
  locale: "fr" | "en" | "es" | "de";
  t: (value: string) => string;
  direction: number;
  stepTitleRef: (title: HTMLHeadingElement | null) => void;
  pets: Pet[];
  formData: BookingFormData;
  simCounts: SimCounts;
  setIsSimulationManual: Dispatch<SetStateAction<boolean>>;
  isSimulationManual: boolean;
  eligiblePets: Pet[];
  isSimulationMode: boolean;
  activePets: Pet[];
  activePetIds: string[];
  totalSimPets: number;
  handleSelectServiceType: (nextServiceType: "BOARDING" | "HOUSE_SITTING" | "DAY_CARE" | "DROP_IN" | "DOG_WALKING") => void;
  updateSimCount: (key: keyof SimCounts, delta: number) => void;
  getServicePreviewForSelection: (serviceValue: "BOARDING" | "HOUSE_SITTING" | "DAY_CARE" | "DROP_IN" | "DOG_WALKING") => { amount: number; unitLabel: string; } | null;
  formatAmount: (value: number | null | undefined) => string;
  togglePet: (id: string) => void;
  goNext: () => void;
  selectedServiceOverPetLimit: boolean;
  step1CanContinue: boolean;
  variants: { enter: (direction: number) => { x: number; opacity: number; }; center: { x: number; opacity: number; }; exit: (direction: number) => { x: number; opacity: number; }; };
};

export function BookingStep1({
  status,
  router,
  locale,
  t,
  direction,
  stepTitleRef,
  pets,
  formData,
  simCounts,
  setIsSimulationManual,
  isSimulationManual,
  eligiblePets,
  isSimulationMode,
  activePets,
  activePetIds,
  totalSimPets,
  handleSelectServiceType,
  updateSimCount,
  getServicePreviewForSelection,
  formatAmount,
  togglePet,
  goNext,
  selectedServiceOverPetLimit,
  step1CanContinue,
  variants,
}: BookingStep1Props) {
  return (
              <motion.div
                key={1}
                custom={direction}
                variants={variants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.3 }}
                className="space-y-8"
              >
                <div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
                    <h2 ref={stepTitleRef} tabIndex={-1} className="text-2xl font-bold text-gray-900 rounded-lg scroll-mt-28 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">1. Qui gardons-nous ? 🐾</h2>
                    {status === "authenticated" && eligiblePets.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsSimulationManual((prev) => !prev)}
                        className="inline-flex items-center justify-center rounded-full border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-bold text-orange-800 hover:bg-orange-100 transition-colors"
                      >
                        {isSimulationManual ? "Mes compagnons enregistrés" : "Simuler un tarif rapide"}
                      </button>
                    )}
                  </div>

                  {isSimulationMode ? (
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50/90 via-amber-50/60 to-white p-4 sm:p-5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-extrabold text-gray-900">
                              Simulez votre tarif et vérifiez nos disponibilités en direct
                            </p>
                            <p className="mt-0.5 text-xs sm:text-sm text-gray-600">
                              Sélectionnez vos compagnons (jusqu&apos;à 4) pour calculer immédiatement votre tarif exact. Vos choix sont sauvegardés automatiquement.
                            </p>
                          </div>
                          {status === "authenticated" && pets.length === 0 && (
                            <Link
                              href="/pets/new?returnTo=/booking"
                              className="shrink-0 inline-flex items-center justify-center rounded-xl border border-orange-300 bg-white px-3.5 py-2 text-xs font-bold text-orange-800 hover:bg-orange-50"
                            >
                              Créer un profil
                            </Link>
                          )}
                        </div>
                      </div>

                      {status === "authenticated" &&
                        pets.some(
                          (pet) =>
                            !getPetProfileCompletion(pet).isComplete || !isPetBirthDateVerified(pet)
                        ) && (
                          <div
                            role="alert"
                            className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
                          >
                            <p className="font-bold">
                              Profil compagnon en attente : mode simulation actif
                            </p>
                            <p className="mt-1">
                              Vous pouvez simuler votre tarif et vérifier nos disponibilités dès maintenant. Pour confirmer le paiement à l&apos;étape 3, votre compagnon devra avoir un profil complet et validé.
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              {pets.map((pet) => (
                                <Link
                                  key={pet.id}
                                  href={`/pets/${pet.id}/edit`}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-200"
                                >
                                  <span>🐾 {pet.name}</span>
                                  <span>·</span>
                                  <span>
                                    {getPetProfileCompletion(pet).isComplete
                                      ? "Voir le profil"
                                      : "Compléter le profil"}
                                  </span>
                                </Link>
                              ))}
                            </div>
                          </div>
                        )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        {SIMULATOR_PET_CARDS.map((item) => {
                          const count = simCounts[item.key];
                          const isSelected = count > 0;
                          return (
                            <div
                              key={item.key}
                              className={`flex items-center justify-between gap-3 rounded-2xl border-2 p-4 transition-all ${
                                isSelected
                                  ? "border-orange-500 bg-orange-50/70 shadow-sm"
                                  : "border-gray-100 bg-white hover:border-gray-200"
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div
                                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl ${
                                    isSelected ? "bg-orange-100" : "bg-gray-100"
                                  }`}
                                >
                                  {item.emoji}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-gray-900 text-sm sm:text-base">
                                    {item.label}
                                  </p>
                                  <p className="text-xs text-gray-500">{item.subtitle}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Retirer ${item.label}`}
                                  disabled={count <= 0}
                                  onClick={() => updateSimCount(item.key, -1)}
                                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-gray-200 bg-white text-base font-extrabold text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  −
                                </button>
                                <span
                                  data-no-translate
                                  className="w-6 text-center text-base font-extrabold text-gray-900"
                                >
                                  {count}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Ajouter ${item.label}`}
                                  disabled={totalSimPets >= MAX_SIM_PETS}
                                  onClick={() => updateSimCount(item.key, 1)}
                                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-gray-900 bg-gray-900 text-base font-extrabold text-white hover:bg-orange-800 hover:border-orange-800 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {totalSimPets === 0 && (
                        <p className="text-xs font-semibold text-orange-700">
                          Sélectionnez au moins 1 compagnon pour simuler votre tarif et vérifier les disponibilités.
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      {pets.some((pet) => !getPetProfileCompletion(pet).isComplete || !isPetBirthDateVerified(pet)) && (
                        <div role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                          <p className="font-bold">Réservation impossible pour un animal non validé</p>
                          <p className="mt-1">Chaque animal doit avoir un profil complet et une date de naissance validée par notre équipe. Tant que la validation n’est pas terminée, l’animal ne peut pas être sélectionné et aucune réservation ne peut être créée.</p>
                          <p className="mt-1 font-semibold">Vous recevrez un e-mail dès que votre animal sera validé et que vous pourrez réserver.</p>
                        </div>
                      )}
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                        {pets.map((pet) => {
                          const isSelected = formData.petIds.includes(pet.id);
                          const completion = getPetProfileCompletion(pet);
                          const ageVerified = isPetBirthDateVerified(pet);
                          const canBook = completion.isComplete && ageVerified;
                          return (
                          <div
                            key={pet.id}
                            onClick={() => togglePet(pet.id)}
                            aria-disabled={!canBook}
                            className={`rounded-2xl p-4 border-2 transition-all flex flex-col items-center gap-2 text-center ${
                              !canBook
                                ? "cursor-not-allowed border-amber-200 bg-amber-50/60"
                                : isSelected
                                  ? "cursor-pointer border-orange-500 bg-orange-50"
                                  : "cursor-pointer border-gray-100 hover:border-gray-300"
                            }`}
                          >
                            <div className={`w-12 h-12 rounded-full flex items-center justify-center text-2xl ${isSelected ? "bg-orange-100" : "bg-gray-100"}`}>{isSelected ? "✅" : canBook ? "🐾" : "🔒"}</div>
                            <span className={`font-bold text-sm ${isSelected ? "text-gray-900" : "text-gray-500"}`}>{pet.name}</span>
                            <span className="text-xs text-gray-500 leading-tight">
                              {pet.breed || "Race inconnue"} · <span data-no-translate>{formatPetAge(pet.age, locale)}</span>
                            </span>
                            {!canBook && (
                              <>
                                <span className="text-xs font-bold text-amber-800">
                                  {!completion.isComplete
                                    ? `${completion.percentage} % complété, réservation bloquée`
                                    : "Réservation bloquée : validation de l’âge en attente"}
                                </span>
                                <Link
                                  href={`/pets/${pet.id}/edit`}
                                  onClick={(event) => event.stopPropagation()}
                                  className="rounded-md bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-200"
                                >
                                  {completion.isComplete ? "Voir le profil" : "Compléter le profil"}
                                </Link>
                              </>
                            )}
                          </div>
                        )})}
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">2. Quel service ? 🏠</h2>
                  <div className="grid md:grid-cols-2 gap-4">
                    {serviceTypes.map((s) => {
                      const displayPrice = getServiceDisplayPrice(s.value);
                      const selectedPets = activePets.filter((pet) => activePetIds.includes(pet.id));
                      const hasSelectedCat = selectedPets.some((pet) => pet.species === "CAT");
                      const isCatWalkRequestOnly = s.value === "DOG_WALKING" && hasSelectedCat;
                      const isMaxPetsDisabled = activePetIds.length > 0 && s.maxPets < activePetIds.length;
                      const isDisabled = isMaxPetsDisabled || isCatWalkRequestOnly;
                      const selectionPreview = getServicePreviewForSelection(s.value);
                      return (
                      <div key={s.value} onClick={() => !isDisabled && handleSelectServiceType(s.value)}
                        className={`relative p-6 rounded-2xl border-2 transition-all ${isDisabled ? "opacity-50 cursor-not-allowed bg-gray-50" : "cursor-pointer hover:border-gray-300"} ${!isDisabled && formData.serviceType === s.value ? "border-orange-500 bg-orange-50" : "border-gray-100"}`}
                      >
                        {isMaxPetsDisabled && <div className="absolute top-2 right-2 bg-red-100 text-red-600 text-[10px] font-bold px-2 py-1 rounded-full">Max {s.maxPets}</div>}
                        {isCatWalkRequestOnly && <div className="absolute top-2 right-2 bg-blue-100 text-blue-700 text-[10px] font-bold px-2 py-1 rounded-full">Chat sur demande</div>}
                        <div className="text-3xl mb-2">{s.icon}</div>
                        <div>
                          <h3 className="font-bold text-gray-900">{s.name}</h3>
                          {s.value === "HOUSE_SITTING" ? (
                            <div className="mt-1 space-y-2 text-sm">
                              <p data-no-translate className="font-bold text-emerald-700">{t("À partir de")} {formatAmount(displayPrice.dogPrice)}</p>
                              <div className="grid gap-1 text-xs text-gray-600 sm:grid-cols-3">
                                {HOUSE_SITTING_DURATION_TIERS.map((tier) => (
                                  <span data-no-translate key={tier.label}>{t(tier.label)}{labelColon(locale)} <span className="whitespace-nowrap">🐕 {formatAmount(tier.prices.DOG)}</span> · <span className="whitespace-nowrap">🐈 {formatAmount(tier.prices.CAT)}</span></span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div data-no-translate className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-sm">
                              <span className="whitespace-nowrap text-orange-700 font-bold">🐕 {formatAmount(displayPrice.dogPrice)}</span>
                              <span className="whitespace-nowrap text-blue-600 font-bold">
                                🐈 {displayPrice.catRequestOnly ? t("sur demande") : formatAmount(displayPrice.catPrice)}
                              </span>
                              <span className="text-gray-500">/ {t(displayPrice.unit)}</span>
                              {displayPrice.durationMinutes && (
                                <span className="text-gray-500">{displayPrice.durationMinutes} min</span>
                              )}
                            </div>
                          )}
                          {selectionPreview && (
                            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1 text-xs font-bold text-white">
                              <span>{t("Votre sélection")}{labelColon(locale)}</span>
                              <span data-no-translate className="text-orange-300">
                                {formatAmount(selectionPreview.amount)} / {t(selectionPreview.unitLabel)}
                              </span>
                            </div>
                          )}
                        </div>
                        <p className="mt-3 text-sm leading-5 text-gray-500">{s.description}</p>
                        {s.value === "BOARDING" && (
                          <p className="mt-2 text-xs leading-5 text-gray-600">
                            Toute période de 24 h commencée est due : 24 h 01 compte deux périodes. Chiot de moins d’un an : +{YOUNG_ANIMAL_SURCHARGE} € par période. Remise de {LONG_BOARDING_DISCOUNT_RATE * 100} % dès {LONG_BOARDING_MIN_PERIODS} périodes.
                          </p>
                        )}
                        {s.value === "DAY_CARE" && (
                          <p className="mt-2 text-xs leading-5 text-gray-600">
                            {EXTENDED_DAY_CARE_NOTICE} Chiot de moins d’un an : +{YOUNG_ANIMAL_SURCHARGE} € par jour.
                          </p>
                        )}
                        {s.value === "DROP_IN" && (
                          <p className="mt-2 text-xs leading-5 text-gray-600">
                            Puis +{EXTRA_DURATION.DROP_IN.extraRate} € par tranche de {EXTRA_DURATION.DROP_IN.increment} min : chien {getServiceDisplayPriceForDuration("DROP_IN", "DOG", 60)} / {getServiceDisplayPriceForDuration("DROP_IN", "DOG", 90)} / {getServiceDisplayPriceForDuration("DROP_IN", "DOG", 120)} € et chat {getServiceDisplayPriceForDuration("DROP_IN", "CAT", 60)} / {getServiceDisplayPriceForDuration("DROP_IN", "CAT", 90)} / {getServiceDisplayPriceForDuration("DROP_IN", "CAT", 120)} € pour 60 / 90 / 120 min.
                          </p>
                        )}
                        {s.value === "DOG_WALKING" && (
                          <p className="mt-2 text-xs leading-5 text-gray-600">
                            30 min incluses, puis +{EXTRA_DURATION.DOG_WALKING.extraRate} € par tranche de 30 min commencée : {getServiceDisplayPriceForDuration("DOG_WALKING", "DOG", 60)} € / 60 min, {getServiceDisplayPriceForDuration("DOG_WALKING", "DOG", 90)} € / 90 min, {getServiceDisplayPriceForDuration("DOG_WALKING", "DOG", 120)} € / 120 min.
                          </p>
                        )}
                      </div>
                    )})}
                  </div>
                  {selectedServiceOverPetLimit && formData.serviceType === "BOARDING" && (
                    <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                      <p className="font-bold">{BOARDING_MAX_PETS_ERROR}</p>
                      <p className="mt-1">Sélectionnez un seul animal pour l’hébergement, ou choisissez un autre service.</p>
                    </div>
                  )}
                  {(formData.serviceType === "BOARDING" || formData.serviceType === "DAY_CARE") && (
                    <div className="mt-4">
                      <ResidentCatsNotice />
                    </div>
                  )}
                  <div className="mt-4 rounded-xl border border-gray-200 bg-white p-4 text-xs leading-5 text-gray-600">
                    Chaque animal est facturé au tarif complet correspondant à son espèce et au service choisi. Pour une visite ou promenade partagée, le supplément de durée n’est compté qu’une fois. <Link href="/tarifs" target="_blank" className="font-bold text-orange-700 underline underline-offset-4">Voir tous les tarifs et conditions.</Link>
                  </div>
                </div>

                {/* Sous 768 px, comme l'étape 2 : la barre du bas porte déjà « Choisir les dates → »,
                    la rangée ne garde que « Annuler » (44 px de haut sous 480 px). À partir de 768 px,
                    « Continuer vers les dates » à côté de « Annuler », libellé sur deux lignes plutôt
                    que hors de la carte. */}
                <div className="flex gap-4 max-[479px]:flex-col-reverse max-[479px]:gap-2">
                    <Button type="button" variant="ghost" onClick={() => router.push(status === "authenticated" ? "/dashboard" : "/")} className="flex-1 h-14 rounded-xl text-gray-500 max-[479px]:flex-none max-[479px]:h-11">Annuler</Button>
                    <Button type="button" onClick={goNext} disabled={!step1CanContinue} className="flex-[2] min-w-0 h-auto min-h-14 whitespace-normal leading-tight rounded-xl text-lg bg-gray-900 hover:bg-orange-800 max-md:hidden">Continuer vers les dates</Button>
                </div>
              </motion.div>
  );
}
