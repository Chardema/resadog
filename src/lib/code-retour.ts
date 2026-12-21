// Code de retour en hébergement : règles pures, sans base de données (testées
// seules). Aucun code n'est créé ni envoyé par le site : seuls la validation
// et le calcul sont faits ici.
//
// Calcul sur une seule nuit d'hébergement, en centimes, options et
// suppléments exclus :
// 1. remise hébergement de 10 % si elle est déjà acquise (remise longue durée) ;
// 2. code : 10 % du restant de cette nuit ;
// 3. crédit de parrainage en dernier, seulement au-dessus de 30 € sur cette
//    nuit ; le reliquat garde son échéance initiale.
// Le prix de la nuit n'est jamais relevé à 30 € : sous ce plancher, aucun
// crédit n'est débité et le cas est signalé « à trancher » (deux simulations
// distinctes, voir computeReturnCodeNight).

import { CAT_24_HOUR_RATE, DOG_24_HOUR_RATE } from "@/lib/pricing";
import type { GridDiscountSource } from "@/lib/offers";

export const RETURN_CODE_RATE = 0.1;
// Remise hébergement de 10 % déjà acquise : la remise longue durée.
export const RETURN_CODE_INITIAL_RATE = 0.1;
export const RETURN_CODE_CREDIT_FLOOR_CENTS = 3000;
export const RETURN_CODE_VALIDITY_DAYS = 30;
export const RETURN_CODE_INACTIVITY_MONTHS = 3;
export const RETURN_CODE_SERVICE = "BOARDING";
// Paiement : le code ou le crédit prévu n'est plus disponible (autre demande,
// autre onglet). Aucune session n'est ouverte.
export const RETURN_CODE_LOST_CODE = "RETURN_CODE_LOST";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Réglage serveur CODE_RETOUR_ACTIF : absent ou autre que "true" = désactivé. */
export function isReturnCodeEnabled(env: Record<string, string | undefined> = process.env) {
  return env.CODE_RETOUR_ACTIF === "true";
}

/** Échéance du code : 30 jours à compter de l'envoi, à la minute près. */
export function getReturnCodeExpiry(sentAt: Date) {
  return new Date(sentAt.getTime() + RETURN_CODE_VALIDITY_DAYS * DAY_MS);
}

export function normalizeReturnCode(code: string) {
  return code.trim().toUpperCase();
}

/** Prix d'une nuit sans option ni supplément, selon l'espèce (centimes). */
export function getReturnCodeNightCents(species: string) {
  return (species === "CAT" ? CAT_24_HOUR_RATE : DOG_24_HOUR_RATE) * 100;
}

const tenPercent = (cents: number) => Math.round(cents / 10);

export type ReturnCodeNight = {
  nightCents: number;
  initialDiscountCents: number;
  afterInitialCents: number;
  codeDiscountCents: number;
  afterCodeCents: number;
  creditUsedCents: number;
  creditRemainingCents: number;
  // Prix appliqué à la nuit (simulation A) : jamais relevé.
  finalNightCents: number;
  // Nuit sous 30 € après le code : cas à trancher avant activation.
  floorToDecide: boolean;
  // Simulation B (minimum absolu évoqué par le brouillon), affichée à l'équipe
  // seulement, jamais appliquée.
  floorSimulationCents: number;
};

export function computeReturnCodeNight(input: {
  nightCents: number;
  initialDiscount: boolean;
  creditCents: number;
}): ReturnCodeNight {
  const nightCents = Math.max(0, Math.round(input.nightCents));
  const initialDiscountCents = input.initialDiscount ? tenPercent(nightCents) : 0;
  const afterInitialCents = nightCents - initialDiscountCents;
  const codeDiscountCents = tenPercent(afterInitialCents);
  const afterCodeCents = afterInitialCents - codeDiscountCents;
  const creditCents = Math.max(0, Math.round(input.creditCents));
  const creditUsedCents = Math.min(creditCents, Math.max(0, afterCodeCents - RETURN_CODE_CREDIT_FLOOR_CENTS));
  return {
    nightCents,
    initialDiscountCents,
    afterInitialCents,
    codeDiscountCents,
    afterCodeCents,
    creditUsedCents,
    creditRemainingCents: creditCents - creditUsedCents,
    finalNightCents: afterCodeCents - creditUsedCents,
    floorToDecide: afterCodeCents < RETURN_CODE_CREDIT_FLOOR_CENTS,
    floorSimulationCents: Math.max(afterCodeCents, RETURN_CODE_CREDIT_FLOOR_CENTS),
  };
}

// --- Éligibilité ------------------------------------------------------------------

export type ReturnCodeRecord = {
  id: string;
  code: string;
  userId: string;
  emailKey: string;
  sentAt: Date;
  expiresAt: Date;
};

// Raisons internes (journal, tests). Le client ne voit que C3, sans détail.
export type ReturnCodeRefusal =
  | "UNKNOWN"
  | "OTHER_CLIENT"
  | "EXPIRED"
  | "USED"
  | "SERVICE"
  | "PETS"
  | "FIRST_VISIT"
  | "RECENT_BOOKING";

/** sentAt moins 3 mois calendaires (UTC). */
export function getInactivityStart(sentAt: Date) {
  const start = new Date(sentAt.getTime());
  start.setUTCMonth(start.getUTCMonth() - RETURN_CODE_INACTIVITY_MONTHS);
  return start;
}

/**
 * Bénéficiaire identifié côté serveur : le code du client (compte ou e-mail
 * normalisé, ownsCode), non expiré, jamais utilisé, client existant (au moins
 * une réservation consommante avant l'envoi, comptes liés compris) sans
 * réservation dans les 3 mois précédant l'envoi. consumingBookings : historique
 * déjà filtré par isConsumingBooking. serviceType et petCount absents :
 * contrôles de la demande laissés à l'appelant (simulation sans demande).
 */
