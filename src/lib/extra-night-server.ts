import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import type { BookingDiscountSource } from "@prisma/client";
import { getAvailabilityRequest } from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { prisma } from "@/lib/db/prisma";
import {
  EXTRA_NIGHT_TYPE,
  expireExtraNightCheckout,
  getExtraNightOffer,
  extraNightPath,
  isExtraNightEnabled,
  isOtherDiscountBetter,
  pickExtraNightEmailOption,
  settleExtraNightCheckout,
  startExtraNightCheckout,
  type ExtraNightBooking,
  type ExtraNightDeps,
  type ExtraNightDraft,
  type ExtraNightGateway,
  type ExtraNightLockedRepository,
  type ExtraNightRecord,
  type ExtraNightRepository,
  type ExtraNightStatus,
} from "@/lib/extra-night";
import { buildExtraNightEmailBlock, type ExtraNightEmailBlock } from "@/lib/extra-night-texts";
import type { ExtraNightSide } from "@/lib/pricing";
import { stripe } from "@/lib/stripe/config";

// Nuit supplémentaire : branchements de la base (Prisma) et de Stripe sur les
// règles de extra-night.ts. Jamais appelé si NUIT_SUPPLEMENTAIRE_ACTIVE est
// absent : la table BookingExtraNight n'est alors jamais lue.

type Db = Prisma.TransactionClient;

const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const keyToDate = (key: string) => new Date(`${key}T00:00:00.000Z`);
const euros = (cents: number) => Math.round(cents) / 100;

const bookingSelect = {
  id: true,
  clientId: true,
  status: true,
  serviceType: true,
  paymentPlan: true,
  startDate: true,
  endDate: true,
  startTime: true,
  endTime: true,
  totalPrice: true,
  priceBeforeDiscounts: true,
  discountSource: true,
  discountAmount: true,
  depositAmount: true,
  notes: true,
  pets: { select: { id: true, name: true, species: true, age: true, birthDate: true } },
  pet: { select: { id: true, name: true, species: true, age: true, birthDate: true } },
  client: { select: { email: true, name: true } },
  payment: { select: { stripeCustomerId: true } },
} satisfies Prisma.BookingSelect;

type BookingRow = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;

export function toExtraNightBooking(row: BookingRow): ExtraNightBooking {
  const pets = row.pets.length > 0 ? row.pets : row.pet ? [row.pet] : [];
  return {
    id: row.id,
    clientId: row.clientId,
    status: row.status,
    serviceType: row.serviceType,
    paymentPlan: row.paymentPlan,
    startDate: dateKey(row.startDate),
    endDate: dateKey(row.endDate),
    startTime: row.startTime,
    endTime: row.endTime,
    totalPrice: row.totalPrice,
    priceBeforeDiscounts: row.priceBeforeDiscounts,
    discountSource: row.discountSource,
    discountAmount: row.discountAmount,
    pets: pets.map((pet) => ({ id: pet.id, species: pet.species, age: pet.age, birthDate: pet.birthDate })),
    clientEmail: row.client.email,
    stripeCustomerId: row.payment?.stripeCustomerId ?? null,
  };
}

type RecordRow = Prisma.BookingExtraNightGetPayload<object>;

function toRecord(row: RecordRow): ExtraNightRecord {
  return {
    id: row.id,
    bookingId: row.bookingId,
    side: row.side as ExtraNightSide,
    status: row.status as ExtraNightStatus,
    originalStartDate: dateKey(row.originalStartDate),
    originalEndDate: dateKey(row.originalEndDate),
    newStartDate: dateKey(row.newStartDate),
    newEndDate: dateKey(row.newEndDate),
    originalTotalCents: row.originalTotalCents,
    newTotalCents: row.newTotalCents,
    newPriceBeforeDiscountsCents: row.newPriceBeforeDiscountsCents,
    amountDueCents: row.amountDueCents,
    discountSource: row.discountSource,
    checkoutAttempt: row.checkoutAttempt,
    checkoutExpiresAt: row.checkoutExpiresAt,
    stripeCheckoutSessionId: row.stripeCheckoutSessionId,
    stripePaymentIntentId: row.stripePaymentIntentId,
  };
}

