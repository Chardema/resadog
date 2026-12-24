"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { LATE_PICKUP_CHECKBOX_ID } from "@/components/retard-reprise/LatePickupConsentBox";
import { useLatePickupEnabled } from "@/components/retard-reprise/LatePickupFlag";
import { getLatePickupCap, isLatePickupService } from "@/lib/retard-reprise";
import { revealStepTitle } from "@/lib/booking-step-focus";
import { resolveBookingDateParam } from "@/lib/booking-date-param";
import { calculatePawsEarned } from "@/lib/loyalty";
import { getFirstBookingOfferFinalAmount, selectBestBookingDiscount } from "@/lib/booking-discounts";
import {
  FIRST_BOOKING_OFFER_SERVICES,
  getCouponDiscountLabel,
  getDiscountSourceLabel,
  isOfferLive,
  NO_OFFERS,
  type GridDiscountSource,
} from "@/lib/offers";
import {
  calculateBookingPrice,
  LAST_MINUTE_LABEL,
  calculateSameDayDurationMinutes,
  calculateServiceDurationMinutes,
  DOG_CARE_PERIOD_MINUTES,
  isValidDayCareSchedule,
  EXTRA_DURATION,
  getExtraNightDiscount,
  getIsolatedNightDiscount,
  type DayPackStatus,
  type ExtraNightSide,
  type OfferPeriod,
} from "@/lib/pricing";
import {
  isOvernightServiceType,
  type AppServiceType,
} from "@/lib/services";
import { formatBookingDateSpan, formatEuroAmount, MULTIPLICATION_SIGN } from "@/lib/booking-locale-format";
import { isDayCarePickupMissing, type DayCarePickupChoice } from "@/lib/day-care-pickup";
import { canContinueStep2, isAddressOnlyStep2Blocker } from "@/lib/booking-step2";
import { syncPetConfigs } from "@/lib/booking-pet-configs";
import { FIRST_BOOKING_OFFER_CHANGED_CODE, PRICE_CHANGED_CODE, type CouponQuote, type CouponValidateSuccess } from "@/lib/coupon-codes";
import {
  getCouponReasonText,
  getCouponSuccessText,
  getCouponTexts,
  getPriceChangedText,
  getPriceUpdatedText,
} from "@/lib/coupon-messages";
import {
  getCouponRefusal,
  getPriceUpdateVariant,
  hasUnvalidatedCode,
  pickBarBanner,
  type CouponPriceSnapshot,
} from "@/lib/coupon-recalc";
import { isPaymentPlanEnabled } from "@/lib/payment-plan";
import { resolveCheckoutDepositPlan } from "@/lib/checkout-payment-plan";
import {
  toPaymentPlanLocale,
} from "@/lib/payment-plan-text";
import {
  getPetProfileCompletion,
  isPetBirthDateVerified,
  isPetUnderOneYearOn,
} from "@/lib/pets";
import {
  getCalendarDayDifference,
  getInclusiveCalendarDayCount,
  getTodayDateKey,
} from "@/lib/booking-dates";
import {
  getBrowserStorage,
  hasSimulationDate,
  isFirstDatePassed,
  readBookingDraft,
  resolveResumeStep,
  saveBookingDraft,
  shouldRevealAddressNotice,
} from "@/lib/booking-draft";
import { RETOUR_TEXTS, RetourNotice } from "@/components/booking/RetourNotice";
import { BookingHeader } from "@/components/booking/BookingHeader";
import { buildSimulatedPets, DEFAULT_SIM_COUNTS, MAX_SIM_PETS, type SimCounts } from "@/components/booking/simulation";
import type { BookingFormData, DateConfig, DisplayPriceLine, Pet, ServerDepositPlan, VisitSlot } from "@/components/booking/types";
import { boardingDefaultTime, defaultVisitDuration, defaultVisitTime, formatVisitDuration, getUniqueVisitDates, getValidVisitSlots, isHourlyService, localeCodes, serviceTypes } from "@/components/booking/bookingShared";
import { useFirstBookingOffer } from "@/components/booking/useFirstBookingOffer";
import { usePremiumStatus } from "@/components/booking/usePremiumStatus";
import { usePets } from "@/components/booking/usePets";
import { useCouponCodes } from "@/components/booking/useCouponCodes";
import { useAvailability } from "@/components/booking/useAvailability";
import { useBookingSubmit } from "@/components/booking/useBookingSubmit";
import { BookingStep1 } from "@/components/booking/BookingStep1";
import { BookingStep2 } from "@/components/booking/BookingStep2";
import { BookingStep3 } from "@/components/booking/BookingStep3";
import { ExtraNightOption } from "@/components/booking/ExtraNightOption";
import { useIsolatedNightEnabled } from "@/components/nuit-isolee/IsolatedNightFlag";
import { IsolatedNightProbe } from "@/components/nuit-isolee/IsolatedNightProbe";
import { IsolatedNightSummary } from "@/components/nuit-isolee/IsolatedNightSummary";
import { useReferralOffer } from "@/components/parrainage/useReferralOffer";
import { useReferralEnabled } from "@/components/parrainage/ReferralFlag";
import { ReferralSummary, type ReferralSummaryState } from "@/components/parrainage/ReferralSummary";
import { getReferralFinalAmount, meetsReferralThreshold, REFERRAL_CREDIT_CODE_PREFIX } from "@/lib/parrainage";
import { useResidentOffer } from "@/components/residents/useResidentOffer";
import { ResidentOffer } from "@/components/residents/ResidentOffer";
import { checkResidentCommune, getResidentFinalAmount, getResidentOfferState, isResidentOfferService } from "@/lib/residents";
import { ISOLATED_NIGHT_CHANGED_CODE, isInIsolatedNightWindow, isSingleNightStay } from "@/lib/nuit-isolee";
import { getIsolatedNightText } from "@/lib/nuit-isolee-texts";
import { useExtraNightEnabled } from "@/components/extra-night/ExtraNightFlag";
import { BookingBottomBar } from "@/components/booking/BookingBottomBar";
import { useReturnCode } from "@/components/code-retour/useReturnCode";
import { ReturnCodeOffer, type ReturnCodeOfferState } from "@/components/code-retour/ReturnCodeOffer";
import { getReturnCodeCandidate, RETURN_CODE_SERVICE } from "@/lib/code-retour";

const serviceDefaultTimes: Record<string, { startTime: string; endTime: string }> = {
  BOARDING: { startTime: boardingDefaultTime, endTime: boardingDefaultTime },
  HOUSE_SITTING: { startTime: "09:30", endTime: "19:30" },
  DAY_CARE: { startTime: "09:00", endTime: "18:00" },
  DROP_IN: { startTime: defaultVisitTime, endTime: defaultVisitTime },
  DOG_WALKING: { startTime: defaultVisitTime, endTime: defaultVisitTime },
};

const createEmptyVisitSlot = (): VisitSlot => ({
  date: "",
  startTime: defaultVisitTime,
  duration: defaultVisitDuration(),
});

