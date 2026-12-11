import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, stripe, mail } = vi.hoisted(() => ({
  db: {
    booking: {
      findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
    },
    payment: { update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    checkoutAttempt: { updateMany: vi.fn() },
    stripeWebhookEvent: { create: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
    availability: { findMany: vi.fn(async () => []) },
    emailLog: { findMany: vi.fn(async () => []) },
    bookingInstallment: { upsert: vi.fn() },
    $executeRaw: vi.fn(), $transaction: vi.fn(),
  },
  stripe: {
    checkout: { sessions: { retrieve: vi.fn() } },
    paymentIntents: { retrieve: vi.fn(), capture: vi.fn(), cancel: vi.fn() },
    paymentMethods: { retrieve: vi.fn() },
    refunds: { create: vi.fn(), list: vi.fn() },
    webhooks: { constructEvent: (body: string) => JSON.parse(body) },
  },
  mail: {
    sendBookingRequestEmail: vi.fn(), sendNewBookingAdminEmail: vi.fn(),
    sendBookingConfirmationEmail: vi.fn(), sendBookingDepositConfirmationEmail: vi.fn(),
    sendBookingTeamCancellationEmail: vi.fn(), sendBookingRefundCompletedEmail: vi.fn(),
  },
}));

vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "u", role: "ADMIN" } }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/stripe/config", () => ({ stripe }));
vi.mock("@/lib/email", () => mail);
vi.mock("@/lib/booking-email-details", () => ({ getBookingEmailDetails: () => ({}) }));
vi.mock("@/lib/booking-invoices", () => ({ ensureBookingInvoice: vi.fn() }));
vi.mock("@/lib/loyalty-ledger", () => ({ awardBookingLoyalty: vi.fn(), reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/finance-server", () => ({ loadFinanceReport: async () => null }));
vi.mock("@/lib/day-care-hours-gap", () => ({ sweepHoursProposals: vi.fn(), isHoursGapMetadata: () => false }));
vi.mock("@/lib/first-booking-offer", () => ({ flagFirstBookingConflicts: async () => [] }));

import { PATCH } from "@/app/api/admin/bookings/[bookingId]/status/route";
import { GET } from "@/app/api/admin/bookings/route";
import { POST as cancel } from "@/app/api/bookings/[bookingId]/cancel/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";

const fixture = () => {
  const metadata: Record<string, string> = { bookingIds: "b", userId: "u" };
  const payment = {
    id: "p", bookingId: "b", status: "PROCESSING", amount: 100, currency: "eur", capturedAmount: 0,
    stripeCheckoutSessionId: "cs", stripeCustomerId: "cus", stripePaymentId: null as string | null,
    refundStatus: null, stripeRefundId: null, paidAt: null,
  };
  const booking = {
    id: "b", clientId: "u", status: "PENDING", serviceType: "BOARDING", payment, paymentPlan: "FULL",
    totalPrice: 100, depositPaid: false, startDate: new Date("2099-04-20"), endDate: new Date("2099-04-21"),
    client: { id: "u", email: "u@example.test" }, pets: [], updatedAt: new Date(), cancellationOrigin: null,
  };
  const session = {
    id: "cs", mode: "payment", status: "complete", payment_status: "unpaid", customer: "cus",
    amount_total: 10000, currency: "eur", metadata, payment_intent: "pi",
  };
  const intent = {
    id: "pi", status: "requires_capture", capture_method: "manual", customer: "cus", payment_method: null as string | null,
    currency: "eur", amount: 10000, amount_capturable: 10000, amount_received: 0, metadata: { ...metadata },
  };
  return { booking, payment, session, intent };
};
let state: ReturnType<typeof fixture>;

// Les lectures rendent des copies. Les écritures conditionnelles portent sur l'état courant.
type Row = Record<string, unknown>;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR" && Array.isArray(value)) return value.some(w => matches(row, w));
    if (value && typeof value === "object") {
      if ("in" in value && Array.isArray(value.in)) return value.in.includes(row[key]);
      if ("not" in value) return row[key] !== value.not;
      if ("notIn" in value && Array.isArray(value.notIn)) return !value.notIn.includes(row[key]);
      if ("is" in value) return matches(key === "booking" ? state.booking : row[key] as Row, value.is as Row);
    }
    return row[key] === value;
  });
}
const write = (row: Row, { where, data }: { where: Row; data: Row }) => {
  if (!matches(row, where)) return { count: 0 };
  Object.assign(row, data);
  return { count: 1 };
};
const request = (body: unknown) => new NextRequest("http://localhost/api/test", { method: "POST", body: JSON.stringify(body) });
const params = { params: Promise.resolve({ bookingId: "b" }) };
const team = (status = "CONFIRMED") => PATCH(request({ status, confirmed: true, reason: "indisponible" }), params);
const client = () => cancel(request({ confirmed: true }), params);
const event = (id: string, type = "checkout.session.completed", object: object = state.session) =>
  webhook(request({ id, type, data: { object } }));
