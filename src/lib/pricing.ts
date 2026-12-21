/**
 * Système de tarification centralisé.
 *
 * Variables de prix :
 * 1. Type de service (BOARDING, HOUSE_SITTING, DAY_CARE, DROP_IN, DOG_WALKING)
 * 2. Espèce (DOG / CAT)
 * 3. Premier animal vs animal supplémentaire
 * 4. Suppléments centralisés
 * 5. Durée (extra temps pour visites/promenades)
 */

import { isHourlyServiceType, isOvernightServiceType, SERVICE_UNITS } from "@/lib/services";
import { parisAppointment } from "@/lib/booking-dates";
import { isPetUnderOneYearOn } from "@/lib/pets";
import { getWeekdayOfferEligibility, type WeekdayOfferExclusion } from "@/lib/offer-calendar";
import {
  DAY_PACK_DAYS,
  DAY_PACK_LINE_LABEL,
  DAY_PACK_PRICE,
  DAY_PACK_SERVICES,
  isOfferApplicable,
  OFFERS,
  WEEKDAY_OFFER_LINE_LABEL,
  WEEKDAY_OFFER_RATE,
  WEEKDAY_OFFER_SERVICES,
  type GridDiscountSource,
  type OffersConfig,
} from "@/lib/offers";

// --- GRILLE TARIFAIRE ---

export type Species = "DOG" | "CAT";

interface PriceEntry {
  base: number;           // Premier animal
  additional: number;     // Animal supplémentaire
  durationMinutes?: number;
  durationPrices?: Record<number, number>;
  requestOnly?: boolean;
}

export interface DurationPriceTier {
  label: string;
  maxMinutes: number | null;
  prices: Record<Species, number>;
}

export const LAST_MINUTE_FEE = 10;
export const LAST_MINUTE_LABEL = "Supplément réservation de dernière minute";
export const LAST_MINUTE_DESCRIPTION = "Toutes les prestations : supplément unique de 10 € par réservation demandée moins de 24 h avant son début, quel que soit le nombre d’animaux ou de passages. Aucun supplément à partir de 24 h. Horaires de Paris, sous réserve de disponibilité.";

export function getLastMinuteFee(input: {
  serviceType: string; startDate: string; startTime?: string;
  visitSlots?: { date: string; startTime: string }[];
  requestedAt?: Date;
}) {
  const appointments = isHourlyServiceType(input.serviceType)
    ? (input.visitSlots || []).map(slot => parisAppointment(slot.date, slot.startTime))
    : [parisAppointment(input.startDate, input.startTime)];
  const starts = appointments.flatMap(date => date ? [date.getTime()] : []);
  if (!starts.length || appointments.some(date => !date)) return 0;
  const delay = Math.min(...starts) - (input.requestedAt || new Date()).getTime();
  return delay >= 0 && delay < 24 * 60 * 60 * 1000 ? LAST_MINUTE_FEE : 0;
}

export const DOG_DAY_CARE_RATE = 35;
export const DOG_24_HOUR_RATE = 45;
export const YOUNG_ANIMAL_SURCHARGE = 5;
// Appliqué uniquement aux chiens (garderie et hébergement), par période facturée.
export const PUPPY_SURCHARGE_NOTICE = `Supplément chiot (moins d’un an) : +${YOUNG_ANIMAL_SURCHARGE} € en garderie et hébergement.`;
export const YOUNG_ANIMAL_AGE_LABEL = "Moins d'1 an";
export const PUPPY_AGE_LABEL = `Moins d'1 an (+${YOUNG_ANIMAL_SURCHARGE} € en garderie et hébergement)`;
// Seuil de la garderie : au-delà, une journée (même sans nuit) passe au tarif 24 h.
export const DOG_DAY_CARE_MAX_MINUTES = 10 * 60;
export const DOG_CARE_PERIOD_MINUTES = 24 * 60;
export const CAT_24_HOUR_RATE = 35;
export const EXTENDED_DAY_CARE_LABEL = "journée de plus de 10 h, tarif 24 h";
export const EXTENDED_DAY_CARE_NOTICE = `Au-delà de 10 h le même jour, la journée passe au tarif 24 h : ${DOG_24_HOUR_RATE} € pour un chien, ${CAT_24_HOUR_RATE} € pour un chat.`;