export function checkReturnCodeEligibility(input: {
  code: ReturnCodeRecord | null;
  ownsCode: boolean;
  consumingBookings: { id: string; createdAt: Date }[];
  used: boolean;
  now: Date;
  serviceType?: string;
  petCount?: number;
  excludeBookingId?: string;
}): { ok: true } | { ok: false; reason: ReturnCodeRefusal } {
  const { code } = input;
  if (!code) return { ok: false, reason: "UNKNOWN" };
  if (!input.ownsCode) return { ok: false, reason: "OTHER_CLIENT" };
  if (input.now.getTime() >= code.expiresAt.getTime()) return { ok: false, reason: "EXPIRED" };
  if (input.used) return { ok: false, reason: "USED" };
  if (input.serviceType !== undefined && input.serviceType !== RETURN_CODE_SERVICE) return { ok: false, reason: "SERVICE" };
  if (input.petCount !== undefined && input.petCount !== 1) return { ok: false, reason: "PETS" };

  const before = input.consumingBookings.filter((entry) => (
    entry.id !== input.excludeBookingId
    && entry.createdAt.getTime() < code.sentAt.getTime()
  ));
  if (before.length === 0) return { ok: false, reason: "FIRST_VISIT" };
  const inactivityStart = getInactivityStart(code.sentAt).getTime();
  if (before.some((entry) => entry.createdAt.getTime() >= inactivityStart)) return { ok: false, reason: "RECENT_BOOKING" };
  return { ok: true };
}

// --- Crédit de parrainage ------------------------------------------------------------

export type ReturnCodeCredit = {
  couponId: string;
  // Montant encore disponible (0 : crédit entièrement utilisé).
  remainingCents: number;
  expiresAt: Date;
};

/**
 * Crédit appliqué : le disponible qui expire le premier. staleUse : utilisation
 * précédente libérable (sa réservation ne consomme plus), dont le crédit est
 * rendu avant le calcul.
 */
export function pickReturnCodeCredit(
  credits: ReturnCodeCredit[],
  now: Date,
  staleUse?: { creditCouponId: string | null; creditUsedCents: number } | null
) {
  return credits
    .map((credit) => ({
      ...credit,
      remainingCents: credit.remainingCents
        + (staleUse && staleUse.creditCouponId === credit.couponId ? staleUse.creditUsedCents : 0),
    }))
    .filter((credit) => credit.remainingCents > 0 && now.getTime() < credit.expiresAt.getTime())
    .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())[0] ?? null;
}

// --- Candidat du non-cumul -------------------------------------------------------------

export type ReturnCodePrice = {
  priceBeforeDiscounts: number;
  total: number;
  lastMinuteFee: number;
  gridDiscount: { source: GridDiscountSource | "NONE" };
};

const toCents = (amount: number) => Math.round(Math.max(0, amount) * 100);

/**
 * Candidat RETURN_CODE pour selectBestBookingDiscount : prix de la demande
 * (remise longue durée comprise si acquise, hors dernière minute) moins la
 * remise du code sur une nuit. Le crédit est comparé à part : il n'est
 * débité que si le code est retenu.
 */
export function getReturnCodeCandidate(input: {
  price: ReturnCodePrice;
  species: string;
  creditCents: number;
}) {
  const initialDiscount = input.price.gridDiscount.source === "LONG_STAY";
  const night = computeReturnCodeNight({
    nightCents: getReturnCodeNightCents(input.species),
    initialDiscount,
    creditCents: input.creditCents,
  });
  const baseCents = initialDiscount
    ? toCents(input.price.total) - toCents(input.price.lastMinuteFee)
    : toCents(input.price.priceBeforeDiscounts);
  return {
    night,
    finalAmount: (baseCents - night.codeDiscountCents) / 100,
    creditUsedCents: night.creditUsedCents,
  };
}

// Calcul enregistré sur la demande (Booking.returnCodePlan) et relu au
// paiement et à l'acceptation.
export type ReturnCodePlan = {
  returnCodeId: string;
  code: string;
  codeExpiresAt: string;
  nightCents: number;
  initialDiscountCents: number;
  codeDiscountCents: number;
  creditCouponId: string | null;
  creditUsedCents: number;
  creditRemainingCents: number;
  creditExpiresAt: string | null;
  floorToDecide: boolean;
  floorSimulationCents: number;
};

export function parseReturnCodePlan(value: unknown): ReturnCodePlan | null {
  if (!value || typeof value !== "object") return null;
  const plan = value as Partial<ReturnCodePlan>;
  if (typeof plan.returnCodeId !== "string" || typeof plan.code !== "string") return null;
  if (typeof plan.codeDiscountCents !== "number" || typeof plan.creditUsedCents !== "number") return null;
  return plan as ReturnCodePlan;
}

const euros = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/**
 * Note pour l'équipe (demande et journal) quand la nuit passe sous 30 € :
 * simulation A appliquée, simulation B affichée seulement.
 */
export function getReturnCodeFloorNote(plan: Pick<ReturnCodePlan, "floorToDecide" | "nightCents" | "codeDiscountCents" | "initialDiscountCents" | "floorSimulationCents">) {
  if (!plan.floorToDecide) return null;
  const applied = plan.nightCents - plan.initialDiscountCents - plan.codeDiscountCents;
  return `Code de retour, plancher à trancher : nuit à ${euros(applied)} € appliquée (simulation A, aucun crédit débité), ${euros(plan.floorSimulationCents)} € avec minimum absolu (simulation B, non appliquée).`;
}