const { capture, cancel: release } = stripe.paymentIntents;
function expectOperations(captures: number, releases: number, refunds = 0) {
  expect(capture).toHaveBeenCalledTimes(captures);
  expect(release).toHaveBeenCalledTimes(releases);
  expect(stripe.refunds.create).toHaveBeenCalledTimes(refunds);
}

beforeEach(() => {
  vi.clearAllMocks();
  state = fixture();
  const { booking, payment, session, intent } = state;
  const read = async () => structuredClone(booking);
  for (const fn of [db.booking.findFirst, db.booking.findUnique, db.booking.findUniqueOrThrow]) fn.mockImplementation(read);
  db.booking.findMany.mockImplementation(async ({ where }) => matches(booking, where) ? [await read()] : []);
  db.payment.findMany.mockImplementation(async () => [{ ...payment, booking: await read() }]);
  db.booking.updateMany.mockImplementation(async args => write(booking, args));
  db.payment.updateMany.mockImplementation(async args => write(payment, args));
  db.payment.update.mockImplementation(async ({ data }) => Object.assign(payment, data));
  db.checkoutAttempt.updateMany.mockResolvedValue({ count: 1 });
  db.$transaction.mockImplementation(async work => Array.isArray(work) ? Promise.all(work) : work(db));
  const events = new Set<string>();
  db.stripeWebhookEvent.create.mockImplementation(async ({ data }) => {
    if (events.has(data.id)) throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
    events.add(data.id);
  });
  db.stripeWebhookEvent.findUnique.mockResolvedValue({ status: "PROCESSED" });
  db.stripeWebhookEvent.updateMany.mockResolvedValue({ count: 1 });
  db.stripeWebhookEvent.deleteMany.mockResolvedValue({ count: 1 });
  stripe.checkout.sessions.retrieve.mockImplementation(async () => structuredClone(session));
  stripe.paymentIntents.retrieve.mockImplementation(async () => structuredClone(intent));
  capture.mockImplementation(async () => {
    Object.assign(intent, { status: "succeeded", amount_received: intent.amount, amount_capturable: 0 });
    return structuredClone(intent);
  });
  release.mockImplementation(async () => {
    intent.status = "canceled";
    return structuredClone(intent);
  });
  stripe.refunds.list.mockResolvedValue({ data: [] });
  stripe.refunds.create.mockResolvedValue({ id: "re", status: "succeeded", amount: 10000 });
});

