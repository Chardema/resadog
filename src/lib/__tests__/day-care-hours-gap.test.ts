import { NextRequest } from "next/server";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Écart de prix d'une garderie (prix en hausse) : faux Stripe, faux e-mails,
// base en mémoire. Aucun appel réel (ni Stripe, ni Resend, ni base).
const { WEBHOOK_SECRET, db, fakeStripe, emailMock, mockAuth } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";

  type Row = Record<string, unknown> & { id: string };
  type Where = Record<string, unknown>;
  const tables: Record<string, Row[]> = { availability: [], booking: [], bookingHoursProposal: [], bookingHoursChange: [], stripeWebhookEvent: [] };
  let sequence = 0;

  const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !(value instanceof Date) && !Array.isArray(value);
  const same = (a: unknown, b: unknown) =>
    a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : (a ?? null) === (b ?? null);

  function matches(table: string, row: Row, where: Where = {}): boolean {
    return Object.entries(where).every(([key, condition]) => {
      if (key === "OR") return (condition as Where[]).some((part) => matches(table, row, part));
      if (key === "booking" && table === "bookingHoursProposal") {
        const booking = tables.booking.find((item) => item.id === row.bookingId)!;
        return matches("booking", booking, condition as Where);
      }
      const value = row[key];
      if (isPlainObject(condition)) {
        if ("in" in condition) return (condition.in as unknown[]).includes(value);
        if ("not" in condition) return !same(value, condition.not);
        if ("gte" in condition || "lte" in condition) {
          return (!condition.gte || (value as Date) >= (condition.gte as Date)) && (!condition.lte || (value as Date) <= (condition.lte as Date));
        }
        return Object.entries(condition).every(([sub, expected]) => same((value as Record<string, unknown>)?.[sub], expected));
      }
      return same(value, condition);
    });
  }

  function apply(row: Row, data: Record<string, unknown>) {
    for (const [key, value] of Object.entries(data)) {
      row[key] = isPlainObject(value) && "increment" in value ? (row[key] as number) + (value.increment as number) : value;
    }
    if ("updatedAt" in row) row.updatedAt = new Date();
  }

  const withRelations = (table: string, row: Row | undefined, include?: Record<string, unknown>) => {
    if (!row) return null;
    const copy = structuredClone(row);
    if (table === "bookingHoursProposal" && include?.booking) {
      copy.booking = structuredClone(tables.booking.find((item) => item.id === row.bookingId));
    }
    return copy;
  };

  function uniqueConflict() {
    // Erreur Prisma P2002 reconstruite (index unique partiel de la migration).
    const error = new Error("Unique constraint failed") as Error & { code: string };
    error.code = "P2002";
    Object.setPrototypeOf(error, (globalThis as unknown as { __PrismaKnownError: { prototype: object } }).__PrismaKnownError.prototype);
    return error;
  }

  const model = (table: string) => ({
    findUnique: vi.fn(async ({ where, include }: { where: Where; include?: Record<string, unknown> }) =>
      withRelations(table, tables[table].find((row) => matches(table, row, where)), include)),
    findFirst: vi.fn(async ({ where, include, orderBy }: { where: Where; include?: Record<string, unknown>; orderBy?: unknown }) => {
      const rows = tables[table].filter((row) => matches(table, row, where));
      if (orderBy) rows.sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime());
      return withRelations(table, rows[0], include);
    }),
    findMany: vi.fn(async ({ where, include, take }: { where?: Where; include?: Record<string, unknown>; take?: number } = {}) =>
      tables[table].filter((row) => matches(table, row, where)).slice(0, take ?? Infinity).map((row) => withRelations(table, row, include))),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      if (table === "bookingHoursProposal"
        && tables.bookingHoursProposal.some((row) => row.bookingId === data.bookingId && row.status === "AWAITING_PAYMENT")) {
        throw uniqueConflict();
      }
      if (table === "stripeWebhookEvent" && tables.stripeWebhookEvent.some((row) => row.id === data.id)) throw uniqueConflict();
      const now = new Date();
      const row: Row = {
        id: `${table}-${++sequence}`,
        ...(table === "bookingHoursProposal" ? {
          status: "AWAITING_PAYMENT", checkoutAttempt: 0, checkoutExpiresAt: null, stripeCheckoutSessionId: null,
          stripePaymentIntentId: null, clientNotifiedAt: null, reminderSentAt: null, clientLocale: null,
          latePaymentIntentId: null, lateAmountCents: null, lateRefundId: null, lateRefundStatus: null,
          teamAttentionAt: null, teamAcknowledgedAt: null, closeReason: null, clientNote: null, updatedAt: now,
        } : {}),
        createdAt: now,
        ...data,
      };
      tables[table].push(row);
      return structuredClone(row);
    }),
    update: vi.fn(async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
      const row = tables[table].find((item) => matches(table, item, where));
      if (!row) throw new Error(`${table} introuvable`);
      apply(row, data);
      return structuredClone(row);
    }),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
      const rows = tables[table].filter((item) => matches(table, item, where));
      rows.forEach((row) => apply(row, data));
      return { count: rows.length };
    }),
    deleteMany: vi.fn(async ({ where }: { where: Where }) => {
      const before = tables[table].length;
      tables[table] = tables[table].filter((row) => !matches(table, row, where));
      return { count: before - tables[table].length };
    }),
  });

  const db = {
    tables,
    reset() { for (const key of Object.keys(tables)) tables[key] = []; sequence = 0; },
    client: {
      availability: model("availability"),
      booking: model("booking"),
      bookingHoursProposal: model("bookingHoursProposal"),
      bookingHoursChange: model("bookingHoursChange"),
      stripeWebhookEvent: model("stripeWebhookEvent"),
      $queryRaw: vi.fn(async () => []),
      $executeRaw: vi.fn(async () => 0),
      $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(db.client)),
    } as Record<string, unknown>,
  };

  // Faux Stripe : une clé d'idempotence rend toujours la même réponse.
  const sessions = new Map<string, Record<string, unknown>>();
  const idempotent = new Map<string, unknown>();
  const fakeStripe = {
    sessions,
    idempotent,
    checkout: {
      sessions: {
        create: vi.fn(async (params: Record<string, unknown>, options: { idempotencyKey: string }) => {
          if (idempotent.has(options.idempotencyKey)) return idempotent.get(options.idempotencyKey);
          const id = `cs_test_${sessions.size + 1}`;
          const session = { id, object: "checkout.session", status: "open", url: `https://checkout.stripe.test/${id}`, params };
          sessions.set(id, session);
          idempotent.set(options.idempotencyKey, session);
          return session;
        }),
        retrieve: vi.fn(async (id: string) => sessions.get(id)),
        expire: vi.fn(async (id: string) => {
          const session = sessions.get(id)!;
          if (session.status === "open") session.status = "expired";
          return session;
        }),
      },
    },
    refunds: {
      create: vi.fn(async (params: { payment_intent: string }, options: { idempotencyKey: string }) => {
        if (idempotent.has(options.idempotencyKey)) return idempotent.get(options.idempotencyKey);
        const refund = { id: `re_test_${idempotent.size + 1}`, status: "succeeded", payment_intent: params.payment_intent };
        idempotent.set(options.idempotencyKey, refund);
        return refund;
      }),
    },
  };

  return {
    WEBHOOK_SECRET: "whsec_test_dummy",
    db,
    fakeStripe,
    mockAuth: vi.fn(),
    emailMock: {
      sendDayCareHoursGapEmail: vi.fn(),
      sendDayCareHoursGapTeamEmail: vi.fn(),
      sendDayCareHoursChangedEmail: vi.fn(),
    },
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: db.client }));
vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/stripe/config", async () => {
  const { default: StripeSdk } = await import("stripe");
  return { stripe: { ...fakeStripe, webhooks: new StripeSdk("sk_test_dummy").webhooks } };
});
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  ...emailMock,
}));

import { Prisma } from "@prisma/client";
import { PATCH as patchHours } from "@/app/api/admin/bookings/[bookingId]/hours/route";
import { POST as checkoutRoute } from "@/app/api/bookings/[bookingId]/hours-proposal/checkout/route";
import { GET as todoRoute } from "@/app/api/admin/day-care-hours-proposals/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { addCalendarDays } from "@/lib/booking-dates";
import { priceChangeRefusal } from "@/lib/day-care-hours-change";
import {
  createHoursGapCheckout,
  getHoursGapDeadline,
  hoursGapCheckoutKey,
  refuseHoursProposal,
  sweepHoursProposals,
} from "@/lib/day-care-hours-gap";
import { buildDayCareHoursGapEmail, buildDayCareHoursGapTeamEmail, DAY_CARE_HOURS_GAP_EMAIL_KINDS } from "@/lib/email";
import { calculateBookingPrice } from "@/lib/pricing";

(globalThis as unknown as { __PrismaKnownError: unknown }).__PrismaKnownError = Prisma.PrismaClientKnownRequestError;

const roma = { id: "roma", name: "Roma", species: "DOG" as const, age: 4, birthDate: null };
const todayKey = new Date().toISOString().slice(0, 10);
// Garde dans 10 jours : 9 h 30 – 19 h 30 (10 h) → 9 h 30 – 23 h 30 (tarif 24 h).
const START_KEY = addCalendarDays(todayKey, 10);
const CREATED_AT = new Date(`${addCalendarDays(todayKey, -10)}T10:00:00Z`);
const priceOf = (startTime: string, endTime: string) => calculateBookingPrice({
  serviceType: "DAY_CARE", pets: [roma], startDate: START_KEY, endDate: START_KEY, startTime, endTime, requestedAt: CREATED_AT,
});
const ORIGINAL = priceOf("09:30", "19:30");
const LONGER = priceOf("09:30", "23:30");
const GAP_CENTS = Math.round(LONGER.total * 100) - Math.round(ORIGINAL.total * 100);
const DEADLINE = getHoursGapDeadline(START_KEY);
const BEFORE_DEADLINE = new Date(DEADLINE.getTime() - 3 * 24 * 3600_000);

function seedBooking(overrides: Record<string, unknown> = {}) {
  const booking = {
    id: "booking-1",
    serviceType: "DAY_CARE",
    status: "CONFIRMED",
    paymentPlan: "FULL",
    createdAt: CREATED_AT,
    startDate: new Date(`${START_KEY}T00:00:00Z`),
    endDate: new Date(`${START_KEY}T00:00:00Z`),
    startTime: "09:30",
    endTime: "19:30",
    totalPrice: ORIGINAL.total,
    discountSource: ORIGINAL.gridDiscount.source,
    clientId: "client-1",
    client: { id: "client-1", name: "Camille", email: "camille@example.com" },
    pets: [roma],
    pet: null,
    payment: { status: "SUCCEEDED", stripeCustomerId: "cus_test_1" },
    ...overrides,
  };
  db.tables.booking.push(booking as never);
  return booking;
}

