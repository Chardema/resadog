/**
 * Modification par l'équipe des horaires d'une garderie confirmée (écran G3).
 *
 * Le prix est recalculé avec les règles du site (seuil de 10 h, tarif 24 h,
 * remises de grille, dernière minute) à la date de la demande (`createdAt`).
 * - écart nul : horaires changés tout de suite (APPLY) ;
 * - écart positif : modification proposée, appliquée seulement quand le client
 *   a payé l'écart dans son espace (PROPOSE, voir day-care-hours-gap.ts) ;
 * - écart négatif ou non calculable : refus, les horaires ne changent pas, et
 *   le message propose une issue (horaires au même prix, ou appel au client).
 * Rien ne touche à l'argent ici (ni encaissement, ni remboursement, ni Stripe).
 */

import { calculateBookingPrice, isValidDayCareSchedule, type Species } from "@/lib/pricing";
import type { DiscountSource } from "@/lib/offers";
import type { DayCareHoursChangedEmailInput } from "@/lib/email";

export const DAY_CARE_HOURS_EDITABLE_STATUSES = ["CONFIRMED"] as const;
export const DAY_CARE_HOURS_NOTE_MAX_LENGTH = 500;
const PRICE_CHANGE_WAY_OUT = "Il n’est pas encore possible ici. Choisissez des horaires au même prix, ou appelez le client.";

/** Refus d'un écart non nul : « Ce changement modifie le prix (+10 €). … ». */
export function priceChangeRefusal(gap: number | null) {
  return gap === null
    ? `Ce changement peut modifier le prix (remise liée au client : l’écart exact n’est pas calculable automatiquement). ${PRICE_CHANGE_WAY_OUT}`
    : `Ce changement modifie le prix (${formatSignedEuros(gap)}). ${PRICE_CHANGE_WAY_OUT}`;
}

// Remises recalculées par la grille elle-même : le nouveau total est exact.
const GRID_DISCOUNT_SOURCES: (DiscountSource | null | undefined)[] = [null, undefined, "NONE", "LONG_STAY", "WEEKDAY", "DAY_PACK"];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export type DayCareHoursBooking = {
  serviceType: string;
  status: string;
  createdAt: Date;
  startDate: Date;
  endDate: Date;
  startTime?: string | null;
  endTime?: string | null;
  totalPrice: number;
  discountSource?: DiscountSource | null;
  pets: { id: string; species: Species; age?: number | null; birthDate?: Date | string | null }[];
};

export type DayCareHoursAction = "APPLY" | "PROPOSE" | "REFUSE";

export type DayCareHoursSlot = { startTime: string; endTime: string; total: number | null };

export type DayCareHoursPlan =
  | {
      ok: true;
      before: DayCareHoursSlot & { total: number };
      after: DayCareHoursSlot;
      // Nouveau total − total d'origine, en euros ; null si non calculable.
      gap: number | null;
      // APPLY : écart nul, horaires changés tout de suite. PROPOSE : écart
      // positif, à payer par le client. REFUSE : rien ne change.
      action: DayCareHoursAction;
      allowed: boolean;
      refusal?: string;
    }
  | {
      ok: false;
      code: "NOT_DAY_CARE" | "NOT_CONFIRMED" | "INVALID_HOURS" | "UNCHANGED" | "MISSING_DATA";
      error: string;
    };

const toCents = (amount: number) => Math.round(amount * 100);
const toDateKey = (date: Date) => date.toISOString().slice(0, 10);

export const formatEuros = (amount: number) =>
  `${amount.toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}\u00a0€`;

export const formatSignedEuros = (amount: number) =>
  `${amount > 0 ? "+" : amount < 0 ? "−" : ""}${formatEuros(Math.abs(amount))}`;

function priceFor(booking: DayCareHoursBooking, startTime: string, endTime: string) {
  return calculateBookingPrice({
    serviceType: booking.serviceType,
    pets: booking.pets,
    startDate: toDateKey(booking.startDate),
    endDate: toDateKey(booking.endDate),
    startTime,
    endTime,
    requestedAt: booking.createdAt,
  });
}