const draftData = (draft: ExtraNightDraft) => ({
  side: draft.side,
  originalStartDate: keyToDate(draft.originalStartDate),
  originalEndDate: keyToDate(draft.originalEndDate),
  newStartDate: keyToDate(draft.newStartDate),
  newEndDate: keyToDate(draft.newEndDate),
  originalTotalCents: draft.originalTotalCents,
  newTotalCents: draft.newTotalCents,
  newPriceBeforeDiscountsCents: draft.newPriceBeforeDiscountsCents,
  amountDueCents: draft.amountDueCents,
  discountSource: draft.discountSource as BookingDiscountSource,
});

async function loadBookingRow(db: Db, bookingId: string) {
  return db.booking.findUnique({ where: { id: bookingId }, select: bookingSelect });
}

export async function loadExtraNightBooking(bookingId: string) {
  const row = await loadBookingRow(prisma, bookingId);
  return row ? { booking: toExtraNightBooking(row), row } : null;
}

export async function loadExtraNightRecord(bookingId: string) {
  const row = await prisma.bookingExtraNight.findUnique({ where: { bookingId } });
  return row ? toRecord(row) : null;
}

/** Nuit libre : toute la garde prolongée, hors cette réservation. */
const nightFreeIn = (db: Db, lockDates = false) => async (booking: ExtraNightBooking, dates: { startDate: string; endDate: string }) => {
  const request = getAvailabilityRequest({
    id: booking.id,
    serviceType: booking.serviceType,
    startDate: keyToDate(dates.startDate),
    endDate: keyToDate(dates.endDate),
    startTime: booking.startTime,
    endTime: booking.endTime,
  });
  if (lockDates) {
    // Mêmes verrous que la confirmation d'une garde (assertBookingCapacity) :
    // aucune autre garde ne prend la nuit entre ce contrôle et la capture.
    for (const key of request.dayKeys.map((day) => `booking-confirmation:${booking.serviceType}:${day}`).sort()) {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    }
  }
  const unavailable = await findUnavailableDatesInDb(db, request, { excludeBookingId: booking.id });
  return unavailable.length === 0;
};

const isPremium = async (clientId: string) => {
  const subscription = await prisma.userSubscription.findUnique({ where: { userId: clientId }, select: { status: true } });
  return subscription?.status === "ACTIVE";
};

export const extraNightDeps = (): ExtraNightDeps => ({ isPremium, isNightFree: nightFreeIn(prisma) });

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const repository: ExtraNightRepository = {
  async loadBooking(bookingId) {
    const row = await loadBookingRow(prisma, bookingId);
    return row ? toExtraNightBooking(row) : null;
  },
  loadRecord: loadExtraNightRecord,
  async openAttempt({ draft, expectedAttempt, expiresAt, locale }) {
    const common = {
      ...draftData(draft),
      status: "AWAITING_PAYMENT",
      checkoutExpiresAt: expiresAt,
      stripeCheckoutSessionId: null,
      stripePaymentIntentId: null,
      clientLocale: locale,
      isolationReason: null,
      closedAt: null,
    };
    if (expectedAttempt === null) {
      try {
        await prisma.bookingExtraNight.create({ data: { ...common, bookingId: draft.bookingId, checkoutAttempt: 1 } });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        return null;
      }
    } else {
      const updated = await prisma.bookingExtraNight.updateMany({
        where: {
          bookingId: draft.bookingId,
          checkoutAttempt: expectedAttempt,
          status: { in: ["AWAITING_PAYMENT", "FAILED", "UNAVAILABLE"] },
        },
        data: { ...common, checkoutAttempt: { increment: 1 } },
      });
      if (updated.count !== 1) return null;
    }
    return loadExtraNightRecord(draft.bookingId);
  },
  async saveCheckoutSession(recordId, attempt, sessionId) {
    const saved = await prisma.bookingExtraNight.updateMany({
      where: { id: recordId, status: "AWAITING_PAYMENT", checkoutAttempt: attempt },
      data: { stripeCheckoutSessionId: sessionId },
    });
    return saved.count === 1;
  },
  async isolate(draft, reason, now) {
    const data = {
      ...draftData(draft),
      status: "ISOLATED",
      isolationReason: reason,
      teamAttentionAt: now,
      teamAcknowledgedAt: null,
      stripeCheckoutSessionId: null,
      stripePaymentIntentId: null,
      checkoutExpiresAt: null,
      closedAt: now,
    };
    const row = await prisma.bookingExtraNight.upsert({
      where: { bookingId: draft.bookingId },
      create: { ...data, bookingId: draft.bookingId },
      update: data,
    });
    return toRecord(row);
  },
};