export function isExtendedDayCareDuration(dailyDurationMinutes: number) {
  return dailyDurationMinutes > DOG_DAY_CARE_MAX_MINUTES;
}
export const LONG_BOARDING_MIN_PERIODS = 14;
export const LONG_BOARDING_DISCOUNT_RATE = 0.1;
// Nuit supplémentaire (hébergement) : une seule période de 24 h ajoutée juste
// avant ou juste après la garde, remisée de 20 % sur son tarif de base seul
// (suppléments exclus). Elle entre dans le non-cumul comme les autres remises.
export const EXTRA_NIGHT_DISCOUNT_RATE = 0.2;
export type ExtraNightSide = "BEFORE" | "AFTER";

// Nuit isolée (hébergement) : une nuit libre entre deux nuits occupées,
// réservée seule, remisée de 15 % sur son tarif de base (suppléments exclus).
// Elle entre dans le non-cumul comme les autres remises.
export const ISOLATED_NIGHT_DISCOUNT_RATE = 0.15;

/** Remise de la nuit isolée : 15 % du tarif de base d'une période (chien 6,75 €, chat 5,25 €). */
export function getIsolatedNightDiscount(species: Species) {
  const base = species === "CAT" ? CAT_24_HOUR_RATE : DOG_24_HOUR_RATE;
  return Math.round(base * ISOLATED_NIGHT_DISCOUNT_RATE * 100) / 100;
}

/** Remise de la nuit ajoutée : 20 % du tarif de base d'une période (chien 9 €, chat 7 €). */
export function getExtraNightDiscount(species: Species) {
  const base = species === "CAT" ? CAT_24_HOUR_RATE : DOG_24_HOUR_RATE;
  return Math.round(base * EXTRA_NIGHT_DISCOUNT_RATE * 100) / 100;
}

/**
 * Dates de la garde prolongée : même heure, un jour plus tôt (avant) ou plus
 * tard (après). La durée gagne exactement 24 h, donc une seule période.
 */
export function extendBookingDates(input: { startDate: string; endDate: string }, side: ExtraNightSide) {
  return side === "BEFORE"
    ? { startDate: toDateKey(addDays(parseDateKey(input.startDate), -1)), endDate: input.endDate }
    : { startDate: input.startDate, endDate: toDateKey(addDays(parseDateKey(input.endDate), 1)) };
}

/** Nuit ajoutée, du {debut} au {fin}. */
export function getExtraNightDates(input: { startDate: string; endDate: string }, side: ExtraNightSide) {
  const extended = extendBookingDates(input, side);
  return side === "BEFORE"
    ? { nightStart: extended.startDate, nightEnd: input.startDate }
    : { nightStart: input.endDate, nightEnd: extended.endDate };
}
export const CAT_VISIT_INCLUDED_CATS = 2;
export const CAT_VISIT_ADDITIONAL_RATE = 3;
export const CAT_VISIT_PRICING_DESCRIPTION = `Visites de chats au même domicile : ${CAT_VISIT_INCLUDED_CATS} chats inclus, puis +${CAT_VISIT_ADDITIONAL_RATE} € par chat supplémentaire et par visite. La durée est commune à tous les chats.`;
export const OTHER_ANIMAL_PRICING_DESCRIPTION = "Pour les autres prestations, chaque animal est facturé au tarif complet. Le supplément de durée d’une visite ou promenade partagée n’est compté qu’une fois.";

export interface DogCareQuote {
  durationMinutes: number;
  priceType: "DAY_CARE" | "24_HOUR_PERIOD";
  periods: number;
  unitPrice: number;
  baseTotal: number;
  isPuppy: boolean;
  puppySurchargePerPeriod: number;
  puppySurchargeTotal: number;
  total: number;
  hasPartialLastPeriod: boolean;
}

export const HOUSE_SITTING_DURATION_TIERS: readonly DurationPriceTier[] = [
  { label: "Jusqu’à 6 h", maxMinutes: 6 * 60, prices: { DOG: 45, CAT: 40 } },
  { label: "Plus de 6 h et jusqu’à 10 h", maxMinutes: 10 * 60, prices: { DOG: 60, CAT: 55 } },
  { label: "Plus de 10 h", maxMinutes: null, prices: { DOG: 80, CAT: 70 } },
] as const;