function seedProposal(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  const proposal = {
    id: `proposal-${db.tables.bookingHoursProposal.length + 1}`,
    bookingId: "booking-1",
    status: "AWAITING_PAYMENT",
    proposedById: "megane",
    proposedByName: "Mégane",
    previousStartTime: "09:30",
    previousEndTime: "19:30",
    newStartTime: "09:30",
    newEndTime: "23:30",
    previousTotalCents: Math.round(ORIGINAL.total * 100),
    newTotalCents: Math.round(LONGER.total * 100),
    gapCents: GAP_CENTS,
    clientNote: null,
    deadlineAt: DEADLINE,
    clientNotifiedAt: null,
    reminderSentAt: null,
    teamCallAlertSentAt: null,
    clientLocale: null,
    checkoutAttempt: 0,
    checkoutExpiresAt: null,
    stripeCheckoutSessionId: null,
    stripePaymentIntentId: null,
    amountPaidCents: null,
    paidAt: null,
    hoursChangeId: null,
    closedAt: null,
    closedByName: null,
    closeReason: null,
    latePaymentIntentId: null,
    lateAmountCents: null,
    lateRefundId: null,
    lateRefundStatus: null,
    teamAttentionAt: null,
    teamAcknowledgedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  db.tables.bookingHoursProposal.push(proposal as never);
  return proposal;
}

// Hébergement accepté qui arrive (offset 0) ou repart (offset < 0) le jour de la garderie.
function seedBoarding(startOffset: number, endOffset: number, overrides: Record<string, unknown> = {}) {
  seedBooking({
    id: "sejour", serviceType: "BOARDING", clientId: "client-2",
    startDate: new Date(`${addCalendarDays(START_KEY, startOffset)}T00:00:00Z`),
    endDate: new Date(`${addCalendarDays(START_KEY, endOffset)}T00:00:00Z`),
    ...overrides,
  });
}

const proposalRow = () => db.tables.bookingHoursProposal[0];
const bookingRow = () => db.tables.booking.find((row) => row.id === "booking-1")!;

const signedWebhook = (type: string, object: Record<string, unknown>, id = `evt_${type}`, secret = WEBHOOK_SECRET) => {
  const body = JSON.stringify({ id, object: "event", type, data: { object } });
  return webhook(new NextRequest("http://localhost/api/stripe/webhook", {
    method: "POST",
    body,
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret }) },
  }));
};

const paidSession = (overrides: Record<string, unknown> = {}) => ({
  id: "cs_test_1",
  object: "checkout.session",
  mode: "payment",
  payment_status: "paid",
  payment_intent: "pi_gap_1",
  amount_total: GAP_CENTS,
  currency: "eur",
  metadata: { type: "day_care_hours_gap", hoursProposalId: "proposal-1", hoursBookingId: "booking-1", attempt: "1" },
  ...overrides,
});

const checkoutInput = (overrides: Record<string, unknown> = {}) => ({
  bookingId: "booking-1", userId: "client-1", returnBaseUrl: "https://site.test", locale: "fr", now: BEFORE_DEADLINE, ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.reset();
  fakeStripe.sessions.clear();
  fakeStripe.idempotent.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  emailMock.sendDayCareHoursGapEmail.mockResolvedValue({ id: "email-1" });
  emailMock.sendDayCareHoursGapTeamEmail.mockResolvedValue({ id: "email-team" });
  emailMock.sendDayCareHoursChangedEmail.mockResolvedValue({ id: "email-info" });
  mockAuth.mockResolvedValue({ user: { id: "megane", name: "Mégane", role: "SITTER" } });
});

describe("proposition par l'équipe (écart positif)", () => {
  const patch = (body: unknown) => patchHours(
    new NextRequest("http://localhost/api/admin/bookings/booking-1/hours", { method: "PATCH", body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    { params: Promise.resolve({ bookingId: "booking-1" }) }
  );

  it("écart positif : modification en attente, horaires d'origine conservés, e-mail avec lien vers l'espace client", async () => {
    seedBooking();
    const response = await patch({ startTime: "09:30", endTime: "23:30" });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ proposed: true, emailSent: true });
    expect(bookingRow()).toMatchObject({ startTime: "09:30", endTime: "19:30", totalPrice: ORIGINAL.total });
    expect(proposalRow()).toMatchObject({ status: "AWAITING_PAYMENT", gapCents: GAP_CENTS, deadlineAt: DEADLINE, clientNotifiedAt: expect.any(Date) });
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith(
      "PROPOSED", "camille@example.com",
      expect.objectContaining({ accountUrl: expect.stringMatching(/\/dashboard\/bookings\/booking-1\/hours#email=camille%40example\.com$/) }),
      null, `day-care-hours-gap-proposed-${proposalRow().id}`
    );
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("une seule modification en attente : une deuxième (même à prix égal) est refusée", async () => {
    seedBooking();
    seedProposal();
    const response = await patch({ startTime: "09:00", endTime: "23:30" });

    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain("attend déjà le paiement");
    expect(db.tables.bookingHoursProposal).toHaveLength(1);
    expect(bookingRow().startTime).toBe("09:30");
  });

  it("une seule modification en attente : l'index unique partiel bloque aussi une création concurrente", async () => {
    seedBooking();
    seedProposal();
    // Course : la vérification préalable n'a rien vu, l'index refuse la création.
    (db.client.bookingHoursProposal as { findFirst: ReturnType<typeof vi.fn> }).findFirst.mockResolvedValueOnce(null);
    const response = await patch({ startTime: "09:30", endTime: "23:30" });

    expect(response.status).toBe(409);
    expect(db.tables.bookingHoursProposal).toHaveLength(1);
  });

  it("écart négatif : toujours refusé dans cette PR", async () => {
    seedBooking({ startTime: "08:00", endTime: "20:00", totalPrice: priceOf("08:00", "20:00").total });
    const response = await patch({ startTime: "09:00", endTime: "18:00" });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe(priceChangeRefusal(-10));
    expect(db.tables.bookingHoursProposal).toHaveLength(0);
  });
});

describe("session Checkout de l'écart (espace client)", () => {
  it("montant lu en base et recalculé côté serveur ; clé d'idempotence stable par modification", async () => {
    seedBooking();
    seedProposal();
    const first = await createHoursGapCheckout(checkoutInput());
    const again = await createHoursGapCheckout(checkoutInput({ now: new Date(BEFORE_DEADLINE.getTime() + 60_000) }));

    expect(first).toEqual({ ok: true, url: "https://checkout.stripe.test/cs_test_1" });
    expect(again).toEqual(first);
    expect(fakeStripe.checkout.sessions.create).toHaveBeenCalledTimes(1);
    const [params, options] = fakeStripe.checkout.sessions.create.mock.calls[0] as [Stripe.Checkout.SessionCreateParams, { idempotencyKey: string }];
    expect(options.idempotencyKey).toBe(hoursGapCheckoutKey("proposal-1", 1));
    expect(params.line_items?.[0].price_data?.unit_amount).toBe(GAP_CENTS);
    // Nom et description de l'article : « Écart de prix de la garderie #… », sans virgule.
    const product = params.line_items?.[0].price_data?.product_data;
    expect(product?.name).toBe("Écart de prix de la garderie #OOKING-1");
    expect(product?.description?.startsWith("Écart de prix de la garderie #OOKING-1 : ")).toBe(true);
    expect(JSON.stringify(product)).not.toContain("Écart de prix, garderie");
    expect(params.metadata).toMatchObject({ type: "day_care_hours_gap", hoursProposalId: "proposal-1" });
    expect(params.metadata).not.toHaveProperty("bookingId");
    expect(params.expires_at).toBeLessThanOrEqual(Math.floor(DEADLINE.getTime() / 1000));
    expect(proposalRow()).toMatchObject({ checkoutAttempt: 1, stripeCheckoutSessionId: "cs_test_1", clientLocale: "fr" });
  });

  it("double clic avant l'enregistrement de la session : même clé, même session Stripe", async () => {
    seedBooking();
    seedProposal();
    const [a, b] = await Promise.all([createHoursGapCheckout(checkoutInput()), createHoursGapCheckout(checkoutInput())]);
    expect(a).toEqual(b);
    const keys = fakeStripe.checkout.sessions.create.mock.calls.map((call) => (call[1] as { idempotencyKey: string }).idempotencyKey);
    expect(new Set(keys)).toEqual(new Set([hoursGapCheckoutKey("proposal-1", 1)]));
    expect(fakeStripe.sessions.size).toBe(1);
  });

  it("session expirée : nouvelle tentative avec une nouvelle clé", async () => {
    seedBooking();
    seedProposal();
    await createHoursGapCheckout(checkoutInput());
    fakeStripe.sessions.get("cs_test_1")!.status = "expired";
    const result = await createHoursGapCheckout(checkoutInput({ now: new Date(BEFORE_DEADLINE.getTime() + 24 * 3600_000) }));
    expect(result).toEqual({ ok: true, url: "https://checkout.stripe.test/cs_test_2" });
    expect((fakeStripe.checkout.sessions.create.mock.calls[1][1] as { idempotencyKey: string }).idempotencyKey).toBe(hoursGapCheckoutKey("proposal-1", 2));
  });

  it("montant en base incohérent avec le recalcul : aucun paiement proposé", async () => {
    seedBooking();
    seedProposal({ gapCents: 1 });
    expect(await createHoursGapCheckout(checkoutInput())).toEqual({ ok: false, reason: "NOT_PAYABLE" });
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("hébergement accepté le même jour : aucun paiement proposé, même si une session est ouverte", async () => {
    seedBooking();
    seedProposal();
    expect((await createHoursGapCheckout(checkoutInput())).ok).toBe(true);
    seedBoarding(-2, 0);
    expect(await createHoursGapCheckout(checkoutInput())).toEqual({ ok: false, reason: "NOT_PAYABLE" });
    expect(fakeStripe.checkout.sessions.create).toHaveBeenCalledTimes(1);
    // Pas d'annulation automatique : l'équipe règle le conflit de dates.
    expect(proposalRow().status).toBe("AWAITING_PAYMENT");
  });

  it("accès refusé à un autre client : rien n'est trouvé, aucun appel Stripe", async () => {
    seedBooking();
    seedProposal();
    expect(await createHoursGapCheckout(checkoutInput({ userId: "client-2" }))).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(await refuseHoursProposal({ bookingId: "booking-1", userId: "client-2", now: BEFORE_DEADLINE })).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(proposalRow().status).toBe("AWAITING_PAYMENT");

    mockAuth.mockResolvedValue({ user: { id: "client-2", role: "CLIENT" } });
    const response = await checkoutRoute(
      new NextRequest("http://localhost/api/bookings/booking-1/hours-proposal/checkout", { method: "POST", body: JSON.stringify({ amount: 1 }) }),
      { params: Promise.resolve({ bookingId: "booking-1" }) }
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("/dashboard/bookings/booking-1/hours?error=NOT_FOUND");
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("client non connecté : renvoyé vers la connexion", async () => {
    mockAuth.mockResolvedValue(null);
    const response = await checkoutRoute(
      new NextRequest("http://localhost/api/bookings/booking-1/hours-proposal/checkout", { method: "POST" }),
      { params: Promise.resolve({ bookingId: "booking-1" }) }
    );
    expect(response.headers.get("location")).toContain("/auth/signin?callbackUrl=");
  });

  it("refus par le client : horaires d'origine conservés, session ouverte expirée, équipe prévenue", async () => {
    seedBooking();
    seedProposal();
    await createHoursGapCheckout(checkoutInput());
    expect(await refuseHoursProposal({ bookingId: "booking-1", userId: "client-1", now: BEFORE_DEADLINE })).toEqual({ ok: true });

    expect(fakeStripe.sessions.get("cs_test_1")!.status).toBe("expired");
    expect(proposalRow()).toMatchObject({ status: "REFUSED", teamAttentionAt: expect.any(Date) });
    expect(bookingRow()).toMatchObject({ endTime: "19:30", totalPrice: ORIGINAL.total });
    expect(emailMock.sendDayCareHoursGapTeamEmail).toHaveBeenCalledWith("REFUSED", expect.anything(), "day-care-hours-gap-team-refused-proposal-1");
    // Proposition jamais reçue par e-mail : pas d'e-mail de refus.
    expect(emailMock.sendDayCareHoursGapEmail).not.toHaveBeenCalled();
  });

  it("refus : e-mail M4 dans la langue du site au moment du refus", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: new Date(BEFORE_DEADLINE.getTime() - 3600_000) });
    expect(await refuseHoursProposal({ bookingId: "booking-1", userId: "client-1", locale: "es", now: BEFORE_DEADLINE })).toEqual({ ok: true });
    expect(proposalRow().clientLocale).toBe("es");
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith("REFUSED", "camille@example.com", expect.anything(), "es", "day-care-hours-gap-refused-proposal-1");
  });

  it("refus avec une langue inconnue : langue non enregistrée, e-mail en trois langues", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: new Date(BEFORE_DEADLINE.getTime() - 3600_000) });
    await refuseHoursProposal({ bookingId: "booking-1", userId: "client-1", locale: "auto", now: BEFORE_DEADLINE });
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith("REFUSED", "camille@example.com", expect.anything(), null, "day-care-hours-gap-refused-proposal-1");
  });
});

describe("limite : veille de la garde à 20 h (Europe/Paris)", () => {
  it("la limite tombe la veille à 20 h, heure de Paris", () => {
    expect(getHoursGapDeadline("2026-12-12").toISOString()).toBe("2026-12-11T19:00:00.000Z");
    expect(getHoursGapDeadline("2026-07-14").toISOString()).toBe("2026-07-13T18:00:00.000Z");
    // Passage à l'heure d'été le dimanche 29 mars 2026.
    expect(getHoursGapDeadline("2026-03-30").toISOString()).toBe("2026-03-29T18:00:00.000Z");
  });

  it("expiration constatée à l'ouverture : 19 h 59 en attente, 20 h expirée", async () => {
    seedBooking();
    seedProposal();
    await sweepHoursProposals({ now: new Date(DEADLINE.getTime() - 60_000) });
    expect(proposalRow().status).toBe("AWAITING_PAYMENT");

    const sweep = await sweepHoursProposals({ now: DEADLINE });
    expect(sweep.expired).toBe(1);
    expect(proposalRow()).toMatchObject({ status: "EXPIRED", teamAttentionAt: DEADLINE });
    expect(bookingRow()).toMatchObject({ startTime: "09:30", endTime: "19:30", totalPrice: ORIGINAL.total });
    expect(emailMock.sendDayCareHoursGapTeamEmail).toHaveBeenCalledWith("EXPIRED", expect.anything(), "day-care-hours-gap-team-expired-proposal-1");
    expect(emailMock.sendDayCareHoursGapEmail).not.toHaveBeenCalled();
  });

  it("expiration d'une proposition reçue par e-mail : e-mail M4 « délai passé » au client", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: BEFORE_DEADLINE, clientLocale: "en" });
    await sweepHoursProposals({ now: DEADLINE });
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith("EXPIRED", "camille@example.com", expect.anything(), "en", "day-care-hours-gap-expired-proposal-1");
  });

  it("e-mail M4 non parti : l'expiration est conservée quand même", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: BEFORE_DEADLINE });
    emailMock.sendDayCareHoursGapEmail.mockRejectedValueOnce(new Error("Resend indisponible"));
    const sweep = await sweepHoursProposals({ now: DEADLINE });
    expect(sweep).toMatchObject({ expired: 1, errors: [] });
    expect(proposalRow().status).toBe("EXPIRED");
  });

  it("ouverture de la fiche client après la limite : plus de paiement possible", async () => {
    seedBooking();
    seedProposal();
    expect(await createHoursGapCheckout(checkoutInput({ now: DEADLINE }))).toEqual({ ok: false, reason: "CLOSED" });
    expect(proposalRow().status).toBe("EXPIRED");
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("moins de 31 min avant la limite : pas de nouvelle session (Stripe exige 30 min)", async () => {
    seedBooking();
    seedProposal();
    expect(await createHoursGapCheckout(checkoutInput({ now: new Date(DEADLINE.getTime() - 20 * 60_000) }))).toEqual({ ok: false, reason: "TOO_LATE" });
  });

  it("session déjà payée à la limite : pas d'expiration, le webhook tranche", async () => {
    seedBooking();
    seedProposal();
    await createHoursGapCheckout(checkoutInput());
    fakeStripe.sessions.get("cs_test_1")!.status = "complete";
    await sweepHoursProposals({ now: DEADLINE });
    expect(proposalRow().status).toBe("AWAITING_PAYMENT");
  });
});

