import { resolveBookingTotal, type BookingDiscountSource } from "@/lib/booking-discounts";
import { parisAppointment } from "@/lib/booking-dates";
import {
  calculateBookingPrice,
  extendBookingDates,
  getExtraNightDates,
  getExtraNightDiscount,
  type ExtraNightSide,
  type Species,
} from "@/lib/pricing";

// Nuit supplémentaire (hébergement, un seul animal). Règles et machine d'états
// sans accès direct à la base ni à Stripe : la base, la passerelle de paiement
// et la disponibilité sont injectées (voir extra-night-server.ts), ce qui rend
// chaque cas testable sans réseau.
//
// Prix : une seule source, calculateBookingPrice sur les dates prolongées puis
// resolveBookingTotal avec la remise de la nuit en candidat du non-cumul.
// L'écart exclut toujours le supplément de dernière minute : il reste celui
// de la réservation d'origine, jamais facturé une deuxième fois.

export const EXTRA_NIGHT_TYPE = "extra_night";
export const EXTRA_NIGHT_SIDES = ["BEFORE", "AFTER"] as const satisfies readonly ExtraNightSide[];
export const EXTRA_NIGHT_CHECKOUT_MINUTES = 30;

/** Réglage serveur NUIT_SUPPLEMENTAIRE_ACTIVE : absent ou autre que "true" = désactivé. */
export function isExtraNightEnabled(env: Record<string, string | undefined> = process.env) {
  return env.NUIT_SUPPLEMENTAIRE_ACTIVE === "true";
}

export const isExtraNightSide = (value: unknown): value is ExtraNightSide =>
  value === "BEFORE" || value === "AFTER";

export const isExtraNightMetadata = (metadata: Record<string, string> | null | undefined) =>
  metadata?.type === EXTRA_NIGHT_TYPE;

export const extraNightCheckoutKey = (extraNightId: string, attempt: number) =>
  `extra-night:${extraNightId}:${attempt}`;

export const extraNightPath = (bookingId: string) =>
  `/dashboard/bookings/${encodeURIComponent(bookingId)}/nuit-supplementaire`;

const toCents = (amount: number) => Math.round(amount * 100);

export type ExtraNightPet = {
  id: string;
  species: Species;
  age?: number | null;
  birthDate?: Date | string | null;
};

// ---------------------------------------------------------------------------
// Devis
// ---------------------------------------------------------------------------

export type ExtraNightQuote = {
  side: ExtraNightSide;
  startDate: string;
  endDate: string;
  nightStart: string;
  nightEnd: string;
  // Prix de la nuit seule avant remise (suppléments compris) et remise de 20 %
  // sur son tarif de base.
  nightPriceCents: number;
  nightDiscountCents: number;
  // Totaux hors supplément de dernière minute.
  priceBeforeDiscountsCents: number;
  finalCents: number;
  discountSource: BookingDiscountSource;
  discountAmountCents: number;
};

/**
 * Garde d'origine prolongée d'une nuit : prix de toute la garde comparé aux
 * autres avantages, la remise de la nuit n'étant qu'un candidat parmi eux.
 * Null hors hébergement, si plusieurs animaux ou si le calcul est vide.
 */
export function quoteExtraNight(input: {
  serviceType: string;
  pets: ExtraNightPet[];
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  side: ExtraNightSide;
  isPremium: boolean;
  requestedAt?: Date;
}): ExtraNightQuote | null {
  if (input.serviceType !== "BOARDING" || input.pets.length !== 1) return null;
  const pet = input.pets[0];
  const base = {
    serviceType: input.serviceType,
    pets: input.pets,
    startTime: input.startTime ?? undefined,
    endTime: input.endTime ?? undefined,
    requestedAt: input.requestedAt,
  };
  const original = calculateBookingPrice({ ...base, startDate: input.startDate, endDate: input.endDate });
  const dates = extendBookingDates(input, input.side);
  const extended = calculateBookingPrice({ ...base, ...dates });
  if (original.quantity <= 0 || extended.quantity !== original.quantity + 1) return null;

  const nightDiscount = getExtraNightDiscount(pet.species);
  const resolved = resolveBookingTotal({ price: extended, isPremium: input.isPremium, extraNightDiscount: nightDiscount });
  return {
    side: input.side,
    ...dates,
    ...getExtraNightDates(input, input.side),
    nightPriceCents: toCents(extended.priceBeforeDiscounts) - toCents(original.priceBeforeDiscounts),
    nightDiscountCents: toCents(nightDiscount),
    priceBeforeDiscountsCents: toCents(resolved.selected.originalAmount),
    finalCents: toCents(resolved.selected.finalAmount),
    discountSource: resolved.selected.source,
    discountAmountCents: toCents(resolved.selected.discountAmount),
  };
}