// Tarifs par service et espèce
const PRICING: Record<string, Record<Species, PriceEntry>> = {
  BOARDING: {
    DOG: { base: DOG_24_HOUR_RATE, additional: DOG_24_HOUR_RATE },
    CAT: { base: CAT_24_HOUR_RATE, additional: CAT_24_HOUR_RATE },
  },
  HOUSE_SITTING: {
    DOG: { base: 45, additional: 45 },
    CAT: { base: 40, additional: 40 },
  },
  DAY_CARE: {
    DOG: { base: DOG_DAY_CARE_RATE, additional: DOG_DAY_CARE_RATE },
    CAT: { base: 30, additional: 30 },
  },
  DROP_IN: {
    DOG: { base: 16, additional: 16, durationMinutes: 30 },
    CAT: { base: 15, additional: CAT_VISIT_ADDITIONAL_RATE, durationMinutes: 30 },
  },
  DOG_WALKING: {
    DOG: { base: 15, additional: 15, durationMinutes: 30 },
    CAT: { base: 0, additional: 0, durationMinutes: 30, requestOnly: true },
  },
};

/** Plus petit tarif de base affiché parmi les prestations réservables (hors « sur demande »), pour les mentions « Dès … € ». */
export const MIN_DISPLAY_PRICE = Math.min(
  ...Object.values(PRICING).flatMap((bySpecies) =>
    Object.values(bySpecies)
      .filter((entry) => !entry.requestOnly)
      .map((entry) => entry.base)
  )
);

const PRICING_ADJUSTMENTS = {
  youngAnimalUnderOneYear: YOUNG_ANIMAL_SURCHARGE,
  longBoarding: {
    minPeriods: LONG_BOARDING_MIN_PERIODS,
    discountRate: LONG_BOARDING_DISCOUNT_RATE,
  },
} as const;

// Extra durée (pour visites et promenades)
export const EXTRA_DURATION = {
  DROP_IN: { baseDuration: 30, extraRate: 8, increment: 30 },
  DOG_WALKING: { baseDuration: 30, extraRate: 7, increment: 30 },
};

export const MAX_VISIT_DURATION_MINUTES = 120;

// --- CALCUL DE PRIX ---

export interface PetPriceInput {
  species: Species;
  isYoung: boolean;       // < 1 an
  isAdditional: boolean;  // 2e animal ou plus du même type
}

export interface PriceLine {
  label: string;
  amount: number;
  type: "base" | "surcharge" | "discount" | "info";
}

export interface PriceRateGroup {
  label: string;
  unitPrice: number;
  quantity: number;
  total: number;
  type: PriceLine["type"];
  dateKeys: string[];
}

function getUnitPrice(
  serviceType: string,
  pet: PetPriceInput,
  durationMinutes?: number,
  catVisitIndex?: number
): { price: number; lines: PriceLine[] } {
  const prices = PRICING[serviceType]?.[pet.species];
  if (!prices || prices.requestOnly) return { price: 0, lines: [{ label: "Sur demande", amount: 0, type: "info" }] };

  const lines: PriceLine[] = [];

  const durationTier = serviceType === "HOUSE_SITTING" && typeof durationMinutes === "number"
    ? getHouseSittingDurationTier(durationMinutes)
    : null;
  // Une journée de garderie de plus de 10 h, même sans nuit, est facturée au tarif 24 h.
  const extendedDayCare = serviceType === "DAY_CARE"
    && typeof durationMinutes === "number"
    && isExtendedDayCareDuration(durationMinutes);
  const rates = extendedDayCare ? PRICING.BOARDING[pet.species] : prices;
  let baseLabel = pet.isAdditional ? "Animal supplémentaire" : `Tarif ${pet.species === "CAT" ? "chat" : "chien"}`;
  if (extendedDayCare) baseLabel = `${baseLabel} · ${EXTENDED_DAY_CARE_LABEL}`;
  let price = durationTier
    ? durationTier.prices[pet.species]
    : (pet.isAdditional ? rates.additional : rates.base);
  if (serviceType === "DROP_IN" && pet.species === "CAT" && catVisitIndex !== undefined) {
    price = catVisitIndex === 0 ? prices.base : catVisitIndex < CAT_VISIT_INCLUDED_CATS ? 0 : prices.additional;
    baseLabel = catVisitIndex === 0 ? "Tarif visite chats"
      : catVisitIndex < CAT_VISIT_INCLUDED_CATS ? "Chat inclus dans la visite"
      : "Chat supplémentaire par visite";
  }
  lines.push({
    label: durationTier ? `${baseLabel} · ${durationTier.label}` : baseLabel,
    amount: price,
    type: "base",
  });

  const hasPuppyCareSurcharge = pet.species === "DOG"
    && pet.isYoung
    && (serviceType === "DAY_CARE" || serviceType === "BOARDING");

  if (hasPuppyCareSurcharge) {
    lines.push({
      label: "Supplément chiot (< 1 an)",
      amount: PRICING_ADJUSTMENTS.youngAnimalUnderOneYear,
      type: "surcharge",
    });
    price += PRICING_ADJUSTMENTS.youngAnimalUnderOneYear;
  }

  return { price, lines };
}

