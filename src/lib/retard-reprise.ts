// Retard à la reprise (garderie et hébergement) : règles pures, sans base de
// données (testées seules).
//
// 15 minutes gratuites après l'heure de reprise confirmée, puis 5 € par heure
// commencée, dans la limite de 45 € (chien) ou 35 € (chat) par reprise. Un
// seul supplément par reprise, quel que soit le nombre d'animaux ; chien et
// chat repris ensemble : 45 € au total. Le temps compté est le temps
// réellement écoulé, y compris à minuit et au changement d'heure.
//
// Les réservations d'un même client reprises ensemble, en garderie comme en
// hébergement (un seul lieu), forment une reprise commune : elles partagent ce
// supplément et ce plafond, même après un report de date.
//
// Aucun débit à la saisie : l'équipe voit le calcul, puis offre ou valide.

import { buildDateRange, getTodayDateKey, isCompleteDateKey, parisAppointment } from "@/lib/booking-dates";

export const LATE_PICKUP_FREE_MINUTES = 15;
export const LATE_PICKUP_HOUR_CENTS = 500;
export const LATE_PICKUP_CAP_CENTS = { DOG: 4500, CAT: 3500, MIXED: 4500 } as const;
export const LATE_PICKUP_SERVICES = ["BOARDING", "DAY_CARE"];

// CGV et règles de reprise : version publiée seulement avec le réglage. Mettre
// la date à jour le jour de l'activation, après relecture (avec le libellé
// ci-dessous et l'archive docs/legal/). Un accord d'une version antérieure
// n'ouvre jamais droit au barème.
export const LATE_PICKUP_LEGAL_DOCUMENT_VERSION = "2026-12-24";
export const LATE_PICKUP_LEGAL_DOCUMENT_VERSION_LABEL = "24 décembre 2026";

// Demande ou paiement sans la case du retard : rien n'est créé ni débité.
export const LATE_PICKUP_CONSENT_REQUIRED_CODE = "LATE_PICKUP_CONSENT_REQUIRED";
export const LATE_PICKUP_CLAUSE_ANCHOR = "article-3-bis";

export type LatePickupCap = keyof typeof LATE_PICKUP_CAP_CENTS;

/** Réglage serveur RETARD_REPRISE_ACTIF : absent ou autre que "true" = désactivé. */
export function isLatePickupEnabled(env: Record<string, string | undefined> = process.env) {
  return env.RETARD_REPRISE_ACTIF === "true";
}

export const isLatePickupService = (serviceType: string) => LATE_PICKUP_SERVICES.includes(serviceType);

/** Plafond applicable : chien, chat, ou chien et chat ensemble. Null sans animal connu. */
export function getLatePickupCap(pets: ReadonlyArray<{ species: string }>): LatePickupCap | null {
  const dog = pets.some((pet) => pet.species === "DOG");
  const cat = pets.some((pet) => pet.species === "CAT");
  if (dog && cat) return "MIXED";
  return dog ? "DOG" : cat ? "CAT" : null;
}

/** Version de l'accord connue et ouvrant droit au barème. Absente ou douteuse : non. */
export const isLatePickupLegalVersion = (version: string | null | undefined) =>
  Boolean(version && isCompleteDateKey(version) && version >= LATE_PICKUP_LEGAL_DOCUMENT_VERSION);

export type LatePickupCalculation = {
  lateMinutes: number;
  billableMinutes: number;
  startedHours: number;
  grossCents: number;
  capCents: number;
  amountCents: number;
  capped: boolean;
};

export function calculateLatePickup(expectedAt: Date, actualAt: Date, cap: LatePickupCap): LatePickupCalculation {
  const lateMinutes = Math.max(0, Math.floor((actualAt.getTime() - expectedAt.getTime()) / 60_000));
  const billableMinutes = Math.max(0, lateMinutes - LATE_PICKUP_FREE_MINUTES);
  const startedHours = Math.ceil(billableMinutes / 60);
  const grossCents = startedHours * LATE_PICKUP_HOUR_CENTS;
  const capCents = LATE_PICKUP_CAP_CENTS[cap];
  return {
    lateMinutes,
    billableMinutes,
    startedHours,
    grossCents,
    capCents,
    amountCents: Math.min(grossCents, capCents),
    capped: grossCents > capCents,
  };
}

export type LatePickupPeriod = { expectedAt: Date; actualAt: Date };

/** Deux périodes de retard qui se recouvrent : l'animal n'a pas pu être repris entre les deux. */
export const isOverlappingPickup = (a: LatePickupPeriod, b: LatePickupPeriod) =>
  a.expectedAt <= b.actualAt && b.expectedAt <= a.actualAt;

/**
 * Même reprise réelle pour deux réservations d'un client : même jour de
 * référence à Paris (report compris) ou périodes de retard qui se recouvrent.
 */