const lockedRepository = (tx: Db): ExtraNightLockedRepository => ({
  async loadRecordById(id) {
    const row = await tx.bookingExtraNight.findUnique({ where: { id } });
    return row ? toRecord(row) : null;
  },
  async loadBooking(bookingId) {
    const row = await loadBookingRow(tx, bookingId);
    return row ? toExtraNightBooking(row) : null;
  },
  async applyExtension(record, paymentIntentId, now) {
    const row = await loadBookingRow(tx, record.bookingId);
    if (!row) throw new Error(`Réservation ${record.bookingId} disparue pendant la nuit supplémentaire`);
    // Supplément de dernière minute d'origine conservé tel quel : seul l'écart
    // (hors supplément) s'ajoute au total.
    const totalCents = Math.round(row.totalPrice * 100) + record.amountDueCents;
    await tx.booking.update({
      where: { id: record.bookingId },
      data: {
        startDate: keyToDate(record.newStartDate),
        endDate: keyToDate(record.newEndDate),
        totalPrice: euros(totalCents),
        // Plan FULL : depositAmount porte le total (nom historique).
        depositAmount: euros(totalCents),
        priceBeforeDiscounts: euros(record.newPriceBeforeDiscountsCents),
        discountSource: record.discountSource as BookingDiscountSource,
        discountAmount: euros(record.newPriceBeforeDiscountsCents - record.newTotalCents),
        notes: [row.notes, `Nuit supplémentaire : complément ${euros(record.amountDueCents).toFixed(2)} EUR, paiement ${paymentIntentId}`]
          .filter(Boolean)
          .join("\n"),
      },
    });
    await tx.bookingExtraNight.update({
      where: { id: record.id },
      data: { status: "PAID", stripePaymentIntentId: paymentIntentId, paidAt: now, closedAt: now },
    });
  },
  async close(recordId, status, paymentIntentId, now) {
    await tx.bookingExtraNight.update({
      where: { id: recordId },
      data: { status, closedAt: now, ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}) },
    });
  },
  async isolatePaid(recordId, reason, paymentIntentId, now) {
    await tx.bookingExtraNight.update({
      where: { id: recordId },
      data: {
        status: "ISOLATED",
        isolationReason: reason,
        stripePaymentIntentId: paymentIntentId,
        teamAttentionAt: now,
        teamAcknowledgedAt: null,
        closedAt: now,
      },
    });
  },
  isNightFree: nightFreeIn(tx, true),
});

const withLock: Parameters<typeof settleExtraNightCheckout>[1]["withLock"] = (bookingId, fn) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;
    return fn(lockedRepository(tx));
  }, { timeout: 20_000 });

const sessionView = (session: Stripe.Checkout.Session) => ({
  id: session.id,
  status: (session.status ?? "expired") as "open" | "complete" | "expired",
  url: session.url,
});

const gateway: ExtraNightGateway = {
  async createCheckoutSession({ record, booking, expiresAt, locale, returnUrl, idempotencyKey }) {
    const reference = `#${booking.id.slice(-8).toUpperCase()}`;
    const description = `Nuit supplémentaire ${reference} : ${record.newStartDate} → ${record.newEndDate}`;
    const metadata: Stripe.MetadataParam = {
      type: EXTRA_NIGHT_TYPE,
      extraNightId: record.id,
      bookingId: booking.id,
      attempt: String(record.checkoutAttempt),
    };
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        ...(booking.stripeCustomerId ? { customer: booking.stripeCustomerId } : { customer_email: booking.clientEmail }),
        payment_method_types: ["card"],
        locale: (locale ?? "auto") as Stripe.Checkout.SessionCreateParams.Locale,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "eur",
              // Montant recalculé par le serveur, jamais lu depuis le navigateur.
              unit_amount: record.amountDueCents,
              product_data: { name: `Nuit supplémentaire ${reference}`, description },
            },
          },
        ],
        // Autorisation seulement : capture après nouvelle vérification de la place.
        payment_intent_data: { capture_method: "manual", description, metadata },
        metadata,
        success_url: `${returnUrl}?retour=1`,
        cancel_url: returnUrl,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
      },
      { idempotencyKey }
    );
    return sessionView(session);
  },
  async retrieveCheckoutSession(id) {
    return sessionView(await stripe.checkout.sessions.retrieve(id));
  },
  async expireCheckoutSession(id) {
    await stripe.checkout.sessions.expire(id).catch(() => undefined);
  },
  async retrievePaymentIntent(id) {
    const intent = await stripe.paymentIntents.retrieve(id);
    return { id: intent.id, status: intent.status, amount: intent.amount };
  },
  async capturePaymentIntent(id, idempotencyKey) {
    const intent = await stripe.paymentIntents.retrieve(id);
    if (intent.status === "succeeded") return;
    const captured = await stripe.paymentIntents.capture(id, {}, { idempotencyKey });
    if (captured.status !== "succeeded") throw new Error(`Capture ${id} : ${captured.status}`);
  },
  async cancelPaymentIntent(id, idempotencyKey) {
    const intent = await stripe.paymentIntents.retrieve(id);
    // Seule une autorisation en attente se libère ; rien d'autre n'est touché.
    if (intent.status !== "requires_capture") return;
    await stripe.paymentIntents.cancel(id, {}, { idempotencyKey });
  },
};