export function planDayCareHoursChange(
  booking: DayCareHoursBooking,
  input: { startTime: string; endTime: string }
): DayCareHoursPlan {
  if (booking.serviceType !== "DAY_CARE") {
    return { ok: false, code: "NOT_DAY_CARE", error: "Seuls les horaires d’une garderie se modifient ici." };
  }
  if (!(DAY_CARE_HOURS_EDITABLE_STATUSES as readonly string[]).includes(booking.status)) {
    return { ok: false, code: "NOT_CONFIRMED", error: "Seule une garderie confirmée peut changer d’horaires." };
  }
  if (
    !TIME_PATTERN.test(input.startTime)
    || !TIME_PATTERN.test(input.endTime)
    || !isValidDayCareSchedule({ startDate: toDateKey(booking.startDate), endDate: toDateKey(booking.endDate), startTime: input.startTime, endTime: input.endTime })
  ) {
    return { ok: false, code: "INVALID_HOURS", error: "La garderie se termine le même jour : la reprise doit être après le dépôt, avant minuit." };
  }
  if (booking.pets.length === 0 || !booking.startTime || !booking.endTime) {
    return { ok: false, code: "MISSING_DATA", error: "Animaux ou horaires d’origine manquants : le prix ne peut pas être recalculé." };
  }
  if (input.startTime === booking.startTime && input.endTime === booking.endTime) {
    return { ok: false, code: "UNCHANGED", error: "Ces horaires sont déjà ceux de la réservation." };
  }

  const beforePrice = priceFor(booking, booking.startTime, booking.endTime);
  const afterPrice = priceFor(booking, input.startTime, input.endTime);
  const sameGrossPrice = toCents(beforePrice.priceBeforeDiscounts) === toCents(afterPrice.priceBeforeDiscounts)
    && toCents(beforePrice.lastMinuteFee) === toCents(afterPrice.lastMinuteFee)
    && toCents(beforePrice.total) === toCents(afterPrice.total);
  // Remise de grille seulement et prix d'origine retrouvé : le nouveau total est fiable.
  const reproducible = GRID_DISCOUNT_SOURCES.includes(booking.discountSource)
    && toCents(beforePrice.total) === toCents(booking.totalPrice);
  const newTotal = sameGrossPrice ? booking.totalPrice : reproducible ? afterPrice.total : null;
  const gap = newTotal === null ? null : (toCents(newTotal) - toCents(booking.totalPrice)) / 100;
  const action: DayCareHoursAction = gap === 0 ? "APPLY" : gap !== null && gap > 0 ? "PROPOSE" : "REFUSE";

  return {
    ok: true,
    before: { startTime: booking.startTime, endTime: booking.endTime, total: booking.totalPrice },
    after: { startTime: input.startTime, endTime: input.endTime, total: newTotal },
    gap,
    action,
    allowed: action !== "REFUSE",
    ...(action !== "REFUSE" ? {} : { refusal: priceChangeRefusal(gap) }),
  };
}

export type DayCareHoursChangeTrace = {
  previousStartTime: string;
  previousEndTime: string;
  newStartTime: string;
  newEndTime: string;
  previousTotal: number;
  newTotal: number;
  clientNote?: string | null;
};

/** Contenu de l'e-mail d'horaires, repris de la trace (premier envoi et renvoi). */
export function hoursChangeEmailInput(
  booking: { startDate: Date; endDate: Date; client: { name: string | null }; pets: { name: string }[] },
  change: DayCareHoursChangeTrace
): DayCareHoursChangedEmailInput {
  return {
    clientName: booking.client.name || "",
    petName: booking.pets.map((pet) => pet.name).join(", "),
    startDate: toDateKey(booking.startDate),
    endDate: toDateKey(booking.endDate),
    before: { startTime: change.previousStartTime, endTime: change.previousEndTime, total: change.previousTotal },
    after: { startTime: change.newStartTime, endTime: change.newEndTime, total: change.newTotal },
    note: change.clientNote || null,
  };
}