describe("relance unique, sans tâche planifiée", () => {
  const notifiedAt = (hoursBeforeStart: number) => new Date(new Date(`${START_KEY}T09:30:00+01:00`).getTime() - hoursBeforeStart * 3600_000);

  it("24 h après l'e-mail, garde dans plus de 36 h : une seule relance", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: notifiedAt(72) });
    const at = new Date(notifiedAt(72).getTime() + 24 * 3600_000);
    expect((await sweepHoursProposals({ now: at })).reminded).toBe(1);
    expect((await sweepHoursProposals({ now: new Date(at.getTime() + 3600_000) })).reminded).toBe(0);
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledTimes(1);
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith("REMINDER", "camille@example.com", expect.anything(), null, "day-care-hours-gap-reminder-proposal-1");
    expect(proposalRow().reminderSentAt).toEqual(at);
  });

  it("hébergement accepté le même jour : pas de relance pour un écart non payable", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: notifiedAt(72) });
    seedBoarding(0, 2);
    expect(await sweepHoursProposals({ now: new Date(notifiedAt(72).getTime() + 24 * 3600_000) })).toMatchObject({ reminded: 0, cancelled: 0, errors: [] });
    expect(emailMock.sendDayCareHoursGapEmail).not.toHaveBeenCalled();
    expect(proposalRow()).toMatchObject({ status: "AWAITING_PAYMENT", reminderSentAt: null });
  });

  it("garde dans 36 h ou moins au moment de la relance : aucune relance", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: notifiedAt(60) });
    expect((await sweepHoursProposals({ now: new Date(notifiedAt(60).getTime() + 24 * 3600_000) })).reminded).toBe(0);
    expect(emailMock.sendDayCareHoursGapEmail).not.toHaveBeenCalled();
  });

  it("moins de 24 h après l'e-mail : pas encore", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: notifiedAt(100) });
    expect((await sweepHoursProposals({ now: new Date(notifiedAt(100).getTime() + 23 * 3600_000) })).reminded).toBe(0);
  });

  it("relance non partie : retentée à la prochaine ouverture", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: notifiedAt(72) });
    emailMock.sendDayCareHoursGapEmail.mockRejectedValueOnce(new Error("Resend indisponible"));
    const at = new Date(notifiedAt(72).getTime() + 24 * 3600_000);
    expect((await sweepHoursProposals({ now: at })).errors).toHaveLength(1);
    expect(proposalRow().reminderSentAt).toBeNull();
    expect((await sweepHoursProposals({ now: at })).reminded).toBe(1);
  });
});

describe("« À faire » de l'équipe (maquette H2-A)", () => {
  const startsAt = new Date(`${START_KEY}T09:30:00+01:00`);
  const loadTodo = async () => (await todoRoute()).json();

  afterEach(() => { vi.useRealTimers(); });

  it("point Dev 1 : l'expiration est constatée au chargement, même si personne n'ouvre la fiche du client", async () => {
    seedBooking();
    seedProposal({ clientNotifiedAt: BEFORE_DEADLINE });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(DEADLINE.getTime() + 60_000));

    const body = await loadTodo();
    expect(proposalRow()).toMatchObject({ status: "EXPIRED", closedByName: "Système" });
    expect(body.toHandle).toEqual([]);
    expect(body.toFollow).toEqual([expect.objectContaining({ id: "proposal-1", kind: "STATUS", status: "EXPIRED", acknowledgeable: true })]);
    expect(emailMock.sendDayCareHoursGapTeamEmail).toHaveBeenCalledWith("EXPIRED", expect.anything(), "day-care-hours-gap-team-expired-proposal-1");
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith("EXPIRED", "camille@example.com", expect.anything(), null, "day-care-hours-gap-expired-proposal-1");
  });

  it("point Dev 5 : moins de 24 h avant la garde, pas de relance et alerte « Mégane appelle » à traiter", async () => {
    seedBooking({ client: { id: "client-1", name: "Camille", email: "camille@example.com", phone: "06 12 34 56 78" } });
    // E-mail parti il y a 28 h : la relance serait due, mais la garde est dans 20 h.
    seedProposal({ clientNotifiedAt: new Date(startsAt.getTime() - 48 * 3600_000) });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(startsAt.getTime() - 20 * 3600_000));

    const body = await loadTodo();
    expect(emailMock.sendDayCareHoursGapEmail).not.toHaveBeenCalled();
    expect(proposalRow()).toMatchObject({ status: "AWAITING_PAYMENT", reminderSentAt: null });
    expect(body.toHandle).toEqual([expect.objectContaining({ id: "proposal-1", kind: "CALL", clientPhone: "06 12 34 56 78", acknowledgeable: false })]);
    expect(body.toFollow).toEqual([]);
  });

  it("moins de 24 h : alerte T4 à l’équipe, une seule fois, sans coordonnées du client", async () => {
    seedBooking({ client: { id: "client-1", name: "Camille", email: "camille@example.com", phone: "06 12 34 56 78" } });
    seedProposal({ clientNotifiedAt: new Date(startsAt.getTime() - 48 * 3600_000) });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(startsAt.getTime() - 20 * 3600_000));

    await loadTodo();
    await loadTodo();
    await sweepHoursProposals({ clientId: "client-1" });
    const calls = emailMock.sendDayCareHoursGapTeamEmail.mock.calls.filter(([kind]) => kind === "CALL");
    expect(calls).toHaveLength(1);
    expect(calls[0][2]).toBe("day-care-hours-gap-team-call-proposal-1");
    expect(calls[0][1]).toMatchObject({ bookingId: "booking-1", clientName: "Camille", gap: GAP_CENTS / 100, deadlineAt: DEADLINE });
    expect(JSON.stringify(calls[0][1])).not.toMatch(/camille@example\.com|06 12 34 56 78/);
    expect(proposalRow().teamCallAlertSentAt).toBeInstanceOf(Date);
  });

  it("alerte T4 non partie : retentée à la prochaine ouverture", async () => {
    seedBooking();
    seedProposal();
    emailMock.sendDayCareHoursGapTeamEmail.mockResolvedValueOnce(null);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(startsAt.getTime() - 20 * 3600_000));

    await loadTodo();
    expect(proposalRow().teamCallAlertSentAt).toBeNull();
    await loadTodo();
    expect(emailMock.sendDayCareHoursGapTeamEmail.mock.calls.filter(([kind]) => kind === "CALL")).toHaveLength(2);
    expect(proposalRow().teamCallAlertSentAt).toBeInstanceOf(Date);
  });

  it("garde dans plus de 24 h : en attente, à suivre, sans alerte", async () => {
    seedBooking();
    seedProposal();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(startsAt.getTime() - 25 * 3600_000));

    const body = await loadTodo();
    expect(body.toHandle).toEqual([]);
    expect(body.toFollow).toEqual([expect.objectContaining({ kind: "STATUS", status: "AWAITING_PAYMENT" })]);
    expect(emailMock.sendDayCareHoursGapTeamEmail).not.toHaveBeenCalled();
  });

  it("réservé à l'équipe", async () => {
    mockAuth.mockResolvedValue({ user: { id: "client-1", role: "CLIENT" } });
    expect((await todoRoute()).status).toBe(403);
  });
});