export default function BookingPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { t, locale } = useLanguage();
  const localeCode = localeCodes[locale];

  // États
  const [step, setStep] = useState(1);
  // Direction de l'animation : 1 = avant, -1 = arrière
  const [direction, setDirection] = useState(0);
  // Étape choisie par l'utilisateur (barre, onglets, Retour) : son titre sera
  // montré sous l'en-tête et recevra le focus dès qu'il apparaît. Jamais au
  // premier affichage ni à la restauration d'un brouillon.
  const pendingStepRevealRef = useRef<number | null>(null);
  const stepTitleRef = useCallback((title: HTMLHeadingElement | null) => {
    if (!title || pendingStepRevealRef.current === null) return;
    pendingStepRevealRef.current = null;
    revealStepTitle(title);
  }, []);
  const changeStep = (nextStep: number) => {
    setDirection(nextStep > step ? 1 : -1);
    pendingStepRevealRef.current = nextStep;
    setStep(nextStep);
  };

  const [pets, setPets] = useState<Pet[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [pricingNow, setPricingNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setPricingNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Configuration dates
  // Une réservation multi-animaux utilise un planning commun afin qu'un paiement
  // corresponde toujours à une seule réservation atomique.
  const useSameDates = true;

  // Validation légale
  const [legalAccepted, setLegalAccepted] = useState(false);
  // Retard à la reprise : l'accord vaut pour le texte affiché (plafond et
  // langue) ; tout changement décoche.
  const latePickupEnabled = useLatePickupEnabled();
  const [acceptedLatePickupKey, setAcceptedLatePickupKey] = useState<string | null>(null);
  const [latePickupMissing, setLatePickupMissing] = useState(false);
  // Plan acompte + solde (spec 07) : clé des conditions dont le client a
  // autorisé le prélèvement du solde ; tout changement de conditions décoche.
  const [acceptedMandateKey, setAcceptedMandateKey] = useState<string | null>(null);
  // Conditions renvoyées par le serveur quand elles diffèrent de l'aperçu,
  // avec la réservation déjà créée pour ne pas la dupliquer au nouvel essai.
  const [serverDepositPlan, setServerDepositPlan] = useState<ServerDepositPlan | null>(null);
  const [priceIssueOpen, setPriceIssueOpen] = useState(false);
  const [priceIssueDescription, setPriceIssueDescription] = useState("");
  const [priceIssueSending, setPriceIssueSending] = useState(false);
  const [priceIssueSent, setPriceIssueSent] = useState(false);
  const [priceIssueError, setPriceIssueError] = useState("");

  // Formulaire Global (Default Config)
  const [formData, setFormData] = useState<BookingFormData>({
    petIds: [],
    serviceType: "BOARDING",
    notes: "",
    promoCode: "",
    serviceAddress: "",
    startDate: "",
    endDate: "",
    startTime: "18:00",
    endTime: "10:00",
  });

  // Nuit supplémentaire ajoutée : dates d'origine gardées pour le retrait.
  const extraNightEnabled = useExtraNightEnabled();
  const [extraNight, setExtraNight] = useState<{
    side: ExtraNightSide;
    base: { startDate: string; endDate: string };
    extended: { startDate: string; endDate: string };
  } | null>(null);

  // Nuit isolée : date jugée isolée par le calendrier public, et date pour
  // laquelle le serveur a retiré la remise (voisine libérée).
  const isolatedNightEnabled = useIsolatedNightEnabled();
  const [isolatedNightEligibleFor, setIsolatedNightEligibleFor] = useState<string | null>(null);
  const [isolatedNightDeclined, setIsolatedNightDeclined] = useState<{ startDate: string; previousTotal: number } | null>(null);

  // Passages individuels pour visites/promenades (Global)
  const [visitSlots, setVisitSlots] = useState<VisitSlot[]>([
    createEmptyVisitSlot(),
  ]);

  const [simCounts, setSimCounts] = useState<SimCounts>(DEFAULT_SIM_COUNTS);
  const [isSimulationManual, setIsSimulationManual] = useState(false);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const eligiblePets = pets.filter(
    (pet) => getPetProfileCompletion(pet).isComplete && isPetBirthDateVerified(pet)
  );
  const isSimulationMode =
    status !== "authenticated" || eligiblePets.length === 0 || isSimulationManual;
  // Mémoïsés : des tableaux recréés à chaque rendu relançaient les effets qui
  // en dépendent (boucle « Maximum update depth exceeded » en simulation).
  const simulatedPets = useMemo(() => buildSimulatedPets(simCounts), [simCounts]);
  const activePets = isSimulationMode ? simulatedPets : pets;
  const activePetIds = useMemo(
    () => (isSimulationMode ? simulatedPets.map((pet) => pet.id) : formData.petIds),
    [isSimulationMode, simulatedPets, formData.petIds]
  );
  const activePetIdsKey = activePetIds.join("|");
  const totalSimPets =
    simCounts.adultDog + simCounts.puppy + simCounts.adultCat + simCounts.kitten;

  // Configurations individuelles par animal (si useSameDates = false)
  const [petConfigs, setPetConfigs] = useState<Record<string, DateConfig>>({});
  // Garderie : heure de reprise choisie (clé « all » ou id de l'animal). Rien
  // n'est coché à l'arrivée : « Continuer » attend un choix.
  const [dayCarePickup, setDayCarePickup] = useState<Record<string, DayCarePickupChoice | undefined>>({});
  // Heure de reprise d'une garderie reprise de la simulation : appliquée au
  // changement de service fait par la reprise, au lieu de la remise à zéro.
  const restoredDayCarePickupRef = useRef<Record<string, DayCarePickupChoice> | null>(null);
  useEffect(() => {
    setDayCarePickup(restoredDayCarePickupRef.current ?? {});
    restoredDayCarePickupRef.current = null;
  }, [formData.serviceType]);

  // Reprise de la simulation (onglet d'abord, sinon copie de 7 jours) et de
  // ?service=, avant le premier enregistrement (src/lib/booking-draft.ts).
  // Adresse et instructions saisies mais non reprises (copie) : T6a et T6b
  // tant que le champ reste vide, oui/non gardés pour le rechargement.
  const [addressNotRestored, setAddressNotRestored] = useState(false);
  const [notesNotRestored, setNotesNotRestored] = useState(false);
  // T3 : première date passée, dates vidées ; T5 : arrivée par le lien
  // d'activation (?reprise=1) sans aucune simulation.
  const [pastDatesNotice, setPastDatesNotice] = useState(false);
  const [missingSimulationNotice, setMissingSimulationNotice] = useState(false);
  // Reprise d'une garde terminée (?garde=, spec 09 R3) : prestation, animaux,
  // durée et heures relus par le serveur. Refus : page vide et T14.
  const [resumeBookingId, setResumeBookingId] = useState<string | null>(null);
  const [resumedBooking, setResumedBooking] = useState<{ serviceType: AppServiceType; duration: number | null } | null>(null);
  const [resumeFailed, setResumeFailed] = useState(false);
  // Reprise (?reprise=1) sans l'adresse : T6a, environ 2 000 px plus bas sur
  // mobile, est amené sous l'en-tête avec le focus dès qu'il apparaît, comme
  // le titre d'une étape (src/lib/booking-step-focus.ts). Une seule fois.
  const pendingAddressNoticeRef = useRef(false);
  const addressNoticeRef = useCallback((notice: HTMLDivElement | null) => {
    if (!notice || !pendingAddressNoticeRef.current) return;
    pendingAddressNoticeRef.current = false;
    revealStepTitle(notice);
  }, []);
  // Code promo repris : revalidé une fois connecté et le prix connu.
  const restoredPromoCodeRef = useRef("");
  useEffect(() => {
    try {
      const validServiceTypes: AppServiceType[] = [
        "BOARDING",
        "HOUSE_SITTING",
        "DAY_CARE",
        "DROP_IN",
        "DOG_WALKING",
      ];
      const searchParams = new URLSearchParams(window.location.search);
      const rawQueryService = searchParams
        .get("service")
        ?.toUpperCase() as AppServiceType | undefined;
      const queryServiceType: AppServiceType | null =
        rawQueryService && validServiceTypes.includes(rawQueryService)
          ? rawQueryService
          : null;

      // Reprise d'une garde (?garde=) : la simulation enregistrée n'est pas
      // relue (ni notes ni code promo, C17 et C18), la garde l'est par le serveur.
      const gardeId = searchParams.get("garde")?.trim() || null;
      if (gardeId) setResumeBookingId(gardeId);
      const { draft: parsed, source, hasSimulation } = gardeId
        ? { draft: null, source: null, hasSimulation: true }
        : readBookingDraft(
            getBrowserStorage("session"),
            getBrowserStorage("local"),
            Date.now()
          );
      if (!hasSimulation && searchParams.get("reprise") === "1") setMissingSimulationNotice(true);
      if (parsed) {
          if (parsed.simCounts && typeof parsed.simCounts === "object") {
            const clamp = (val: unknown, fallback: number) =>
              typeof val === "number" && Number.isFinite(val)
                ? Math.max(0, Math.min(MAX_SIM_PETS, Math.floor(val)))
                : fallback;
            const nextCounts: SimCounts = {
              adultDog: clamp(parsed.simCounts.adultDog, 1),
              puppy: clamp(parsed.simCounts.puppy, 0),
              adultCat: clamp(parsed.simCounts.adultCat, 0),
              kitten: clamp(parsed.simCounts.kitten, 0),
            };
            const sum = nextCounts.adultDog + nextCounts.puppy + nextCounts.adultCat + nextCounts.kitten;
            setSimCounts(sum > 0 && sum <= MAX_SIM_PETS ? nextCounts : DEFAULT_SIM_COUNTS);
          }
          if (typeof parsed.isSimulationManual === "boolean") {
            setIsSimulationManual(parsed.isSimulationManual);
          }
          const storedServiceType: AppServiceType = validServiceTypes.includes(parsed.serviceType as AppServiceType)
            ? (parsed.serviceType as AppServiceType)
            : "BOARDING";
          const effectiveServiceType: AppServiceType = queryServiceType ?? storedServiceType;
          const serviceChangedByQuery = Boolean(queryServiceType && queryServiceType !== storedServiceType);
          // Date choisie dans le bloc « Prochaines dates libres » (?date=) : elle remplace celle du brouillon.
          const dateFromQuery = resolveBookingDateParam(searchParams.get("date"), effectiveServiceType);
          const defaults = serviceDefaultTimes[effectiveServiceType] || {
            startTime: "18:00",
            endTime: "10:00",
          };
          const storedSlots = Array.isArray(parsed.visitSlots) && parsed.visitSlots.length > 0
            ? parsed.visitSlots.map((slot) => ({
                date: typeof slot?.date === "string" ? slot.date : "",
                startTime: typeof slot?.startTime === "string" && slot.startTime ? slot.startTime : "14:00",
                duration: slot?.duration === 60 || slot?.duration === 90 || slot?.duration === 120 ? slot.duration : 30,
              }))
            : null;
          // Première date passée : dates vidées, service et animaux gardés, étape 2, T3.
          const firstDatePassed = isFirstDatePassed(
            { serviceType: effectiveServiceType, startDate: parsed.startDate ?? "", visitSlots: storedSlots ?? [] },
            getTodayDateKey()
          );
          const storedAddress = typeof parsed.serviceAddress === "string" ? parsed.serviceAddress : "";
          const storedNotes = typeof parsed.notes === "string" ? parsed.notes : "";
          const addressMissing = parsed.addressEntered === true && !storedAddress.trim();
          const notesMissing = parsed.notesEntered === true && !storedNotes.trim();
          setAddressNotRestored(addressMissing);
          setNotesNotRestored(notesMissing);
          setPastDatesNotice(firstDatePassed && !dateFromQuery);
          setFormData((prev) => ({
            ...prev,
            serviceType: effectiveServiceType,
            startDate: dateFromQuery
              ? dateFromQuery.startDate
              : !firstDatePassed && typeof parsed.startDate === "string" ? parsed.startDate : prev.startDate,
            endDate: dateFromQuery
              ? dateFromQuery.endDate
              : !firstDatePassed && typeof parsed.endDate === "string" ? parsed.endDate : prev.endDate,
            startTime:
              !serviceChangedByQuery && typeof parsed.startTime === "string" && parsed.startTime
                ? parsed.startTime
                : defaults.startTime,
            endTime:
              !serviceChangedByQuery && typeof parsed.endTime === "string" && parsed.endTime
                ? parsed.endTime
                : defaults.endTime,
            serviceAddress: storedAddress || prev.serviceAddress,
            promoCode: typeof parsed.promoCode === "string" ? parsed.promoCode : prev.promoCode,
            notes: storedNotes || prev.notes,
          }));
          if (typeof parsed.promoCode === "string" && parsed.promoCode) restoredPromoCodeRef.current = parsed.promoCode;
          if (storedSlots) {
            setVisitSlots(firstDatePassed ? [createEmptyVisitSlot()] : storedSlots);
          }
          // Garderie : heure de reprise gardée avec les horaires (sauf dates vidées).
          if (
            source &&
            !firstDatePassed &&
            !serviceChangedByQuery &&
            effectiveServiceType === "DAY_CARE" &&
            parsed.dayCarePickup &&
            Object.keys(parsed.dayCarePickup).length > 0
          ) {
            restoredDayCarePickupRef.current = parsed.dayCarePickup;
          }
          const resumeStep = resolveResumeStep({
            storedStep: parsed.step,
            firstDatePassed,
            addressMissing,
            serviceType: effectiveServiceType,
          });
          if (!queryServiceType && (resumeStep === 1 || resumeStep === 2 || resumeStep === 3)) {
            setStep(resumeStep);
          }
          pendingAddressNoticeRef.current = shouldRevealAddressNotice({
            resuming: searchParams.get("reprise") === "1",
            addressMissing,
            firstDatePassed,
            serviceType: effectiveServiceType,
            openedStep: queryServiceType ? undefined : resumeStep,
          });
      } else if (queryServiceType) {
        const defaults = serviceDefaultTimes[queryServiceType] || {
          startTime: "18:00",
          endTime: "10:00",
        };
        const dateFromQuery = resolveBookingDateParam(searchParams.get("date"), queryServiceType);
        setFormData((prev) => ({
          ...prev,
          serviceType: queryServiceType,
          startTime: defaults.startTime,
          endTime: defaults.endTime,
          ...(dateFromQuery ?? {}),
        }));
      } else if (searchParams.get("date")) {
        setFormData((prev) => ({ ...prev, ...(resolveBookingDateParam(searchParams.get("date"), prev.serviceType) ?? {}) }));
      }
    } catch {}
    setDraftHydrated(true);
  }, []);

  // Garde à reprendre : prestation, animaux (tous, retirables à l'étape 1),
  // heures proposées et durée. Les dates restent à choisir ; le prix est
  // recalculé ici avec la grille du jour, comme toute demande (C17, C22).
  useEffect(() => {
    if (!resumeBookingId || status === "loading") return;
    if (status !== "authenticated") {
      setResumeBookingId(null);
      setResumeFailed(true);
      return;
    }
    let cancelled = false;
    fetch(`/api/bookings/${encodeURIComponent(resumeBookingId)}/reprise`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => {
        if (cancelled) return;
        setResumeBookingId(null);
        const serviceType = data?.serviceType as AppServiceType | undefined;
        const petIds = Array.isArray(data?.petIds) ? data.petIds.filter((id: unknown): id is string => typeof id === "string") : [];
        if (!data?.resumable || !serviceType || !serviceDefaultTimes[serviceType] || petIds.length === 0) {
          setResumeFailed(true);
          return;
        }
        const defaults = serviceDefaultTimes[serviceType];
        setFormData((prev) => ({
          ...prev,
          serviceType,
          petIds,
          startDate: "",
          endDate: "",
          startTime: typeof data.startTime === "string" && data.startTime ? data.startTime : defaults.startTime,
          endTime: typeof data.endTime === "string" && data.endTime ? data.endTime : defaults.endTime,
          notes: "",
          promoCode: "",
        }));
        setVisitSlots([createEmptyVisitSlot()]);
        setResumedBooking({ serviceType, duration: typeof data.duration === "number" ? data.duration : null });
        // Plus d'animaux que la prestation n'en accepte aujourd'hui (hébergement :
        // un seul) : l'étape 1 affiche la limite et laisse retirer un animal (C22).
        const maxPets = serviceTypes.find((s) => s.value === serviceType)?.maxPets ?? Infinity;
        setStep(petIds.length > maxPets ? 1 : 2);
      });
    return () => {
      cancelled = true;
    };
  }, [resumeBookingId, status]);

  // Enregistre la simulation à chaque changement : l'onglet toujours, la
  // copie de 7 jours seulement avec une date, sans adresse ni instructions.
  useEffect(() => {
    if (!draftHydrated) return;
    saveBookingDraft(getBrowserStorage("session"), getBrowserStorage("local"), {
      simCounts,
      isSimulationManual,
      serviceType: formData.serviceType,
      startDate: formData.startDate,
      endDate: formData.endDate,
      startTime: formData.startTime,
      endTime: formData.endTime,
      visitSlots,
      dayCarePickup: Object.fromEntries(
        Object.entries(dayCarePickup).filter((entry): entry is [string, DayCarePickupChoice] => Boolean(entry[1]))
      ),
      serviceAddress: formData.serviceAddress,
      promoCode: formData.promoCode,
      notes: formData.notes,
      step,
      addressEntered: Boolean(formData.serviceAddress.trim()) || addressNotRestored,
      notesEntered: Boolean(formData.notes.trim()) || notesNotRestored,
    }, Date.now());
  }, [
    draftHydrated,
    simCounts,
    isSimulationManual,
    formData.serviceType,
    formData.startDate,
    formData.endDate,
    formData.startTime,
    formData.endTime,
    visitSlots,
    dayCarePickup,
    formData.serviceAddress,
    formData.promoCode,
    formData.notes,
    step,
    addressNotRestored,
    notesNotRestored,
  ]);

  // Initialize pet configs when pets change
  useEffect(() => {
    const petIds = activePetIdsKey ? activePetIdsKey.split("|") : [];
    setPetConfigs((currentConfigs) =>
      syncPetConfigs<DateConfig>(currentConfigs, petIds, () => ({
        startDate: formData.startDate,
        endDate: formData.endDate,
        startTime: formData.startTime,
        endTime: formData.endTime,
        visitSlots: [...visitSlots],
      }))
    );
  }, [
    activePetIdsKey,
    formData.endDate,
    formData.endTime,
    formData.startDate,
    formData.startTime,
    useSameDates,
    visitSlots,
  ]); // Re-sync when switching mode

  const { firstBookingEligible, setFirstBookingEligible } = useFirstBookingOffer(status);
  const referralEnabled = useReferralEnabled();
  const { referralOffer, setReferralOffer } = useReferralOffer(status);
  // Parrainage perdu au paiement : message et « Continuer sans code ».
  const [referralLost, setReferralLost] = useState<"EXPIRED" | "NOT_FIRST" | null>(null);
  // Offre résidents : adresse saisie (null : reprise de l'adresse de la
  // visite), adresse vérifiée, et offre écartée volontairement par le client.
  const { residentEnabled, residentUsage, setResidentUsage } = useResidentOffer(status);
  const [residentAddressDraft, setResidentAddressDraft] = useState<string | null>(null);
  const [residentCheckedAddress, setResidentCheckedAddress] = useState<string | null>(null);
  const [residentDeclined, setResidentDeclined] = useState(false);
  // Code de retour : champ dédié, validé par le serveur sans rien consommer.
  const {
    returnCodeEnabled,
    returnCodeDraft,
    setReturnCodeDraft,
    returnCodeState,
    applyReturnCode,
    clearReturnCode,
    markReturnCodeLost,
  } = useReturnCode(status);

  const isPremium = usePremiumStatus(session);

  const recapTitleRef = useRef<HTMLHeadingElement | null>(null);

  // --- LOGIQUE ---

  const petsLoaded = usePets({ session, status, setPets, setFormData });

  const {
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
  } = useCouponCodes({ session, status });
  // Calendrier des dates communes : arrivée cliquée, départ pas encore choisi.
  const [calendarAwaitingEnd, setCalendarAwaitingEnd] = useState(false);

  const handleSelectServiceType = (nextServiceType: AppServiceType) => {
    if (nextServiceType === formData.serviceType) return;
    const defaultTimes = serviceDefaultTimes[nextServiceType];
    setFormData((prev) => ({
      ...prev,
      serviceType: nextServiceType,
      ...(defaultTimes
        ? { startTime: defaultTimes.startTime, endTime: defaultTimes.endTime }
        : {}),
    }));
    setVisitSlots([createEmptyVisitSlot()]);
    setPetConfigs((currentConfigs) => {
      const newConfigs = { ...currentConfigs };
      Object.keys(newConfigs).forEach((key) => {
        newConfigs[key] = {
          ...newConfigs[key],
          ...(defaultTimes
            ? { startTime: defaultTimes.startTime, endTime: defaultTimes.endTime }
            : {}),
          visitSlots: [createEmptyVisitSlot()],
        };
      });
      return newConfigs;
    });
  };

  useEffect(() => {
    const hasSelectedCat = activePets.some(
      (pet) => activePetIds.includes(pet.id) && pet.species === "CAT"
    );
    if (formData.serviceType === "DOG_WALKING" && hasSelectedCat) {
      handleSelectServiceType("BOARDING");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePetIdsKey, formData.serviceType, isSimulationMode]);

  const hasChosenDate = hasSimulationDate({ serviceType: formData.serviceType, startDate: formData.startDate, visitSlots });
  useEffect(() => {
    if (hasChosenDate) setPastDatesNotice(false);
  }, [hasChosenDate]);
  useEffect(() => {
    if (step > 1) setMissingSimulationNotice(false);
    if (step > 1) setResumeFailed(false);
  }, [step]);

  // Code promo repris de la simulation : jamais appliqué tel quel. Une fois
  // connecté et le prix recalculé, il est revalidé par le serveur (même appel
  // que « OK ») ; refusé, il reste dans le champ avec la raison, sans remise.
  useEffect(() => {
    const code = restoredPromoCodeRef.current;
    // Rendu de la reprise elle-même : le champ n'est pas encore rempli.
    if (!draftHydrated) return;
    if (!code || status !== "authenticated" || couponStatus.applied || couponStatus.loading) return;
    if (formData.promoCode !== code) {
      restoredPromoCodeRef.current = "";
      return;
    }
    if (calculateTotalPrice() <= 0) return;
    restoredPromoCodeRef.current = "";
    void validateCoupon(code);
    // Suit les entrées du prix, comme la validation du coupon automatique.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    draftHydrated,
    status,
    couponStatus.applied,
    couponStatus.loading,
    formData.promoCode,
    formData.serviceType,
    formData.startDate,
    formData.endDate,
    formData.startTime,
    formData.endTime,
    activePetIdsKey,
    visitSlots,
    dayCarePickup,
  ]);

  const availabilityStatus = useAvailability({ formData, visitSlots, petConfigs, useSameDates, activePetIds });

  const getSelectedService = () => serviceTypes.find(s => s.value === formData.serviceType);

  const getPrimarySelectedPetId = () => {
    return activePetIds[0] || null;
  };

  const updateSimCount = (key: keyof SimCounts, delta: number) => {
    setSimCounts((prev) => {
      const currentVal = prev[key];
      const nextVal = Math.max(0, Math.min(MAX_SIM_PETS, currentVal + delta));
      if (nextVal === currentVal) return prev;
      const nextTotal =
        prev.adultDog + prev.puppy + prev.adultCat + prev.kitten - currentVal + nextVal;
      if (nextTotal > MAX_SIM_PETS) return prev;
      return { ...prev, [key]: nextVal };
    });
  };

  const getServicePreviewForSelection = (serviceValue: AppServiceType) => {
    const selectedPetsForPreview = activePets.filter((pet) => activePetIds.includes(pet.id));
    if (selectedPetsForPreview.length === 0) return null;
    const hasCat = selectedPetsForPreview.some((pet) => pet.species === "CAT");
    if (serviceValue === "DOG_WALKING" && hasCat) return null;
    const serviceDef = serviceTypes.find((s) => s.value === serviceValue);
    if (serviceDef && selectedPetsForPreview.length > serviceDef.maxPets) return null;

    const previewPets = selectedPetsForPreview.map((pet) => ({
      id: pet.id,
      species: (pet.species || "DOG") as "DOG" | "CAT",
      age: pet.age,
      birthDate: pet.birthDate,
    }));

    const refStart = "2027-06-10";
    const refEnd = serviceValue === "BOARDING" ? "2027-06-11" : "2027-06-10";
    const refStartTime =
      serviceValue === "BOARDING"
        ? "18:00"
        : serviceValue === "HOUSE_SITTING"
          ? "09:30"
          : "09:00";
    const refEndTime =
      serviceValue === "BOARDING"
        ? "18:00"
        : serviceValue === "HOUSE_SITTING"
          ? "19:30"
          : "18:00";

    const result = calculateBookingPrice({
      serviceType: serviceValue,
      pets: previewPets,
      pricingContextPets: previewPets,
      startDate: refStart,
      endDate: refEnd,
      startTime: refStartTime,
      endTime: refEndTime,
      visitSlots: isHourlyService(serviceValue)
        ? [{ date: refStart, startTime: "14:00", duration: 30 }]
        : [],
      requestedAt: new Date("2027-05-01T12:00:00.000Z"),
      // Le prix de base reste le prix affiché : aucune offre dans l'aperçu.
      offers: NO_OFFERS,
    });

    const amount = result.total - result.lastMinuteFee;
    if (amount <= 0) return null;
    const unitLabel =
      serviceValue === "BOARDING"
        ? "période de 24 h"
        : serviceValue === "DROP_IN"
          ? "visite de 30 min"
          : serviceValue === "DOG_WALKING"
            ? "promenade de 30 min"
            : "journée";
    return { amount, unitLabel };
  };

  // Retourne le détail du prix pour UN animal donné
  const calculatePriceDetailForPet = (config: DateConfig, pet: Pet) => {
      const service = getSelectedService();
      const emptyDetail = {
        total: 0,
        breakdown: service?.unit || "unité",
        isPuppy: false,
        surchargeTotal: 0,
        supplementTotal: 0,
        quantity: 0,
        unitPrice: 0,
        priceLines: [] as DisplayPriceLine[],
        discountTotal: 0,
        gridSource: "NONE" as GridDiscountSource | "NONE",
        offerPeriods: [] as OfferPeriod[],
        dayPack: { applies: false, days: 0 } as DayPackStatus,
      };
      if (!service) return emptyDetail;

      const isYoung = pet.birthDate
        ? isPetUnderOneYearOn(pet.birthDate, config.startDate ? `${config.startDate}T12:00:00.000Z` : undefined)
        : pet.age !== undefined && pet.age !== null && pet.age < 1;

      let breakdown = "";
      const validSlots = getValidVisitSlots(config.visitSlots);
      let startDate = config.startDate;
      let endDate = config.endDate;

      if (isHourlyService(formData.serviceType)) {
          if (validSlots.length === 0) return { ...emptyDetail, isPuppy: isYoung };
          const dates = getUniqueVisitDates(validSlots);
          startDate = dates[0];
          endDate = dates[dates.length - 1];
          breakdown = formData.serviceType === "DOG_WALKING" ? "promenades" : "visites";
      } else {
          if (!config.startDate || !config.endDate) return { ...emptyDetail, isPuppy: isYoung };

          if (formData.serviceType === "HOUSE_SITTING") {
              if (calculateSameDayDurationMinutes(config) <= 0 || getInclusiveCalendarDayCount(config.startDate, config.endDate) <= 0) {
                  return { ...emptyDetail, isPuppy: isYoung };
              }
              breakdown = "jours";
          } else if (formData.serviceType === "DAY_CARE") {
              if (!isValidDayCareSchedule(config)) {
                  return { ...emptyDetail, isPuppy: isYoung };
              }
              breakdown = "jours";
          } else {

              const start = new Date(`${config.startDate}T${config.startTime}`);
              const end = new Date(`${config.endDate}T${config.endTime}`);

              if (isNaN(start.getTime()) || isNaN(end.getTime())) return { ...emptyDetail, isPuppy: isYoung };

              const totalHours = (end.getTime() - start.getTime()) / (1000 * 60 * 60);
              if (totalHours <= 0) return { ...emptyDetail, isPuppy: isYoung };

              if (isOvernightServiceType(formData.serviceType)) {
                  if (getCalendarDayDifference(config.startDate, config.endDate) <= 0) return { ...emptyDetail, isPuppy: isYoung };
                  breakdown = "périodes de 24 h";
              } else {
                  if (getInclusiveCalendarDayCount(config.startDate, config.endDate) <= 0) return { ...emptyDetail, isPuppy: isYoung };
                  breakdown = "jours";
              }
          }
      }

      const pricingContextPets = activePets
        .filter((candidate) => activePetIds.includes(candidate.id))
        .map((candidate) => ({
          id: candidate.id,
          species: candidate.species || "DOG",
          age: candidate.age,
          birthDate: candidate.birthDate,
        }));
      const priceResult = calculateBookingPrice({
        serviceType: formData.serviceType,
        pets: useSameDates && isHourlyService(formData.serviceType) ? pricingContextPets : [{
          id: pet.id,
          species: pet.species || "DOG",
          age: pet.age,
          birthDate: pet.birthDate,
        }],
        pricingContextPets,
        startDate,
        endDate,
        startTime: config.startTime,
        endTime: config.endTime,
        visitSlots: validSlots,
        requestedAt: pricingNow,
      });
      const petPrice = priceResult.pets.find((pricedPet) => pricedPet.petId === pet.id);
      if (!petPrice) return { ...emptyDetail, isPuppy: isYoung };

      const appliesSharedDurationExtra = !isHourlyService(formData.serviceType) ||
        !useSameDates ||
        getPrimarySelectedPetId() === pet.id;
      const durationExtraTotal = isHourlyService(formData.serviceType) && appliesSharedDurationExtra
        ? priceResult.durationExtra
        : 0;
      const priceLines: DisplayPriceLine[] = [
        ...(petPrice.rateGroups || []).map((group) => ({
          label: group.label,
          amount: group.total,
          type: group.type,
          unitPrice: group.unitPrice,
          quantity: group.quantity,
          total: group.total,
          dateKeys: group.dateKeys,
        })),
      ];

      if (durationExtraTotal > 0) {
        priceLines.push({ label: "Durée prolongée", amount: durationExtraTotal, type: "surcharge", total: durationExtraTotal });
      }

      const lastMinuteFee = (!useSameDates || getPrimarySelectedPetId() === pet.id)
        ? priceResult.lastMinuteFee : 0;
      if (lastMinuteFee > 0) {
        priceLines.push({ label: LAST_MINUTE_LABEL, amount: lastMinuteFee, type: "surcharge", total: lastMinuteFee });
      }
      return {
        total: petPrice.total + durationExtraTotal + lastMinuteFee,
        breakdown,
        isPuppy: isYoung,
        surchargeTotal: lastMinuteFee,
        // Parrainage : suppléments (chiot, durée prolongée) exclus du seuil.
        supplementTotal: petPrice.supplements + durationExtraTotal,
        quantity: petPrice.quantity,
        unitPrice: petPrice.unitPrice,
        priceLines,
        discountTotal: priceLines
          .filter((line) => line.type === "discount" && line.amount < 0)
          .reduce((sum, line) => sum + Math.abs(line.amount), 0),
        gridSource: priceResult.gridDiscount.source,
        offerPeriods: priceResult.offerPeriods,
        dayPack: priceResult.dayPack,
      };
  };

  const calculateTotalPrice = () => {
      let total = 0;
      activePetIds.forEach(id => {
          const pet = activePets.find(p => p.id === id);
          const config = useSameDates
            ? { startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }
            : petConfigs[id];

          if (pet && config) {
              const details = calculatePriceDetailForPet(config, pet);
              total += details.total - details.surchargeTotal;
          }
      });
      return total;
  };

  const calculateLastMinuteTotal = () => activePetIds.reduce((sum, id) => {
    const pet = activePets.find(p => p.id === id);
    const config = useSameDates
      ? { startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }
      : petConfigs[id];
    return sum + (pet && config ? calculatePriceDetailForPet(config, pet).surchargeTotal : 0);
  }, 0);

  const calculateSupplementsTotal = () => activePetIds.reduce((sum, id) => {
    const pet = activePets.find(p => p.id === id);
    const config = useSameDates
      ? { startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }
      : petConfigs[id];
    return sum + (pet && config ? calculatePriceDetailForPet(config, pet).supplementTotal : 0);
  }, 0);

  // Remise de grille retenue par le calcul serveur (long séjour, offre semaine…).
  const calculateGridSource = () => activePetIds.reduce<GridDiscountSource | "NONE">((source, id) => {
    if (source !== "NONE") return source;
    const pet = activePets.find(p => p.id === id);
    const config = useSameDates
      ? { startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }
      : petConfigs[id];
    return pet && config ? calculatePriceDetailForPet(config, pet).gridSource : source;
  }, "NONE");

  const calculateTotalBeforeDiscounts = () => {
      let total = 0;
      activePetIds.forEach(id => {
          const pet = activePets.find(p => p.id === id);
          const config = useSameDates
            ? { startDate: formData.startDate, endDate: formData.endDate, startTime: formData.startTime, endTime: formData.endTime, visitSlots }
            : petConfigs[id];

          if (pet && config) {
              const details = calculatePriceDetailForPet(config, pet);
              const automaticDiscount = details.priceLines
                .filter((line) => line.type === "discount" && line.amount < 0)
                .reduce((sum, line) => sum + Math.abs(line.amount), 0);
              total += details.total - details.surchargeTotal + automaticDiscount;
          }
      });
      return Math.round(total * 100) / 100;
  };

  // Helper pour calculer la durée (pour les coupons)
  const calculateMaxDuration = () => {
      if (isHourlyService(formData.serviceType)) {
          return useSameDates
            ? getValidVisitSlots(visitSlots).length
            : Math.max(0, ...Object.values(petConfigs).map(c => getValidVisitSlots(c.visitSlots).length));
      }

      // Services à la date : périodes réelles de 24 h pour l'hébergement, jours pour les autres services.
      const config = useSameDates
        ? { startDate: formData.startDate, endDate: formData.endDate }
        : Object.values(petConfigs)[0]; // Take first as approx if varying

      if (!config?.startDate || !config?.endDate) return 1;

      if (isOvernightServiceType(formData.serviceType)) {
        const durationMinutes = calculateServiceDurationMinutes({
          startDate: config.startDate,
          endDate: config.endDate,
          startTime: formData.startTime,
          endTime: formData.endTime,
        });
        return Math.ceil(durationMinutes / DOG_CARE_PERIOD_MINUTES) || 1;
      }

      return getInclusiveCalendarDayCount(config.startDate, config.endDate) || 1;
  };

  // Tout le tunnel, encart Premium compris : « 1 121,50 € » en français,
  // « 1.121,50 € » en allemand, « 1,121.50 € » en anglais, « 1121.50 € » en
  // espagnol.
  const formatAmount = (value: number | undefined | null) => formatEuroAmount(value, locale);
  // Textes du code promo dans la langue de la page (coupon-messages.ts).
  const couponTexts = getCouponTexts(locale);
  // Calendrier en attente du 2e toucher : aucun calcul ne tourne, on dit ce qui manque.
  const couponPendingText = calendarAwaitingEnd
    ? formData.serviceType === "DAY_CARE" || formData.serviceType === "HOUSE_SITTING"
      ? couponTexts.chooseLastDay
      : couponTexts.chooseDeparture
    : couponTexts.calculating;

  const getHourlyDurationSummary = () => {
      if (formData.serviceType === "DROP_IN") {
        return `${EXTRA_DURATION.DROP_IN.baseDuration} min au tarif de base, puis +${formatAmount(EXTRA_DURATION.DROP_IN.extraRate)} par tranche de ${EXTRA_DURATION.DROP_IN.increment} min supplémentaire`;
      }

      const extra = EXTRA_DURATION[formData.serviceType as "DROP_IN" | "DOG_WALKING"];
      return extra
        ? `${extra.baseDuration} min inclus, +${formatAmount(extra.extraRate)} par ${extra.increment} min supplémentaire`
        : "";
  };

  const getDurationCounts = (slots: VisitSlot[]) => {
      const counts = slots.reduce<Record<number, number>>((acc, slot) => {
        acc[slot.duration] = (acc[slot.duration] || 0) + 1;
        return acc;
      }, {});

      return Object.entries(counts)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([duration, count]) => `${count}${MULTIPLICATION_SIGN}${formatVisitDuration(Number(duration))}`)
        .join(" · ");
  };

  // Signalement envoyé à l'équipe (en français, lu dans l'admin) : dates
  // AAAA-MM-JJ, comme les passages listés dans le même message.
  const getBookingDateSummary = () => {
      if (isHourlyService(formData.serviceType)) {
          const dates = getUniqueVisitDates(visitSlots);
          if (dates.length === 0) return "Dates non renseignées";
          return dates.length === 1 ? dates[0] : `${dates[0]} au ${dates[dates.length - 1]}`;
      }

      if (!formData.startDate || !formData.endDate) return "Dates non renseignées";
      if (formData.startDate === formData.endDate) return formData.startDate;
      return `${formData.startDate} au ${formData.endDate}`;
  };

  // Mêmes dates, affichées au visiteur dans sa langue (« 12.–13. Dez. 2026 »).
  const getBookingDateDisplay = () => {
      const dateKeys = isHourlyService(formData.serviceType)
        ? getUniqueVisitDates(visitSlots)
        : formData.startDate && formData.endDate ? [formData.startDate, formData.endDate] : [];
      return formatBookingDateSpan(dateKeys, locale) || t("Dates non renseignées");
  };

  const buildPriceIssueDescription = () => {
      const selectedService = getSelectedService();
      const selectedPets = activePets
        .filter((pet) => activePetIds.includes(pet.id))
        .map((pet) => `${pet.name} (${pet.species === "CAT" ? "chat" : "chien"})`)
        .join(", ") || "Aucun animal sélectionné";
      const slotSummary = isHourlyService(formData.serviceType)
        ? `\nPassages: ${getValidVisitSlots(visitSlots).map((slot) => `${slot.date} ${slot.startTime} ${slot.duration}min`).join(", ")}`
        : "";

      return [
        "Question client sur le tarif affiché.",
        `Service: ${selectedService?.name || formData.serviceType}`,
        `Animaux: ${selectedPets}`,
        `Dates: ${getBookingDateSummary()}`,
        // Total de la barre et du récapitulatif ; jamais un montant périmé.
        `Total affiché: ${couponPriceStale ? "en cours de calcul" : formatEuroAmount(finalDisplayedTotal, "fr")}`,
        appliedCouponCode ? `Code promo: ${appliedCouponCode}` : "Code promo: aucun",
        slotSummary.trim(),
        priceIssueDescription.trim() ? `Message client: ${priceIssueDescription.trim()}` : "Message client: non renseigné",
      ].filter(Boolean).join("\n");
  };

  const submitPriceIssue = async () => {
      setPriceIssueSending(true);
      setPriceIssueError("");

      try {
        const res = await fetch("/api/report-bug", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            description: buildPriceIssueDescription(),
            path: "/booking#pricing-question",
          }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error || "Le message n'a pas pu être envoyé.");
        }

        setPriceIssueSent(true);
        setPriceIssueDescription("");
      } catch (error) {
        setPriceIssueError(error instanceof Error ? error.message : "Le message n'a pas pu être envoyé.");
      } finally {
        setPriceIssueSending(false);
      }
  };

  const togglePet = (id: string) => {
      const pet = pets.find((candidate) => candidate.id === id);
      if (!pet || !getPetProfileCompletion(pet).isComplete || !isPetBirthDateVerified(pet)) return;

      setFormData(prev => {
          const exists = prev.petIds.includes(id);
          const newIds = exists
              ? prev.petIds.filter(pid => pid !== id)
              : [...prev.petIds, id];
          const hasSelectedCat = newIds.some((petId) => pets.find((pet) => pet.id === petId)?.species === "CAT");
          return {
            ...prev,
            petIds: newIds,
            serviceType: prev.serviceType === "DOG_WALKING" && hasSelectedCat ? "BOARDING" : prev.serviceType,
          };
      });
  };

  // Devis envoyé à /api/coupons/validate : mêmes champs que /api/bookings
  // (dates communes), le serveur recalcule quantité et prix avant remises.
  // Simulation (animaux fictifs) : ancienne forme seule (total et durée).
  const buildCouponQuote = (): CouponQuote | undefined => {
      if (isSimulationMode) return undefined;
      const hourly = isHourlyService(formData.serviceType);
      const visitDates = hourly ? getUniqueVisitDates(visitSlots) : [];
      return {
        petIds: activePetIds,
        startDate: visitDates[0] ?? formData.startDate,
        endDate: visitDates[visitDates.length - 1] ?? formData.endDate,
        startTime: formData.startTime,
        endTime: formData.endTime,
        ...(hourly ? { visitSlots: getValidVisitSlots(visitSlots) } : {}),
      };
  };

  // La validation du code (/api/coupons/validate) et ses effets restent ici :
  // ils lisent à chaque rendu les montants calculés dans la page.
  const postCouponValidation = (code: string, signal?: AbortSignal) => fetch("/api/coupons/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        code,
        serviceType: formData.serviceType,
        quote: buildCouponQuote(),
        totalAmount: calculateTotalBeforeDiscounts(),
        duration: calculateMaxDuration(),
        ...(acceptedTokenRef.current?.code === code ? { acceptedToken: acceptedTokenRef.current.token } : {}),
      }),
  });

  const rememberAcceptedToken = (code: string, data: CouponValidateSuccess) => {
      if (data.acceptedToken) acceptedTokenRef.current = { code, token: data.acceptedToken };
  };

  // Clic sur « OK » (ou coupon automatique, `isAuto`, toujours silencieux en
  // cas de refus : 15.3).
  const validateCoupon = async (codeOverride?: string, isAuto = false) => {
      const price = calculateTotalBeforeDiscounts();

      if (!useSameDates) {
          setCouponStatus(p => ({ ...p, error: getCouponReasonText(locale, "COUPON_COMMON_DATES_REQUIRED", undefined, "").text }));
          return;
      }

      const codeToValidate = (codeOverride || formData.promoCode).trim().toUpperCase();

      if (!codeToValidate) {
          setCouponStatus(p => ({ ...p, error: couponTexts.codeRequired }));
          return;
      }

      if (price === 0) {
          setCouponStatus(p => ({ ...p, error: couponTexts.selectDatesFirst }));
          return;
      }

      // Le clic sur « OK » remplace toute revalidation en attente ou en cours.
      const wasApplied = couponStatus.applied && couponStatus.data?.coupon.code === codeToValidate;
      couponRevalidator.cancel();
      couponBeforeRef.current = null;
      setCouponRecalc({ kind: "idle" });
      setCouponHint(false);
      setCouponStatus(p => ({ ...p, loading: true, error: "" }));

      try {
        const res = await postCouponValidation(codeToValidate);
        const data = await res.json().catch(() => null);

        if (res.ok && data?.success) {
            rememberAcceptedToken(codeToValidate, data);
            if (isAuto) autoCouponTriedRef.current = codeToValidate;
            setFormData((prev) => ({ ...prev, promoCode: data.coupon.code }));
            setCouponStatus({ applied: true, loading: false, isAuto, data, error: "" });
            setCouponRefusal(null);
            setCouponPriceUpdate(null);
            return;
        }

        const refusal = getCouponRefusal(res.status, data);
        if (isAuto) {
            // Jamais appliqué : aucun message, champ vide ; refus définitif,
            // autre erreur essayée de nouveau au prochain changement du devis.
            if (refusal) autoCouponTriedRef.current = codeToValidate;
            setCouponStatus(p => ({ ...p, loading: false }));
            return;
        }
        if (refusal) {
            setCouponStatus({ applied: false, loading: false, isAuto: false, data: null, error: "" });
            setCouponRefusal({ ...refusal, code: codeToValidate, wasApplied });
            setCouponPriceUpdate(null);
        } else {
            // 401, 429, 5xx : code gardé, jamais désappliqué (15.4).
            const fallback = res.status < 500 ? couponTexts.invalidCode : couponTexts.connectionError;
            setCouponStatus(p => ({ ...p, loading: false, error: typeof data?.error === "string" && data.error ? data.error : fallback }));
        }
      } catch {
          setCouponStatus(p => ({ ...p, loading: false, error: isAuto ? "" : couponTexts.connectionError }));
      }
  };

  // Revalidation du code appliqué (A) : seule la dernière demande compte.
  // Refus (reasonCode) : M-B, code gardé ; autre erreur : M-F sans désappliquer.
  const scheduleCouponRevalidation = (code: string, delay?: number) => {
      couponRevalidator.schedule(async (isLatest, signal) => {
        try {
          const res = await postCouponValidation(code, signal);
          const data = await res.json().catch(() => null);
          if (!isLatest()) return;
          if (res.ok && data?.success) {
            rememberAcceptedToken(code, data);
            couponRevalidatedRef.current = true;
            setCouponStatus(p => ({ ...p, applied: true, loading: false, data, error: "" }));
            setCouponRecalc({ kind: "idle" });
            return;
          }
          const refusal = getCouponRefusal(res.status, data);
          if (refusal) {
            couponBeforeRef.current = null;
            setCouponStatus(p => ({ applied: false, loading: false, isAuto: p.isAuto, data: null, error: "" }));
            setCouponRefusal({ ...refusal, code, wasApplied: true });
            setCouponRecalc({ kind: "idle" });
            return;
          }
          setCouponRecalc({ kind: "failed", previousTotal: couponBeforeRef.current?.total ?? null });
        } catch {
          if (signal.aborted || !isLatest()) return;
          setCouponRecalc({ kind: "failed", previousTotal: couponBeforeRef.current?.total ?? null });
        }
      }, delay);
  };

  // M-F « Réessayer », et recalcul après un 409 avant de payer de nouveau.
  const retryCouponRevalidation = () => {
      if (!couponStatus.applied || !couponStatus.data) return;
      couponBeforeRef.current ??= couponStableRef.current;
      setCouponRecalc({ kind: "pending" });
      scheduleCouponRevalidation(couponStatus.data.coupon.code, 0);
  };

  // Déclencheurs : service, dates, horaires, animaux, passages.
  const couponQuoteKey = JSON.stringify([
    formData.serviceType,
    formData.startDate,
    formData.endDate,
    formData.startTime,
    formData.endTime,
    activePetIdsKey,
    isHourlyService(formData.serviceType) ? getValidVisitSlots(visitSlots) : [],
  ]);
  const lastCouponQuoteKeyRef = useRef(couponQuoteKey);
  // Revalidation reportée : arrivée cliquée dans le calendrier, départ pas encore choisi.
  const couponWaitingForEndRef = useRef(false);

  useEffect(() => {
    const quoteChanged = lastCouponQuoteKeyRef.current !== couponQuoteKey;
    const endChosen = couponWaitingForEndRef.current && !calendarAwaitingEnd;
    if (!quoteChanged && !endChosen) return;
    lastCouponQuoteKeyRef.current = couponQuoteKey;
    couponWaitingForEndRef.current = false;
    // Toute modification ferme M-A (et l'ancien total barré), M-C et le
    // message de l'offre 1re réservation.
    if (quoteChanged) {
      setCouponPriceUpdate(null);
      setBookingConflict(null);
      setReviewTotalPending(false);
    }
    if (!couponStatus.applied || !couponStatus.data) return;
    couponBeforeRef.current ??= couponStableRef.current;
    if (calculateTotalBeforeDiscounts() <= 0 || selectedServiceOverPetLimit) {
      // Dates effacées : coupon en attente, sans message, repris à la saisie.
      couponRevalidator.cancel();
      setCouponRecalc({ kind: "idle" });
      return;
    }
    setCouponRecalc({ kind: "pending" });
    // Séjour d'une nuit posé par le clic d'arrivée : M-E sans appel, la
    // revalidation part au choix du départ (ou quand le calendrier disparaît).
    if (calendarAwaitingEnd) {
      couponRevalidator.cancel();
      couponWaitingForEndRef.current = true;
      return;
    }
    scheduleCouponRevalidation(couponStatus.data.coupon.code);
    // Seul le devis déclenche la revalidation (400 ms sans nouveau changement).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couponQuoteKey, calendarAwaitingEnd]);

  useEffect(() => () => couponRevalidator.cancel(), [couponRevalidator]);

  // Coupon automatique : essayé une fois les animaux connus, champ vide,
  // jamais de nouvel essai après un refus ou un M-B (15.3).
  useEffect(() => {
    if (!autoCouponCode || !petsLoaded || couponStatus.applied || couponStatus.loading) return;
    if (formData.promoCode && formData.promoCode !== autoCouponCode) return;
    if (autoCouponTriedRef.current === autoCouponCode || autoCouponTriedRef.current === `${autoCouponCode}|${couponQuoteKey}`) return;
    if (calculateTotalPrice() <= 0 || selectedServiceOverPetLimit) return;
    // Départ pas encore choisi dans le calendrier : essai au devis complet.
    if (calendarAwaitingEnd) return;

    autoCouponTriedRef.current = `${autoCouponCode}|${couponQuoteKey}`;
    void validateCoupon(autoCouponCode, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCouponCode, petsLoaded, couponStatus.applied, couponStatus.loading, formData.promoCode, couponQuoteKey, calendarAwaitingEnd]);

  // « Voir le nouveau total » : remonte au récapitulatif (focus sur son
  // titre), puis le bouton redevient « Payer & confirmer ».
  const showNewTotal = () => {
    setReviewTotalPending(false);
    const title = recapTitleRef.current;
    if (!title) return;
    title.scrollIntoView({ behavior: "smooth", block: "center" });
    title.focus({ preventScroll: true });
  };

  // « Voir la raison » et M-D : focus dans le champ du code.
  const focusPromoInput = () => {
    const input = promoInputRef.current;
    if (!input?.isConnected) return;
    input.scrollIntoView({ behavior: "smooth", block: "center" });
    input.focus({ preventScroll: true });
  };

  const appliedCouponCode = couponStatus.applied && couponStatus.data ? couponStatus.data.coupon.code : null;
  // M-E ou M-F : aucun montant périmé n'est publié (total, signalement,
  // Pattes, aperçu acompte) et le paiement est grisé.
  const couponPriceStale = couponRecalc.kind !== "idle";
  const originalDisplayedTotal = calculateTotalBeforeDiscounts();
  const automaticDisplayedTotal = calculateTotalPrice();
  // Un tarif personnalisé (CUSTOM_TOTAL) est comparé comme les autres codes.
  const hasCustomTotalCoupon = couponStatus.applied && couponStatus.data?.coupon.discountType === "CUSTOM_TOTAL";
  const couponCandidate = couponStatus.applied && couponStatus.data
    ? {
        code: couponStatus.data.coupon.code,
        discountType: couponStatus.data.coupon.discountType,
        finalAmount: couponStatus.data.finalAmount,
      }
    : null;
  const automaticSource = calculateGridSource();
  // Offre 1re réservation : déduite seulement pour un compte connecté éligible.
  // Visiteur : rien n'est déduit, le prix estimé avec l'offre est affiché à part.
  const firstBookingOfferLive = isOfferLive("FIRST_BOOKING", pricingNow);
  const firstBookingApplies = firstBookingOfferLive && status === "authenticated" && firstBookingEligible;
  const firstBookingFinalAmount = getFirstBookingOfferFinalAmount({
    serviceType: formData.serviceType,
    priceBeforeDiscounts: originalDisplayedTotal,
    eligible: firstBookingApplies,
  });
  // Nuit supplémentaire : hébergement, un seul animal, mêmes dates. Active
  // tant que les dates du formulaire sont celles de la garde prolongée ; une
  // autre date choisie l'annule d'elle-même.
  const extraNightPet = extraNightEnabled && !isSimulationMode && useSameDates
    && formData.serviceType === "BOARDING" && formData.petIds.length === 1
    ? activePets.find((pet) => pet.id === formData.petIds[0]) ?? null
    : null;
  const extraNightSide = extraNightPet && extraNight
    && formData.startDate === extraNight.extended.startDate
    && formData.endDate === extraNight.extended.endDate
    ? extraNight.side
    : null;
  // Même candidat que resolveBookingTotal côté serveur.
  const extraNightFinalAmount = extraNightSide && extraNightPet
    ? (Math.round(originalDisplayedTotal * 100) - Math.round(getExtraNightDiscount(extraNightPet.species) * 100)) / 100
    : null;
  // Nuit isolée : même candidat que resolveBookingTotal côté serveur. Écartée
  // dès que les dates ne sont plus une seule nuit, ou après un refus serveur.
  const isolatedNightPet = isolatedNightEnabled && !isSimulationMode && useSameDates
    && formData.serviceType === "BOARDING" && formData.petIds.length === 1
    ? activePets.find((pet) => pet.id === formData.petIds[0]) ?? null
    : null;
  const isolatedNightActive = Boolean(
    isolatedNightPet
    && isolatedNightEligibleFor === formData.startDate
    && isolatedNightDeclined?.startDate !== formData.startDate
    && !extraNightSide
    && isSingleNightStay({ serviceType: formData.serviceType, petCount: 1, startDate: formData.startDate, endDate: formData.endDate, quantity: 1 })
    && isInIsolatedNightWindow({ startDate: formData.startDate, startTime: formData.startTime, now: pricingNow })
  );
  const isolatedNightDiscount = isolatedNightActive && isolatedNightPet ? getIsolatedNightDiscount(isolatedNightPet.species) : null;
  const isolatedNightFinalAmount = isolatedNightDiscount !== null
    ? (Math.round(originalDisplayedTotal * 100) - Math.round(isolatedNightDiscount * 100)) / 100
    : null;
  // Parrainage : même candidat que resolveBookingTotal côté serveur.
  const referralPrice = { priceBeforeDiscounts: originalDisplayedTotal, supplements: calculateSupplementsTotal(), durationExtra: 0 };
  const referralActive = !isSimulationMode && referralOffer?.active === true;
  const referralFinalAmount = getReferralFinalAmount({ active: referralActive, price: referralPrice });
  // Offre résidents : même candidat que resolveBookingTotal côté serveur (même
  // prix hors options et suppléments). Une seule demande à la fois.
  const residentCommune = residentCheckedAddress !== null ? checkResidentCommune(residentCheckedAddress) : null;
  const residentState = residentEnabled && useSameDates
    ? getResidentOfferState({ serviceType: formData.serviceType, used: residentUsage === "USED", commune: residentCommune })
    : null;
  const residentFinalAmount = residentDeclined ? null : getResidentFinalAmount({
    enabled: residentState === "APPLIED",
    serviceType: formData.serviceType,
    commune: residentCommune,
    available: residentUsage !== "USED",
    price: referralPrice,
  });
  const showResidentOffer = residentState !== null && !residentDeclined
    && (isResidentOfferService(formData.serviceType) || residentCheckedAddress !== null);
  // Code de retour : hébergement, un seul animal. Même candidat que
  // resolveBookingTotal côté serveur ; le crédit n'est déduit que si le code
  // est retenu.
  const returnCodeValidation = returnCodeState.kind === "VALID" ? returnCodeState.validation : null;
  const returnCodePet = returnCodeValidation && !isSimulationMode
    && formData.serviceType === RETURN_CODE_SERVICE && formData.petIds.length === 1
    ? activePets.find((pet) => pet.id === formData.petIds[0]) ?? null
    : null;
  const returnCodeCandidate = returnCodePet && returnCodeValidation
    ? getReturnCodeCandidate({
        price: {
          priceBeforeDiscounts: originalDisplayedTotal,
          total: automaticDisplayedTotal,
          lastMinuteFee: 0,
          gridDiscount: { source: automaticSource },
        },
        species: returnCodePet.species,
        creditCents: returnCodeValidation.credit?.cents ?? 0,
      })
    : null;
  const standardPricing = selectBestBookingDiscount({
    originalAmount: originalDisplayedTotal,
    automaticFinalAmount: automaticDisplayedTotal,
    automaticSource,
    firstBookingFinalAmount,
    coupon: couponCandidate,
    isPremium: false,
    extraNightFinalAmount,
    isolatedNightFinalAmount,
    referralFinalAmount,
    residentFinalAmount,
    returnCode: returnCodeCandidate,
  });
  const premiumPreviewPricing = selectBestBookingDiscount({
    originalAmount: originalDisplayedTotal,
    automaticFinalAmount: automaticDisplayedTotal,
    automaticSource,
    firstBookingFinalAmount,
    coupon: couponCandidate,
    isPremium: true,
    extraNightFinalAmount,
    isolatedNightFinalAmount,
    referralFinalAmount,
    residentFinalAmount,
    returnCode: returnCodeCandidate,
  });
  const selectedPricing = isPremium ? premiumPreviewPricing : standardPricing;
  // Crédit du parrain saisi comme code : non retenu, il reste intact.
  const referralCreditKept = referralEnabled && Boolean(couponCandidate?.code.startsWith(REFERRAL_CREDIT_CODE_PREFIX))
    && selectedPricing.source !== "COUPON";
  const referralSummaryState: ReferralSummaryState | null = referralLost
    ? { kind: "lost", reason: referralLost === "EXPIRED" ? "p3a" : "p3c", onContinue: () => { setReferralLost(null); setError(""); } }
    : referralActive && referralOffer
      ? !meetsReferralThreshold(referralPrice)
        ? { kind: "threshold" }
        : selectedPricing.source === "REFERRAL"
          ? { kind: "applied", discountAmount: selectedPricing.discountAmount, expiresAt: referralOffer.expiresAt }
          : { kind: "other" }
      : referralCreditKept ? { kind: "creditKept" } : null;
  // Code de retour : refusé (ou non applicable à cette demande), retenu, ou
  // gardé quand une autre offre est plus avantageuse (non-cumul).
  const returnCodeOfferState: ReturnCodeOfferState | null = !returnCodeEnabled || formData.serviceType !== RETURN_CODE_SERVICE
    ? null
    : returnCodeState.kind === "REFUSED" || (returnCodeValidation && !returnCodeCandidate)
      ? { kind: "refused" }
      : returnCodeValidation && returnCodeCandidate
        ? selectedPricing.source === "RETURN_CODE"
          ? {
              kind: "applied",
              night: returnCodeCandidate.night,
              creditExpiresAt: returnCodeValidation.credit?.expiresAt ?? null,
              totalAmount: selectedPricing.finalAmount + calculateLastMinuteTotal(),
            }
          : { kind: "kept", codeExpiresAt: returnCodeValidation.codeExpiresAt }
        : { kind: "form", loading: returnCodeState.kind === "LOADING" };
  const premiumPricing = selectedPricing.source === "PREMIUM" ? selectedPricing.premiumDiscount : null;
  const couponIsSelected = selectedPricing.source === "COUPON";
  const customTotalKeptWithPremium = hasCustomTotalCoupon && premiumPreviewPricing.source === "COUPON";
  const selectedCouponCode = couponIsSelected ? couponStatus.data?.coupon.code : null;
  // Code promo : libellé écrit dans la langue, code jamais traduit.
  const selectedDiscountLabel = selectedCouponCode
    ? <span data-no-translate>{getCouponDiscountLabel(selectedCouponCode, locale)}</span>
    : getDiscountSourceLabel(selectedPricing.source);
  const lastMinuteTotal = calculateLastMinuteTotal();
  const finalDisplayedTotal = selectedPricing.finalAmount + lastMinuteTotal;
  const estimatedPaws = calculatePawsEarned(finalDisplayedTotal, isPremium);
  const standardPaws = calculatePawsEarned(standardPricing.finalAmount + lastMinuteTotal, false);
  const premiumPreviewTotal = premiumPreviewPricing.finalAmount + lastMinuteTotal;
  const premiumPreviewSavings = Math.round(
    Math.max(0, standardPricing.finalAmount + lastMinuteTotal - premiumPreviewTotal) * 100
  ) / 100;
  const premiumPreviewPaws = calculatePawsEarned(premiumPreviewTotal, true);
  const showFirstBookingVisitorNotice = firstBookingOfferLive
    && status !== "authenticated"
    && FIRST_BOOKING_OFFER_SERVICES.includes(formData.serviceType);
  const visitorFirstBookingEstimate = showFirstBookingVisitorNotice
    ? selectBestBookingDiscount({
        originalAmount: originalDisplayedTotal,
        automaticFinalAmount: automaticDisplayedTotal,
        automaticSource,
        firstBookingFinalAmount: getFirstBookingOfferFinalAmount({
          serviceType: formData.serviceType,
          priceBeforeDiscounts: originalDisplayedTotal,
          eligible: true,
        }),
        coupon: couponCandidate,
        isPremium,
        extraNightFinalAmount,
        isolatedNightFinalAmount,
        referralFinalAmount,
        residentFinalAmount,
        returnCode: returnCodeCandidate,
      }).finalAmount + lastMinuteTotal
    : null;

  // Aperçu du plan acompte + solde ; le serveur recalcule et fait foi.
  const planLocale = toPaymentPlanLocale(locale);
  const paymentPlanEnabled = isPaymentPlanEnabled();
  const depositFormKey = paymentPlanEnabled
    ?JSON.stringify({ formData, visitSlots, total: finalDisplayedTotal })
    : "";
  const depositPreviewStartDate = isHourlyService(formData.serviceType)
    ? getUniqueVisitDates(visitSlots)[0] || formData.startDate
    : formData.startDate;
  // Pendant le calcul, l'aperçu acompte n'affiche aucun montant périmé.
  const previewDepositPlan = paymentPlanEnabled && depositPreviewStartDate && !couponPriceStale
    ? resolveCheckoutDepositPlan(
        { totalPrice: finalDisplayedTotal, serviceType: formData.serviceType, startDate: depositPreviewStartDate },
        pricingNow,
        paymentPlanEnabled,
      )
    : null;
  const pendingDepositPlan = serverDepositPlan?.formKey === depositFormKey ? serverDepositPlan : null;
  const depositTerms = pendingDepositPlan?.terms ?? previewDepositPlan?.terms ?? null;
  const depositTermsKey = depositTerms ? JSON.stringify(depositTerms) : null;
  const balanceMandateAccepted = depositTermsKey !== null && acceptedMandateKey === depositTermsKey;
  const balanceMandateMissing = depositTerms !== null && !balanceMandateAccepted;

  const latePickupCap = latePickupEnabled && isLatePickupService(formData.serviceType)
    ? getLatePickupCap(pets.filter((pet) => formData.petIds.includes(pet.id)))
    : null;
  const latePickupKey = `${formData.serviceType}|${latePickupCap}|${locale}`;
  const latePickup = latePickupCap ? { cap: latePickupCap, accepted: acceptedLatePickupKey === latePickupKey } : null;

  const handleSubmit = useBookingSubmit({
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
    isolatedNightStartDate: selectedPricing.source === "ISOLATED_NIGHT" ? formData.startDate : null,
    setIsolatedNightDeclined,
    onReferralLost: (reason) => {
      setReferralLost(reason);
      setReferralOffer((offer) => (offer ? { ...offer, active: false, reason } : offer));
    },
    residentAddress: residentFinalAmount !== null ? residentCheckedAddress : null,
    onResidentLost: () => setResidentUsage("USED"),
    returnCode: returnCodeCandidate && returnCodeValidation ? returnCodeValidation.code : null,
    onReturnCodeLost: markReturnCodeLost,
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
    onLatePickupMissing: () => {
      setLatePickupMissing(true);
      document.getElementById(LATE_PICKUP_CHECKBOX_ID)?.focus();
    },
  });

  // Navigation helpers
  const goNext = () => changeStep(step + 1);
  const goBack = () => changeStep(step - 1);
  const selectedServiceMaxPets = serviceTypes.find((s) => s.value === formData.serviceType)?.maxPets ?? Infinity;
  const selectedServiceOverPetLimit = activePetIds.length > selectedServiceMaxPets;
  const step1CanContinue = activePetIds.length > 0 && !selectedServiceOverPetLimit;
  // Garderie sans heure de reprise choisie : ni total, ni disponibilité, ni suite.
  const dayCarePickupMissing = isDayCarePickupMissing(formData.serviceType, useSameDates, dayCarePickup, activePetIds);
  const step2State = {
    overPetLimit: selectedServiceOverPetLimit,
    available: availabilityStatus.available,
    total: calculateTotalPrice(),
    serviceType: formData.serviceType,
    serviceAddress: formData.serviceAddress,
    dayCarePickupMissing,
  };
  const step2CanContinue = canContinueStep2(step2State);
  // Seule l'adresse manque : une phrase sous « Voir le récapitulatif → » le dit.
  const step2AddressOnlyBlocker = isAddressOnlyStep2Blocker(step2State);
  // Petit écran, garderie, hébergement et garde à domicile : le contenu de
  // l'étape 2 reprend la largeur de l'écran.
  const compactDateStep = step === 2 && !isHourlyService(formData.serviceType);
  const canConfirmAndPay =
    status === "authenticated" && !isSimulationMode && formData.petIds.length > 0;
  const currentServicePreview = getServicePreviewForSelection(formData.serviceType);

  // Après chaque revalidation réussie : M-A selon le total et l'état du code
  // avant la série de changements et après (15.1). Le total stable n'est
  // retenu qu'en dehors du calcul et avec des dates (total non nul).
  useEffect(() => {
    if (couponRecalc.kind !== "idle") return;
    const snapshot: CouponPriceSnapshot = {
      total: finalDisplayedTotal,
      couponApplied: couponStatus.applied,
      couponNotUsed: selectedPricing.couponNotUsed,
    };
    if (couponRevalidatedRef.current) {
      couponRevalidatedRef.current = false;
      const before = couponBeforeRef.current;
      couponBeforeRef.current = null;
      const variant = before ? getPriceUpdateVariant(before, snapshot) : null;
      if (before && variant && couponStatus.data) {
        setCouponPriceUpdate({ before: before.total, after: snapshot.total, code: couponStatus.data.coupon.code, variant, bannerOpen: true });
      }
    }
    if (snapshot.total > 0) couponStableRef.current = snapshot;
    // Mêmes dépendances qu'avant : refs et setter stables, venus de useCouponCodes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couponRecalc.kind, finalDisplayedTotal, couponStatus.applied, couponStatus.data, selectedPricing.couponNotUsed]);

  // Un seul bandeau collé à la barre, dans l'ordre M-C, offre 1re
  // réservation, M-B, M-F, M-A ; jamais à l'étape 1 (ni champ ni total).
  const couponRemoved = couponRefusal?.wasApplied ? couponRefusal : null;
  // I3 puis le nouveau total (texte déjà écrit dans la langue).
  const isolatedNightChangedText = (newTotal: number) =>
    `${getIsolatedNightText(locale, "i3")} ${getIsolatedNightText(locale, "newTotal")} : ${formatEuroAmount(newTotal, locale)}`;
  const barBanner = step === 1 ? null : pickBarBanner({
    PRICE_CHANGED: bookingConflict?.code === PRICE_CHANGED_CODE,
    FIRST_BOOKING_OFFER_CHANGED: bookingConflict?.code === FIRST_BOOKING_OFFER_CHANGED_CODE,
    ISOLATED_NIGHT_CHANGED: bookingConflict?.code === ISOLATED_NIGHT_CHANGED_CODE,
    COUPON_REMOVED: Boolean(couponRemoved),
    RECALC_FAILED: couponRecalc.kind === "failed",
    PRICE_UPDATED: Boolean(couponPriceUpdate?.bannerOpen),
  });
  const couponRecalcFailedTotal = couponRecalc.kind === "failed" ? couponRecalc.previousTotal ?? finalDisplayedTotal : null;
  // Paiement grisé (aria-disabled) pendant le calcul ou si le prix est à
  // vérifier ; « Voir le nouveau total » reste actif.
  const payBlocked = couponPriceStale && !reviewTotalPending;
  // Annonce polie (zone présente dès le chargement) : M-E, M-C, offre, M-F, M-A.
  const couponAnnouncement = couponRecalc.kind === "pending"
    ? couponPendingText
    : barBanner === "PRICE_CHANGED" && bookingConflict?.code === PRICE_CHANGED_CODE
      ? getPriceChangedText(locale, bookingConflict.newTotal)
      : barBanner === "FIRST_BOOKING_OFFER_CHANGED" && bookingConflict?.code === FIRST_BOOKING_OFFER_CHANGED_CODE
        ? t(bookingConflict.message)
        : barBanner === "ISOLATED_NIGHT_CHANGED" && bookingConflict?.code === ISOLATED_NIGHT_CHANGED_CODE
          ? isolatedNightChangedText(bookingConflict.newTotal)
        : barBanner === "RECALC_FAILED"
          ? couponTexts.recalcFailed
          : barBanner === "PRICE_UPDATED" && couponPriceUpdate
            ? getPriceUpdatedText(locale, couponPriceUpdate.before, couponPriceUpdate.after, couponPriceUpdate.code, couponPriceUpdate.variant)
            : "";

  // Rendu serveur / premier rendu client : l'en-tête est déjà affiché, seul le
  // formulaire attend la restauration du brouillon. La structure main > div >
  // BookingHeader est identique au rendu complet pour que React conserve les
  // mêmes nœuds DOM (pas de nouveau candidat LCP après hydratation).
  if (status === "loading" && !draftHydrated) {
    return (
      <main className="min-h-screen bg-[#FDFbf7] pb-28 md:pb-24">
        <div className="container mx-auto px-4 sm:px-6 pt-28 sm:pt-32 max-w-4xl overflow-hidden">
          <BookingHeader t={t} locale={locale} />
          <div role="status" aria-label="Chargement du formulaire de réservation" className="flex justify-center py-16 text-6xl animate-bounce">
            <span aria-hidden="true">🐾</span>
          </div>
        </div>
      </main>
    );
  }

  const stickySteps = [
    { id: 1, title: "1. Compagnon & Service", shortTitle: "1. Service" },
    { id: 2, title: "2. Dates & Disponibilités", shortTitle: "2. Dates" },
    { id: 3, title: "3. Récapitulatif", shortTitle: "3. Récap." },
  ] as const;

  // Champ du code promo : étape 2 (bloc sombre du total) et étape 3 (au-dessus
  // du récapitulatif, là où se trouve le bouton de paiement). Messages sous le
  // champ : succès, refus (M-B complet en `role="alert"`), M-D, erreurs locales.
  const renderCouponField = (variant: "dark" | "light") => {
    const dark = variant === "dark";
    const refusal = couponRefusal && couponRefusal.code === formData.promoCode.trim().toUpperCase() ? couponRefusal : null;
    const refusalText = refusal ? getCouponReasonText(locale, refusal.reasonCode, refusal.reasonParams, refusal.error) : null;
    const showHint = couponHint && hasUnvalidatedCode({ fieldCode: formData.promoCode, appliedCode: appliedCouponCode, refusedCode: couponRefusal?.code ?? null });
    const success = couponStatus.applied && couponStatus.data && !couponPriceStale
      ? getCouponSuccessText(locale, couponStatus.data.messageCode, couponStatus.data.messageParams, couponStatus.data.message)
      : null;
    const messageId = `promo-code-message-${variant}`;
    return (
      <div className={dark ? "flex flex-col items-start sm:items-end gap-1.5" : "space-y-2"}>
        {dark ? (
          <p className="max-w-xs sm:max-w-56 text-left sm:text-right text-[11px] leading-4 text-orange-200">
            Les remises ne se cumulent pas : la plus avantageuse est retenue.
          </p>
        ) : (
          <label htmlFor="promo-code-light" data-no-translate className="block text-sm font-bold text-gray-900">{couponTexts.promoCodeLabel}</label>
        )}
        <div className={dark ? "flex gap-2" : "flex gap-2"}>
          <Input
            id={`promo-code-${variant}`}
            ref={(element) => { if (element) promoInputRef.current = element; }}
            placeholder="PROMO"
            aria-label={dark ? couponTexts.promoCodeLabel : undefined}
            aria-invalid={refusal ? true : undefined}
            aria-describedby={messageId}
            className={dark
              ? `w-24 bg-white/10 border-none text-white placeholder:text-gray-500 uppercase ${refusal?.wasApplied ? "ring-2 ring-red-400" : ""}`
              : `h-11 flex-1 uppercase ${refusal?.wasApplied ? "border-red-600 ring-1 ring-red-600" : ""}`}
            value={formData.promoCode}
            onChange={(e) => {
              const value = e.target.value.toUpperCase();
              setFormData((prev) => ({ ...prev, promoCode: value }));
              // Nouveau code : rien n'est appliqué, aucun recalcul en cours.
              couponRevalidator.cancel();
              couponBeforeRef.current = null;
              if (acceptedTokenRef.current?.code !== value.trim()) acceptedTokenRef.current = null;
              setCouponStatus({ applied: false, loading: false, isAuto: false, data: null, error: "" });
              setCouponRecalc({ kind: "idle" });
              setCouponRefusal(null);
              setCouponHint(false);
              setCouponPriceUpdate(null);
            }}
            onBlur={(e) => {
              // M-D au départ du champ (pas à chaque frappe), sauf vers « OK ».
              if ((e.relatedTarget as HTMLElement | null)?.dataset?.couponOk) return;
              if (hasUnvalidatedCode({ fieldCode: formData.promoCode, appliedCode: appliedCouponCode, refusedCode: couponRefusal?.code ?? null })) setCouponHint(true);
            }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void validateCoupon(); } }}
          />
          <button
            type="button"
            data-coupon-ok="true"
            onClick={(e) => { e.preventDefault(); void validateCoupon(); }}
            className={dark
              ? "bg-white/20 text-white hover:bg-white/30 cursor-pointer z-50 relative h-10 px-4 rounded-md font-bold text-sm border border-white/10"
              : "h-11 min-w-11 rounded-md bg-orange-700 px-4 text-sm font-bold text-white hover:bg-orange-800"}
          >
            {couponStatus.loading ? "..." : "OK"}
          </button>
        </div>
        <div id={messageId} className="space-y-1.5">
          {success && (
            couponIsSelected ? (
              <p data-no-translate className={`text-xs font-bold ${dark ? "text-green-400" : "text-green-700"}`}>{success.text}</p>
            ) : (
              <p className={`text-xs font-bold ${dark ? "text-green-400" : "text-green-700"}`}>Code valide, mais une remise plus avantageuse est conservée.</p>
            )
          )}
          {couponStatus.error && (
            <p className={`text-xs font-bold ${dark ? "text-red-400" : "text-red-700"}`}>{couponStatus.error}</p>
          )}
          {refusal && refusalText && (
            <div role="alert" data-no-translate={refusalText.translated ? true : undefined} className="flex max-w-xs items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-left text-xs font-medium leading-5 text-red-800 sm:max-w-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{refusal.wasApplied ? couponTexts.noLongerApplies(refusal.code, refusalText.text) : refusalText.text}</span>
            </div>
          )}
          {showHint && (
            <div data-no-translate className="flex max-w-xs items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-left text-xs font-medium leading-5 text-amber-900 sm:max-w-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{couponTexts.clickOkToApply}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Bandeau collé à la barre du bas (téléphone) ou au-dessus du bouton de
  // paiement (ordinateur). Les annonces passent par la zone polie de la page.
  const renderCouponBanner = (placement: "bar" | "inline") => {
    if (!barBanner) return null;
    const bar = placement === "bar";
    const frame = (tone: "red" | "amber" | "green" | "blue", icon: React.ReactNode, body: React.ReactNode, action?: React.ReactNode) => {
      const tones = {
        red: "bg-red-50 text-red-800 border-red-200",
        amber: "bg-amber-50 text-amber-900 border-amber-200",
        green: "bg-emerald-50 text-emerald-900 border-emerald-200",
        blue: "bg-blue-50 text-blue-900 border-blue-200",
      };
      return (
        <div
          data-coupon-banner={barBanner}
          className={`flex items-start gap-2 text-sm leading-5 ${tones[tone]} ${bar ? "-mx-4 -mt-3 mb-3 border-b px-4 py-2.5" : "rounded-xl border px-4 py-3"}`}
        >
          <span className="mt-0.5 shrink-0" aria-hidden="true">{icon}</span>
          <div className="min-w-0 flex-1">{body}</div>
          {action}
        </div>
      );
    };
    const link = (label: string, onClick: () => void, tone: string) => (
      <button type="button" onClick={onClick} className={`-my-3 inline-flex min-h-11 items-center font-bold underline underline-offset-2 ${tone}`}>
        <span data-no-translate>{label}</span>
      </button>
    );
    const warning = <AlertTriangle className="size-4" />;

    if (barBanner === "PRICE_CHANGED" && bookingConflict?.code === PRICE_CHANGED_CODE) {
      return frame("red", warning, <div data-no-translate>{getPriceChangedText(locale, bookingConflict.newTotal)}</div>);
    }
    if (barBanner === "FIRST_BOOKING_OFFER_CHANGED" && bookingConflict?.code === FIRST_BOOKING_OFFER_CHANGED_CODE) {
      return frame("red", warning, <div>{bookingConflict.message}</div>);
    }
    if (barBanner === "ISOLATED_NIGHT_CHANGED" && bookingConflict?.code === ISOLATED_NIGHT_CHANGED_CODE) {
      return frame("red", warning, <div data-no-translate>{isolatedNightChangedText(bookingConflict.newTotal)}</div>);
    }
    if (barBanner === "COUPON_REMOVED" && couponRemoved) {
      // Version courte de M-B : non annoncée (le message complet l'est déjà).
      return frame("red", warning, (
        <>
          <div data-no-translate aria-hidden="true">{couponTexts.notAppliedShort(couponRemoved.code)}</div>
          {link(couponTexts.seeReason, focusPromoInput, "text-red-800")}
        </>
      ));
    }
    if (barBanner === "RECALC_FAILED") {
      return frame("amber", warning, (
        <>
          <div data-no-translate>{couponTexts.recalcFailed}</div>
          {link(couponTexts.retry, retryCouponRevalidation, "text-amber-900")}
        </>
      ));
    }
    if (barBanner === "PRICE_UPDATED" && couponPriceUpdate) {
      return frame(
        couponPriceUpdate.variant === "A2" ? "blue" : "green",
        couponPriceUpdate.variant === "A2" ? <Info className="size-4" /> : <Check className="size-4" />,
        <div data-no-translate>{getPriceUpdatedText(locale, couponPriceUpdate.before, couponPriceUpdate.after, couponPriceUpdate.code, couponPriceUpdate.variant)}</div>,
        <button
          type="button"
          aria-label={couponTexts.close}
          onClick={() => setCouponPriceUpdate((current) => current && { ...current, bannerOpen: false })}
          className="-my-2.5 -mr-2.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
        >
          <X className="size-4" aria-hidden="true" />
        </button>,
      );
    }
    return null;
  };

  // Total pendant le recalcul : « Calcul du prix… » (M-E) ou ancien total
  // grisé + « Prix à vérifier » (M-F). `id` : description des boutons grisés.
  const renderStaleTotal = (id: string, size: "bar" | "box" | "recap") => {
    if (couponRecalc.kind === "pending") {
      return (
        <p id={id} data-no-translate className={size === "bar" ? "text-base font-extrabold leading-tight text-gray-500" : size === "box" ? "text-2xl font-bold text-gray-400" : "text-xl font-bold text-gray-500"}>
          {couponPendingText}
        </p>
      );
    }
    return (
      <span id={id} className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        <span data-no-translate className={size === "bar" ? "text-lg font-extrabold text-gray-400" : size === "box" ? "text-3xl font-bold text-gray-500" : "text-xl font-bold text-gray-400"}>
          {formatAmount(couponRecalcFailedTotal)}
        </span>
        <span data-no-translate className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
          <AlertTriangle className="size-3" aria-hidden="true" />
          {couponTexts.priceToCheck}
        </span>
      </span>
    );
  };

  // Animation variants
  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? 50 : -50,
      opacity: 0
    }),
    center: {
      x: 0,
      opacity: 1
    },
    exit: (direction: number) => ({
      x: direction < 0 ? 50 : -50,
      opacity: 0
    })
  };

  return (
    <main className="min-h-screen bg-[#FDFbf7] pb-28 md:pb-24">

      <div className="container mx-auto px-4 sm:px-6 pt-28 sm:pt-32 max-w-4xl overflow-hidden">
        <BookingHeader t={t} locale={locale} />

        {/* Arrivée par le lien d'activation sans simulation (autre appareil ou navigateur). */}
        {missingSimulationNotice && step === 1 && (
          <RetourNotice className="-mt-2 mb-6 sm:mb-8">{RETOUR_TEXTS.T5}</RetourNotice>
        )}
        {/* Garde non reprise (?garde=) : réservation vide, sans raison technique (T14). */}
        {resumeFailed && step === 1 && (
          <RetourNotice className="-mt-2 mb-6 sm:mb-8">{t("Nous n’avons pas pu reprendre cette garde. Vous pouvez faire une nouvelle demande.")}</RetourNotice>
        )}

        {/* Explicit 3-Card Stepper */}
        <nav aria-label="Étapes de réservation" className="grid grid-cols-3 gap-2 sm:gap-4 mb-8 sm:mb-10">
          {stickySteps.map((item) => {
            const isCurrent = step === item.id;
            const isCompleted = step > item.id;
            const canClickStep =
              isCompleted ||
              (item.id === 2 && step1CanContinue) ||
              (item.id === 3 && step1CanContinue && step2CanContinue);
            return (
              <button
                key={item.id}
                type="button"
                disabled={!canClickStep && !isCurrent}
                aria-current={isCurrent ? "step" : undefined}
                onClick={() => {
                  if (item.id === step || !canClickStep) return;
                  changeStep(item.id);
                }}
                className={`min-w-0 rounded-2xl border px-2.5 py-3 sm:px-4 sm:py-3.5 text-left transition-all ${
                  isCurrent
                    ? "border-orange-500 bg-gray-900 text-white shadow-md"
                    : isCompleted
                      ? "cursor-pointer border-emerald-200 bg-emerald-50/80 text-emerald-950 hover:border-emerald-300"
                      : canClickStep
                        ? "cursor-pointer border-gray-200 bg-white text-gray-700 hover:border-orange-300"
                        : "cursor-default border-gray-200/80 bg-white/70 text-gray-500"
                }`}
              >
                {/* Téléphone : la coche passe sous le libellé, qui garde toute
                    la largeur ; le numéro reste avec le premier mot et les
                    mots longs se coupent avec un trait d'union (« Zusammen-fassung »). */}
                <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-1.5">
                  <span
                    data-no-translate
                    lang={locale}
                    className={`min-w-0 max-w-full hyphens-auto text-xs sm:text-sm font-extrabold leading-tight ${isCurrent ? "text-white" : isCompleted ? "text-emerald-900" : "text-gray-800"}`}
                  >
                    {/* Onglet 3 hors français : traduit depuis « 3. Récap. »
                        (DE « 3. Übersicht », même mot que le titre de la carte ;
                        EN et ES identiques à « 3. Récapitulatif »). Le français
                        garde « 3. Récapitulatif ». */}
                    {t(item.id === 3 && locale !== "fr" ? item.shortTitle : item.title).replace(/^(\d+\.)\s+/, "$1\u00a0")}
                  </span>
                  {isCompleted && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  )}
                </div>
              </button>
            );
          })}
        </nav>

        {error && (
          <div className="bg-red-50 text-red-600 p-4 rounded-xl mb-6 text-center border border-red-100 font-medium">
            ❌ {error}
          </div>
        )}

        {/* Card Form */}
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className={`relative md:p-12 ${compactDateStep
              ? "py-2 sm:rounded-[2.5rem] sm:border sm:border-gray-100 sm:bg-white sm:p-8 sm:shadow-xl sm:shadow-gray-200/50"
              : "bg-white rounded-[2.5rem] shadow-xl shadow-gray-200/50 border border-gray-100 p-8"}`}
        >
          <form onSubmit={handleSubmit} className="space-y-8" onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}>
            <AnimatePresence mode="wait" custom={direction}>

            {step === 1 && (
              <BookingStep1
                key={1}
                status={status}
                router={router}
                locale={locale}
                t={t}
                direction={direction}
                stepTitleRef={stepTitleRef}
                pets={pets}
                formData={formData}
                simCounts={simCounts}
                setIsSimulationManual={setIsSimulationManual}
                isSimulationManual={isSimulationManual}
                eligiblePets={eligiblePets}
                isSimulationMode={isSimulationMode}
                activePets={activePets}
                activePetIds={activePetIds}
                totalSimPets={totalSimPets}
                handleSelectServiceType={handleSelectServiceType}
                updateSimCount={updateSimCount}
                getServicePreviewForSelection={getServicePreviewForSelection}
                formatAmount={formatAmount}
                togglePet={togglePet}
                goNext={goNext}
                selectedServiceOverPetLimit={selectedServiceOverPetLimit}
                step1CanContinue={step1CanContinue}
                variants={variants}
              />
            )}

            {step === 2 && (
              <BookingStep2
                key={2}
                t={t}
                locale={locale}
                localeCode={localeCode}
                direction={direction}
                stepTitleRef={stepTitleRef}
                useSameDates={useSameDates}
                formData={formData}
                setFormData={setFormData}
                visitSlots={visitSlots}
                setVisitSlots={setVisitSlots}
                activePets={activePets}
                activePetIds={activePetIds}
                petConfigs={petConfigs}
                setPetConfigs={setPetConfigs}
                dayCarePickup={dayCarePickup}
                setDayCarePickup={setDayCarePickup}
                addressNotRestored={addressNotRestored}
                pastDatesNotice={pastDatesNotice}
                addressNoticeRef={addressNoticeRef}
                couponPriceUpdate={couponPriceUpdate}
                availabilityStatus={availabilityStatus}
                calculateTotalPrice={calculateTotalPrice}
                formatAmount={formatAmount}
                couponTexts={couponTexts}
                couponPriceStale={couponPriceStale}
                originalDisplayedTotal={originalDisplayedTotal}
                selectedPricing={selectedPricing}
                lastMinuteTotal={lastMinuteTotal}
                finalDisplayedTotal={finalDisplayedTotal}
                showFirstBookingVisitorNotice={showFirstBookingVisitorNotice}
                visitorFirstBookingEstimate={visitorFirstBookingEstimate}
                goNext={goNext}
                goBack={goBack}
                dayCarePickupMissing={dayCarePickupMissing}
                step2CanContinue={step2CanContinue}
                step2AddressOnlyBlocker={step2AddressOnlyBlocker}
                renderCouponField={renderCouponField}
                renderCouponBanner={renderCouponBanner}
                renderStaleTotal={renderStaleTotal}
                variants={variants}
                onAwaitingEndChange={setCalendarAwaitingEnd}
                keepDuration={resumedBooking?.duration && formData.serviceType === resumedBooking.serviceType ? resumedBooking.duration : undefined}
                resumeNotice={Boolean(resumedBooking) && (isHourlyService(formData.serviceType)
                  ? !hasChosenDate
                  : !formData.startDate || !formData.endDate || calendarAwaitingEnd)}
              />
            )}

            {step === 3 && (
              <BookingStep3
                key={3}
                status={status}
                locale={locale}
                t={t}
                localeCode={localeCode}
                direction={direction}
                stepTitleRef={stepTitleRef}
                pets={pets}
                isLoading={isLoading}
                useSameDates={useSameDates}
                legalAccepted={legalAccepted}
                setLegalAccepted={setLegalAccepted}
                setAcceptedMandateKey={setAcceptedMandateKey}
                setPriceIssueOpen={setPriceIssueOpen}
                setPriceIssueSent={setPriceIssueSent}
                setPriceIssueError={setPriceIssueError}
                formData={formData}
                setFormData={setFormData}
                visitSlots={visitSlots}
                setIsSimulationManual={setIsSimulationManual}
                eligiblePets={eligiblePets}
                activePets={activePets}
                activePetIds={activePetIds}
                petConfigs={petConfigs}
                notesNotRestored={notesNotRestored}
                isPremium={isPremium}
                recapTitleRef={recapTitleRef}
                couponRecalc={couponRecalc}
                couponPendingText={couponPendingText}
                calendarAwaitingEnd={calendarAwaitingEnd}
                couponPriceUpdate={couponPriceUpdate}
                bookingConflict={bookingConflict}
                reviewTotalPending={reviewTotalPending}
                calculatePriceDetailForPet={calculatePriceDetailForPet}
                formatAmount={formatAmount}
                couponTexts={couponTexts}
                getHourlyDurationSummary={getHourlyDurationSummary}
                getDurationCounts={getDurationCounts}
                appliedCouponCode={appliedCouponCode}
                couponPriceStale={couponPriceStale}
                originalDisplayedTotal={originalDisplayedTotal}
                standardPricing={standardPricing}
                selectedPricing={selectedPricing}
                premiumPricing={premiumPricing}
                customTotalKeptWithPremium={customTotalKeptWithPremium}
                selectedDiscountLabel={selectedDiscountLabel}
                lastMinuteTotal={lastMinuteTotal}
                finalDisplayedTotal={finalDisplayedTotal}
                extraNightSlot={<>
                {isolatedNightPet ? (
                  <>
                    <IsolatedNightProbe
                      serviceType={formData.serviceType}
                      petCount={formData.petIds.length}
                      startDate={formData.startDate}
                      endDate={formData.endDate}
                      startTime={formData.startTime}
                      now={pricingNow}
                      onChange={(eligible) => setIsolatedNightEligibleFor(eligible ? formData.startDate : null)}
                    />
                    {isolatedNightDiscount !== null ? (
                      <IsolatedNightSummary
                        locale={locale}
                        species={isolatedNightPet.species}
                        baseAmount={originalDisplayedTotal}
                        discountAmount={isolatedNightDiscount}
                        lastMinuteFee={lastMinuteTotal}
                      />
                    ) : isolatedNightDeclined?.startDate === formData.startDate && bookingConflict?.code === ISOLATED_NIGHT_CHANGED_CODE ? (
                      <IsolatedNightSummary
                        locale={locale}
                        species={isolatedNightPet.species}
                        baseAmount={originalDisplayedTotal}
                        discountAmount={0}
                        lastMinuteFee={lastMinuteTotal}
                        changed={{ previousTotal: isolatedNightDeclined.previousTotal, newTotal: finalDisplayedTotal }}
                        onConfirm={() => setReviewTotalPending(false)}
                      />
                    ) : null}
                  </>
                ) : null}
                {referralSummaryState ? <ReferralSummary locale={locale} state={referralSummaryState} /> : null}
                {returnCodeOfferState ? (
                  <ReturnCodeOffer
                    locale={locale}
                    state={returnCodeOfferState}
                    draft={returnCodeDraft}
                    onDraftChange={setReturnCodeDraft}
                    onApply={() => void applyReturnCode()}
                    onContinueWithout={clearReturnCode}
                  />
                ) : null}
                {showResidentOffer && residentState ? (
                  <ResidentOffer
                    locale={locale}
                    state={residentState}
                    selected={selectedPricing.source === "RESIDENT"}
                    address={residentAddressDraft ?? (formData.serviceType === "DROP_IN" ? formData.serviceAddress : "")}
                    onAddressChange={setResidentAddressDraft}
                    onCheck={() => setResidentCheckedAddress((residentAddressDraft ?? (formData.serviceType === "DROP_IN" ? formData.serviceAddress : "")).trim())}
                    onEdit={() => setResidentCheckedAddress(null)}
                    onDecline={() => setResidentDeclined(true)}
                    baseAmount={originalDisplayedTotal}
                    discountAmount={selectedPricing.discountAmount}
                    usualTotal={finalDisplayedTotal}
                  />
                ) : null}
                {extraNightPet && formData.startDate && formData.endDate ? (
                  <ExtraNightOption
                    pet={extraNightPet}
                    base={extraNightSide && extraNight ? extraNight.base : { startDate: formData.startDate, endDate: formData.endDate }}
                    startTime={formData.startTime}
                    endTime={formData.endTime}
                    isPremium={isPremium}
                    requestedAt={pricingNow}
                    selectedSide={extraNightSide}
                    canOffer={!couponCandidate && firstBookingFinalAmount === null}
                    pageTotal={finalDisplayedTotal}
                    onAdd={(preview) => {
                      const base = { startDate: formData.startDate, endDate: formData.endDate };
                      setExtraNight({ side: preview.side, base, extended: { startDate: preview.startDate, endDate: preview.endDate } });
                      setFormData((prev) => ({ ...prev, startDate: preview.startDate, endDate: preview.endDate }));
                    }}
                    onRemove={() => {
                      if (extraNight) setFormData((prev) => ({ ...prev, ...extraNight.base }));
                      setExtraNight(null);
                    }}
                  />
                ) : null}
                </>}
                estimatedPaws={estimatedPaws}
                standardPaws={standardPaws}
                premiumPreviewTotal={premiumPreviewTotal}
                premiumPreviewSavings={premiumPreviewSavings}
                premiumPreviewPaws={premiumPreviewPaws}
                planLocale={planLocale}
                depositTerms={depositTerms}
                depositTermsKey={depositTermsKey}
                balanceMandateAccepted={balanceMandateAccepted}
                balanceMandateMissing={balanceMandateMissing}
                latePickup={latePickup && {
                  ...latePickup,
                  missing: latePickupMissing && !latePickup.accepted,
                  onChange: (accepted) => {
                    setAcceptedLatePickupKey(accepted ? latePickupKey : null);
                    setLatePickupMissing(false);
                  },
                }}
                goBack={goBack}
                canConfirmAndPay={canConfirmAndPay}
                payBlocked={payBlocked}
                renderCouponField={renderCouponField}
                renderCouponBanner={renderCouponBanner}
                renderStaleTotal={renderStaleTotal}
                variants={variants}
              />
            )}

            </AnimatePresence>
          </form>
        </motion.div>
      </div>

      {/* Annonces du recalcul (M-E, M-C, offre, M-F, M-A) : zone présente dès le chargement. */}
      <div aria-live="polite" data-no-translate className="sr-only">{couponAnnouncement}</div>
      {/* Téléphone : la page garde sous le contenu la hauteur du bandeau collé à la barre. */}
      {barBanner && <div aria-hidden="true" inert className="invisible px-4 pt-3 md:hidden">{renderCouponBanner("bar")}</div>}

      {/* Sticky Mobile Bottom Bar */}
      <BookingBottomBar
        status={status}
        t={t}
        step={step}
        pets={pets}
        isLoading={isLoading}
        legalAccepted={legalAccepted}
        formData={formData}
        setFormData={setFormData}
        setIsSimulationManual={setIsSimulationManual}
        eligiblePets={eligiblePets}
        reviewTotalPending={reviewTotalPending}
        availabilityStatus={availabilityStatus}
        calculateTotalPrice={calculateTotalPrice}
        formatAmount={formatAmount}
        couponTexts={couponTexts}
        couponPriceStale={couponPriceStale}
        finalDisplayedTotal={finalDisplayedTotal}
        balanceMandateMissing={balanceMandateMissing}
        handleSubmit={handleSubmit}
        goNext={goNext}
        step1CanContinue={step1CanContinue}
        dayCarePickupMissing={dayCarePickupMissing}
        step2CanContinue={step2CanContinue}
        canConfirmAndPay={canConfirmAndPay}
        currentServicePreview={currentServicePreview}
        payBlocked={payBlocked}
        renderCouponBanner={renderCouponBanner}
        renderStaleTotal={renderStaleTotal}
      />

      <AnimatePresence>
        {priceIssueOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-orange-700">Question tarif</p>
                  <h3 className="mt-1 text-xl font-bold text-gray-950">Le total semble incorrect ?</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPriceIssueOpen(false)}
                  aria-label="Fermer"
                  className="rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {priceIssueSent ? (
                <div className="py-8 text-center text-green-700">
                  <CheckCircle2 className="mx-auto mb-3 h-10 w-10" />
                  <p className="font-bold">Message envoyé.</p>
                  <p className="mt-2 text-sm text-gray-600">
                    L&apos;équipe pourra vérifier le calcul avec le détail de votre réservation.
                  </p>
                  <Button
                    type="button"
                    onClick={() => setPriceIssueOpen(false)}
                    className="mt-5 bg-gray-900 text-white hover:bg-orange-800"
                  >
                    Fermer
                  </Button>
                </div>
              ) : (
                <div className="mt-5 space-y-4">
                  <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
                    <div className="flex justify-between gap-3">
                      <span>Service</span>
                      <strong className="text-right text-gray-950">{getSelectedService()?.name}</strong>
                    </div>
                    <div className="mt-2 flex justify-between gap-3">
                      <span>Dates</span>
                      <strong className="text-right text-gray-950">{getBookingDateDisplay()}</strong>
                    </div>
                    <div className="mt-2 flex justify-between gap-3">
                      <span>Total affiché</span>
                      <strong className="text-right text-green-700">
                        {couponPriceStale
                          ? <span data-no-translate>{couponRecalc.kind === "pending" ? couponPendingText : couponTexts.priceToCheck}</span>
                          : formatAmount(finalDisplayedTotal)}
                      </strong>
                    </div>
                  </div>

                  <div>
                    <Label>Ce qui vous semble incorrect</Label>
                    <textarea
                      className="mt-2 h-28 w-full resize-none rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm outline-none focus:ring-2 focus:ring-orange-500"
                      placeholder="Exemple : le supplément 1h me semble doublé, ou je souhaite vérifier le total affiché..."
                      value={priceIssueDescription}
                      onChange={(event) => setPriceIssueDescription(event.target.value)}
                    />
                  </div>

                  {priceIssueError && (
                    <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{priceIssueError}</p>
                  )}

                  <div className="flex gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setPriceIssueOpen(false)}
                      className="flex-1"
                    >
                      Annuler
                    </Button>
                    <Button
                      type="button"
                      onClick={submitPriceIssue}
                      disabled={priceIssueSending}
                      className="flex-1 bg-orange-800 text-white hover:bg-orange-900"
                    >
                      {priceIssueSending ? "Envoi..." : "Envoyer"}
                    </Button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </main>
  );
}
