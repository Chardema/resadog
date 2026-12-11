"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AuthLink from "@/components/auth/AuthLink";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  Info,
  LoaderCircle,
  MessageCircleQuestion,
  MoonStar,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { BreakableText } from "@/components/ui/BreakableText";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Locale } from "@/lib/i18n-core";
import { revealStepTitle } from "@/lib/booking-step-focus";
import { getMergedVisitLine, getPetSubtotalBeforeDiscounts } from "@/lib/booking-recap-lines";
import { calculatePawsEarned } from "@/lib/loyalty";
import { getFirstBookingOfferFinalAmount, selectBestBookingDiscount } from "@/lib/booking-discounts";
import { countUnit } from "@/lib/count-units";
import { cn } from "@/lib/utils";
import {
  BEST_ADVANTAGE_NOTICE,
  DAY_PACK_DAYS,
  DAY_PACK_OFFER_NOTICE,
  FIRST_BOOKING_OFFER_SERVICES,
  FIRST_BOOKING_VISITOR_NOTICE,
  getCouponDiscountLabel,
  getDiscountSourceLabel,
  isOfferLive,
  NO_OFFERS,
  WEEKDAY_EXCLUSION_LABELS,
  type GridDiscountSource,
} from "@/lib/offers";
import {
  calculateBookingPrice,
  getDayPackHint,
  LAST_MINUTE_LABEL,
  LAST_MINUTE_DESCRIPTION,
  CAT_VISIT_PRICING_DESCRIPTION,
  calculateSameDayDurationMinutes,
  calculateServiceDurationMinutes,
  DOG_CARE_PERIOD_MINUTES,
  EXTENDED_DAY_CARE_NOTICE,
  getHouseSittingDurationTier,
  getServiceDisplayPrice,
  getServiceDisplayPriceForDuration,
  isExtendedDayCareDuration,
  isValidDayCareSchedule,
  EXTRA_DURATION,
  HOUSE_SITTING_DURATION_TIERS,
  LONG_BOARDING_DISCOUNT_RATE,
  LONG_BOARDING_MIN_PERIODS,
  MIN_DISPLAY_PRICE,
  YOUNG_ANIMAL_SURCHARGE,
  type DayPackStatus,
  type OfferPeriod,
  type Species,
  type PriceLine,
} from "@/lib/pricing";
import {
  BOARDING_MAX_PETS,
  BOARDING_MAX_PETS_ERROR,
  isHourlyServiceType,
  isOvernightServiceType,
  type AppServiceType,
} from "@/lib/services";
import { ATTENDANCE_SUMMARY } from "@/lib/booking-attendance";
import { BOOKING_DATE_LOCALES, formatBookingDateRanges, formatBookingDateSpan, formatBookingNightsSpan, formatDailyDuration, formatEuroAmount, formatLetterDate, formatPawCount, formatShortBookingDate, formatStayMoment, formatTimeRange, formatTunnelDate, labelColon, MINUS_SIGN, MULTIPLICATION_SIGN, pawsLabel } from "@/lib/booking-locale-format";
import { SIMULATOR_PET_CARDS } from "@/components/booking/simulatorPetCards";
import { DayCarePickup } from "@/components/booking/DayCarePickup";
import { isDayCarePickupMissing, type DayCarePickupChoice, type DayCarePricingPet } from "@/lib/day-care-pickup";
import { canContinueStep2, isAddressOnlyStep2Blocker } from "@/lib/booking-step2";
import { syncPetConfigs } from "@/lib/booking-pet-configs";
import { FIRST_BOOKING_OFFER_CHANGED_CODE, PRICE_CHANGED_CODE, type CouponQuote, type CouponValidateSuccess } from "@/lib/coupon-codes";
import {
  getCouponReasonText,
  getCouponSuccessText,
  getCouponTexts,
  getPriceChangedText,
  getPriceUpdatedText,
  type PriceUpdateVariant,
} from "@/lib/coupon-messages";
import {
  createCouponRevalidator,
  getCouponRefusal,
  getCouponSubmission,
  getPriceUpdateVariant,
  hasUnvalidatedCode,
  pickBarBanner,
  type CouponPriceSnapshot,
  type CouponRefusalInfo,
} from "@/lib/coupon-recalc";
import { getLegalDocumentVersion, getLegalDocumentVersionLabel, LEGAL_INFORMATION } from "@/lib/legal";
import {
  formatGermanLegalVersion,
  GERMAN_ATTENDANCE_SUMMARY,
  GERMAN_DEPOSIT_CANCELLATION_SUMMARY,
  GERMAN_FULL_CANCELLATION_SUMMARY,
  GERMAN_LEGAL_CONSENT,
  GERMAN_PREMIUM_POSTPONEMENT,
  GERMAN_REPLY_NOTE,
} from "@/lib/booking-legal-de";
import { isPaymentPlanEnabled, type BalanceMandateTerms } from "@/lib/payment-plan";
import { resolveCheckoutDepositPlan } from "@/lib/checkout-payment-plan";
import {
  getBalanceMandateLabel,
  getBalanceMandateRequiredError,
  getPaymentPlanSummary,
  toPaymentPlanLocale,
} from "@/lib/payment-plan-text";
import {
  formatPetAge,
  getPetProfileCompletion,
  isPetBirthDateVerified,
  isPetUnderOneYearOn,
} from "@/lib/pets";
import {
  addCalendarDays,
  buildDateRange,
  dateKeyToLocalDate,
  getCalendarDayDifference,
  getInclusiveCalendarDayCount,
  getNextWeekendRange,
  getTodayDateKey,
  isPositiveSameDayTimeRange,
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

// Rappel du barème dans la case CGV : celui du paiement en deux fois quand la
// réservation relève du plan acompte + solde (spec 07).
const FULL_CANCELLATION_SUMMARY = "L'annulation est gratuite au moins 48 h avant le début de la garde. Passé ce délai, 50 % du montant est retenu, sous réserve des droits légaux.";
const DEPOSIT_CANCELLATION_SUMMARY = "Pour cette réservation payée en deux fois, l'annulation est gratuite au moins 7 jours avant le début de la garde ; ensuite l'acompte est conservé et, à moins de 48 h, 50 % du montant total est retenu, sous réserve des droits légaux.";

type ServiceOption = {
  value: AppServiceType;
  name: string;
  unit: string;
  description: string;
  icon: string;
  maxHours?: number;
  maxPets: number;
};

const serviceTypes: ServiceOption[] = [
  {
    value: "BOARDING",
    name: "Hébergement",
    unit: "période de 24 h",
    description: "Votre compagnon vit avec nous, avec nuit et accès canapé inclus. Le tarif suit des périodes réelles de 24 h à partir de l’arrivée.",
    icon: "🏠",
    maxHours: 24,
    maxPets: BOARDING_MAX_PETS,
  },
  {
    value: "HOUSE_SITTING",
    name: "Garde à votre domicile",
    unit: "garde",
    description: "Une présence prolongée chez vous, sur une ou plusieurs journées sans nuitée : repas, sorties, compagnie, surveillance et respect de la routine habituelle.",
    icon: "🛏️",
    maxHours: 24,
    maxPets: 3,
  },
  {
    value: "DAY_CARE",
    name: "Garderie de jour au domicile du pet-sitter",
    unit: "jour",
    description: "Déposez votre compagnon le matin et récupérez-le le soir. Repas, jeux, repos et promenades selon ses habitudes. Soumise à disponibilité et à compatibilité avec les animaux déjà présents.",
    icon: "☀️",
    maxHours: 24,
    maxPets: 3,
  },
  {
    value: "DROP_IN",
    name: "Visite à votre domicile",
    unit: "visite",
    description: "Un passage ponctuel chez vous pour les repas, la litière, les soins simples, les sorties et un moment de présence.",
    icon: "🚪",
    maxPets: 99,
  },
  {
    value: "DOG_WALKING",
    name: "Promenade",
    unit: "promenade",
    description: "Balade de 30 min dans le quartier.",
    icon: "🐾",
    maxPets: 99,
  },
];

interface Pet {
  id: string;
  name: string;
  breed: string | null;
  species: Species;
  age?: number | null;
  birthDate?: string | null;
  birthDateProofUrl?: string | null;
  birthDateVerifiedAt?: string | null;
  weight?: number | null;
  gender?: string | null;
  spayedNeutered?: boolean | null;
  medicalInfo?: string | null;
  behaviorNotes?: string | null;
  feedingSchedule?: string | null;
  medications?: string | null;
  vetInfo?: string | null;
  emergencyContact?: string | null;
}

type VisitSlot = {
  date: string;
  startTime: string;
  duration: number;
};

type DisplayPriceLine = PriceLine & {
  unitPrice?: number;
  quantity?: number;
  total?: number;
  dateKeys?: string[];
};

type DateConfig = {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  visitSlots: VisitSlot[];
};

const isHourlyService = isHourlyServiceType;
const defaultVisitDuration = () => 30;
const defaultVisitTime = "09:00";
const boardingDefaultTime = "18:00";

const serviceDefaultTimes: Record<string, { startTime: string; endTime: string }> = {
  BOARDING: { startTime: boardingDefaultTime, endTime: boardingDefaultTime },
  HOUSE_SITTING: { startTime: "09:30", endTime: "19:30" },
  DAY_CARE: { startTime: "09:00", endTime: "18:00" },
  DROP_IN: { startTime: defaultVisitTime, endTime: defaultVisitTime },
  DOG_WALKING: { startTime: defaultVisitTime, endTime: defaultVisitTime },
};

const toDayCarePricingPet = (pet: { id: string; species?: string | null; age?: number | null; birthDate?: Date | string | null }): DayCarePricingPet => ({
  id: pet.id,
  species: pet.species === "CAT" ? "CAT" : "DOG",
  age: pet.age,
  birthDate: pet.birthDate,
});

const createEmptyVisitSlot = (): VisitSlot => ({
  date: "",
  startTime: defaultVisitTime,
  duration: defaultVisitDuration(),
});

const sortVisitSlots = (slots: VisitSlot[]) =>
  [...slots].sort((a, b) => `${a.date || "9999-99-99"}T${a.startTime || "99:99"}`.localeCompare(`${b.date || "9999-99-99"}T${b.startTime || "99:99"}`));

const getValidVisitSlots = (slots: VisitSlot[]) =>
  sortVisitSlots(slots.filter((slot) => slot.date));

const getUniqueVisitDates = (slots: VisitSlot[]) =>
  [...new Set(getValidVisitSlots(slots).map((slot) => slot.date))];

const localeCodes = BOOKING_DATE_LOCALES;
type LocaleCode = (typeof localeCodes)[keyof typeof localeCodes];

// Date de début d'une période de 24 h, avec le jour : « mer. 13/01 ».
const formatPeriodDate = (dateKey: string, localeCode: LocaleCode) =>
  dateKeyToLocalDate(dateKey).toLocaleDateString(localeCode, {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });

// « 13/01/2027 à 09:00 ».
const timeWords: Record<LocaleCode, string> = { "fr-FR": "à", "en-GB": "at", "es-ES": "a las", "de-DE": "um" };

const formatVisitDuration = (duration: number) => {
  if (duration === 60) return "1 h";
  if (duration === 90) return "1 h 30";
  if (duration === 120) return "2 h";
  return `${duration} min`;
};

const ResidentCatsNotice = ({ compact = false }: { compact?: boolean }) => {
  const { t } = useLanguage();

  return (
    <div
      role="note"
      className={`flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 text-sky-950 ${compact ? "px-4 py-3" : "p-5"}`}
    >
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-xl shadow-sm" aria-hidden="true">
        🐈
      </div>
      <div>
        <p className="font-bold">{t("Deux chats vivent avec nous")}</p>
        <p className="mt-1 text-sm leading-6 text-sky-900">
          {t("Pour la garderie et l'hébergement, la compatibilité est prise en compte. Si la cohabitation avec votre animal n'est pas sereine, nos chats restent dans un espace séparé.")}
        </p>
      </div>
    </div>
  );
};

const DateSelector = ({ config, onChange, serviceType, pricingPets = [], dayCarePickup, onDayCarePickupChange }: {
  config: DateConfig;
  onChange: (c: DateConfig) => void;
  serviceType: string;
  // Garderie : animaux pour le prix de chaque choix, et heure de reprise choisie.
  pricingPets?: DayCarePricingPet[];
  dayCarePickup?: DayCarePickupChoice;
  onDayCarePickupChange?: (choice: DayCarePickupChoice | undefined) => void;
}) => {
  const { t, locale } = useLanguage();
  const today = getTodayDateKey();
  const tomorrow = addCalendarDays(today, 1);
  const weekend = getNextWeekendRange(today);
  const localeCode = localeCodes[locale];
  const isHourly = isHourlyService(serviceType);
  const isHouseSitting = serviceType === "HOUSE_SITTING";
  const [batchStartDate, setBatchStartDate] = useState("");
  const [batchEndDate, setBatchEndDate] = useState("");
  const [batchVisitsPerDay, setBatchVisitsPerDay] = useState(1);
  const [batchDuration, setBatchDuration] = useState(defaultVisitDuration());
  const [batchTimes, setBatchTimes] = useState<string[]>([defaultVisitTime, "13:00", "18:00"]);

  const formatDate = (dateKey: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
    formatLetterDate(dateKeyToLocalDate(dateKey), localeCode, options);

  const shortcutClass = (selected: boolean) =>
    `min-h-11 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${selected
      ? "border-orange-500 bg-orange-50 text-orange-900 shadow-sm"
      : "border-gray-200 bg-white text-gray-700 hover:border-orange-300 hover:bg-orange-50/50"}`;

  // Boutons de durée : nombre au-dessus de l'unité, l'unité passe à la ligne
  // dans le bouton. L'espace entre les deux garde le nom lu « 2 journées ».
  const durationClass = (selected: boolean) =>
    cn(shortcutClass(selected), "flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-center");
  const renderDuration = (count: number, unit: string) => (
    <>
      <span className="text-base font-bold leading-none">{count}</span>{" "}
      <span className="block text-xs font-semibold leading-tight">
        {/* « 24 h », « 24 Std. », « 24-hour » d'un seul tenant. */}
        {unit.split(/(24[\s-]\S+)/).map((part, index) => index % 2 ? <span key={index} className="whitespace-nowrap">{part}</span> : part)}
      </span>
    </>
  );

  const renderDateShortcuts = (selectedDate: string, setDate: (date: string) => void, setWeekendRange?: () => void) => (
    // Sous 640 px, les boutons passent à la ligne au lieu de rogner « Aujourd’hui » ou « Dieses Wochenende ».
    <div className="flex flex-wrap gap-2 sm:grid sm:grid-cols-3 [&>button]:grow" aria-label={t("Dates rapides")}>
      <button type="button" className={shortcutClass(selectedDate === today)} aria-pressed={selectedDate === today} onClick={() => setDate(today)}>
        <span className="block">{t("Aujourd’hui")}</span>
        <span className="block text-xs font-normal text-gray-500">{formatDate(today, { day: "numeric", month: "short" })}</span>
      </button>
      <button type="button" className={shortcutClass(selectedDate === tomorrow)} aria-pressed={selectedDate === tomorrow} onClick={() => setDate(tomorrow)}>
        <span className="block">{t("Demain")}</span>
        <span className="block text-xs font-normal text-gray-500">{formatDate(tomorrow, { day: "numeric", month: "short" })}</span>
      </button>
      <button type="button" className={shortcutClass(selectedDate === weekend.startDate && selectedDate !== today && selectedDate !== tomorrow)} aria-pressed={selectedDate === weekend.startDate && selectedDate !== today && selectedDate !== tomorrow} onClick={() => {
        if (setWeekendRange) setWeekendRange();
        else setDate(weekend.startDate);
      }}>
        <span className="block">{t("Ce week-end")}</span>
        <span className="block text-xs font-normal text-gray-500">{formatDate(weekend.startDate, { day: "numeric", month: "short" })}</span>
      </button>
    </div>
  );

  const selectedSlotItems = config.visitSlots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.date)
    .sort((a, b) => `${a.slot.date}T${a.slot.startTime}`.localeCompare(`${b.slot.date}T${b.slot.startTime}`));
  const selectedDateCount = new Set(selectedSlotItems.map(({ slot }) => slot.date)).size;
  const groupedSlots = selectedSlotItems.reduce<Record<string, typeof selectedSlotItems>>((acc, item) => {
    acc[item.slot.date] = acc[item.slot.date] || [];
    acc[item.slot.date].push(item);
    return acc;
  }, {});

  const normalizeVisitSlots = (slots: VisitSlot[]) => {
    const byKey = new Map<string, VisitSlot>();
    slots.filter((slot) => slot.date).forEach((slot) => byKey.set(`${slot.date}-${slot.startTime}`, slot));
    return sortVisitSlots([...byKey.values()]);
  };
  const updateVisitSlot = (index: number, changes: Partial<VisitSlot>) => onChange({
    ...config,
    visitSlots: config.visitSlots.map((slot, slotIndex) => slotIndex === index ? { ...slot, ...changes } : slot),
  });
  const removeVisitSlot = (index: number) => onChange({ ...config, visitSlots: config.visitSlots.filter((_, slotIndex) => slotIndex !== index) });
  const addSingleSlot = (date?: string) => {
    const slotDate = date || batchStartDate || today;
    onChange({
      ...config,
      startDate: config.startDate || slotDate,
      endDate: slotDate > config.endDate ? slotDate : (config.endDate || slotDate),
      visitSlots: normalizeVisitSlots([...config.visitSlots, { date: slotDate, startTime: batchTimes[0] || defaultVisitTime, duration: batchDuration }]),
    });
  };
  const addRangeSlots = () => {
    const endDate = batchEndDate || batchStartDate;
    const dates = buildDateRange(batchStartDate, endDate);
    if (dates.length === 0) return;
    const newSlots = dates.flatMap((date) => Array.from({ length: batchVisitsPerDay }, (_, index) => ({
      date,
      startTime: batchTimes[index] || defaultVisitTime,
      duration: batchDuration,
    })));
    onChange({
      ...config,
      startDate: config.startDate && config.startDate < batchStartDate ? config.startDate : batchStartDate,
      endDate: config.endDate && config.endDate > endDate ? config.endDate : endDate,
      visitSlots: normalizeVisitSlots([...config.visitSlots, ...newSlots]),
    });
  };
  const batchDayCount = getInclusiveCalendarDayCount(batchStartDate, batchEndDate || batchStartDate);
  const batchSlotCount = batchDayCount * batchVisitsPerDay;

  if (isHourly) {
    const quickPresets = [
      { label: "1 passage", helper: "Matin", visits: 1, times: ["09:00"] },
      { label: "2 passages", helper: "Matin et midi", visits: 2, times: ["09:00", "13:00"] },
      { label: "3 passages", helper: "Matin, midi et soir", visits: 3, times: ["09:00", "13:00", "18:00"] },
    ];
    const setBatchDate = (date: string) => {
      setBatchStartDate(date);
      setBatchEndDate(date);
    };
    return (
      <div data-no-translate className="space-y-5">
        <section className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Sparkles className="size-5" /></div>
            <div>
              <h3 className="font-bold text-gray-950">{t("Composer le planning")}</h3>
              <p className="mt-1 text-sm leading-5 text-gray-500">{t("Ajoutez un jour ponctuel ou plusieurs jours d’un coup. Vous pourrez ensuite ajuster chaque passage.")}</p>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block">{t("Choisir rapidement")}</Label>
              {renderDateShortcuts(batchStartDate, setBatchDate, () => {
                setBatchStartDate(weekend.startDate);
                setBatchEndDate(weekend.endDate);
              })}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="batch-start-date">{t("Date de début")}</Label>
                <Input id="batch-start-date" type="date" min={today} className="min-w-0 bg-white" value={batchStartDate} onChange={(event) => {
                  setBatchStartDate(event.target.value);
                  if (!batchEndDate || batchEndDate < event.target.value) setBatchEndDate(event.target.value);
                }} />
              </div>
              <div>
                <Label htmlFor="batch-end-date">{t("Date de fin")}</Label>
                <Input id="batch-end-date" type="date" min={batchStartDate || today} className="min-w-0 bg-white" value={batchEndDate} onChange={(event) => setBatchEndDate(event.target.value)} />
              </div>
            </div>
            <div>
              <Label className="mb-2 block">{t("Rythme souhaité")}</Label>
              <div className="grid gap-2 sm:grid-cols-3">
                {quickPresets.map((preset) => (
                  <button key={preset.label} type="button" aria-pressed={batchVisitsPerDay === preset.visits} onClick={() => {
                    setBatchVisitsPerDay(preset.visits);
                    setBatchTimes((times) => times.map((time, index) => preset.times[index] || time));
                  }} className={shortcutClass(batchVisitsPerDay === preset.visits)}>
                    <span className="block">{t(preset.label)}</span>
                    <span className="mt-0.5 block text-xs font-normal text-gray-500">{t(preset.helper)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="batch-duration">{t("Durée de chaque passage")}</Label>
                <select id="batch-duration" className="h-11 w-full rounded-md border border-gray-200 bg-white px-3 text-sm" value={batchDuration} onChange={(event) => setBatchDuration(Number(event.target.value))}>
                  <option value={30}>30 min</option><option value={60}>1 h</option><option value={90}>1 h 30</option><option value={120}>2 h</option>
                </select>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {Array.from({ length: batchVisitsPerDay }, (_, index) => (
                  <div key={index} className={batchVisitsPerDay === 1 ? "sm:col-span-3" : ""}>
                    <Label htmlFor={`batch-time-${index}`}>{batchVisitsPerDay === 1 ? t("Heure") : `${index + 1}`}</Label>
                    <Input id={`batch-time-${index}`} type="time" className="min-w-0 bg-white" value={batchTimes[index] || defaultVisitTime} onChange={(event) => setBatchTimes((times) => {
                      const next = [...times]; next[index] = event.target.value; return next;
                    })} />
                  </div>
                ))}
              </div>
            </div>
            {batchSlotCount > 0 && (
              <p className="rounded-xl bg-orange-50 px-3 py-2 text-center text-sm font-medium text-orange-900">
                {batchSlotCount} {t(batchSlotCount > 1 ? "passages prêts à être ajoutés" : "passage prêt à être ajouté")} · {batchDayCount} {t(batchDayCount > 1 ? "jours" : "jour")}
              </p>
            )}
            <Button type="button" className="h-12 w-full rounded-xl bg-orange-800 font-bold hover:bg-orange-900" onClick={addRangeSlots} disabled={!batchStartDate || batchDayCount === 0}>
              <Plus className="mr-2 size-4" />{t(config.visitSlots.length > 0 ? "Ajouter au planning" : "Créer le planning")}
            </Button>
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="font-bold text-gray-950">{t("Planning sélectionné")}</h3>
              <p className="mt-1 text-xs text-gray-500">
                {selectedSlotItems.length > 0
                  ? `${selectedSlotItems.length} ${t(selectedSlotItems.length > 1 ? "passages" : "passage")} · ${selectedDateCount} ${t(selectedDateCount > 1 ? "jours" : "jour")}`
                  : t("Aucun passage ajouté pour le moment.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => addSingleSlot()}><Plus className="mr-1 size-4" />{t("Passage")}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...config, startDate: "", endDate: "", visitSlots: [] })} disabled={selectedSlotItems.length === 0}><RotateCcw className="mr-1 size-4" />{t("Vider")}</Button>
            </div>
          </div>
          {selectedSlotItems.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-gray-300 bg-gray-50 p-5 text-center text-sm text-gray-600">{t("Choisissez une date et ajoutez-la au planning.")}</div>
          ) : (
            <div className="mt-4 space-y-3">
              {Object.entries(groupedSlots).map(([date, items]) => (
                <div key={date} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p data-no-translate className="font-bold text-gray-950">{formatTunnelDate(date, locale)}</p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => addSingleSlot(date)} aria-label={t("Ajouter un passage ce jour")}><Plus className="size-4" /></Button>
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2 sm:gap-2">
                    {items.map(({ slot, index }) => (
                      <div key={`${slot.date}-${slot.startTime}-${index}`} className="grid grid-cols-[minmax(0,1fr)_40px] gap-2 sm:grid-cols-[1fr_1fr_40px]">
                        {/* Sous 640 px : heure puis durée l'une sous l'autre, bouton à droite de l'heure. */}
                        <Input type="time" aria-label={t("Heure du passage")} className="w-full min-w-0 bg-white px-2 sm:min-w-auto" value={slot.startTime} onChange={(event) => updateVisitSlot(index, { startTime: event.target.value })} />
                        <select aria-label={t("Durée du passage")} className="col-span-2 row-start-2 h-10 w-full min-w-0 rounded-md border border-gray-200 bg-white px-2 text-sm sm:col-span-1 sm:row-start-auto sm:w-auto sm:min-w-auto" value={slot.duration} onChange={(event) => updateVisitSlot(index, { duration: Number(event.target.value) })}>
                          <option value={30}>30 min</option><option value={60}>1 h</option><option value={90}>1 h 30</option><option value={120}>2 h</option>
                        </select>
                        <Button type="button" variant="outline" size="icon" className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto" onClick={() => removeVisitSlot(index)} aria-label={t("Supprimer ce passage")}><Trash2 className="size-4" /></Button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  if (isHouseSitting) {
    const dayCount = getInclusiveCalendarDayCount(config.startDate, config.endDate);
    const dailyDurationMinutes = calculateSameDayDurationMinutes(config);
    const durationTier = getHouseSittingDurationTier(dailyDurationMinutes);
    const datesValid = dayCount > 0;
    const timeRangeValid = isPositiveSameDayTimeRange(config.startTime, config.endTime);
    const schedulePresets = [
      { label: "Demi-journée", helper: "08:00–13:00", startTime: "08:00", endTime: "13:00" },
      { label: "Journée Disneyland", helper: "09:30–19:30", startTime: "09:30", endTime: "19:30" },
      { label: "Soirée au parc", helper: "18:00–22:30", startTime: "18:00", endTime: "22:30" },
      { label: "Disney + soirée", helper: "09:30–23:30", startTime: "09:30", endTime: "23:30" },
    ];
    const setHouseStartDate = (date: string) => onChange({
      ...config,
      startDate: date,
      endDate: !config.endDate || config.endDate < date ? date : config.endDate,
    });
    const setSingleHouseDate = (date: string) => onChange({ ...config, startDate: date, endDate: date });
    const setHouseDayCount = (days: number) => {
      const startDate = config.startDate || today;
      onChange({ ...config, startDate, endDate: addCalendarDays(startDate, days - 1) });
    };

    return (
      <div data-no-translate className="space-y-5">
        {/* Petit écran : pas de cadre ni de marge propre, comme la garderie. */}
        <section className="sm:rounded-2xl sm:border sm:border-orange-100 sm:bg-white sm:p-5 sm:shadow-sm">
          <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><CalendarDays className="size-5" /></div>
            <div>
              <h3 className="font-bold text-gray-950">{t("Planifier les journées de garde")}</h3>
              <p className="mt-1 text-sm text-gray-500">{t("Choisissez une ou plusieurs journées. Les mêmes horaires seront appliqués chaque jour, sans nuitée.")}</p>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block">{t("Dates rapides")}</Label>
              {renderDateShortcuts(config.startDate, setSingleHouseDate, () => onChange({ ...config, startDate: weekend.startDate, endDate: weekend.endDate }))}
            </div>
            <div>
              <Label className="mb-2 block">{t("Nombre de journées")}</Label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((days) => (
                  <button key={days} type="button" className={durationClass(dayCount === days)} aria-pressed={dayCount === days} onClick={() => setHouseDayCount(days)}>
                    {renderDuration(days, t(days > 1 ? "journées" : "journée"))}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="house-start-date">{t("Première journée")}</Label>
                <Input id="house-start-date" type="date" min={today} className="bg-white" value={config.startDate} onChange={(event) => setHouseStartDate(event.target.value)} />
              </div>
              <div>
                <Label htmlFor="house-end-date">{t("Dernière journée")}</Label>
                <Input id="house-end-date" type="date" min={config.startDate || today} className="bg-white" value={config.endDate} onChange={(event) => onChange({ ...config, endDate: event.target.value })} />
              </div>
            </div>
            <div>
              <Label className="mb-2 block">{t("Horaires pratiques")}</Label>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {schedulePresets.map((preset) => {
                  const selected = config.startTime === preset.startTime && config.endTime === preset.endTime;
                  return (
                    <button key={preset.label} type="button" aria-pressed={selected} className={`${shortcutClass(selected)} min-w-0 break-words`} onClick={() => onChange({ ...config, startTime: preset.startTime, endTime: preset.endTime })}>
                      <span className="block">{t(preset.label)}</span>
                      <span className="block text-xs font-normal text-gray-500">{preset.helper}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="house-start-time">{t("Début chaque jour")}</Label><Input id="house-start-time" type="time" className="bg-white" value={config.startTime} onChange={(event) => onChange({ ...config, startTime: event.target.value })} /></div>
              <div><Label htmlFor="house-end-time">{t("Fin chaque jour")}</Label><Input id="house-end-time" type="time" className="bg-white" value={config.endTime} onChange={(event) => onChange({ ...config, endTime: event.target.value })} /></div>
            </div>
          </div>
        </section>

        {datesValid && timeRangeValid && durationTier ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 shrink-0" /><strong>{dayCount} {t(dayCount > 1 ? "journées sélectionnées" : "journée sélectionnée")}</strong></span>
              <span className="font-semibold">{formatDailyDuration(dailyDurationMinutes, locale)} {t("par jour")} · {t(durationTier.label)}</span>
            </div>
            <p data-no-translate className="mt-2"><span className="inline-block">{formatTunnelDate(config.startDate, locale)}{dayCount > 1 ? "\u00a0→" : ""}</span>{dayCount > 1 ? <> <span className="inline-block">{formatTunnelDate(config.endDate, locale)}</span></> : null} · {config.startTime}–{config.endTime}</p>
          </div>
        ) : (config.startDate || config.endDate) && !timeRangeValid ? (
          <div className="flex gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{t("La fin doit être après le début le même jour. Les créneaux de nuit ne sont pas acceptés.")}</span></div>
        ) : null}

        <div className="rounded-xl border border-orange-100 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          {t("Chaque date correspond à une garde en journée aux horaires choisis. Pour une présence pendant la nuit, choisissez l’hébergement.")}
        </div>
      </div>
    );
  }

  if (serviceType === "DAY_CARE") {
    const dayCount = getInclusiveCalendarDayCount(config.startDate, config.endDate);
    const durationMinutes = calculateSameDayDurationMinutes(config);
    const timeRangeValid = isPositiveSameDayTimeRange(config.startTime, config.endTime);
    const datesValid = dayCount > 0;
    const extendedDayCare = isExtendedDayCareDuration(durationMinutes);
    const setDayCareStartDate = (date: string) => onChange({
      ...config,
      startDate: date,
      endDate: !config.endDate || config.endDate < date ? date : config.endDate,
    });
    const setSingleDayCareDate = (date: string) => onChange({ ...config, startDate: date, endDate: date });
    const setDayCareDayCount = (days: number) => {
      const startDate = config.startDate || today;
      onChange({ ...config, startDate, endDate: addCalendarDays(startDate, days - 1) });
    };

    // Sans heure de reprise choisie, la fin 18 h par défaut n'est pas un choix du client.
    const pickupChosen = Boolean(dayCarePickup);

    return (
      <div data-no-translate className="space-y-5">
        {/* Petit écran : pas de cadre ni de marge propre, le contenu garde la largeur de l'écran. */}
        <section className="sm:rounded-2xl sm:border sm:border-orange-100 sm:bg-white sm:p-5 sm:shadow-sm">
          <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><CalendarDays className="size-5" /></div>
            <div><h3 className="font-bold text-gray-950">{t("Planifier les journées de garde")}</h3><p className="mt-1 text-sm text-gray-500">{t("Choisissez une ou plusieurs journées. Les mêmes horaires seront appliqués chaque jour, sans nuitée.")}</p></div>
          </div>
          <div className="space-y-5">
            {renderDateShortcuts(config.startDate, setSingleDayCareDate, () => onChange({ ...config, startDate: weekend.startDate, endDate: weekend.endDate }))}
            <div>
              <Label className="mb-2 block">{t("Nombre de journées")}</Label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((days) => (
                  <button key={days} type="button" className={durationClass(dayCount === days)} aria-pressed={dayCount === days} onClick={() => setDayCareDayCount(days)}>
                    {renderDuration(days, t(days > 1 ? "journées" : "journée"))}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="day-care-start-date">{t("Première journée")}</Label>
                <Input id="day-care-start-date" type="date" className="bg-white" value={config.startDate} onChange={(event) => setDayCareStartDate(event.target.value)} min={today} />
              </div>
              <div>
                <Label htmlFor="day-care-end-date">{t("Dernière journée")}</Label>
                <Input id="day-care-end-date" type="date" className="bg-white" value={config.endDate} onChange={(event) => onChange({ ...config, endDate: event.target.value })} min={config.startDate || today} />
              </div>
            </div>
            <DayCarePickup
              startDate={config.startDate}
              endDate={config.endDate}
              startTime={config.startTime}
              endTime={config.endTime}
              pets={pricingPets}
              pickupChoice={dayCarePickup}
              onTimesChange={(startTime, endTime) => onChange({ ...config, startTime, endTime })}
              onPickupChange={(choice) => onDayCarePickupChange?.(choice)}
            />
          </div>
        </section>
        {datesValid && timeRangeValid ? (
          // Vert (succès) seulement une fois la reprise choisie ; avant, simple rappel neutre.
          <div className={`rounded-2xl border px-4 py-3 text-sm ${pickupChosen ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-gray-200 bg-white text-gray-800"}`}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-2">{pickupChosen ? <CheckCircle2 className="size-4" /> : <CalendarDays className="size-4 text-gray-500" aria-hidden="true" />}<strong>{dayCount} {t(dayCount > 1 ? "journées sélectionnées" : "journée sélectionnée")}</strong></span>
              {pickupChosen && <span className="font-semibold">{formatDailyDuration(durationMinutes, locale)} {t("par jour")}</span>}
            </div>
            {pickupChosen && extendedDayCare && <p className="mt-2 flex gap-2 text-amber-900"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{t(EXTENDED_DAY_CARE_NOTICE)}</span></p>}
          </div>
        ) : (config.startDate || config.endDate) && !timeRangeValid && pickupChosen ? (
          <div className="flex gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{t("L’heure de fin doit être postérieure à l’heure de début.")}</span></div>
        ) : null}
        <div className="rounded-xl border border-orange-100 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          {t("Chaque date correspond à une garde en journée aux horaires choisis. Pour une présence pendant la nuit, choisissez l’hébergement.")}
        </div>
      </div>
    );
  }

  const stayDurationMinutes = calculateServiceDurationMinutes(config);
  const stayPeriods = stayDurationMinutes > 0
    ? Math.ceil(stayDurationMinutes / DOG_CARE_PERIOD_MINUTES)
    : 0;
  const stayValid = getCalendarDayDifference(config.startDate, config.endDate) > 0 && stayPeriods > 0;
  const hasPartialPeriod = stayDurationMinutes % DOG_CARE_PERIOD_MINUTES !== 0;
  const setBoardingStart = (date: string) => onChange({
    ...config,
    startDate: date,
    endDate: !config.endDate || config.endDate <= date ? addCalendarDays(date, 1) : config.endDate,
  });
  const setStayLength = (periods: number) => {
    const startDate = config.startDate || today;
    const startTime = config.startTime || boardingDefaultTime;
    onChange({ ...config, startDate, endDate: addCalendarDays(startDate, periods), startTime, endTime: startTime });
  };
  return (
    <div data-no-translate className="space-y-5">
      {/* Petit écran : pas de cadre ni de marge propre, comme la garderie. */}
      <section className="sm:rounded-2xl sm:border sm:border-orange-100 sm:bg-white sm:p-5 sm:shadow-sm">
        <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><MoonStar className="size-5" /></div>
          <div><h3 className="font-bold text-gray-950">{t("Planifier le séjour")}</h3><p className="mt-1 text-sm text-gray-500">{t("Choisissez l’arrivée et le départ. Le tarif est calculé depuis l’heure d’arrivée, par période de 24 h commencée.")}</p></div>
        </div>
        <div className="space-y-5">
          <div><Label className="mb-2 block">{t("Arrivée rapide")}</Label>{renderDateShortcuts(config.startDate, setBoardingStart, () => onChange({ ...config, startDate: weekend.startDate, endDate: weekend.endDate, startTime: boardingDefaultTime, endTime: boardingDefaultTime }))}</div>
          <div>
            <Label className="mb-2 block">{t("Durée du séjour")}</Label>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 7].map((periods) => <button key={periods} type="button" className={durationClass(stayPeriods === periods && !hasPartialPeriod)} aria-pressed={stayPeriods === periods && !hasPartialPeriod} onClick={() => setStayLength(periods)}>{renderDuration(periods, t(periods > 1 ? "périodes de 24 h" : "période de 24 h"))}</button>)}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <Label htmlFor="boarding-start-date">{t("Arrivée")}</Label>
              <Input id="boarding-start-date" type="date" className="mt-1 bg-white" value={config.startDate} onChange={(event) => setBoardingStart(event.target.value)} min={today} />
              <Label htmlFor="boarding-start-time" className="mt-3">{t("Heure d’arrivée")}</Label>
              <Input id="boarding-start-time" type="time" className="mt-1 bg-white" value={config.startTime} onChange={(event) => onChange({ ...config, startTime: event.target.value })} />
            </div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              <Label htmlFor="boarding-end-date">{t("Départ")}</Label>
              <Input id="boarding-end-date" type="date" className="mt-1 bg-white" value={config.endDate} onChange={(event) => onChange({ ...config, endDate: event.target.value })} min={config.startDate ? addCalendarDays(config.startDate, 1) : tomorrow} />
              <Label htmlFor="boarding-end-time" className="mt-3">{t("Heure de départ")}</Label>
              <Input id="boarding-end-time" type="time" className="mt-1 bg-white" value={config.endTime} onChange={(event) => onChange({ ...config, endTime: event.target.value })} />
            </div>
          </div>
        </div>
      </section>
      {stayValid && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-950">
          <div className="flex items-center gap-2 text-sm font-bold"><CheckCircle2 className="size-4" />{stayPeriods} {t(stayPeriods > 1 ? "périodes de 24 h facturées" : "période de 24 h facturée")}</div>
          <p data-no-translate className="mt-1 text-sm"><span className="inline-block">{formatStayMoment(config.startDate, config.startTime, locale)}{"\u00a0→"}</span> <span className="inline-block">{formatStayMoment(config.endDate, config.endTime, locale)}</span></p>
          <p className="mt-1 text-xs text-emerald-800">{formatDailyDuration(stayDurationMinutes, locale)} · {hasPartialPeriod ? t("La dernière période est entamée et facturée en entier.") : t("Durée exacte, sans dépassement.")}</p>
        </div>
      )}
    </div>
  );
};

const MAX_SIM_PETS = 4;

type SimCounts = {
  adultDog: number;
  puppy: number;
  adultCat: number;
  kitten: number;
};

const DEFAULT_SIM_COUNTS: SimCounts = {
  adultDog: 1,
  puppy: 0,
  adultCat: 0,
  kitten: 0,
};

function buildSimulatedPets(counts: SimCounts): Pet[] {
  const virtualPets: Pet[] = [];
  for (let i = 1; i <= counts.adultDog; i += 1) {
    virtualPets.push({
      id: `sim-adult-dog-${i}`,
      name: counts.adultDog > 1 ? `Chien adulte ${i}` : "Chien adulte",
      breed: "Simulation",
      species: "DOG",
      age: 3,
      birthDate: null,
    });
  }
  for (let i = 1; i <= counts.puppy; i += 1) {
    virtualPets.push({
      id: `sim-puppy-${i}`,
      name: counts.puppy > 1 ? `Chiot ${i}` : "Chiot",
      breed: "Simulation",
      species: "DOG",
      age: 0.5,
      birthDate: null,
    });
  }
  for (let i = 1; i <= counts.adultCat; i += 1) {
    virtualPets.push({
      id: `sim-adult-cat-${i}`,
      name: counts.adultCat > 1 ? `Chat adulte ${i}` : "Chat adulte",
      breed: "Simulation",
      species: "CAT",
      age: 3,
      birthDate: null,
    });
  }
  for (let i = 1; i <= counts.kitten; i += 1) {
    virtualPets.push({
      id: `sim-kitten-${i}`,
      name: counts.kitten > 1 ? `Chaton ${i}` : "Chaton",
      breed: "Simulation",
      species: "CAT",
      age: 0.5,
      birthDate: null,
    });
  }
  return virtualPets;
}

// En-tête statique, rendu côté serveur et visible dès le premier paint : il
// contient l'élément LCP mobile (paragraphe du supplément de dernière minute).
// Pas d'animation d'opacité ici, sinon le LCP attend l'hydratation complète.
function BookingHeader({ t, locale }: { t: (value: string) => string; locale: Locale }) {
  return (
    <div className="text-center mb-8 sm:mb-10">
      <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-bold text-orange-800 mb-3">
        <span>✨</span>
        <span>Simulation &amp; disponibilités en accès libre</span>
      </div>
      <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 mb-2"><BreakableText>Nouvelle Réservation ✨</BreakableText></h1>
      <p className="text-gray-500">Quelques étapes pour des vacances de rêve.</p>
      <p data-no-translate className="mt-3 text-sm leading-6 text-gray-600">{t(LAST_MINUTE_DESCRIPTION)}</p>
      {locale === "de" && (
        <p data-no-translate lang="de" className="mt-2 text-sm font-semibold text-gray-700">{GERMAN_REPLY_NOTE}</p>
      )}
    </div>
  );
}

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
  // Plan acompte + solde (spec 07) : clé des conditions dont le client a
  // autorisé le prélèvement du solde ; tout changement de conditions décoche.
  const [acceptedMandateKey, setAcceptedMandateKey] = useState<string | null>(null);
  // Conditions renvoyées par le serveur quand elles diffèrent de l'aperçu,
  // avec la réservation déjà créée pour ne pas la dupliquer au nouvel essai.
  const [serverDepositPlan, setServerDepositPlan] = useState<{
    formKey: string;
    bookingIds: string[];
    terms: BalanceMandateTerms;
  } | null>(null);
  const [priceIssueOpen, setPriceIssueOpen] = useState(false);
  const [priceIssueDescription, setPriceIssueDescription] = useState("");
  const [priceIssueSending, setPriceIssueSending] = useState(false);
  const [priceIssueSent, setPriceIssueSent] = useState(false);
  const [priceIssueError, setPriceIssueError] = useState("");

  const [isPremium, setIsPremium] = useState(false);

  // Disponibilités (Global status)
  const [availabilityStatus, setAvailabilityStatus] = useState<{
    checking: boolean;
    available: boolean;
    message: string;
    unavailableDates: string[];
  }>({
    checking: false,
    available: true,
    message: "",
    unavailableDates: [],
  });

  // Formulaire Global (Default Config)
  const [formData, setFormData] = useState<{
    petIds: string[];
    serviceType: AppServiceType;
    notes: string;
    promoCode: string;
    serviceAddress: string;
    // Default dates
    startDate: string;
    endDate: string;
    startTime: string;
    endTime: string;
  }>({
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

      const { draft: parsed, source, hasSimulation } = readBookingDraft(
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
          setPastDatesNotice(firstDatePassed);
          setFormData((prev) => ({
            ...prev,
            serviceType: effectiveServiceType,
            startDate: !firstDatePassed && typeof parsed.startDate === "string" ? parsed.startDate : prev.startDate,
            endDate: !firstDatePassed && typeof parsed.endDate === "string" ? parsed.endDate : prev.endDate,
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
        setFormData((prev) => ({
          ...prev,
          serviceType: queryServiceType,
          startTime: defaults.startTime,
          endTime: defaults.endTime,
        }));
      }
    } catch {}
    setDraftHydrated(true);
  }, []);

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

  // Offre 1re réservation : éligibilité décidée par le serveur (compte, e-mail
  // vérifié, aucune réservation consommante). Le calculateur ne fait qu'afficher.
  const [firstBookingEligible, setFirstBookingEligible] = useState(false);
  useEffect(() => {
    if (status !== "authenticated" || !isOfferLive("FIRST_BOOKING")) {
      setFirstBookingEligible(false);
      return;
    }
    let cancelled = false;
    fetch("/api/user/first-booking-offer")
      .then((res) => (res.ok ? res.json() : { eligible: false }))
      .then((data) => { if (!cancelled) setFirstBookingEligible(data.eligible === true); })
      .catch(() => { if (!cancelled) setFirstBookingEligible(false); });
    return () => { cancelled = true; };
  }, [status]);

  useEffect(() => {
    const fetchPremiumStatus = async () => {
      try {
        const res = await fetch("/api/user/subscription");
        if (res.ok) {
          const data = await res.json();
          setIsPremium(Boolean(data.premium?.isPremium));
        }
      } catch {}
    };
    if (session?.user) fetchPremiumStatus();
  }, [session]);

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
    { code: typeof PRICE_CHANGED_CODE; newTotal: number } | { code: typeof FIRST_BOOKING_OFFER_CHANGED_CODE; message: string } | null
  >(null);
  const [reviewTotalPending, setReviewTotalPending] = useState(false);
  // Coupon offert au compte : jamais écrit dans le champ avant d'être appliqué.
  const [autoCouponCode, setAutoCouponCode] = useState<string | null>(null);
  const [petsLoaded, setPetsLoaded] = useState(false);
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
  const recapTitleRef = useRef<HTMLHeadingElement | null>(null);

  // --- LOGIQUE ---

  useEffect(() => {
    const fetchPets = async () => {
      const res = await fetch("/api/pets").catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      // Animaux connus : le coupon automatique peut être essayé (15.3).
      setPetsLoaded(true);
      if (data) {
        const loadedPets: Pet[] = data.pets || [];
        setPets(loadedPets);
        const verified = loadedPets.filter(
          (pet) => getPetProfileCompletion(pet).isComplete && isPetBirthDateVerified(pet)
        );
        if (verified.length > 0) {
          setFormData((prev) =>
            prev.petIds.length > 0 ? prev : { ...prev, petIds: [verified[0].id] }
          );
        }
      }
    };
    if (status === "authenticated" && session?.user) fetchPets();
  }, [session, status]);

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

  // Check Availability
  useEffect(() => {
    const check = async () => {
      const configsToCheck: {petIds: string[], config: DateConfig}[] = [];

      if (useSameDates) {
          configsToCheck.push({
              petIds: activePetIds,
              config: {
                  startDate: formData.startDate,
                  endDate: formData.endDate,
                  startTime: formData.startTime,
                  endTime: formData.endTime,
                  visitSlots
              }
          });
      } else {
          activePetIds.forEach(id => {
              if (petConfigs[id]) {
                  configsToCheck.push({ petIds: [id], config: petConfigs[id] });
              }
          });
      }

      if (configsToCheck.length === 0) { resetAvailability(); return; }

      const selectionIsComplete = configsToCheck.every(({ config }) => {
        if (isHourlyService(formData.serviceType)) return getValidVisitSlots(config.visitSlots).length > 0;
        if (!config.startDate || !config.endDate) return false;
        if (formData.serviceType === "HOUSE_SITTING") {
          return getInclusiveCalendarDayCount(config.startDate, config.endDate) > 0
            && calculateSameDayDurationMinutes(config) > 0;
        }
        if (formData.serviceType === "DAY_CARE") {
          return isValidDayCareSchedule(config);
        }
        const durationMinutes = calculateServiceDurationMinutes(config);
        if (isOvernightServiceType(formData.serviceType)) {
          return getCalendarDayDifference(config.startDate, config.endDate) > 0 && durationMinutes > 0;
        }
        return durationMinutes > 0;
      });
      if (!selectionIsComplete) { resetAvailability(); return; }

      setAvailabilityStatus(p => ({ ...p, checking: true }));
      let allAvailable = true;
      let globalMessage = "";
      const allUnavailableDates: string[] = [];

      for (const item of configsToCheck) {
          const { config } = item;

          try {
             let datesToCheck: string[] = [];
             if (isHourlyService(formData.serviceType)) {
                 datesToCheck = getUniqueVisitDates(config.visitSlots);
             } else {
                 datesToCheck = [config.startDate, config.endDate];
             }

             if (datesToCheck.length === 0) continue;

             const start = isHourlyService(formData.serviceType) ? datesToCheck[0] : config.startDate;
             const end = isHourlyService(formData.serviceType) ? datesToCheck[datesToCheck.length-1] : config.endDate;
             const params = new URLSearchParams({
               startDate: start,
               endDate: end,
               serviceType: formData.serviceType,
             });
             if (isHourlyService(formData.serviceType)) {
               params.set("dates", datesToCheck.join(","));
               params.set("slots", JSON.stringify(getValidVisitSlots(config.visitSlots)));
             }

             const res = await fetch(`/api/availability/check?${params.toString()}`);
             if (res.ok) {
                 const data = await res.json();
                 if (!data.available) {
                     allAvailable = false;
                     allUnavailableDates.push(...data.unavailableDates);
                     globalMessage = "Certaines dates sont indisponibles";
                 }
             } else {
                 allAvailable = false;
                 globalMessage = "Erreur vérification";
             }
          } catch { allAvailable = false; globalMessage = "Erreur connexion"; }
      }

      if (allAvailable && globalMessage === "") {
          setAvailabilityStatus({ checking: false, available: true, message: "Créneau disponible", unavailableDates: [] });
      } else {
          setAvailabilityStatus({ checking: false, available: false, message: globalMessage || "Créneau indisponible", unavailableDates: allUnavailableDates });
      }
    };

    const timer = setTimeout(check, 800);
    return () => clearTimeout(timer);
  }, [formData, visitSlots, petConfigs, useSameDates, activePetIds]);

  const resetAvailability = () => setAvailabilityStatus({ checking: false, available: true, message: "", unavailableDates: [] });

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

  useEffect(() => {
    if (lastCouponQuoteKeyRef.current === couponQuoteKey) return;
    lastCouponQuoteKeyRef.current = couponQuoteKey;
    // Toute modification ferme M-A (et l'ancien total barré), M-C et le
    // message de l'offre 1re réservation.
    setCouponPriceUpdate(null);
    setBookingConflict(null);
    setReviewTotalPending(false);
    if (!couponStatus.applied || !couponStatus.data) return;
    couponBeforeRef.current ??= couponStableRef.current;
    if (calculateTotalBeforeDiscounts() <= 0 || selectedServiceOverPetLimit) {
      // Dates effacées : coupon en attente, sans message, repris à la saisie.
      couponRevalidator.cancel();
      setCouponRecalc({ kind: "idle" });
      return;
    }
    setCouponRecalc({ kind: "pending" });
    scheduleCouponRevalidation(couponStatus.data.coupon.code);
    // Seul le devis déclenche la revalidation (400 ms sans nouveau changement).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [couponQuoteKey]);

  useEffect(() => () => couponRevalidator.cancel(), [couponRevalidator]);

  // Coupon automatique : essayé une fois les animaux connus, champ vide,
  // jamais de nouvel essai après un refus ou un M-B (15.3).
  useEffect(() => {
    if (!autoCouponCode || !petsLoaded || couponStatus.applied || couponStatus.loading) return;
    if (formData.promoCode && formData.promoCode !== autoCouponCode) return;
    if (autoCouponTriedRef.current === autoCouponCode || autoCouponTriedRef.current === `${autoCouponCode}|${couponQuoteKey}`) return;
    if (calculateTotalPrice() <= 0 || selectedServiceOverPetLimit) return;

    autoCouponTriedRef.current = `${autoCouponCode}|${couponQuoteKey}`;
    void validateCoupon(autoCouponCode, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCouponCode, petsLoaded, couponStatus.applied, couponStatus.loading, formData.promoCode, couponQuoteKey]);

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
             if (!res.ok && (data.code === PRICE_CHANGED_CODE || data.code === FIRST_BOOKING_OFFER_CHANGED_CODE)) {
               // Rien n'est créé. Le serveur fait foi : le récapitulatif est
               // recalculé, un seul message (collé à la barre) et le bouton
               // devient « Voir le nouveau total ».
               if (data.code === PRICE_CHANGED_CODE) {
                 setBookingConflict({ code: PRICE_CHANGED_CODE, newTotal: Number(data.newTotal) || 0 });
                 retryCouponRevalidation();
               } else {
                 setFirstBookingEligible(data.firstBookingEligible === true);
                 setBookingConflict({ code: FIRST_BOOKING_OFFER_CHANGED_CODE, message: typeof data.error === "string" ? data.error : "" });
               }
               setReviewTotalPending(true);
               setPricingNow(new Date());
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
              legalVersion: getLegalDocumentVersion(),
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
        if (!resCheckout.ok) throw new Error(dataCheckout.error);
        window.location.href = dataCheckout.checkoutUrl;

    } catch (e: unknown) {
        setPricingNow(new Date());
        setError(e instanceof Error ? e.message : "Erreur de connexion");
        setIsLoading(false);
    }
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
  const standardPricing = selectBestBookingDiscount({
    originalAmount: originalDisplayedTotal,
    automaticFinalAmount: automaticDisplayedTotal,
    automaticSource,
    firstBookingFinalAmount,
    coupon: couponCandidate,
    isPremium: false,
  });
  const premiumPreviewPricing = selectBestBookingDiscount({
    originalAmount: originalDisplayedTotal,
    automaticFinalAmount: automaticDisplayedTotal,
    automaticSource,
    firstBookingFinalAmount,
    coupon: couponCandidate,
    isPremium: true,
  });
  const selectedPricing = isPremium ? premiumPreviewPricing : standardPricing;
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
  }, [couponRecalc.kind, finalDisplayedTotal, couponStatus.applied, couponStatus.data, selectedPricing.couponNotUsed]);

  // Un seul bandeau collé à la barre, dans l'ordre M-C, offre 1re
  // réservation, M-B, M-F, M-A ; jamais à l'étape 1 (ni champ ni total).
  const couponRemoved = couponRefusal?.wasApplied ? couponRefusal : null;
  const barBanner = step === 1 ? null : pickBarBanner({
    PRICE_CHANGED: bookingConflict?.code === PRICE_CHANGED_CODE,
    FIRST_BOOKING_OFFER_CHANGED: bookingConflict?.code === FIRST_BOOKING_OFFER_CHANGED_CODE,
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
    ? couponTexts.calculating
    : barBanner === "PRICE_CHANGED" && bookingConflict?.code === PRICE_CHANGED_CODE
      ? getPriceChangedText(locale, bookingConflict.newTotal)
      : barBanner === "FIRST_BOOKING_OFFER_CHANGED" && bookingConflict?.code === FIRST_BOOKING_OFFER_CHANGED_CODE
        ? t(bookingConflict.message)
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
          {couponTexts.calculating}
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

                {/* Sous 480 px : bouton principal en pleine largeur sur une ligne, « Annuler » dessous
                    (44 px de haut), libellé en 16 px (222 px de bouton à 320 px). À côté de « Annuler »,
                    « Weiter zu den Terminen » passait sur 3 lignes à 320 px. Au-dessus, libellé sur deux
                    lignes plutôt que hors de l'écran. */}
                <div className="flex gap-4 max-[479px]:flex-col-reverse max-[479px]:gap-2">
                    <Button type="button" variant="ghost" onClick={() => router.push(status === "authenticated" ? "/dashboard" : "/")} className="flex-1 h-14 rounded-xl text-gray-500 max-[479px]:flex-none max-[479px]:h-11">Annuler</Button>
                    <Button type="button" onClick={goNext} disabled={!step1CanContinue} className="flex-[2] min-w-0 h-auto min-h-14 whitespace-normal leading-tight rounded-xl text-lg bg-gray-900 hover:bg-orange-800 max-[479px]:flex-none max-[479px]:w-full max-[479px]:whitespace-nowrap max-[479px]:text-base">Continuer vers les dates</Button>
                </div>
              </motion.div>
            )}

            {step === 2 && (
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
            )}

            {step === 3 && (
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
                        <div aria-busy={couponRecalc.kind === "pending" || undefined} className={`space-y-4 text-sm text-gray-700 ${couponPriceStale ? "[&_.text-gray-900]:text-gray-500 [&_.text-green-600]:text-gray-500" : ""}`}>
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

                            <div className="overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-white via-orange-50 to-amber-50 text-sm text-gray-800 shadow-sm">
                                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold uppercase tracking-wide text-orange-700">
                                          {isPremium ? "Premium actif" : "Fidélité & Premium"}
                                        </p>
                                        {couponPriceStale ? (
                                          <p data-no-translate className="mt-1 text-lg font-extrabold text-gray-500">
                                            {couponRecalc.kind === "pending" ? couponTexts.calculating : couponTexts.priceToCheck}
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
                                {GERMAN_LEGAL_CONSENT.version(formatGermanLegalVersion(getLegalDocumentVersion()))}
                                <Link href="/legal/confidentialite" target="_blank" className="underline text-orange-700 hover:text-orange-800">{GERMAN_LEGAL_CONSENT.privacy}</Link>
                                {GERMAN_LEGAL_CONSENT.after} {depositTerms ? GERMAN_DEPOSIT_CANCELLATION_SUMMARY : GERMAN_FULL_CANCELLATION_SUMMARY} {GERMAN_ATTENDANCE_SUMMARY} {GERMAN_PREMIUM_POSTPONEMENT}
                              </label>
                            ) : (
                            <label data-no-translate htmlFor="legal-checkbox" className="text-sm text-gray-600 cursor-pointer">
                                J&apos;accepte les <Link href="/legal/cgv" target="_blank" className="underline text-orange-700 hover:text-orange-800">Conditions générales de vente de {LEGAL_INFORMATION.commercialName}</Link> dans leur version du {getLegalDocumentVersionLabel()}, et je reconnais avoir pris connaissance de la <Link href="/legal/confidentialite" target="_blank" className="underline text-orange-700 hover:text-orange-800">Politique de confidentialité</Link>. {depositTerms ? DEPOSIT_CANCELLATION_SUMMARY : FULL_CANCELLATION_SUMMARY} {ATTENDANCE_SUMMARY} Premium permet de demander en priorité un report, au moins 24 h avant, sous réserve de disponibilité.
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
                          ? <span data-no-translate>{couponRecalc.kind === "pending" ? couponTexts.calculating : couponTexts.priceToCheck}</span>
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
