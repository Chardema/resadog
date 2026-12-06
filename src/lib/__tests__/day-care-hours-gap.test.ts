import { NextRequest } from "next/server";
import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Écart de prix d'une garderie (prix en hausse) : faux Stripe, faux e-mails,
// base en mémoire. Aucun appel réel (ni Stripe, ni Resend, ni base).
const { WEBHOOK_SECRET, db, fakeStripe, emailMock, mockAuth } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";

  type Row = Record<string, unknown> & { id: string };
  type Where = Record<string, unknown>;
  const tables: Record<string, Row[]> = { booking: [], bookingHoursProposal: [], bookingHoursChange: [], stripeWebhookEvent: [] };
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
      booking: model("booking"),
      bookingHoursProposal: model("bookingHoursProposal"),
      bookingHoursChange: model("bookingHoursChange"),
      stripeWebhookEvent: model("stripeWebhookEvent"),
      $queryRaw: vi.fn(async () => []),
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
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { addCalendarDays } from "@/lib/booking-dates";
import {
  createHoursGapCheckout,
  getHoursGapDeadline,
  hoursGapCheckoutKey,
  refuseHoursProposal,
  sweepHoursProposals,
} from "@/lib/day-care-hours-gap";
import { buildDayCareHoursGapEmail } from "@/lib/email";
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
      expect.objectContaining({ accountUrl: expect.stringMatching(/\/dashboard\/bookings\/booking-1\/hours$/) }),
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
    expect((await response.json()).error).toContain("quand le prix baisse");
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

describe("e-mails (provisoires, structure G4)", () => {
  const input = {
    clientName: "Camille", petName: "Roma", startDate: "2026-12-12", endDate: "2026-12-12",
    before: { startTime: "09:30", endTime: "19:30", total: 35 }, after: { startTime: "09:30", endTime: "23:30", total: 45 },
    gap: 10, deadlineAt: new Date("2026-12-11T19:00:00Z"), accountUrl: "https://site.test/dashboard/bookings/booking-1/hours",
  };

  it("proposition sans langue connue : français, anglais et espagnol, lien vers l'espace client seulement", () => {
    const email = buildDayCareHoursGapEmail("PROPOSED", input);
    expect(email.text).toContain("Écart à payer : +10 €");
    expect(email.text).toMatch(/avant le vendredi 11 décembre à 20\s+h/);
    expect(email.text).toContain("Difference to pay: +€10");
    expect(email.text).toContain("Diferencia por pagar: +10 €");
    expect(email.html).toContain('<section lang="es">');
    const links = [...email.html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(links.length).toBeGreaterThan(0);
    expect(links.every((link) => link === input.accountUrl)).toBe(true);
    expect(email.html).not.toMatch(/checkout\.stripe|buy\.stripe/);
  });

  it("confirmation dans la langue du client quand elle est connue", () => {
    const email = buildDayCareHoursGapEmail("PAID", input, "en");
    expect(email.subject).toBe("New times confirmed for Roma's day care");
    expect(email.text).toContain("Difference paid: €10");
    expect(email.html).not.toContain('<section lang="fr">');
  });
});