export function getServiceDisplayPrice(serviceType: string): {
  dogPrice: number;
  catPrice: number;
  unit: string;
  durationMinutes?: number;
  dogRequestOnly: boolean;
  catRequestOnly: boolean;
} {
  const dog = PRICING[serviceType]?.DOG;
  const cat = PRICING[serviceType]?.CAT;
  return {
    dogPrice: dog?.base || 0,
    catPrice: cat?.base || 0,
    unit: SERVICE_UNITS[serviceType as keyof typeof SERVICE_UNITS] || "unité",
    durationMinutes: dog?.durationMinutes || cat?.durationMinutes,
    dogRequestOnly: Boolean(dog?.requestOnly),
    catRequestOnly: Boolean(cat?.requestOnly),
  };
}

export function getServiceDisplayPriceForDuration(
  serviceType: string,
  species: Species,
  durationMinutes: number
) {
  const price = PRICING[serviceType]?.[species];
  if (!price || price.requestOnly) return null;

  return price.base + getDurationSurcharge(serviceType, species, durationMinutes);
}

function getDurationSurcharge(serviceType: string, species: Species, durationMinutes: number) {
  const price = PRICING[serviceType]?.[species];
  if (!price || price.requestOnly) return 0;

  if (price.durationPrices) {
    const cappedDuration = Math.min(durationMinutes, MAX_VISIT_DURATION_MINUTES);
    const availableDurations = Object.keys(price.durationPrices).map(Number).sort((a, b) => a - b);
    const selectedDuration = availableDurations.find((duration) => duration >= cappedDuration) || availableDurations[availableDurations.length - 1];
    return Math.max(0, (price.durationPrices[selectedDuration] || price.base) - price.base);
  }

  const extra = EXTRA_DURATION[serviceType as keyof typeof EXTRA_DURATION];
  if (!extra) return 0;

  const baseDuration = price.durationMinutes || extra.baseDuration;
  const extraMinutes = Math.max(0, durationMinutes - baseDuration);
  return Math.ceil(extraMinutes / extra.increment) * extra.extraRate;
}

function getSharedDurationSurcharge(serviceType: string, pets: BookingPet[], durationMinutes: number) {
  return pets.reduce((maxExtra, pet) => {
    const extra = getDurationSurcharge(serviceType, pet.species, durationMinutes);
    return Math.max(maxExtra, extra);
  }, 0);
}

type BookingPet = {
  id: string;
  species: Species;
  age?: number | null;
  birthDate?: Date | string | null;
};