// ---------------------------------------------------------------------------
// Points d'entrée
// ---------------------------------------------------------------------------

export async function getClientExtraNightOffer(bookingId: string, userId: string) {
  const loaded = await loadExtraNightBooking(bookingId);
  if (!loaded || loaded.booking.clientId !== userId) return null;
  const record = await loadExtraNightRecord(bookingId);
  // Paiement en attente : la proposition reste affichée, la route décide
  // (session réutilisée, ou vérification en cours).
  const offer = await getExtraNightOffer(
    loaded.booking,
    record?.status === "AWAITING_PAYMENT" ? null : record,
    extraNightDeps(),
    { enabled: isExtraNightEnabled() }
  );
  return { ...loaded, record, offer };
}

export type ExtraNightEmailOffer = { path: string; fr: ExtraNightEmailBlock; en: ExtraNightEmailBlock };

/**
 * Bloc de l'e-mail de confirmation (lecture seule, aucun appel Stripe).
 * Réglage absent, garde non éligible ou erreur : null, l'e-mail part sans.
 */
export async function getExtraNightEmailOffer(bookingId: string, clientId: string): Promise<ExtraNightEmailOffer | null> {
  if (!isExtraNightEnabled()) return null;
  try {
    const loaded = await getClientExtraNightOffer(bookingId, clientId);
    const option = loaded ? pickExtraNightEmailOption(loaded.offer) : null;
    if (!loaded || !option) return null;
    const block = (locale: "fr" | "en") => buildExtraNightEmailBlock({
      locale,
      side: option.side,
      nightStart: option.quote.nightStart,
      nightEnd: option.quote.nightEnd,
      newStartDate: option.quote.startDate,
      newEndDate: option.quote.endDate,
      startTime: loaded.booking.startTime,
      endTime: loaded.booking.endTime,
      amountDueCents: option.amountDueCents,
      nightFullCents: option.quote.nightPriceCents,
      nightDiscounted: !isOtherDiscountBetter(option.quote),
    });
    return {
      path: `${extraNightPath(bookingId)}?cote=${option.side === "BEFORE" ? "avant" : "apres"}`,
      fr: block("fr"),
      en: block("en"),
    };
  } catch (error) {
    console.error("[extra-night] bloc de l'e-mail non calculé", { bookingId, error });
    return null;
  }
}

export function startClientExtraNightCheckout(input: Parameters<typeof startExtraNightCheckout>[0]) {
  return startExtraNightCheckout(input, { ...extraNightDeps(), repo: repository, gateway });
}

export function handleExtraNightCheckoutCompleted(session: Stripe.Checkout.Session) {
  return settleExtraNightCheckout(
    {
      id: session.id,
      metadata: session.metadata,
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null,
    },
    { gateway, withLock }
  );
}

export function handleExtraNightCheckoutExpired(session: Stripe.Checkout.Session) {
  return expireExtraNightCheckout({ id: session.id, metadata: session.metadata }, { withLock });
}

/** Cas à voir par l'équipe : isolés non acquittés. */
export function listExtraNightTodo() {
  return prisma.bookingExtraNight.findMany({
    where: { teamAttentionAt: { not: null }, teamAcknowledgedAt: null },
    orderBy: { teamAttentionAt: "asc" },
    include: { booking: { select: { id: true, startDate: true, endDate: true, totalPrice: true, client: { select: { name: true, email: true } } } } },
  });
}

export async function acknowledgeExtraNightTodo(id: string, now = new Date()) {
  const updated = await prisma.bookingExtraNight.updateMany({
    where: { id, teamAttentionAt: { not: null }, teamAcknowledgedAt: null },
    data: { teamAcknowledgedAt: now },
  });
  return updated.count === 1;
}