export const isSamePickup = (a: LatePickupPeriod, b: LatePickupPeriod) =>
  getTodayDateKey(a.expectedAt) === getTodayDateKey(b.expectedAt) || isOverlappingPickup(a, b);

export type SharedLatePickupFee = { cap: LatePickupCap; status: string; amountCents: number };

/**
 * Part restant due quand la même reprise a déjà une décision sur une autre
 * réservation : le supplément commun, plafonné, moins ce qui est débité ou en
 * cours. Un supplément offert vaut pour toute la reprise. Le montant ne dépasse
 * jamais le plafond accepté pour cette réservation.
 */
export function shareLatePickup(calculation: LatePickupCalculation, cap: LatePickupCap, others: readonly SharedLatePickupFee[]) {
  const alone = { ...calculation, cap, alreadyCents: 0, alreadyWaived: false };
  if (!calculation.amountCents) return alone;
  if (others.some(({ status }) => status === "WAIVED")) return { ...alone, amountCents: 0, alreadyWaived: true };
  const active = others.filter(({ status }) => status === "PROCESSING" || status === "CHARGED");
  const alreadyCents = active.reduce((total, { amountCents }) => total + amountCents, 0);
  const sharedCap = active.every((fee) => fee.cap === cap) ? cap : "MIXED";
  const capCents = LATE_PICKUP_CAP_CENTS[sharedCap];
  const remainingCents = Math.max(0, Math.min(calculation.grossCents, capCents) - alreadyCents);
  // Le plafond de cette réservation suffit à expliquer le montant.
  if (remainingCents >= calculation.amountCents) return alone;
  return { ...calculation, cap: sharedCap, capCents, capped: calculation.grossCents > capCents, amountCents: remainingCents, alreadyCents, alreadyWaived: false };
}

type PickupBooking = { serviceType: string; startDate: Date; endDate: Date; endTime?: string | null };

const dateKey = (date: Date) => date.toISOString().slice(0, 10);

/** Reprises d'une réservation : chaque jour en garderie, la sortie en hébergement. */
export function getLatePickupDates(booking: Pick<PickupBooking, "serviceType" | "startDate" | "endDate">) {
  if (!isLatePickupService(booking.serviceType)) return [];
  if (booking.serviceType === "BOARDING") return [dateKey(booking.endDate)];
  return buildDateRange(dateKey(booking.startDate), dateKey(booking.endDate));
}

export type LatePickupInput = {
  // Reprise concernée (AAAA-MM-JJ) : une par jour de garderie.
  pickupDate: string;
  actualDate: string;
  actualTime: string;
  // Report convenu avec le client, ou fin d'une période déjà réglée : remplace
  // l'horaire de référence. Un simple avertissement ne le change pas.
  agreedDate?: string | null;
  agreedTime?: string | null;
};

const REVIEW = "Calcul suspendu, à examiner.";

// Heure de Paris qui existe deux fois (passage à l'heure d'hiver).
function isAmbiguousParisTime(at: Date) {
  const wall = (instant: number) =>
    new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(instant);
  return [-3_600_000, 3_600_000].some((shift) => wall(at.getTime() + shift) === wall(at.getTime()));
}

/**
 * Horaires de référence et réel d'une reprise. Toute heure manquante, impossible
 * ou incohérente suspend le calcul : jamais de montant par défaut.
 */
export function resolveLatePickupTimes(
  booking: PickupBooking,
  input: LatePickupInput,
  now: Date
): { expectedAt: Date; actualAt: Date; expectedDate: string; expectedTime: string } | { error: string } {
  if (!getLatePickupDates(booking).includes(input.pickupDate)) {
    return { error: "Cette date n’est pas une reprise de cette réservation." };
  }
  const plannedAt = parisAppointment(input.pickupDate, booking.endTime);
  if (!plannedAt || !booking.endTime) return { error: `${REVIEW} Heure de reprise confirmée manquante.` };

  const hasAgreement = Boolean(input.agreedDate || input.agreedTime);
  const expectedDate = hasAgreement ? input.agreedDate || input.pickupDate : input.pickupDate;
  const expectedTime = hasAgreement ? input.agreedTime || "" : booking.endTime;
  const expectedAt = parisAppointment(expectedDate, expectedTime);
  if (!expectedAt) return { error: `${REVIEW} L’horaire convenu est incomplet.` };
  if (expectedAt < plannedAt) return { error: `${REVIEW} L’horaire convenu précède l’heure de reprise confirmée.` };

  const actualAt = parisAppointment(input.actualDate, input.actualTime);
  if (!actualAt) return { error: "Saisissez la date et l’heure réelles de reprise." };
  if (actualAt > now) return { error: "L’heure réelle de reprise est dans le futur." };
  if (isAmbiguousParisTime(expectedAt) || isAmbiguousParisTime(actualAt)) {
    return { error: `${REVIEW} Cette heure existe deux fois cette nuit-là (changement d’heure).` };
  }
  return { expectedAt, actualAt, expectedDate, expectedTime };
}