describe("réconciliation de la demande avec Checkout", () => {
  it("retrouve la demande dans la liste admin, sans exposer un Checkout ouvert", async () => {
    const list = async () => (await (await GET(new NextRequest("http://localhost/api/admin/bookings?filter=pending"))).json()).bookings;
    state.session.status = "open";
    expect(await list()).toHaveLength(0);
    state.session.status = "complete";
    expect(await list()).toHaveLength(1);
    expectOperations(0, 0);
  });

  it("accepte sans webhook, puis ignore Checkout tardif et ses doublons", async () => {
    expect((await team()).status).toBe(200);
    expect((await event("one")).status).toBe(200);
    expect(await (await event("one")).json()).toMatchObject({ duplicate: true });
    expect((await event("two")).status).toBe(200);
    expect((await team()).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CONFIRMED", payment: { status: "SUCCEEDED", stripePaymentId: "pi" } });
    expect(mail.sendBookingRequestEmail).not.toHaveBeenCalled();
    expectOperations(1, 0);
  });

  it.each(["équipe", "client"])("libère une seule fois sans webhook (%s), même après rejeu", async actor => {
    const run = actor === "client" ? client : () => team("CANCELLED");
    expect((await run()).status).toBe(200);
    expect((await event("late")).status).toBe(200);
    expect((await run()).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "REFUNDED", stripePaymentId: "pi" } });
    expectOperations(0, 1);
  });

  it("ne recapture pas un PaymentIntent déjà encaissé", async () => {
    Object.assign(state.intent, { status: "succeeded", amount_received: 10000, amount_capturable: 0 });
    expect((await team()).status).toBe(200);
    expect(state.payment).toMatchObject({ status: "SUCCEEDED", capturedAmount: 100 });
    expectOperations(0, 0);
  });

  it.each(["équipe", "client"])("rembourse après acceptation (%s), même si les événements arrivent dans le désordre", async actor => {
    state.payment.stripePaymentId = "pi";
    expect((await team()).status).toBe(200);
    const run = actor === "client" ? client : () => team("CANCELLED");
    expect((await run()).status).toBe(200);
    for (const type of ["checkout.session.completed", "payment_intent.succeeded", "payment_intent.payment_failed"]) {
      expect((await event(type, type, type.startsWith("checkout") ? state.session : state.intent)).status).toBe(200);
    }
    expect((await run()).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "REFUNDED", stripeRefundId: "re" } });
    expectOperations(1, 0, 1);
  });

  it("tolère le webhook concurrent pendant la lecture de la session puis pendant la capture", async () => {
    stripe.checkout.sessions.retrieve.mockImplementationOnce(async () => {
      expect((await event("concurrent")).status).toBe(200);
      return state.session;
    });
    capture.mockImplementationOnce(async () => {
      Object.assign(state.intent, { status: "succeeded", amount_received: 10000 });
      expect((await event("capture", "payment_intent.succeeded", state.intent)).status).toBe(200);
      return state.intent;
    });
    expect((await team()).status).toBe(200);
    expect(state.booking.status).toBe("CONFIRMED");
    expect(mail.sendBookingConfirmationEmail).toHaveBeenCalledTimes(1);
    expectOperations(1, 0);
  });

  it("sérialise les annulations concurrentes et accepte un PaymentIntent développé", async () => {
    stripe.checkout.sessions.retrieve.mockResolvedValueOnce({ ...state.session, payment_intent: state.intent });
    release.mockImplementationOnce(async () => {
      expect((await event("during-release")).status).toBe(200);
      expect((await team("CANCELLED")).status).toBe(409);
      expect((await client()).status).toBe(409);
      return { ...state.intent, status: "canceled" };
    });
    expect((await team("CANCELLED")).status).toBe(200);
    expect(state.booking.status).toBe("CANCELLED");
    expectOperations(0, 1);
  });

  it("ne libère pas une seconde fois une empreinte déjà annulée chez Stripe", async () => {
    state.intent.status = "canceled";
    expect((await team()).status).toBe(409);
    expect((await client()).status).toBe(200);
    expect(state.booking.status).toBe("CANCELLED");
    expectOperations(0, 0);
  });

  it("ne remplace pas la session courante et ne valide pas sur un ancien succès", async () => {
    const old = { ...state.session, id: "cs_old", payment_intent: "pi_old" };
    expect((await event("old", "checkout.session.completed", old)).status).toBe(200);
    expect(state.payment.stripePaymentId).toBeNull();
    state.payment.stripePaymentId = "pi";
    state.booking.status = "ACCEPTING";
    const succeeded = { ...state.intent, id: "pi_old", status: "succeeded", amount_received: 10000 };
    expect((await event("obsolete", "payment_intent.succeeded", succeeded)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "ACCEPTING", depositPaid: false, payment: { status: "PROCESSING" } });
    expectOperations(0, 0);
  });

  it("ne rattache pas une session remplacée pendant sa lecture", async () => {
    stripe.checkout.sessions.retrieve.mockImplementationOnce(async () => {
      state.payment.stripeCheckoutSessionId = "cs_new";
      return state.session;
    });
    expect((await team("CANCELLED")).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expect(state.payment.stripePaymentId).toBeNull();
    expectOperations(0, 0);
  });

  it("laisse la demande intacte sur panne de Stripe et permet de réessayer", async () => {
    stripe.checkout.sessions.retrieve.mockRejectedValueOnce(new Error("timeout"));
    expect((await client()).status).toBe(502);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
    expect((await client()).status).toBe(200);
    expectOperations(0, 1);
  });

  it("reconstitue l'acompte, le mandat et l'échéance avant de confirmer", async () => {
    state.booking.totalPrice = 300;
    Object.assign(state.session.metadata, {
      paymentPlan: "DEPOSIT_BALANCE", depositAmount: "100", balanceAmount: "200", balanceDueDate: "2099-04-13",
      balanceMandateAccepted: "true", balanceMandateAcceptedAt: "2026-10-01T10:00:00Z", balanceMandateLegalVersion: "v1",
    });
    state.intent.metadata = { ...state.session.metadata };
    state.intent.payment_method = "pm";
    stripe.paymentMethods.retrieve.mockResolvedValue({ card: { last4: "4242" } });
    expect((await team()).status).toBe(200);
    expect(state.booking).toMatchObject({ paymentPlan: "DEPOSIT_BALANCE", mandateLegalVersion: "v1", payment: { stripePaymentMethodId: "pm" } });
    expect(db.bookingInstallment.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ amount: 200 }) }));
    expectOperations(1, 0);
  });

  it.each([{ status: "processing" }, { amount_capturable: 0 }, { amount: 1 }, { currency: "usd" },
    { metadata: { bookingIds: "autre" } }, { customer: "cus_other" }, { capture_method: "automatic" },
    { status: "succeeded", amount_received: 10000, latest_charge: { amount_refunded: 10000 } },
    { status: "succeeded", amount_received: 5000 }])("refuse une autorisation invalide %j", async invalid => {
    Object.assign(state.intent, invalid);
    expect((await team()).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
  });

  it("ne valide pas une capture non finalisée, même avec un identifiant local", async () => {
    state.payment.stripePaymentId = "pi";
    capture.mockResolvedValueOnce({ ...state.intent, status: "processing" });
    expect((await team()).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(1, 0);
  });

  it("ne déclare pas une empreinte libérée si la session n'est pas terminée", async () => {
    state.session.status = "open";
    expect((await team("CANCELLED")).status).toBe(409);
    expect((await client()).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
  });
});