describe("webhook Stripe : seule source de vérité", () => {
  it("événement signé : nouveaux horaires et nouveau prix appliqués une seule fois (rejeu)", async () => {
    seedBooking();
    seedProposal({ stripeCheckoutSessionId: "cs_test_1", checkoutAttempt: 1 });
    const first = await signedWebhook("checkout.session.completed", paidSession(), "evt_paid_1");
    expect(first.status).toBe(200);
    expect(bookingRow()).toMatchObject({ startTime: "09:30", endTime: "23:30", totalPrice: LONGER.total });
    expect(proposalRow()).toMatchObject({ status: "PAID", stripePaymentIntentId: "pi_gap_1", amountPaidCents: GAP_CENTS, hoursChangeId: db.tables.bookingHoursChange[0].id });
    expect(db.tables.bookingHoursChange).toHaveLength(1);
    expect(db.tables.bookingHoursChange[0]).toMatchObject({ previousEndTime: "19:30", newEndTime: "23:30", previousTotal: ORIGINAL.total, newTotal: LONGER.total });
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledWith("PAID", "camille@example.com", expect.anything(), null, "day-care-hours-gap-paid-proposal-1");
    expect(emailMock.sendDayCareHoursGapTeamEmail).toHaveBeenCalledWith("PAID", expect.anything(), "day-care-hours-gap-team-paid-proposal-1");

    // Même événement rejoué : écarté par le verrou des événements.
    const replay = await signedWebhook("checkout.session.completed", paidSession(), "evt_paid_1");
    expect(await replay.json()).toMatchObject({ duplicate: true });
    // Même paiement dans un autre événement : aucun second effet.
    expect((await signedWebhook("checkout.session.completed", paidSession(), "evt_paid_2")).status).toBe(200);

    expect(db.tables.bookingHoursChange).toHaveLength(1);
    expect(bookingRow().totalPrice).toBe(LONGER.total);
    expect(fakeStripe.refunds.create).not.toHaveBeenCalled();
    expect(emailMock.sendDayCareHoursGapEmail).toHaveBeenCalledTimes(1);
  });

  it("événement non signé ou mal signé : refusé, rien n'est appliqué", async () => {
    seedBooking();
    seedProposal();
    const body = JSON.stringify({ id: "evt_forged", object: "event", type: "checkout.session.completed", data: { object: paidSession() } });
    const unsigned = await webhook(new NextRequest("http://localhost/api/stripe/webhook", { method: "POST", body }));
    const forged = await signedWebhook("checkout.session.completed", paidSession(), "evt_forged_2", "whsec_autre_secret");

    expect(unsigned.status).toBe(400);
    expect(forged.status).toBe(400);
    expect(proposalRow().status).toBe("AWAITING_PAYMENT");
    expect(bookingRow().endTime).toBe("19:30");
    expect(db.tables.stripeWebhookEvent).toHaveLength(0);
  });

  it("payment_intent.succeeded d'un écart : ignoré (ni Payment, ni confirmation, ni facture)", async () => {
    seedBooking();
    seedProposal();
    const response = await signedWebhook("payment_intent.succeeded", {
      id: "pi_gap_1", object: "payment_intent", status: "succeeded", amount_received: GAP_CENTS,
      metadata: { type: "day_care_hours_gap", hoursProposalId: "proposal-1" },
    });
    expect(response.status).toBe(200);
    expect(bookingRow().endTime).toBe("19:30");
    expect(proposalRow().status).toBe("AWAITING_PAYMENT");
  });

  it("paiement tardif après expiration : jamais appliqué, remboursé en entier, équipe alertée", async () => {
    seedBooking();
    seedProposal({ status: "EXPIRED", closedAt: DEADLINE, stripeCheckoutSessionId: "cs_test_1" });
    const response = await signedWebhook("checkout.session.completed", paidSession(), "evt_late_1");

    expect(response.status).toBe(200);
    expect(bookingRow()).toMatchObject({ startTime: "09:30", endTime: "19:30", totalPrice: ORIGINAL.total });
    expect(db.tables.bookingHoursChange).toHaveLength(0);
    expect(fakeStripe.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: "pi_gap_1", metadata: expect.objectContaining({ type: "day_care_hours_gap", bookingId: "booking-1" }) }),
      { idempotencyKey: "day-care-hours-gap:proposal-1:late-refund:pi_gap_1" }
    );
    expect(proposalRow()).toMatchObject({
      status: "EXPIRED", latePaymentIntentId: "pi_gap_1", lateAmountCents: GAP_CENTS, lateRefundId: "re_test_1",
      lateRefundStatus: "SUCCEEDED", teamAttentionAt: expect.any(Date), teamAcknowledgedAt: null,
    });
    expect(emailMock.sendDayCareHoursGapTeamEmail).toHaveBeenCalledWith("LATE_PAYMENT", expect.anything(), "day-care-hours-gap-late-pi_gap_1");

    // Rejeu sous un autre identifiant : même remboursement (idempotence), aucun second.
    await signedWebhook("checkout.session.completed", paidSession(), "evt_late_2");
    expect(new Set(fakeStripe.refunds.create.mock.calls.map((call) => (call[1] as { idempotencyKey: string }).idempotencyKey)).size).toBe(1);
    expect(bookingRow().endTime).toBe("19:30");
  });

  it("montant payé différent de l'écart : rien d'appliqué, remboursé, modification annulée", async () => {
    seedBooking();
    seedProposal();
    await signedWebhook("checkout.session.completed", paidSession({ amount_total: GAP_CENTS - 100 }));
    expect(bookingRow().endTime).toBe("19:30");
    expect(proposalRow()).toMatchObject({ status: "CANCELLED", latePaymentIntentId: "pi_gap_1" });
    expect(fakeStripe.refunds.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["arrivée", 0, 2, false],
    ["départ", -2, 0, false],
    ["départ, garderie bloquée à la main", -2, 0, true],
  ])("hébergement accepté le même jour (%s) : rien d'appliqué, remboursé en entier, équipe alertée", async (_label, start, end, blocked) => {
    seedBooking();
    seedProposal();
    seedBoarding(start, end);
    if (blocked) {
      db.tables.availability.push({ id: "blocage", serviceType: "DAY_CARE", date: new Date(`${START_KEY}T00:00:00Z`), available: false, maxSlots: 0 });
    }
    const response = await signedWebhook("checkout.session.completed", paidSession());

    expect(response.status).toBe(200);
    expect(bookingRow()).toMatchObject({ startTime: "09:30", endTime: "19:30", totalPrice: ORIGINAL.total, status: "CONFIRMED" });
    expect(db.tables.bookingHoursChange).toHaveLength(0);
    expect(fakeStripe.refunds.create).toHaveBeenCalledTimes(1);
    // Sans montant : Stripe rembourse tout le paiement.
    expect(fakeStripe.refunds.create.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_gap_1" });
    expect(fakeStripe.refunds.create.mock.calls[0][0]).not.toHaveProperty("amount");
    expect(proposalRow()).toMatchObject({
      status: "CANCELLED", latePaymentIntentId: "pi_gap_1", lateAmountCents: GAP_CENTS, lateRefundStatus: "SUCCEEDED",
      closeReason: "Paiement non appliqué : hébergement accepté le même jour (arrivée et départ compris)", teamAttentionAt: expect.any(Date),
    });
    expect(emailMock.sendDayCareHoursGapTeamEmail.mock.calls.map(([kind]) => kind)).toEqual(["LATE_PAYMENT"]);
    expect(emailMock.sendDayCareHoursGapEmail).not.toHaveBeenCalled();

    // Rejeu sous un autre événement : toujours un seul remboursement chez Stripe.
    await signedWebhook("checkout.session.completed", paidSession(), "evt_rejeu");
    expect(fakeStripe.idempotent.size).toBe(1);
    expect(bookingRow().endTime).toBe("19:30");
  });

  it.each([
    ["demande non acceptée", 0, 2, { status: "PENDING" }],
    ["départ la veille", -3, -1, {}],
  ])("hébergement sans conflit (%s) : le paiement est appliqué, sous les verrous de l'acceptation", async (_label, start, end, overrides) => {
    seedBooking();
    seedProposal();
    seedBoarding(start, end, overrides);
    await signedWebhook("checkout.session.completed", paidSession());

    expect(bookingRow().endTime).toBe("23:30");
    expect(proposalRow().status).toBe("PAID");
    expect(fakeStripe.refunds.create).not.toHaveBeenCalled();
    expect((db.client.$executeRaw as ReturnType<typeof vi.fn>).mock.calls.map(([, key]) => key)).toEqual([
      `booking-confirmation:BOARDING:${START_KEY}`,
      `booking-confirmation:DAY_CARE:${START_KEY}`,
    ]);
  });

  it("blocage manuel seul : le paiement est appliqué", async () => {
    seedBooking();
    seedProposal();
    db.tables.availability.push({ id: "blocage", serviceType: "DAY_CARE", date: new Date(`${START_KEY}T00:00:00Z`), available: false, maxSlots: 0 });
    await signedWebhook("checkout.session.completed", paidSession());
    expect(proposalRow().status).toBe("PAID");
  });

  it("remboursement impossible : 500 pour que Stripe rejoue, équipe alertée", async () => {
    seedBooking();
    seedProposal({ status: "REFUSED" });
    fakeStripe.refunds.create.mockRejectedValueOnce(new Error("Stripe indisponible"));
    const response = await signedWebhook("checkout.session.completed", paidSession());
    expect(response.status).toBe(500);
    expect(proposalRow().lateRefundStatus).toBe("FAILED");
    expect(emailMock.sendDayCareHoursGapTeamEmail).toHaveBeenCalledWith("REFUND_FAILED", expect.anything(), "day-care-hours-gap-refund-failed-pi_gap_1");
    expect(db.tables.stripeWebhookEvent).toHaveLength(0);
  });

  it("checkout.session.expired : la session est libérée pour une nouvelle tentative", async () => {
    seedBooking();
    seedProposal({ stripeCheckoutSessionId: "cs_test_1", checkoutAttempt: 1, checkoutExpiresAt: DEADLINE });
    await signedWebhook("checkout.session.expired", { ...paidSession(), payment_status: "unpaid", status: "expired" });
    expect(proposalRow()).toMatchObject({ stripeCheckoutSessionId: null, checkoutExpiresAt: null, status: "AWAITING_PAYMENT" });
    expect(db.tables.booking).toHaveLength(1);
  });
});