type BookingVisitSlot = {
  date: string;
  startTime: string;
  duration: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDateKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function toDateKey(date: Date) {
  return date.toISOString().split("T")[0];
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function calendarDateKeys(startDate: string, endDate: string, inclusiveEnd: boolean) {
  const days: string[] = [];
  const totalDays = calendarDayDifference(startDate, endDate) + (inclusiveEnd ? 1 : 0);
  const start = parseDateKey(startDate);

  for (let index = 0; index < totalDays; index += 1) {
    days.push(toDateKey(addDays(start, index)));
  }

  return days;
}

function calendarDayDifference(startDate: string, endDate: string) {
  return Math.round((parseDateKey(endDate).getTime() - parseDateKey(startDate).getTime()) / DAY_MS);
}

export function calculateServiceDurationMinutes(input: {
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
}) {
  if (!input.startDate || !input.endDate || !input.startTime || !input.endTime) return 0;
  return (
    calendarDayDifference(input.startDate, input.endDate) * 24 * 60
    + timeToMinutes(input.endTime)
    - timeToMinutes(input.startTime)
  );
}

/**
 * Quote for one dog using elapsed time, never calendar-day boundaries.
 * A same-day stay of up to 10 hours is day care. Every other stay is billed
 * in started 24-hour periods, so 24 h 01 starts a second period.
 */
export function calculateDogCareQuote(input: {
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  isPuppy?: boolean;
}): DogCareQuote | null {
  const durationMinutes = calculateServiceDurationMinutes(input);
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return null;

  if (input.startDate === input.endDate && durationMinutes <= DOG_DAY_CARE_MAX_MINUTES) {
    const puppySurchargeTotal = input.isPuppy ? YOUNG_ANIMAL_SURCHARGE : 0;
    return {
      durationMinutes,
      priceType: "DAY_CARE",
      periods: 1,
      unitPrice: DOG_DAY_CARE_RATE,
      baseTotal: DOG_DAY_CARE_RATE,
      isPuppy: Boolean(input.isPuppy),
      puppySurchargePerPeriod: YOUNG_ANIMAL_SURCHARGE,
      puppySurchargeTotal,
      total: DOG_DAY_CARE_RATE + puppySurchargeTotal,
      hasPartialLastPeriod: false,
    };
  }

  const periods = Math.ceil(durationMinutes / DOG_CARE_PERIOD_MINUTES);
  const baseTotal = periods * DOG_24_HOUR_RATE;
  const puppySurchargeTotal = input.isPuppy ? periods * YOUNG_ANIMAL_SURCHARGE : 0;
  return {
    durationMinutes,
    priceType: "24_HOUR_PERIOD",
    periods,
    unitPrice: DOG_24_HOUR_RATE,
    baseTotal,
    isPuppy: Boolean(input.isPuppy),
    puppySurchargePerPeriod: YOUNG_ANIMAL_SURCHARGE,
    puppySurchargeTotal,
    total: baseTotal + puppySurchargeTotal,
    hasPartialLastPeriod: durationMinutes % DOG_CARE_PERIOD_MINUTES !== 0,
  };
}

/**
 * Duration of one daytime occurrence. Used by house sitting when a booking
 * repeats the same hours over several calendar days. A zero or negative value
 * deliberately rejects slots that would cross midnight.
 */
export function calculateSameDayDurationMinutes(input: {
  startTime?: string;
  endTime?: string;
}) {
  if (!input.startTime || !input.endTime) return 0;
  const durationMinutes = timeToMinutes(input.endTime) - timeToMinutes(input.startTime);
  return Number.isFinite(durationMinutes) && durationMinutes > 0 ? durationMinutes : 0;
}

/**
 * A day-care booking may span several calendar days, but each occurrence uses
 * the same daytime hours and ends the same day. Beyond 10 hours a day, the day
 * stays a day-care booking (no night) and is billed at the 24-hour rate.
 */
export function isValidDayCareSchedule(input: {
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
}) {
  if (!input.startDate || !input.endDate || calendarDayDifference(input.startDate, input.endDate) < 0) {
    return false;
  }

  return calculateSameDayDurationMinutes(input) > 0;
}

export function getHouseSittingDurationTier(durationMinutes: number) {
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return null;
  return HOUSE_SITTING_DURATION_TIERS.find((tier) =>
    tier.maxMinutes === null || durationMinutes <= tier.maxMinutes
  ) || null;
}

function timeToMinutes(value?: string) {
  if (!value) return 0;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function getRateLabel(lines: PriceLine[]) {
  return lines.map((line) => line.label).join(" + ");
}

function addRateGroup(
  groups: PriceRateGroup[],
  label: string,
  unitPrice: number,
  type: PriceLine["type"] = "base",
  dateKey?: string
) {
  const existing = groups.find((group) => group.label === label && group.unitPrice === unitPrice && group.type === type);
  if (existing) {
    existing.quantity += 1;
    existing.total += unitPrice;
    if (dateKey) existing.dateKeys.push(dateKey);
    return;
  }

  groups.push({
    label,
    unitPrice,
    quantity: 1,
    total: unitPrice,
    type,
    dateKeys: dateKey ? [dateKey] : [],
  });
}

export interface OfferPeriod {
  dateKey: string;
  eligible: boolean;
  reason: WeekdayOfferExclusion | null;
  discounted: boolean;
}

export interface GridDiscount {
  // Remise de grille retenue (une seule pour toute la réservation).
  source: GridDiscountSource | "NONE";
  amount: number;
  // Montant de chaque remise de grille possible, avant arbitrage.
  candidates: Record<GridDiscountSource, number>;
}

export interface DayPackStatus {
  // Offre active pour cette garderie (chien, 10 h maximum par jour).
  applies: boolean;
  // Dates consécutives de la réservation.
  days: number;
}

const NO_DAY_PACK: DayPackStatus = { applies: false, days: 0 };

const NO_GRID_DISCOUNT: GridDiscount = {
  source: "NONE",
  amount: 0,
  candidates: { LONG_STAY: 0, WEEKDAY: 0, DAY_PACK: 0 },
};

const LONG_STAY_LINE_LABEL = `Remise ${PRICING_ADJUSTMENTS.longBoarding.minPeriods} périodes de 24 h et +`;

/**
 * Authoritative booking calculation. The API must use this result instead of
 * trusting a total sent by the browser.
 *
 * Les remises de grille (long séjour, offre semaine, forfait garderie) ne se
 * cumulent pas : elles sont comparées sur le prix avant remises de toute la
 * réservation et une seule est retenue. Les offres ne s'appliquent qu'aux
 * demandes créées à partir de leur lancement (`requestedAt`).
 */
export function calculateBookingPrice(input: {
  serviceType: string;
  pets: BookingPet[];
  pricingContextPets?: BookingPet[];
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  visitSlots?: BookingVisitSlot[];
  requestedAt?: Date;
  offers?: OffersConfig;
}) {
  const contextPets = input.pricingContextPets?.length ? input.pricingContextPets : input.pets;
  // Only cats actually booked together share the allowance. Client-supplied
  // pricing context may include other pets with separate dates or bookings.
  const sameVisitCats = input.pets.filter((pet) => pet.species === "CAT");
  const hourly = isHourlyServiceType(input.serviceType);
  const slots = input.visitSlots || [];
  const serviceDurationMinutes = input.serviceType === "HOUSE_SITTING" || input.serviceType === "DAY_CARE"
    ? calculateSameDayDurationMinutes(input)
    : input.serviceType === "BOARDING"
      ? calculateServiceDurationMinutes(input)
      : 0;
  const durationTier = input.serviceType === "HOUSE_SITTING"
    ? getHouseSittingDurationTier(serviceDurationMinutes)
    : null;
  const emptyResult = {
    total: 0, quantity: 0, durationExtra: 0, lastMinuteFee: 0, serviceDurationMinutes, durationTier: null, pets: [],
    priceBeforeDiscounts: 0, supplements: 0, gridDiscount: NO_GRID_DISCOUNT, offerPeriods: [] as OfferPeriod[],
    dayPack: NO_DAY_PACK,
  };

  if (input.serviceType === "HOUSE_SITTING" && !durationTier) {
    return emptyResult;
  }

  if (input.serviceType === "BOARDING" && serviceDurationMinutes <= 0) {
    return emptyResult;
  }

  let quantity = 0;
  if (hourly) {
    quantity = slots.length;
  } else if (isOvernightServiceType(input.serviceType)) {
    quantity = Math.ceil(serviceDurationMinutes / DOG_CARE_PERIOD_MINUTES);
  } else {
    quantity = calendarDayDifference(input.startDate, input.endDate) + 1;
  }

  const grossPets = input.pets.map((pet) => {
    const sameSpecies = contextPets.filter((candidate) => candidate.species === pet.species);
    const isAdditional = sameSpecies.findIndex((candidate) => candidate.id === pet.id) > 0;
    const petInput = {
      species: pet.species,
      isYoung: pet.birthDate
        ? isPetUnderOneYearOn(pet.birthDate, `${input.startDate}T12:00:00.000Z`)
        : typeof pet.age === "number" && pet.age < 1,
      isAdditional,
    };

    const rateGroups: PriceRateGroup[] = [];
    let supplements = 0;
    const addSupplements = (lines: PriceLine[]) => {
      supplements += lines
        .filter((line) => line.type === "surcharge")
        .reduce((sum, line) => sum + line.amount, 0);
    };

    if (hourly) {
      slots.forEach((slot) => {
        const unit = getUnitPrice(input.serviceType, {
          ...petInput,
        }, serviceDurationMinutes, sameVisitCats.findIndex((candidate) => candidate.id === pet.id));
        addSupplements(unit.lines);
        addRateGroup(rateGroups, getRateLabel(unit.lines), unit.price, "base", slot.date);
      });
    } else {
      const dateKeys = isOvernightServiceType(input.serviceType)
        ? Array.from({ length: quantity }, (_, index) => toDateKey(addDays(parseDateKey(input.startDate), index)))
        : calendarDateKeys(input.startDate, input.endDate, true);

      dateKeys.forEach((dateKey) => {
        const unit = getUnitPrice(input.serviceType, {
          ...petInput,
        }, serviceDurationMinutes);
        addSupplements(unit.lines);
        addRateGroup(rateGroups, getRateLabel(unit.lines), unit.price, "base", dateKey);
      });
    }

    return {
      pet,
      isYoung: petInput.isYoung,
      rateGroups,
      supplements,
      grossTotal: rateGroups.reduce((sum, group) => sum + group.total, 0),
    };
  });

  // --- Remises de grille : une seule pour toute la réservation -------------
  const requestedAt = input.requestedAt || new Date();
  const offers = input.offers || OFFERS;

  const longStayByPet = grossPets.map(({ grossTotal }) => (
    isOvernightServiceType(input.serviceType) && quantity >= PRICING_ADJUSTMENTS.longBoarding.minPeriods
      ? Math.round(grossTotal * PRICING_ADJUSTMENTS.longBoarding.discountRate * 100) / 100
      : 0
  ));

  // Offre semaine : chaque période commencée est datée startDate + index (dates
  // civiles de Paris) ; seule sa date de début compte.
  const weekdayOfferApplies = WEEKDAY_OFFER_SERVICES.includes(input.serviceType)
    && isOfferApplicable("WEEKDAY", requestedAt, offers);
  const eligibleCentsByPet = grossPets.map(({ rateGroups }) => (
    weekdayOfferApplies
      ? rateGroups
          .filter((group) => group.type === "base")
          .reduce((sum, group) => sum + group.dateKeys
            .filter((dateKey) => getWeekdayOfferEligibility(dateKey).eligible)
            .length * Math.round(group.unitPrice * 100), 0)
      : 0
  ));
  const weekdayCents = Math.round(eligibleCentsByPet.reduce((sum, cents) => sum + cents, 0) * WEEKDAY_OFFER_RATE);
  const weekdayByPet = allocateCents(weekdayCents, eligibleCentsByPet);

  // Forfait garderie : par chien, chaque bloc complet de 5 dates consécutives
  // coûte 150 € (supplément chiot conservé), les jours restants au tarif du
  // jour. Chats et journées de plus de 10 h (tarif 24 h) exclus.
  const dayPack: DayPackStatus = {
    applies: DAY_PACK_SERVICES.includes(input.serviceType)
      && serviceDurationMinutes > 0
      && !isExtendedDayCareDuration(serviceDurationMinutes)
      && isOfferApplicable("DAY_PACK", requestedAt, offers),
    days: quantity,
  };
  const dayPackBlocks = dayPack.applies ? Math.floor(quantity / DAY_PACK_DAYS) : 0;
  const dayPackByPet = grossPets.map(({ pet, isYoung, grossTotal }) => {
    if (dayPackBlocks === 0 || pet.species !== "DOG" || quantity <= 0) return 0;
    const dayCents = Math.round(grossTotal * 100 / quantity);
    const puppyCents = isYoung ? YOUNG_ANIMAL_SURCHARGE * 100 : 0;
    const blockCents = DAY_PACK_PRICE * 100 + DAY_PACK_DAYS * puppyCents;
    return Math.max(0, dayPackBlocks * (DAY_PACK_DAYS * dayCents - blockCents)) / 100;
  });

  const candidates: Record<GridDiscountSource, number> = {
    LONG_STAY: Math.round(longStayByPet.reduce((sum, amount) => sum + amount, 0) * 100) / 100,
    WEEKDAY: weekdayCents / 100,
    DAY_PACK: Math.round(dayPackByPet.reduce((sum, amount) => sum + amount, 0) * 100) / 100,
  };
  // Égalité entre remises de grille : l'ordre ci-dessous est conservé.
  const gridSource = (["LONG_STAY", "WEEKDAY", "DAY_PACK"] as const).reduce<GridDiscountSource | "NONE">(
    (best, source) => candidates[source] > (best === "NONE" ? 0 : candidates[best]) ? source : best,
    "NONE"
  );
  const gridByPet = gridSource === "LONG_STAY" ? longStayByPet
    : gridSource === "WEEKDAY" ? weekdayByPet
      : gridSource === "DAY_PACK" ? dayPackByPet
        : grossPets.map(() => 0);
  const gridLabel = gridSource === "WEEKDAY" ? WEEKDAY_OFFER_LINE_LABEL
    : gridSource === "DAY_PACK" ? DAY_PACK_LINE_LABEL
      : LONG_STAY_LINE_LABEL;

  let total = 0;
  let priceBeforeDiscounts = 0;
  const pets = grossPets.map(({ pet, rateGroups, grossTotal, supplements }, index) => {
    let petTotal = grossTotal;
    priceBeforeDiscounts += grossTotal;

    const discount = gridByPet[index];
    if (discount > 0) {
      petTotal = Math.round((petTotal - discount) * 100) / 100;
      addRateGroup(rateGroups, gridLabel, -discount, "discount");
    }

    total += petTotal;
    const baseGroups = rateGroups.filter((group) => group.type === "base");
    const baseTotal = baseGroups.reduce((sum, group) => sum + group.total, 0);
    const unitPrice = baseGroups.length === 1
      ? baseGroups[0].unitPrice
      : Math.round((baseTotal / Math.max(1, quantity)) * 100) / 100;
    return {
      petId: pet.id,
      unitPrice,
      quantity,
      total: petTotal,
      lines: rateGroups.map((group) => ({
        label: group.label,
        amount: group.total,
        type: group.type,
      })),
      rateGroups,
      // Supplément chiot compris dans le prix avant remise de cet animal.
      supplements: Math.round(supplements * 100) / 100,
    };
  });

  let durationExtra = 0;
  if (hourly && input.pets.length > 0) {
    durationExtra = slots.reduce((sum, slot) => {
      return sum + getSharedDurationSurcharge(input.serviceType, input.pets, slot.duration);
    }, 0);
    total += durationExtra;
    priceBeforeDiscounts += durationExtra;
  }

  // Dernière minute : ajoutée après la remise, jamais remisée.
  const lastMinuteFee = total > 0 ? getLastMinuteFee(input) : 0;
  total += lastMinuteFee;

  const firstPetBaseGroups = grossPets[0]?.rateGroups.filter((group) => group.type === "base") || [];
  const offerPeriods: OfferPeriod[] = weekdayOfferApplies
    ? firstPetBaseGroups
        .flatMap((group) => group.dateKeys)
        .sort()
        .map((dateKey) => {
          const { eligible, reason } = getWeekdayOfferEligibility(dateKey);
          return { dateKey, eligible, reason, discounted: eligible && gridSource === "WEEKDAY" };
        })
    : [];

  return {
    lastMinuteFee,
    total: Math.round(total * 100) / 100,
    quantity,
    durationExtra,
    serviceDurationMinutes,
    durationTier,
    pets,
    // Prix avant toute remise, hors dernière minute.
    priceBeforeDiscounts: Math.round(priceBeforeDiscounts * 100) / 100,
    // Suppléments par animal (chiot) inclus dans priceBeforeDiscounts.
    supplements: Math.round(pets.reduce((sum, { supplements }) => sum + supplements, 0) * 100) / 100,
    gridDiscount: {
      source: gridSource,
      amount: gridSource === "NONE" ? 0 : candidates[gridSource],
      candidates,
    } satisfies GridDiscount,
    offerPeriods,
    dayPack,
  };
}

export type DayPackHint =
  | { kind: "OFFER" }
  | { kind: "NEXT_DAY"; day: number; totalAtNextDay: number };

/**
 * Indication du calculateur pour un chien en garderie, offre active : avant
 * 5 jours, le forfait est signalé ; quand il ne manque qu'un jour pour
 * compléter un bloc, le prix du jour suivant est donné (4 jours : « le 5e jour
 * consécutif porte le total à 150 € »).
 */
export function getDayPackHint(dayPack: DayPackStatus, isPuppy: boolean): DayPackHint | null {
  if (!dayPack.applies || dayPack.days <= 0) return null;
  const nextDay = dayPack.days + 1;
  if (nextDay % DAY_PACK_DAYS === 0) {
    const blockPrice = DAY_PACK_PRICE + (isPuppy ? DAY_PACK_DAYS * YOUNG_ANIMAL_SURCHARGE : 0);
    return { kind: "NEXT_DAY", day: nextDay, totalAtNextDay: (nextDay / DAY_PACK_DAYS) * blockPrice };
  }
  return dayPack.days < DAY_PACK_DAYS ? { kind: "OFFER" } : null;
}

/** Répartit un montant en centimes au prorata, le reste sur la dernière part non nulle. */
function allocateCents(totalCents: number, weights: number[]) {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  if (totalCents <= 0 || weightTotal <= 0) return weights.map(() => 0);
  const lastIndex = weights.reduce((last, weight, index) => weight > 0 ? index : last, -1);
  let allocated = 0;
  return weights.map((weight, index) => {
    const cents = index === lastIndex ? totalCents - allocated : Math.round(totalCents * weight / weightTotal);
    allocated += cents;
    return cents / 100;
  });
}