/** N5 : une autre remise (longue durée) l'emporte sur celle de la nuit. */
export const isOtherDiscountBetter = (quote: Pick<ExtraNightQuote, "discountSource">) =>
  quote.discountSource !== "EXTRA_NIGHT";

/**
 * Tunnel : dates d'origine retrouvées depuis les dates prolongées envoyées
 * par le navigateur. Null si la garde d'origine serait vide.
 */
export function originalDatesFromExtended(input: { startDate: string; endDate: string }, side: ExtraNightSide) {
  const shift = (dateKey: string, days: number) => {
    const date = new Date(`${dateKey}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const original = side === "BEFORE"
    ? { startDate: shift(input.startDate, 1), endDate: input.endDate }
    : { startDate: input.startDate, endDate: shift(input.endDate, -1) };
  return original.startDate <= original.endDate ? original : null;
}

export type TunnelExtraNightPreview = {
  side: ExtraNightSide;
  startDate: string;
  endDate: string;
  nightStart: string;
  nightEnd: string;
  nightFullCents: number;
  nightCents: number;
  originalPeriods: number;
  // Totaux affichés, supplément de dernière minute compris (une seule fois).
  originalTotalCents: number;
  newTotalCents: number;
  otherDiscountBetter: boolean;
};

/**
 * Tunnel : aperçu d'un côté avant ajout. Même calcul que le serveur
 * (quoteExtraNight, puis resolveBookingTotal), sans code ni offre 1re
 * réservation : l'option n'est proposée qu'en leur absence. Null si le côté
 * commencerait dans le passé ou si le calcul est vide.
 */
export function previewTunnelExtraNight(input: {
  pet: ExtraNightPet;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  side: ExtraNightSide;
  isPremium: boolean;
  requestedAt: Date;
}): TunnelExtraNightPreview | null {
  const quote = quoteExtraNight({ ...input, serviceType: "BOARDING", pets: [input.pet] });
  if (!quote) return null;
  const start = parisAppointment(quote.startDate, input.startTime ?? null);
  if (!start || start <= input.requestedAt) return null;
  const base = {
    serviceType: "BOARDING",
    pets: [input.pet],
    startTime: input.startTime ?? undefined,
    endTime: input.endTime ?? undefined,
    requestedAt: input.requestedAt,
  };
  const original = calculateBookingPrice({ ...base, startDate: input.startDate, endDate: input.endDate });
  const extended = calculateBookingPrice({ ...base, startDate: quote.startDate, endDate: quote.endDate });
  return {
    side: quote.side,
    startDate: quote.startDate,
    endDate: quote.endDate,
    nightStart: quote.nightStart,
    nightEnd: quote.nightEnd,
    nightFullCents: quote.nightPriceCents,
    nightCents: quote.nightPriceCents - quote.nightDiscountCents,
    originalPeriods: original.quantity,
    originalTotalCents: toCents(resolveBookingTotal({ price: original, isPremium: input.isPremium }).finalTotal),
    newTotalCents: quote.finalCents + toCents(extended.lastMinuteFee),
    otherDiscountBetter: isOtherDiscountBetter(quote),
  };
}

/**
 * Création d'une demande avec la nuit cochée : remise de la nuit (en euros)
 * à passer à resolveBookingTotal, ou null si le choix n'est pas recevable
 * (réglage coupé, autre prestation, plusieurs animaux, garde d'origine vide).
 * Les dates reçues sont celles de la garde prolongée.
 */
export function getBookingExtraNightDiscount(input: {
  enabled: boolean;
  side: ExtraNightSide;
  serviceType: string;
  pets: ExtraNightPet[];
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  extendedQuantity: number;
  requestedAt: Date;
}) {
  if (!input.enabled || input.serviceType !== "BOARDING" || input.pets.length !== 1) return null;
  const original = originalDatesFromExtended(input, input.side);
  if (!original) return null;
  const originalPrice = calculateBookingPrice({
    serviceType: input.serviceType,
    pets: input.pets,
    ...original,
    startTime: input.startTime ?? undefined,
    endTime: input.endTime ?? undefined,
    requestedAt: input.requestedAt,
  });
  if (originalPrice.quantity <= 0 || originalPrice.quantity + 1 !== input.extendedQuantity) return null;
  return getExtraNightDiscount(input.pets[0].species);
}

// ---------------------------------------------------------------------------
// Proposition depuis l'e-mail (garde confirmée)
// ---------------------------------------------------------------------------

export type ExtraNightStatus = "AWAITING_PAYMENT" | "PAID" | "UNAVAILABLE" | "FAILED" | "ISOLATED";

export type ExtraNightBooking = {
  id: string;
  clientId: string;
  status: string;
  serviceType: string;
  paymentPlan: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  totalPrice: number;
  priceBeforeDiscounts: number | null;
  discountSource: string | null;
  discountAmount: number | null;
  pets: ExtraNightPet[];
  clientEmail: string;
  stripeCustomerId: string | null;
};

export type ExtraNightRecord = {
  id: string;
  bookingId: string;
  side: ExtraNightSide;
  status: ExtraNightStatus;
  originalStartDate: string;
  originalEndDate: string;
  newStartDate: string;
  newEndDate: string;
  originalTotalCents: number;
  newTotalCents: number;
  newPriceBeforeDiscountsCents: number;
  amountDueCents: number;
  discountSource: BookingDiscountSource;
  checkoutAttempt: number;
  checkoutExpiresAt: Date | null;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
};

export type ExtraNightIneligibility =
  | "DISABLED"
  | "NOT_FOUND"
  | "NOT_BOARDING"
  | "NOT_CONFIRMED"
  | "SEVERAL_PETS"
  | "OTHER_DISCOUNT"
  | "PRICE_CHANGED"
  | "STARTED"
  | "ALREADY_EXTENDED";

export type ExtraNightOption = {
  side: ExtraNightSide;
  available: boolean;
  quote: ExtraNightQuote;
  // Écart avec la garde payée, hors supplément de dernière minute.
  originalCents: number;
  newTotalCents: number;
  amountDueCents: number;
};

export type ExtraNightOffer =
  | { eligible: false; reason: ExtraNightIneligibility; record: ExtraNightRecord | null }
  | { eligible: true; options: ExtraNightOption[]; record: ExtraNightRecord | null };

export type ExtraNightDeps = {
  now?: Date;
  isPremium: (clientId: string) => Promise<boolean>;
  isNightFree: (booking: ExtraNightBooking, dates: { startDate: string; endDate: string }) => Promise<boolean>;
};

// Remises compatibles avec un recalcul fidèle : aucune remise, ou longue durée
// (recalculée sur les nouvelles dates). Codes, offre 1re réservation, Premium
// et offre semaine d'origine ne sont pas rejoués : pas de proposition.
const RECOMPUTABLE_SOURCES = new Set(["NONE", "LONG_STAY"]);

/** Montant payé hors supplément de dernière minute, figé à la création. */
const paidWithoutLastMinuteCents = (booking: ExtraNightBooking) =>
  toCents(booking.priceBeforeDiscounts ?? 0) - toCents(booking.discountAmount ?? 0);

function checkBooking(booking: ExtraNightBooking | null, now: Date): ExtraNightIneligibility | null {
  if (!booking) return "NOT_FOUND";
  if (booking.serviceType !== "BOARDING") return "NOT_BOARDING";
  if (booking.status !== "CONFIRMED") return "NOT_CONFIRMED";
  if (booking.pets.length !== 1) return "SEVERAL_PETS";
  if (booking.priceBeforeDiscounts === null || booking.discountAmount === null || !RECOMPUTABLE_SOURCES.has(booking.discountSource ?? "")) {
    return "OTHER_DISCOUNT";
  }
  const start = parisAppointment(booking.startDate, booking.startTime);
  if (!start || start <= now) return "STARTED";
  return null;
}

/**
 * Proposition en lecture seule : ouverture de la page ou du lien de l'e-mail.
 * Aucun appel Stripe, aucune écriture.
 */
export async function getExtraNightOffer(
  booking: ExtraNightBooking | null,
  record: ExtraNightRecord | null,
  deps: ExtraNightDeps,
  options: { enabled?: boolean } = {}
): Promise<ExtraNightOffer> {
  if (options.enabled === false) return { eligible: false, reason: "DISABLED", record };
  const now = deps.now ?? new Date();
  const refusal = checkBooking(booking, now);
  if (refusal || !booking) return { eligible: false, reason: refusal ?? "NOT_FOUND", record };
  if (record && (record.status === "PAID" || record.status === "ISOLATED" || record.status === "AWAITING_PAYMENT")) {
    return { eligible: false, reason: "ALREADY_EXTENDED", record };
  }

  const isPremium = await deps.isPremium(booking.clientId);
  const base = {
    serviceType: booking.serviceType,
    pets: booking.pets,
    startDate: booking.startDate,
    endDate: booking.endDate,
    startTime: booking.startTime,
    endTime: booking.endTime,
    isPremium,
    requestedAt: now,
  };
  // Le prix d'origine recalculé doit être celui de la réservation : sinon la
  // grille ou l'animal ont changé et l'écart ne serait pas fiable.
  const current = calculateBookingPrice({ ...base, startTime: base.startTime ?? undefined, endTime: base.endTime ?? undefined });
  if (toCents(current.priceBeforeDiscounts) !== toCents(booking.priceBeforeDiscounts ?? 0)) {
    return { eligible: false, reason: "PRICE_CHANGED", record };
  }

  const originalCents = paidWithoutLastMinuteCents(booking);
  const result: ExtraNightOption[] = [];
  for (const side of EXTRA_NIGHT_SIDES) {
    const quote = quoteExtraNight({ ...base, side });
    if (!quote) continue;
    const newStart = parisAppointment(quote.startDate, booking.startTime);
    const inFuture = Boolean(newStart && newStart > now);
    const available = inFuture && await deps.isNightFree(booking, { startDate: quote.startDate, endDate: quote.endDate });
    result.push({
      side,
      available,
      quote,
      originalCents,
      newTotalCents: quote.finalCents,
      amountDueCents: quote.finalCents - originalCents,
    });
  }
  if (result.length === 0) return { eligible: false, reason: "PRICE_CHANGED", record };
  return { eligible: true, options: result, record };
}

// ---------------------------------------------------------------------------
// Accord du client (POST connecté) : session Checkout ou isolement
// ---------------------------------------------------------------------------

export type CheckoutSessionView = {
  id: string;
  status: "open" | "complete" | "expired";
  url: string | null;
};

export type ExtraNightGateway = {
  createCheckoutSession: (input: {
    record: ExtraNightRecord;
    booking: ExtraNightBooking;
    expiresAt: Date;
    locale: string | null;
    returnUrl: string;
    idempotencyKey: string;
  }) => Promise<CheckoutSessionView>;
  retrieveCheckoutSession: (id: string) => Promise<CheckoutSessionView>;
  expireCheckoutSession: (id: string) => Promise<void>;
  // Lecture du paiement : montant autorisé et état (requires_capture,
  // succeeded, canceled…).
  retrievePaymentIntent: (id: string) => Promise<{ id: string; status: string; amount: number }>;
  // Capture idempotente : sans effet si le paiement est déjà capturé.
  capturePaymentIntent: (id: string, idempotencyKey: string) => Promise<void>;
  // Libère l'autorisation : aucun débit.
  cancelPaymentIntent: (id: string, idempotencyKey: string) => Promise<void>;
};

export type ExtraNightDraft = Omit<ExtraNightRecord, "id" | "status" | "checkoutAttempt" | "checkoutExpiresAt" | "stripeCheckoutSessionId" | "stripePaymentIntentId">;

export type ExtraNightRepository = {
  loadBooking: (bookingId: string) => Promise<ExtraNightBooking | null>;
  loadRecord: (bookingId: string) => Promise<ExtraNightRecord | null>;
  // Ouvre une nouvelle tentative : crée la ligne ou remplace une ligne
  // FAILED / UNAVAILABLE, ou incrémente la tentative d'une ligne en attente,
  // seulement si checkoutAttempt vaut encore expectedAttempt (requête
  // concurrente : aucune écriture). Renvoie la ligne relue.
  openAttempt: (input: {
    draft: ExtraNightDraft;
    expectedAttempt: number | null;
    expiresAt: Date;
    locale: string | null;
  }) => Promise<ExtraNightRecord | null>;
  saveCheckoutSession: (recordId: string, attempt: number, sessionId: string) => Promise<boolean>;
  // Isolement : statut ISOLATED, équipe alertée, aucun appel Stripe.
  isolate: (draft: ExtraNightDraft, reason: string, now: Date) => Promise<ExtraNightRecord>;
};

export type ExtraNightStartResult =
  | { kind: "REDIRECT"; url: string }
  | { kind: "PAYMENT_PENDING" }
  | { kind: "ISOLATED" }
  | { kind: "UNAVAILABLE" }
  | { kind: "ALREADY_PAID" }
  | { kind: "REFUSED"; reason: ExtraNightIneligibility };

const MINUTE_MS = 60_000;

function draftFor(booking: ExtraNightBooking, option: ExtraNightOption): ExtraNightDraft {
  return {
    bookingId: booking.id,
    side: option.side,
    originalStartDate: booking.startDate,
    originalEndDate: booking.endDate,
    newStartDate: option.quote.startDate,
    newEndDate: option.quote.endDate,
    originalTotalCents: option.originalCents,
    newTotalCents: option.newTotalCents,
    newPriceBeforeDiscountsCents: option.quote.priceBeforeDiscountsCents,
    amountDueCents: option.amountDueCents,
    discountSource: option.quote.discountSource,
  };
}

/**
 * Accord du client connecté, propriétaire de la réservation. Montant, dates
 * et place recalculés ici ; rien n'est lu depuis le navigateur sauf le côté.
 *
 * - Session encore ouverte du même côté : réutilisée (double clic).
 * - Session terminée sans résultat du webhook : « Paiement en cours de
 *   vérification », aucun second paiement.
 * - Écart nul ou négatif, ou plan acompte et solde : isolé pour l'équipe,
 *   aucun débit ni remboursement automatique.
 * - Sinon session Checkout à capture différée, une clé d'idempotence par
 *   tentative.
 */
export async function startExtraNightCheckout(
  input: { bookingId: string; userId: string; side: ExtraNightSide; locale: string | null; returnBaseUrl: string },
  deps: ExtraNightDeps & { repo: ExtraNightRepository; gateway: ExtraNightGateway; log?: (message: string, data: object) => void }
): Promise<ExtraNightStartResult> {
  const now = deps.now ?? new Date();
  const booking = await deps.repo.loadBooking(input.bookingId);
  if (!booking || booking.clientId !== input.userId) return { kind: "REFUSED", reason: "NOT_FOUND" };

  let record = await deps.repo.loadRecord(booking.id);
  if (record?.status === "PAID") return { kind: "ALREADY_PAID" };
  if (record?.status === "ISOLATED") return { kind: "ISOLATED" };

  if (record?.status === "AWAITING_PAYMENT" && record.stripeCheckoutSessionId) {
    const previous = await deps.gateway.retrieveCheckoutSession(record.stripeCheckoutSessionId);
    if (previous.status === "complete") return { kind: "PAYMENT_PENDING" };
    if (previous.status === "open") {
      if (record.side === input.side && previous.url) return { kind: "REDIRECT", url: previous.url };
      // Autre côté choisi : l'ancienne session ne doit plus être payable.
      // Si elle vient d'être payée, le webhook tranche : vérification en cours.
      await deps.gateway.expireCheckoutSession(previous.id);
      const after = await deps.gateway.retrieveCheckoutSession(previous.id);
      if (after.status === "complete") return { kind: "PAYMENT_PENDING" };
    }
  }

  const offer = await getExtraNightOffer(booking, record?.status === "AWAITING_PAYMENT" ? null : record, deps);
  if (!offer.eligible) return { kind: "REFUSED", reason: offer.reason };
  const option = offer.options.find((candidate) => candidate.side === input.side);
  if (!option) return { kind: "REFUSED", reason: "PRICE_CHANGED" };
  if (!option.available) return { kind: "UNAVAILABLE" };

  const draft = draftFor(booking, option);
  const isolation = option.amountDueCents <= 0
    ? "NEGATIVE_OR_ZERO_BALANCE"
    : booking.paymentPlan !== "FULL" ? "AUTHORIZED_BALANCE" : null;
  if (isolation) {
    await deps.repo.isolate(draft, isolation, now);
    (deps.log ?? console.warn)("[extra-night] extension isolée pour l'équipe", {
      bookingId: booking.id,
      side: input.side,
      reason: isolation,
      amountDueCents: option.amountDueCents,
    });
    return { kind: "ISOLATED" };
  }

  const expiresAt = new Date(now.getTime() + EXTRA_NIGHT_CHECKOUT_MINUTES * MINUTE_MS);
  // Gagnée par cette requête ou par une requête concurrente : même tentative,
  // donc même clé d'idempotence et même session Stripe.
  record = await deps.repo.openAttempt({
    draft,
    expectedAttempt: record ? record.checkoutAttempt : null,
    expiresAt,
    locale: input.locale,
  }) ?? await deps.repo.loadRecord(booking.id);
  if (!record || record.status !== "AWAITING_PAYMENT" || record.side !== input.side) return { kind: "PAYMENT_PENDING" };

  const session = await deps.gateway.createCheckoutSession({
    record,
    booking,
    expiresAt: record.checkoutExpiresAt ?? expiresAt,
    locale: input.locale,
    returnUrl: `${input.returnBaseUrl}${extraNightPath(booking.id)}`,
    idempotencyKey: extraNightCheckoutKey(record.id, record.checkoutAttempt),
  });
  if (session.status === "complete") return { kind: "PAYMENT_PENDING" };
  if (session.status !== "open" || !session.url) return { kind: "REFUSED", reason: "NOT_FOUND" };
  const saved = await deps.repo.saveCheckoutSession(record.id, record.checkoutAttempt, session.id);
  if (!saved) {
    await deps.gateway.expireCheckoutSession(session.id);
    return { kind: "PAYMENT_PENDING" };
  }
  return { kind: "REDIRECT", url: session.url };
}

// ---------------------------------------------------------------------------
// Webhook : autorisation reçue, puis place revérifiée, puis capture
// ---------------------------------------------------------------------------

export type ExtraNightSettlement =
  | "APPLIED"
  | "DUPLICATE"
  | "UNAVAILABLE"
  | "FAILED"
  | "ISOLATED"
  | "LATE_RELEASED"
  | "IGNORED";

export type ExtraNightLockedRepository = {
  loadRecordById: (id: string) => Promise<ExtraNightRecord | null>;
  loadBooking: (bookingId: string) => Promise<ExtraNightBooking | null>;
  // Applique les nouvelles dates et le nouveau total, statut PAID.
  applyExtension: (record: ExtraNightRecord, paymentIntentId: string, now: Date) => Promise<void>;
  // Statut final sans changer la réservation (N3 UNAVAILABLE, N4 FAILED).
  close: (recordId: string, status: "UNAVAILABLE" | "FAILED", paymentIntentId: string | null, now: Date) => Promise<void>;
  // Montant déjà débité sans extension possible : équipe alertée, aucun
  // remboursement automatique.
  isolatePaid: (recordId: string, reason: string, paymentIntentId: string, now: Date) => Promise<void>;
  // Lecture dans la transaction verrouillée.
  isNightFree: ExtraNightDeps["isNightFree"];
};

export type ExtraNightSettlementDeps = {
  now?: Date;
  gateway: ExtraNightGateway;
  // Verrou de la réservation (SELECT … FOR UPDATE) le temps de la décision.
  withLock: <T>(bookingId: string, fn: (repo: ExtraNightLockedRepository) => Promise<T>) => Promise<T>;
  log?: (message: string, data: object) => void;
};

/**
 * checkout.session.completed : le client a autorisé le complément. Sous le
 * verrou de la réservation : place revérifiée, capture, puis nouvelles dates.
 * Place reprise (N3) ou capture refusée (N4) : autorisation annulée, garde
 * d'origine intacte. Webhook répété : sans effet.
 */
export async function settleExtraNightCheckout(
  session: { id: string; metadata: Record<string, string> | null; paymentIntentId: string | null },
  deps: ExtraNightSettlementDeps
): Promise<ExtraNightSettlement> {
  if (!isExtraNightMetadata(session.metadata)) return "IGNORED";
  const recordId = session.metadata?.extraNightId;
  const bookingId = session.metadata?.bookingId;
  const paymentIntentId = session.paymentIntentId;
  if (!recordId || !bookingId || !paymentIntentId) return "IGNORED";
  const now = deps.now ?? new Date();
  const log = deps.log ?? console.warn;

  const outcome = await deps.withLock(bookingId, async (repo): Promise<ExtraNightSettlement> => {
    const record = await repo.loadRecordById(recordId);
    if (record?.stripePaymentIntentId === paymentIntentId && record.status !== "AWAITING_PAYMENT") return "DUPLICATE";
    if (!record || record.status !== "AWAITING_PAYMENT" || record.stripeCheckoutSessionId !== session.id) return "LATE_RELEASED";

    const intent = await deps.gateway.retrievePaymentIntent(paymentIntentId);
    // « succeeded » : capture déjà faite par un passage précédent interrompu.
    const captured = intent.status === "succeeded";
    if ((!captured && intent.status !== "requires_capture") || intent.amount !== record.amountDueCents) {
      if (captured) {
        await repo.isolatePaid(record.id, "AMOUNT_MISMATCH", paymentIntentId, now);
        return "ISOLATED";
      }
      await repo.close(record.id, "FAILED", paymentIntentId, now);
      return "FAILED";
    }

    const booking = await repo.loadBooking(bookingId);
    const unchanged = booking
      && booking.status === "CONFIRMED"
      && booking.startDate === record.originalStartDate
      && booking.endDate === record.originalEndDate;
    const free = unchanged && await repo.isNightFree(booking, { startDate: record.newStartDate, endDate: record.newEndDate });
    if (!free) {
      if (captured) {
        await repo.isolatePaid(record.id, unchanged ? "NIGHT_TAKEN_AFTER_CAPTURE" : "BOOKING_CHANGED_AFTER_CAPTURE", paymentIntentId, now);
        return "ISOLATED";
      }
      await repo.close(record.id, unchanged ? "UNAVAILABLE" : "FAILED", paymentIntentId, now);
      return unchanged ? "UNAVAILABLE" : "FAILED";
    }

    if (!captured) {
      try {
        await deps.gateway.capturePaymentIntent(paymentIntentId, `extra-night-capture:${paymentIntentId}`);
      } catch (error) {
        log("[extra-night] capture refusée", { recordId, error: String(error) });
        await repo.close(record.id, "FAILED", paymentIntentId, now);
        return "FAILED";
      }
    }
    await repo.applyExtension(record, paymentIntentId, now);
    return "APPLIED";
  });

  // Hors verrou : l'autorisation non capturée est libérée, aucun débit.
  if (outcome === "LATE_RELEASED" || outcome === "FAILED" || outcome === "UNAVAILABLE") {
    await deps.gateway.cancelPaymentIntent(paymentIntentId, `extra-night-cancel:${paymentIntentId}`);
  }
  if (outcome !== "APPLIED" && outcome !== "DUPLICATE") {
    log("[extra-night] extension non appliquée, garde d'origine conservée", { recordId, bookingId, outcome });
  }
  return outcome;
}

/** checkout.session.expired : tentative close, un nouvel essai reste possible. */
export async function expireExtraNightCheckout(
  session: { id: string; metadata: Record<string, string> | null },
  deps: { withLock: ExtraNightSettlementDeps["withLock"]; now?: Date }
) {
  if (!isExtraNightMetadata(session.metadata)) return "IGNORED" as const;
  const recordId = session.metadata?.extraNightId;
  const bookingId = session.metadata?.bookingId;
  if (!recordId || !bookingId) return "IGNORED" as const;
  return deps.withLock(bookingId, async (repo) => {
    const record = await repo.loadRecordById(recordId);
    if (!record || record.status !== "AWAITING_PAYMENT" || record.stripeCheckoutSessionId !== session.id) return "IGNORED" as const;
    await repo.close(record.id, "FAILED", null, deps.now ?? new Date());
    return "EXPIRED" as const;
  });
}

/**
 * E-mail de confirmation : un seul côté proposé (après de préférence),
 * libre, avec un complément à payer. Écart nul ou négatif : rien dans
 * l'e-mail, la page de la garde reste le seul accès.
 */
export function pickExtraNightEmailOption(offer: ExtraNightOffer) {
  if (!offer.eligible) return null;
  const usable = offer.options.filter((option) => option.available && option.amountDueCents > 0);
  return usable.find((option) => option.side === "AFTER") ?? usable[0] ?? null;
}