describe("e-mails M1 à M4 (maquette H3)", () => {
  const input = {
    clientName: "Camille", petName: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
    before: { startTime: "09:30", endTime: "19:30", total: 35 }, after: { startTime: "09:30", endTime: "23:30", total: 45 },
    gap: 10, deadlineAt: new Date("2026-12-11T19:00:00Z"),
    accountUrl: "https://site.test/dashboard/bookings/booking-1/hours#email=camille%40exemple.fr",
    note: "Vous restez jusqu'à la fermeture du parc.",
  };
  // Liens hors lien d’appel (numéro de Mégane).
  const links = (html: string) => [...html.matchAll(/href="(?!tel:)([^"]+)"/g)].map((match) => match[1]);
  const flat = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
  // Textes allemands de la relecture du 6/12 (rapport PR 50/51, §2), avec
  // insécables après le jour et avant « Uhr ».
  const GERMAN_PROPOSED = "Mégane schlägt für Biscuit am Samstag, 12.\u00a0Dezember, neue Betreuungszeiten\u00a0vor: 09:30–23:30\u00a0Uhr statt 09:30–19:30\u00a0Uhr. Die Differenz von 10\u00a0€ können Sie nur auf unserer Website in Ihrem Kundenbereich bezahlen; dort können Sie die Änderung auch ablehnen. Bitte bezahlen Sie bis Freitag, 11.\u00a0Dezember, 20\u00a0Uhr. Bis zur Zahlung gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung.";
  const GERMAN_REMINDER = "Erinnerung: Die vorgeschlagene Änderung der Betreuungszeiten für Biscuit wartet auf Ihre Antwort. Zu\u00a0zahlende\u00a0Differenz:\u00a010\u00a0€. Bitte bezahlen Sie bis Freitag, 11.\u00a0Dezember, 20\u00a0Uhr. Danach entfällt die Änderung, und Ihre ursprünglichen Zeiten bleiben gültig: 09:30–19:30\u00a0Uhr\u00a0· 35\u00a0€.";
  const GERMAN_PAID = "Vielen Dank, die Differenz von 10\u00a0€ ist bezahlt. Die neuen Betreuungszeiten für Biscuit gelten: 09:30–23:30\u00a0Uhr. Diese Nachricht dient als Zahlungsbestätigung.";
  const GERMAN_REFUSED = "Sie haben die Änderung der Betreuungszeiten abgelehnt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig. Bleiben Sie länger als geplant? Bitte rufen Sie Mégane vorher an.";
  const GERMAN_EXPIRED = "Die Frist zur Zahlung ist abgelaufen. Die Änderung entfällt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig. Bleiben Sie länger als geplant? Bitte rufen Sie Mégane vorher an.";
  // Ancienne note du bas du bloc allemand, retirée : doublon du sous-titre.
  const GERMAN_POINTER = "Hinweis: Die vollständige Nachricht folgt unten";
  // Langue inconnue : la phrase allemande sous « Hallo Camille, », au début de la partie anglaise.
  const germanLine = (kind: "PROPOSED" | "REMINDER" | "PAID" | "REFUSED" | "EXPIRED", value = input) => {
    const lines = buildDayCareHoursGapEmail(kind, value).text.split("\n");
    return lines[lines.indexOf("Hallo Camille,") + 1];
  };
  // Client allemand : texte du bloc allemand, avant le premier filet.
  const germanBlock = (kind: "PROPOSED" | "REMINDER" | "PAID" | "REFUSED" | "EXPIRED", value = input) => {
    const { text } = buildDayCareHoursGapEmail(kind, value, "de");
    return text.slice(0, text.indexOf("\n\n──────────\n"));
  };

  it("M1 sans langue connue : français, anglais, espagnol ; textes du tableau ; un seul lien, vers la réservation", () => {
    const email = buildDayCareHoursGapEmail("PROPOSED", input);
    const text = flat(email.text);
    expect(flat(email.subject)).toBe("Horaires modifiés : 10 € à payer pour la garde de Biscuit / New times: 10 € to pay for Biscuit’s day care");
    expect(text).toContain("Mégane propose de modifier les horaires de la garde de Biscuit, le samedi 12 décembre.");
    expect(text).toContain("Ouvrir ma réservation : https://site.test/");
    expect(text).toContain("Vous pourrez y payer l’écart de 10 € ou refuser la modification. Il faudra vous connecter.");
    expect(text).toContain("Tant que l’écart n’est pas payé, vos horaires d’origine restent valables. Vous avez jusqu’au vendredi 11 décembre, 20 h.");
    expect(text).toContain("Le paiement se fait uniquement sur le site, dans votre espace client.");
    expect(text).toContain("Mégane suggests new times for Biscuit’s day care on Saturday 12 December.");
    expect(text).toContain("Until the difference is paid, your original times stay valid. You have until Friday 11 December, 8 pm.");
    expect(text).toContain("Mégane propone cambiar el horario de la guardería de Biscuit el sábado 12 de diciembre.");
    expect(text).toContain("Mientras no se pague la diferencia, se mantiene su horario original. Tiene hasta el viernes 11 de diciembre a las 20:00.");
    expect(text).toContain("La Patte Dorée, Bussy-Saint-Georges (77). Service indépendant, non affilié à Disneyland Paris.");
    expect(email.html).toContain("Abrir mi reserva");
    expect(links(email.html).every((link) => link === input.accountUrl)).toBe(true);
    expect(links(email.html)).toHaveLength(3);
    expect(email.html).not.toMatch(/checkout\.stripe|buy\.stripe|Payer l|Pay the|Pagar la/);
    // Sans client allemand : la ligne allemande juste sous le renvoi, au début de la partie anglaise.
    expect(email.html).not.toContain('<section lang="de">');
    expect(email.text).toContain(`Hinweis: Die englische Version dieser Nachricht finden Sie weiter unten.\nHallo Camille,\n${GERMAN_PROPOSED}\n`);
    expect(email.text).not.toContain(GERMAN_POINTER);
    expect(email.html.indexOf('<section lang="en">')).toBeLessThan(email.html.indexOf("schlägt für Biscuit am Samstag"));
  });

  it("numéro formaté avec lien d'appel dans les trois langues, comme l’e-mail d’information", () => {
    const email = buildDayCareHoursGapEmail("PROPOSED", input);
    expect(email.text).toContain("appelez Mégane au 07 64 46 12 70.");
    expect(email.text).toContain("call Mégane on +33 7 64 46 12 70.");
    expect(email.text).toContain("llame a Mégane al +33 7 64 46 12 70.");
    expect(email.text).not.toContain("+33764461270");
    expect(email.html.match(/<a href="tel:\+33764461270"[^>]*>(07 64 46 12 70|\+33 7 64 46 12 70)<\/a>/g)).toHaveLength(3);
  });

  it("le mot de Mégane reste en français, signalé « (en français) » dans les blocs anglais et espagnol", () => {
    const text = buildDayCareHoursGapEmail("PROPOSED", input).text;
    expect(text).toContain("Mot de Mégane : « Vous restez jusqu'à la fermeture du parc. »");
    expect(text).toContain("Note from Mégane (in French): “Vous restez jusqu'à la fermeture du parc.”");
    expect(text).toContain("Mensaje de Mégane (en francés): «Vous restez jusqu'à la fermeture du parc.»");
  });

  it("M2 relance : objet et texte du tableau, bouton vers la réservation", () => {
    const email = buildDayCareHoursGapEmail("REMINDER", input, "fr");
    expect(flat(email.subject)).toBe("Rappel : 10 € à payer avant vendredi 20 h, garde de Biscuit");
    expect(flat(email.text)).toContain("La modification des horaires de la garde de Biscuit attend votre réponse. Écart à payer : 10 €.");
    expect(flat(email.text)).toContain("Passé ce délai, la modification est annulée et vos horaires d’origine restent valables : 9 h 30 à 19 h 30 · 35 €.");
    expect(links(email.html)).toEqual([input.accountUrl]);
  });

  it("M3 reçu : objet, texte et lignes de la maquette, sans bouton", () => {
    const email = buildDayCareHoursGapEmail("PAID", input, "fr");
    const text = flat(email.text);
    expect(flat(email.subject)).toBe("Horaires modifiés et payés : garde de Biscuit, samedi 12 décembre");
    expect(text).toContain("Merci, l’écart de 10 € est payé. Les nouveaux horaires de la garde de Biscuit sont en vigueur.");
    expect(text).toContain("Horaires : 9 h 30 à 23 h 30");
    expect(text).toContain("Prix de la garde : 45 €");
    expect(text).toContain("Écart payé : 10 €");
    expect(text).toContain("Ce message sert de reçu pour l’écart.");
    expect(links(email.html)).toEqual([]);
  });

  it("M4 refus et délai passé : objet de chaque variante, texte de chaque variante, « Appelez Mégane avant »", () => {
    const refused = buildDayCareHoursGapEmail("REFUSED", input, "fr");
    const expired = buildDayCareHoursGapEmail("EXPIRED", input, "fr");
    expect(refused.subject).toBe("Modification refusée : garde de Biscuit");
    expect(expired.subject).toBe("Délai de paiement dépassé : garde de Biscuit");
    expect(refused.text).toContain("Vous avez refusé la modification des horaires de la garde de Biscuit. Rien n’est débité.");
    expect(expired.text).toContain("Le délai pour payer est passé. La modification est annulée. Rien n’est débité.");
    expect(flat(refused.text)).toContain("Vos horaires : 9 h 30 à 19 h 30");
    expect(refused.text).toContain("Vous restez plus longtemps que prévu ? Appelez Mégane avant.");
    expect(refused.text).not.toContain("Mot de Mégane");
  });

  it("langue du client connue : un seul bloc, dans cette langue", () => {
    const en = buildDayCareHoursGapEmail("PAID", input, "en");
    expect(flat(en.subject)).toBe("New times confirmed and paid: Biscuit’s day care, Saturday 12 December");
    expect(en.text).toContain("This message is your receipt for the difference.");
    expect(en.html).not.toContain('<section lang="fr">');
    const es = buildDayCareHoursGapEmail("EXPIRED", input, "es");
    expect(es.subject).toBe("Plazo de pago vencido: guardería de Biscuit");
    expect(es.text).toContain("Ha pasado el plazo para pagar. El cambio se cancela. No se cobra nada.");
    expect(es.text).toContain("¿Se queda más tiempo del previsto? Llame antes a Mégane.");
  });

  it("client allemand : bloc allemand en tête, puis français, anglais et espagnol, sans note « Hinweis »", () => {
    const proposed = buildDayCareHoursGapEmail("PROPOSED", input, "de");
    const body = proposed.html.slice(proposed.html.indexOf("<body"));
    const de = body.indexOf('<section lang="de">');
    const fr = body.indexOf('<section lang="fr">');
    const en = body.indexOf('<section lang="en">');
    const es = body.indexOf('<section lang="es">');
    expect(de).toBeGreaterThan(-1);
    expect(de < fr && fr < en && en < es).toBe(true);
    // Pas de note « Hinweis » : le sous-titre dit déjà quelles langues suivent.
    expect(body.slice(de, fr)).not.toContain("Die englische Version");
    expect(body.slice(en, es)).not.toContain("Hinweis");
    expect(links(proposed.html).every((link) => link === input.accountUrl)).toBe(true);
    expect(links(proposed.html)).toHaveLength(4);
    for (const kind of DAY_CARE_HOURS_GAP_EMAIL_KINDS) {
      const email = buildDayCareHoursGapEmail(kind, input, "de");
      expect(email.html, kind).not.toContain("Hinweis");
      expect(email.text, kind).not.toContain("Hinweis");
      expect(email.text.startsWith("Hallo Camille,\n\n"), kind).toBe(true);
    }
  });

  it("client allemand, annonce : tableau Vorher / Jetzt / Differenz, mot de Mégane, bouton, encadré, comme en français", () => {
    const { html } = buildDayCareHoursGapEmail("PROPOSED", input, "de");
    const block = html.slice(html.indexOf('<section lang="de">'), html.indexOf('<section lang="fr">'));
    expect(flat(germanBlock("PROPOSED"))).toBe([
      "Hallo Camille,", "",
      "Mégane schlägt für Biscuit am Samstag, 12. Dezember, neue Betreuungszeiten vor.", "",
      "Vorher: 09:30–19:30 Uhr · 35 €",
      "Jetzt: 09:30–23:30 Uhr · 45 €",
      "Zu zahlende Differenz: 10 €", "",
      "Nachricht von Mégane (auf Französisch): „Vous restez jusqu'à la fermeture du parc.“", "",
      `Meine Buchung öffnen: ${input.accountUrl}`, "",
      "Die Differenz von 10 € können Sie nur auf unserer Website in Ihrem Kundenbereich bezahlen; dort können Sie die Änderung auch ablehnen.", "",
      "Bitte bezahlen Sie bis Freitag, 11. Dezember, 20 Uhr. Bis zur Zahlung gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung.", "",
      "Fragen? Antworten Sie auf diese Nachricht oder rufen Sie Mégane an: +33 7 64 46 12 70.",
      "La Patte Dorée, Bussy-Saint-Georges (77). Unabhängiger Dienst, nicht mit Disneyland Paris verbunden.",
    ].join("\n"));
    // Même ordre que le bloc français : tableau, mot, bouton, explication, encadré.
    const at = (value: string) => block.indexOf(value);
    for (const value of ["Vorher", "Jetzt", "Zu\u00a0zahlende\u00a0Differenz", "Nachricht von Mégane", "Meine Buchung öffnen", "nur auf unserer Website", "Bis zur Zahlung", "Fragen?", "Unabhängiger Dienst"]) {
      expect(at(value), value).toBeGreaterThan(-1);
    }
    expect(at("Zu\u00a0zahlende\u00a0Differenz")).toBeLessThan(at("Nachricht von Mégane"));
    expect(at("Nachricht von Mégane")).toBeLessThan(at("Meine Buchung öffnen"));
    expect(at("Meine Buchung öffnen")).toBeLessThan(at("Bis zur Zahlung"));
    // Numéro international, en lien d’appel.
    expect(block).toMatch(/<a href="tel:\+33764461270"[^>]*>\+33 7 64 46 12 70<\/a>/);
    // « vor » ne reste pas seul en début de ligne (revue Design de d481dee, §2).
    expect(block).toContain("neue Betreuungszeiten\u00a0vor.");
    // Encadré : la date limite d’abord, puis la règle (relecture de d481dee, §1).
    expect(at("Bitte bezahlen Sie bis")).toBeLessThan(at("Bis zur Zahlung"));
    // Sans mot de Mégane : pas de ligne « Nachricht von Mégane ».
    expect(germanBlock("PROPOSED", { ...input, note: " " })).not.toContain("Nachricht von");
  });

  it("client allemand, relance : courte comme en français, sans tableau ni mot de Mégane", () => {
    expect(flat(germanBlock("REMINDER"))).toBe([
      "Hallo Camille,", "",
      "Erinnerung: Die vorgeschlagene Änderung der Betreuungszeiten für Biscuit wartet auf Ihre Antwort. Zu zahlende Differenz: 10 €.", "",
      "Bitte bezahlen Sie bis Freitag, 11. Dezember, 20 Uhr. Danach entfällt die Änderung, und Ihre ursprünglichen Zeiten bleiben gültig: 09:30–19:30 Uhr · 35 €.", "", "",
      `Meine Buchung öffnen: ${input.accountUrl}`, "",
      "Fragen? Antworten Sie auf diese Nachricht oder rufen Sie Mégane an: +33 7 64 46 12 70.",
      "La Patte Dorée, Bussy-Saint-Georges (77). Unabhängiger Dienst, nicht mit Disneyland Paris verbunden.",
    ].join("\n"));
  });

  it("relance : même structure dans les quatre langues (maquette H3, M2)", () => {
    const section = (html: string, locale: string) => {
      const start = html.indexOf(`<section lang="${locale}">`);
      return html.slice(start, html.indexOf("</section>", start));
    };
    const shape = (html: string) => ({
      paragraphs: (html.match(/<p /g) ?? []).length,
      buttons: (html.match(/href="(?!tel:)/g) ?? []).length,
      tables: (html.match(/<table role="presentation" width="100%" style="width:100%; border-collapse:collapse;/g) ?? []).length,
    });
    const shapes = (["de", "fr", "en", "es"] as const).map((locale) => shape(section(buildDayCareHoursGapEmail("REMINDER", input, locale).html, locale)));
    // Salutation, deux phrases, bouton, contact, mention.
    for (const value of shapes) expect(value).toEqual({ paragraphs: 6, buttons: 1, tables: 0 });
    // Bloc allemand du client allemand : pas de tableau, pas de mot de Mégane, en texte non plus.
    const de = germanBlock("REMINDER");
    expect(de).not.toMatch(/Vorher|Jetzt:|Nachricht von/);
    for (const locale of ["fr", "en", "es"] as const) {
      expect(buildDayCareHoursGapEmail("REMINDER", input, locale).text, locale).not.toMatch(/Mot de|Note from|Mensaje de|Avant :|Before:|Antes:/);
    }
  });

  it("client allemand, reçu : tableau avec les nouveaux horaires, sans bouton", () => {
    const block = flat(germanBlock("PAID"));
    expect(block).toContain("Vielen Dank, die Differenz von 10 € ist bezahlt. Die neuen Betreuungszeiten für Biscuit gelten: 09:30–23:30 Uhr.");
    expect(block).toContain("Betreuung: Samstag, 12. Dezember\nZeiten: 09:30–23:30 Uhr\nPreis der Betreuung: 45 €\nBezahlte Differenz: 10 €");
    expect(block).toContain("Diese Nachricht dient als Zahlungsbestätigung.");
    expect(block).toContain("rufen Sie Mégane an: +33 7 64 46 12 70.");
    expect(block).toContain("Unabhängiger Dienst, nicht mit Disneyland Paris verbunden.");
    expect(block).not.toMatch(/Meine Buchung öffnen|Nachricht von/);
  });

  it("client allemand, refus et délai passé : horaires d’origine, « Bitte rufen Sie Mégane vorher an » puis le numéro", () => {
    const leads = {
      REFUSED: "Sie haben die Änderung der Betreuungszeiten abgelehnt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig.",
      EXPIRED: "Die Frist zur Zahlung ist abgelaufen. Die Änderung entfällt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig.",
    };
    for (const [kind, lead] of Object.entries(leads) as ["REFUSED" | "EXPIRED", string][]) {
      expect(flat(germanBlock(kind)), kind).toBe([
        "Hallo Camille,", "", lead, "",
        "Ihre Zeiten: 09:30–19:30 Uhr",
        "Preis der Betreuung: 35 €", "",
        "Bleiben Sie länger als geplant? Bitte rufen Sie Mégane vorher an.", "",
        "Fragen? Antworten Sie auf diese Nachricht oder rufen Sie Mégane an: +33 7 64 46 12 70.",
        "La Patte Dorée, Bussy-Saint-Georges (77). Unabhängiger Dienst, nicht mit Disneyland Paris verbunden.",
      ].join("\n"));
      expect(buildDayCareHoursGapEmail(kind, input, "de").html, kind).not.toContain("Meine Buchung öffnen");
    }
  });

  it("ordre des blocs selon la langue : allemand en tête pour un client allemand seulement", () => {
    const order = (html: string) => {
      const body = html.slice(html.indexOf("<body"));
      return [...body.matchAll(/<section lang="(\w+)">/g)].map((match) => match[1]);
    };
    for (const kind of ["PROPOSED", "REMINDER", "PAID", "REFUSED", "EXPIRED"] as const) {
      expect(order(buildDayCareHoursGapEmail(kind, input, "de").html), kind).toEqual(["de", "fr", "en", "es"]);
      // Langue inconnue : ordre inchangé, texte allemand au début de la partie anglaise.
      const all = buildDayCareHoursGapEmail(kind, input);
      expect(order(all.html), kind).toEqual(["fr", "en", "es"]);
      expect(all.text.indexOf("Bonjour Camille,"), kind).toBeLessThan(all.text.indexOf("Hallo Camille,"));
      expect(all.text.indexOf("Hallo Camille,"), kind).toBeLessThan(all.text.indexOf("Hello Camille,"));
      for (const locale of ["fr", "en", "es"] as const) {
        const single = buildDayCareHoursGapEmail(kind, input, locale);
        expect(order(single.html), `${kind} ${locale}`).toEqual([locale]);
        expect(single.text, `${kind} ${locale}`).not.toContain("Hallo");
      }
    }
  });

  it("allemand : relance distincte de l’annonce, refus distinct du délai passé", () => {
    expect(germanLine("REMINDER")).toBe(GERMAN_REMINDER);
    expect(germanLine("PAID")).toBe(GERMAN_PAID);
    expect(germanLine("REFUSED")).toBe(GERMAN_REFUSED);
    expect(germanLine("EXPIRED")).toBe(GERMAN_EXPIRED);
    expect(germanLine("REMINDER")).not.toBe(germanLine("PROPOSED"));
    expect(germanLine("EXPIRED")).not.toBe(germanLine("REFUSED"));
    // Le délai passé ne dit pas au client qu’il a refusé, ni « zurückgezogen ».
    expect(germanLine("EXPIRED")).not.toMatch(/abgelehnt|zurückgezogen/);
    expect(germanLine("PAID")).not.toContain("Quittung");
    // Cinq textes, tous différents (aucun cas ne partage la ligne d’un autre).
    const kinds = ["PROPOSED", "REMINDER", "PAID", "REFUSED", "EXPIRED"] as const;
    expect(new Set(kinds.map((kind) => germanLine(kind))).size).toBe(kinds.length);
    // Sans client allemand, la même ligne sous le renvoi de la partie anglaise.
    expect(buildDayCareHoursGapEmail("REMINDER", input).text).toContain(`Hinweis: Die englische Version dieser Nachricht finden Sie weiter unten.\nHallo Camille,\n${GERMAN_REMINDER}\n`);
  });

  it("client allemand : objet et titre en allemand pour chaque e-mail (relecture des captures, §1), sous-titre allemand", () => {
    const title = (html: string) => html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
    const subtitle = (html: string) => html.match(/<\/h1>\s*<p[^>]*>([^<]*)<\/p>/)?.[1];
    const expected = {
      PROPOSED: ["Neue Zeiten: 10 € zu zahlen für die Tagesbetreuung von Biscuit", "Differenz zu zahlen"],
      REMINDER: ["Erinnerung: 10 € zu zahlen bis Freitag, 20 Uhr, Betreuung von Biscuit", "Erinnerung: Differenz zu zahlen"],
      PAID: ["Neue Zeiten bezahlt: Betreuung von Biscuit, Samstag, 12. Dezember", "Differenz bezahlt"],
      // Objets et titres distincts : le client voit s’il a refusé ou si le délai est passé.
      REFUSED: ["Änderung abgelehnt: Betreuung von Biscuit", "Änderung abgelehnt"],
      EXPIRED: ["Zahlungsfrist abgelaufen: Betreuung von Biscuit", "Änderung entfällt"],
    } as const;
    for (const [kind, [subject, heading]] of Object.entries(expected) as [keyof typeof expected, readonly [string, string]][]) {
      const email = buildDayCareHoursGapEmail(kind, input, "de");
      expect(flat(email.subject), kind).toBe(subject);
      expect(title(email.html), kind).toBe(heading);
      expect(subtitle(email.html), kind).toBe("Weiter unten auf Französisch, Englisch und Spanisch");
      expect(email.html, kind).not.toContain("English and Spanish below");
      // Montant, jour et heure insécables dans l’objet.
      expect(email.subject, kind).not.toMatch(/\d €|\d\. [A-Z]|\d Uhr/);
    }
    // Cinq objets distincts.
    const subjects = DAY_CARE_HOURS_GAP_EMAIL_KINDS.map((kind) => buildDayCareHoursGapEmail(kind, input, "de").subject);
    expect(new Set(subjects).size).toBe(DAY_CARE_HOURS_GAP_EMAIL_KINDS.length);
    // Plusieurs jours, limite à la demi-heure.
    const range = { ...input, endDate: "2026-12-13", deadlineAt: new Date("2026-12-11T19:30:00Z") };
    expect(flat(buildDayCareHoursGapEmail("REMINDER", range, "de").subject)).toBe("Erinnerung: 10 € zu zahlen bis Freitag, 20:30 Uhr, Betreuung von Biscuit");
    expect(flat(buildDayCareHoursGapEmail("PAID", range, "de").subject)).toBe("Neue Zeiten bezahlt: Betreuung von Biscuit, Samstag, 12. Dezember bis Sonntag, 13. Dezember");
  });

  it("sous-titre juste selon la langue : il dit quelles langues suivent", () => {
    const subtitle = (html: string) => html.match(/<\/h1>\s*<p[^>]*>([^<]*)<\/p>/)?.[1];
    for (const kind of ["PROPOSED", "REMINDER", "PAID", "REFUSED", "EXPIRED"] as const) {
      // Client allemand : le français, l’anglais et l’espagnol suivent le bloc allemand.
      expect(subtitle(buildDayCareHoursGapEmail(kind, input, "de").html), kind).toBe("Weiter unten auf Französisch, Englisch und Spanisch");
      // Langue inconnue : le français en tête, puis l’anglais et l’espagnol.
      expect(subtitle(buildDayCareHoursGapEmail(kind, input).html), kind).toBe("English and Spanish below");
      // Une seule langue : rien ne suit, pas de sous-titre.
      for (const locale of ["fr", "en", "es"] as const) {
        expect(subtitle(buildDayCareHoursGapEmail(kind, input, locale).html), `${kind} ${locale}`).toBeUndefined();
      }
    }
  });

  it("reçu allemand : les nouveaux horaires dans la ligne allemande (relecture CGV et e-mails, §3)", () => {
    expect(germanLine("PAID")).toContain("Die neuen Betreuungszeiten für Biscuit gelten: 09:30–23:30\u00a0Uhr.");
    const later = { ...input, after: { ...input.after, endTime: "22:00" } };
    expect(germanLine("PAID", later)).toContain("gelten: 09:30–22:00\u00a0Uhr.");
    // Annonce : nouveaux et anciens horaires.
    expect(germanLine("PROPOSED", later)).toContain("vor: 09:30–22:00\u00a0Uhr statt 09:30–19:30\u00a0Uhr.");
  });

  it("objets et titres français, anglais et espagnol, indépendants de l’allemand", () => {
    const title = (html: string) => html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
    const expected = {
      PROPOSED: {
        fr: ["Horaires modifiés : 10 € à payer pour la garde de Biscuit", "Écart à payer"],
        en: ["New times: 10 € to pay for Biscuit’s day care", "Difference to pay"],
        es: ["Nuevo horario: 10 € por pagar, guardería de Biscuit", "Diferencia por pagar"],
      },
      REMINDER: {
        fr: ["Rappel : 10 € à payer avant vendredi 20 h, garde de Biscuit", "Rappel : écart à payer"],
        en: ["Reminder: 10 € to pay before Friday 8 pm, Biscuit’s day care", "Reminder: difference to pay"],
        es: ["Recordatorio: 10 € por pagar antes del viernes a las 20:00, guardería de Biscuit", "Recordatorio: diferencia por pagar"],
      },
      PAID: {
        fr: ["Horaires modifiés et payés : garde de Biscuit, samedi 12 décembre", "Horaires modifiés et payés"],
        en: ["New times confirmed and paid: Biscuit’s day care, Saturday 12 December", "New times confirmed and paid"],
        es: ["Horario modificado y pagado: guardería de Biscuit, sábado 12 de diciembre", "Horario modificado y pagado"],
      },
      // Objets distincts, comme en allemand : le client voit s’il a refusé ou si le délai est passé.
      REFUSED: {
        fr: ["Modification refusée : garde de Biscuit", "Modification refusée"],
        en: ["Change declined: Biscuit’s day care", "Change declined"],
        es: ["Cambio rechazado: guardería de Biscuit", "Cambio rechazado"],
      },
      EXPIRED: {
        fr: ["Délai de paiement dépassé : garde de Biscuit", "Modification annulée"],
        en: ["Payment deadline passed: Biscuit’s day care", "Change cancelled"],
        es: ["Plazo de pago vencido: guardería de Biscuit", "Cambio cancelado"],
      },
    } as const;
    for (const [kind, byLocale] of Object.entries(expected) as [keyof typeof expected, (typeof expected)[keyof typeof expected]][]) {
      for (const locale of ["fr", "en", "es"] as const) {
        const email = buildDayCareHoursGapEmail(kind, input, locale);
        expect(flat(email.subject), `${kind} ${locale}`).toBe(byLocale[locale][0]);
        expect(flat(title(email.html) ?? ""), `${kind} ${locale}`).toBe(byLocale[locale][1]);
      }
      // Langue inconnue : objet français / anglais, titre français, « English and Spanish below ».
      const all = buildDayCareHoursGapEmail(kind, input);
      expect(flat(all.subject), kind).toBe(`${byLocale.fr[0]} / ${byLocale.en[0]}`);
      expect(flat(title(all.html) ?? ""), kind).toBe(byLocale.fr[1]);
      expect(all.html, kind).toContain("English and Spanish below");
    }
    // Cinq objets distincts dans chaque langue, et pour une langue inconnue.
    for (const locale of ["fr", "en", "es", undefined] as const) {
      const subjects = DAY_CARE_HOURS_GAP_EMAIL_KINDS.map((kind) => buildDayCareHoursGapEmail(kind, input, locale).subject);
      expect(new Set(subjects).size, String(locale)).toBe(DAY_CARE_HOURS_GAP_EMAIL_KINDS.length);
    }
    expect(flat(buildDayCareHoursGapEmail("REFUSED", input).subject)).toBe("Modification refusée : garde de Biscuit / Change declined: Biscuit’s day care");
    expect(flat(buildDayCareHoursGapEmail("EXPIRED", input).subject)).toBe("Délai de paiement dépassé : garde de Biscuit / Payment deadline passed: Biscuit’s day care");
  });

  it("relance allemande : finit par les horaires et le prix d’origine, comme en français, anglais et espagnol (revue Design de 1d5ab8e, §1)", () => {
    const other = { ...input, before: { startTime: "08:00", endTime: "18:15", total: 30 } };
    for (const [value, original] of [[input, "09:30–19:30\u00a0Uhr\u00a0· 35\u00a0€"], [other, "08:00–18:15\u00a0Uhr\u00a0· 30\u00a0€"]] as const) {
      const ending = `Danach entfällt die Änderung, und Ihre ursprünglichen Zeiten bleiben gültig: ${original}.`;
      // Client allemand : texte et HTML du bloc allemand.
      expect(germanBlock("REMINDER", value)).toContain(` ${ending}\n`);
      const { html } = buildDayCareHoursGapEmail("REMINDER", value, "de");
      expect(html.slice(html.indexOf('<section lang="de">'), html.indexOf('<section lang="fr">'))).toContain(`${ending}</p>`);
      // Langue inconnue : la ligne allemande de la partie anglaise.
      expect(germanLine("REMINDER", value).endsWith(ending)).toBe(true);
    }
    // Les quatre langues finissent par les mêmes horaires d’origine.
    const endings = { fr: "restent valables : 9 h 30 à 19 h 30 · 35 €.", en: "stay valid: 9:30 am to 7:30 pm · 35 €.", es: "horario original: de 9:30 a 19:30 · 35 €.", de: "bleiben gültig: 09:30–19:30 Uhr · 35 €." };
    for (const [locale, ending] of Object.entries(endings)) {
      const text = flat(buildDayCareHoursGapEmail("REMINDER", input, locale).text);
      expect(text, locale).toContain(`${ending}\n`);
    }
  });

  it("refus : titre « Modification refusée », comme l’objet ; « annulée » reste pour le délai passé (revue Design de 1d5ab8e, §2)", () => {
    const title = (html: string) => flat(html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1] ?? "");
    const titles = {
      fr: ["Modification refusée", "Modification annulée"],
      en: ["Change declined", "Change cancelled"],
      es: ["Cambio rechazado", "Cambio cancelado"],
      de: ["Änderung abgelehnt", "Änderung entfällt"],
    } as const;
    for (const [locale, [refused, expired]] of Object.entries(titles)) {
      expect(title(buildDayCareHoursGapEmail("REFUSED", input, locale).html), locale).toBe(refused);
      expect(title(buildDayCareHoursGapEmail("EXPIRED", input, locale).html), locale).toBe(expired);
    }
    // Langue inconnue : titre français.
    expect(title(buildDayCareHoursGapEmail("REFUSED", input).html)).toBe("Modification refusée");
    expect(title(buildDayCareHoursGapEmail("EXPIRED", input).html)).toBe("Modification annulée");
    // Le titre du refus ne dit plus « annulée », ni dans le texte du refus.
    expect(buildDayCareHoursGapEmail("REFUSED", input, "fr").html).not.toContain("Modification annulée");
  });

  it("insécables : « Zu zahlende Differenz », « Écart à payer », « vendredi 11 décembre » et leurs équivalents ne se coupent pas (revue Design de 1d5ab8e, détails)", () => {
    const nb = (value: string) => value.replace(/ /g, "\u00a0");
    const expected = {
      fr: ["Écart à payer : 10 €", "vendredi 11 décembre", "samedi 12 décembre", "Rappel : écart à payer"],
      en: ["Difference to pay: 10 €", "Friday 11 December", "Saturday 12 December", "Reminder: difference to pay"],
      es: ["Diferencia por pagar: 10 €", "viernes 11 de diciembre", "sábado 12 de diciembre", "Recordatorio: diferencia por pagar"],
      de: ["Zu zahlende Differenz: 10 €", "11. Dezember", "12. Dezember", "Erinnerung: Differenz zu zahlen"],
    } as const;
    for (const [locale, [gapLine, deadline, day]] of Object.entries(expected)) {
      const reminder = buildDayCareHoursGapEmail("REMINDER", input, locale);
      // Relance : libellé et montant d’un bloc, date limite d’un bloc.
      expect(reminder.html, locale).toContain(nb(gapLine));
      expect(reminder.html, locale).toContain(nb(deadline));
      // Annonce : libellé du total d’un bloc, date de la garde d’un bloc.
      const proposed = buildDayCareHoursGapEmail("PROPOSED", input, locale);
      expect(proposed.html, locale).toContain(`>${nb(gapLine.slice(0, gapLine.lastIndexOf(":")).trimEnd())}</td>`);
      expect(proposed.html, locale).toContain(nb(day));
    }
    // Titres : « écart à payer » d’un bloc après « Rappel : ».
    const title = (html: string) => html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
    expect(title(buildDayCareHoursGapEmail("REMINDER", input, "fr").html)).toBe("Rappel : écart\u00a0à\u00a0payer");
    expect(title(buildDayCareHoursGapEmail("PROPOSED", input, "fr").html)).toBe("Écart\u00a0à\u00a0payer");
    // Plusieurs jours : chaque date d’un bloc, « du » et « au » libres.
    const range = buildDayCareHoursGapEmail("PROPOSED", { ...input, endDate: "2026-12-13" }, "fr").text;
    expect(range).toContain("du samedi\u00a012\u00a0décembre au dimanche\u00a013\u00a0décembre");
  });

  it("allemand : dates avec insécable après le jour et avant « Uhr », jamais coupées", () => {
    for (const kind of ["PROPOSED", "REMINDER"] as const) {
      const line = germanLine(kind);
      expect(line).toContain("Freitag, 11.\u00a0Dezember, 20\u00a0Uhr");
      expect(line).not.toMatch(/\d\. [A-ZÄÖÜ]|\d Uhr/);
    }
    expect(germanLine("PROPOSED")).toContain("am Samstag, 12.\u00a0Dezember, neue Betreuungszeiten\u00a0vor: 09:30–23:30\u00a0Uhr statt 09:30–19:30\u00a0Uhr.");
    // Plusieurs jours, limite à la demi-heure.
    const range = germanLine("PROPOSED", { ...input, endDate: "2026-12-13", deadlineAt: new Date("2026-12-11T19:30:00Z") });
    expect(range).toContain("für Biscuit von Samstag, 12.\u00a0Dezember, bis Sonntag, 13.\u00a0Dezember, neue Betreuungszeiten\u00a0vor: 09:30–23:30\u00a0Uhr statt 09:30–19:30\u00a0Uhr.");
    expect(range).toContain("bis Freitag, 11.\u00a0Dezember, 20:30\u00a0Uhr.");
    // Français, anglais, espagnol : la date d’un bloc aussi (revue Design de 1d5ab8e, détails).
    expect(buildDayCareHoursGapEmail("PROPOSED", input, "fr").text).toContain("le samedi\u00a012\u00a0décembre.");
    expect(buildDayCareHoursGapEmail("PROPOSED", input, "en").text).toContain("on Saturday\u00a012\u00a0December.");
  });
});

describe("e-mails M1 à M4 : mise en page et typographie (revue PR 50)", () => {
  const input = {
    clientName: "Camille", petName: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
    before: { startTime: "09:30", endTime: "19:30", total: 35 }, after: { startTime: "09:30", endTime: "23:30", total: 45 },
    gap: 10, deadlineAt: new Date("2026-12-11T19:00:00Z"),
    accountUrl: "https://site.test/dashboard/bookings/booking-1/hours",
    note: "Vous restez jusqu'à la fermeture du parc.",
  };
  const kinds = ["PROPOSED", "REMINDER", "PAID", "REFUSED", "EXPIRED"] as const;
  const visibleText = (html: string) => html.replace(/<[^>]+>/g, " ");
  const flatText = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

  it("apostrophes typographiques dans les textes fixes (français, anglais, espagnol) ; le mot de Mégane reste tel quel", () => {
    for (const kind of kinds) {
      for (const locale of [null, "fr", "en", "es", "de"]) {
        const email = buildDayCareHoursGapEmail(kind, input, locale);
        const fixed = `${email.subject}\n${email.text}`.replaceAll(input.note, "");
        expect(fixed, `${kind} ${locale}`).not.toMatch(/[A-Za-zÀ-ÿ]'[A-Za-zÀ-ÿ]/);
      }
    }
    expect(buildDayCareHoursGapEmail("PROPOSED", input).text).toContain("« Vous restez jusqu'à la fermeture du parc. »");
    expect(buildDayCareHoursGapEmail("PROPOSED", input, "en").subject).toBe("New times: 10\u00a0€ to pay for Biscuit’s day care");
  });

  it("« Une question ? » une seule fois par langue, « e-mail » et jamais « email » en français", () => {
    for (const kind of kinds) {
      const fr = buildDayCareHoursGapEmail(kind, input, "fr").html;
      expect(fr.match(/Une question/g), kind).toHaveLength(1);
      expect(visibleText(fr)).not.toMatch(/\bemail\b/i);
      const all = buildDayCareHoursGapEmail(kind, input).html;
      expect(all.match(/Une question/g)).toHaveLength(1);
      expect(all.match(/Questions\?|Any questions\?/g)).toHaveLength(1);
      expect(all.match(/¿Alguna pregunta\?/g)).toHaveLength(1);
    }
  });

  it("horaires d’un bloc (espaces insécables), prix libre de passer sous l’horaire, aucune valeur en « nowrap »", () => {
    const relance = buildDayCareHoursGapEmail("REMINDER", input, "fr").html;
    expect(relance).toContain("9 h 30 à 19 h 30 · 35 €");
    const all = buildDayCareHoursGapEmail("PROPOSED", input).html;
    expect(all).toContain("9:30 am to 7:30 pm · 35\u00a0€");
    expect(all).toContain("de 9:30 a 19:30 · 35 €");
    // La coupure de la revue venait des cellules « white-space:nowrap ».
    expect(all).not.toContain("white-space:nowrap; \">9");
    expect(all.match(/<td[^>]*white-space:nowrap[^>]*>/g) ?? []).toEqual([]);
  });

  it("heures au format de chaque langue, jamais « 20:00 » en français", () => {
    const fr = buildDayCareHoursGapEmail("PROPOSED", input, "fr").text;
    expect(fr).not.toMatch(/\d{1,2}:\d{2}/);
    expect(fr.replace(/ /g, " ")).toContain("vendredi 11 décembre, 20 h");
    expect(flatText(buildDayCareHoursGapEmail("PROPOSED", input, "en").text)).toContain("Friday 11 December, 8 pm");
    expect(flatText(buildDayCareHoursGapEmail("PROPOSED", input, "es").text)).toContain("viernes 11 de diciembre a las 20:00");
  });
});

describe("e-mails à l’équipe T1 à T4 (maquette H6)", () => {
  const details = {
    bookingId: "booking-1", clientName: "Camille", petName: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
    before: { startTime: "09:30", endTime: "19:30", total: 35 }, after: { startTime: "09:30", endTime: "23:30", total: 45 },
    gap: 10, deadlineAt: new Date("2026-12-11T19:00:00Z"), receiptSent: true,
  };
  const flat = (text: string) => text.replace(/[  ]/g, " ");

  it("objets et textes de la maquette, un bouton « Ouvrir la réservation »", () => {
    const paid = buildDayCareHoursGapTeamEmail("PAID", details);
    expect(paid.subject).toBe("Écart payé : Camille, garde de Biscuit, samedi 12 décembre");
    expect(flat(paid.text)).toContain("Camille a payé l’écart de 10 €.");
    expect(paid.text).toContain("Les nouveaux horaires sont en vigueur. Un reçu est parti au client.");
    expect(flat(paid.text)).toContain("Horaires : 9 h 30 à 23 h 30");
    expect(flat(paid.text)).toContain("Prix de la garde : 45 €");
    expect(flat(paid.text)).toContain("Écart payé : 10 €");

    const refused = buildDayCareHoursGapTeamEmail("REFUSED", details);
    expect(refused.subject).toBe("Modification refusée : Camille, garde de Biscuit, samedi 12 décembre");
    expect(refused.text).toContain("Camille a refusé la modification des horaires.");
    expect(refused.text).toContain("Rien n’est débité. Les horaires d’origine restent valables.");
    expect(refused.text).toContain("Si Camille reste plus longtemps que prévu, il faut l’appeler.");

    const expired = buildDayCareHoursGapTeamEmail("EXPIRED", details);
    expect(expired.subject).toBe("Délai passé : l’écart de Camille n’est pas payé, garde de Biscuit");
    expect(flat(expired.text)).toContain("Le délai pour payer est passé, vendredi 11 décembre à 20 h.");
    expect(expired.text).toContain("La modification est annulée. Rien n’est débité. Les horaires d’origine restent valables.");
    expect(flat(expired.text)).toContain("Écart non payé : 10 €");

    const call = buildDayCareHoursGapTeamEmail("CALL", details);
    expect(call.subject).toBe("À traiter : moins de 24 h avant la garde de Biscuit, écart non payé");
    expect(flat(call.text)).toContain("Camille n’a pas payé l’écart de 10 €, et la garde a lieu dans moins de 24 h.");
    expect(call.text).toContain("Il n’y a pas de relance automatique si près de la garde : appelez Camille.");
    expect(flat(call.text)).toContain("Limite : vendredi 11 décembre, 20 h");

    for (const email of [paid, refused, expired, call]) {
      const links = [...email.html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
      expect(links).toEqual([expect.stringMatching(/\/admin\/bookings\?bookingId=booking-1$/)]);
      expect(email.html).toContain("Ouvrir la réservation");
      expect(email.html).toContain("Message interne, envoyé à l’équipe seulement.");
      expect(`${email.subject}${email.text}`.replace(/https?:\/\/\S+/g, "")).not.toMatch(/[A-Za-zÀ-ÿ]'[A-Za-zÀ-ÿ]|\d{1,2}:\d{2}|@|tel:/);
    }
  });

  it("reçu non parti : l’e-mail T1 le dit au lieu de l’affirmer", () => {
    expect(buildDayCareHoursGapTeamEmail("PAID", { ...details, receiptSent: false }).text).toContain("Le reçu n’est pas parti au client");
  });
});

describe("heures côté équipe : format du site (revue PR 50, point 3)", () => {
  it("« 6 déc., 11 h 15 » et « vendredi 11 décembre, 20 h », jamais « 11:15 » ni « 20:00 »", async () => {
    const { formatParisDateTime } = await import("@/lib/day-care-hours-gap-rules");
    const flat = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
    expect(flat(formatParisDateTime("2026-12-06T10:15:00Z"))).toBe("6 déc., 11 h 15");
    expect(flat(formatParisDateTime(new Date("2026-12-11T19:00:00Z"), "long"))).toBe("vendredi 11 décembre, 20 h");
    expect(formatParisDateTime("2026-12-06T10:15:00Z")).not.toMatch(/\d:\d/);
  });
});
