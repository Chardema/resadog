import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Même harnais que booking-stripe-reconciliation.test.ts : Stripe, Prisma et
// les e-mails sont simulés, aucun appel réseau.
const { flags, db, stripe, mail, invoices, attempts } = vi.hoisted(() => ({
  flags: { paymentPlan: true },
  db: {
    booking: {
      findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(),
      deleteMany: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
    },
    payment: { deleteMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
    user: { update: vi.fn() },
    checkoutAttempt: { updateMany: vi.fn() },
    stripeWebhookEvent: { create: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
    availability: { findMany: vi.fn(async () => []) },
    emailLog: { findMany: vi.fn(async () => []) },
    bookingInstallment: { upsert: vi.fn() },
    $executeRaw: vi.fn(), $transaction: vi.fn(),
  },
  stripe: {
    customers: { create: vi.fn() },
    checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn(), create: vi.fn() } },
    charges: { retrieve: vi.fn() },
    paymentIntents: { retrieve: vi.fn(), capture: vi.fn(), cancel: vi.fn() },
    paymentMethods: { retrieve: vi.fn() },
    refunds: { create: vi.fn(), list: vi.fn(), retrieve: vi.fn() },
    webhooks: { constructEvent: (body: string) => JSON.parse(body) },
  },
  mail: {
    sendBookingRequestEmail: vi.fn(), sendNewBookingAdminEmail: vi.fn(),
    sendBookingConfirmationEmail: vi.fn(), sendBookingDepositConfirmationEmail: vi.fn(),
    sendBookingTeamCancellationEmail: vi.fn(), sendBookingRefundCompletedEmail: vi.fn(),
    sendBookingRefundFailedAdminEmail: vi.fn(),
  },
  invoices: { ensureBookingInvoice: vi.fn() },
  attempts: { claimCheckoutAttempt: vi.fn(), failCheckoutAttempt: vi.fn() },
}));

vi.mock("@/lib/payment-plan", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/payment-plan")>();
  return { ...original, isPaymentPlanEnabled: () => flags.paymentPlan && original.isPaymentPlanEnabled() };
});
vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "u", role: "ADMIN" } }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/stripe/config", () => ({ stripe }));
vi.mock("@/lib/email", () => mail);
vi.mock("@/lib/booking-email-details", () => ({ getBookingEmailDetails: () => ({}), formatServicePeriod: () => "" }));
vi.mock("@/lib/booking-invoices", () => invoices);
vi.mock("@/lib/loyalty-ledger", () => ({ awardBookingLoyalty: vi.fn(), reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/finance-server", () => ({ loadFinanceReport: async () => null }));
vi.mock("@/lib/day-care-hours-gap", () => ({ sweepHoursProposals: vi.fn(), isHoursGapMetadata: () => false }));
vi.mock("@/lib/first-booking-offer", () => ({
  flagFirstBookingConflicts: async () => [], recheckFirstBookingAtCheckout: async () => true,
}));
vi.mock("@/lib/authorization-expiry", () => ({ scanBookingAuthorizations: async () => null }));
vi.mock("@/lib/google-review-requests", () => ({}));
vi.mock("@/lib/pets", () => ({ getPetProfileCompletion: () => ({ isComplete: true }), isPetBirthDateVerified: () => true }));
vi.mock("@/lib/checkout-attempts", () => ({
  ...attempts,
  CheckoutAttemptBusyError: class CheckoutAttemptBusyError extends Error {},
}));

import { PATCH } from "@/app/api/admin/bookings/[bookingId]/status/route";
import { POST as cancel } from "@/app/api/bookings/[bookingId]/cancel/route";
import { POST as checkout } from "@/app/api/stripe/checkout/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { getLegalDocumentVersion } from "@/lib/legal";
import { reverseBookingLoyalty } from "@/lib/loyalty-ledger";

const fixture = () => {
  const metadata: Record<string, string> = { bookingIds: "b", userId: "u" };
  const payment = {
    id: "p", bookingId: "b", status: "PROCESSING", amount: 100, currency: "eur", capturedAmount: 0,
    stripeCheckoutSessionId: "cs" as string | null, stripeCustomerId: "cus", stripePaymentId: null as string | null,
    refundStatus: null as string | null, stripeRefundId: null as string | null, paidAt: null,
  };
  const booking = {
    id: "b", clientId: "u", status: "PENDING", serviceType: "BOARDING", payment, paymentPlan: "FULL",
    totalPrice: 100, depositPaid: false, startDate: new Date("2099-04-20"), endDate: new Date("2099-04-21"),
    client: { id: "u", email: "u@example.test", stripeCustomerId: "cus" }, pets: [], pet: null, notes: null,
    updatedAt: new Date(), cancellationOrigin: null as string | null,
  };
  const session = {
    id: "cs", mode: "payment", status: "complete", payment_status: "unpaid", customer: "cus",
    amount_total: 10000, currency: "eur", metadata, payment_intent: "pi" as string | null,
  };
  const intent = {
    id: "pi", status: "requires_capture", capture_method: "manual", customer: "cus", payment_method: null as string | null,
    currency: "eur", amount: 10000, amount_capturable: 10000, amount_received: 0, metadata: { ...metadata },
  };
  return { booking, payment, session, intent };
};
let state: ReturnType<typeof fixture>;

type Row = Record<string, unknown>;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === "OR" && Array.isArray(value)) return value.some(w => matches(row, w));
    if (value instanceof Date) return row[key] instanceof Date && (row[key] as Date).getTime() === value.getTime();
    if (value && typeof value === "object") {
      if ("in" in value && Array.isArray(value.in)) return value.in.includes(row[key]);
      if ("not" in value) return row[key] !== value.not;
      if ("notIn" in value && Array.isArray(value.notIn)) return !value.notIn.includes(row[key]);
      if ("is" in value && value.is === null) return row[key] === null;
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
const pay = () => checkout(request({ bookingId: "b", legalAccepted: true, legalVersion: getLegalDocumentVersion() }));
const { capture, cancel: release } = stripe.paymentIntents;
function expectOperations(captures: number, releases: number, refunds = 0) {
  expect(capture).toHaveBeenCalledTimes(captures);
  expect(release).toHaveBeenCalledTimes(releases);
  expect(stripe.refunds.create).toHaveBeenCalledTimes(refunds);
}

afterEach(() => {
  vi.restoreAllMocks();
});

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
  db.payment.upsert.mockImplementation(async ({ update }) => Object.assign(payment, update));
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
  stripe.checkout.sessions.expire.mockReset();
  stripe.checkout.sessions.retrieve.mockReset().mockImplementation(async () => structuredClone(session));
  stripe.checkout.sessions.create.mockResolvedValue({
    id: "cs_2", url: "https://checkout.stripe.test/cs_2", status: "open", expires_at: Math.floor(Date.now() / 1000) + 1860,
  });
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
  attempts.claimCheckoutAttempt.mockResolvedValue({
    kind: "CLAIMED", claim: { bookingId: "b", attemptToken: "token", idempotencyKey: "booking-checkout:b:token" },
  });
  attempts.failCheckoutAttempt.mockResolvedValue(undefined);
});

// Ancien paiement groupé : une empreinte de 160 € pour b (100 €) et b2 (60 €).
function group(succeeded = false) {
  const { booking, session, intent } = state;
  const other = structuredClone(booking);
  other.id = "b2";
  other.totalPrice = 60;
  Object.assign(other.payment, { id: "p2", bookingId: other.id, amount: 60, stripeCheckoutSessionId: null });
  session.metadata.bookingIds = intent.metadata.bookingIds = "b,b2";
  session.amount_total = intent.amount = intent.amount_capturable = 16000;
  if (succeeded) Object.assign(intent, { status: "succeeded", amount_received: 16000, amount_capturable: 0 });
  const bookings = [booking, other];
  db.booking.findUnique.mockImplementation(async ({ where }) => structuredClone(bookings.find(b => b.id === where.id)));
  db.booking.findMany.mockImplementation(async ({ where }) => structuredClone(bookings.filter(b => matches(b, where))));
  db.booking.updateMany.mockImplementation(async args => ({ count: bookings.reduce((n, b) => n + write(b, args).count, 0) }));
  db.payment.updateMany.mockImplementation(async args => ({ count: bookings.reduce((n, b) => n + write(b.payment, args).count, 0) }));
  return other;
}
const manualWarning = () => expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("paiement groupé, traitement manuel"));

describe("paiements groupés : traitement manuel", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it.each(["acceptation", "équipe", "client"])("refuse %s d'un paiement groupé encaissé, sans opération Stripe", async actor => {
    const other = group(true);
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    const before = structuredClone([state.booking, other]);
    const response = await (actor === "client" ? client() : team(actor === "équipe" ? "CANCELLED" : "CONFIRMED"));
    expect(response.status).toBe(409);
    expect([state.booking, other]).toEqual(before);
    expect(db.payment.update).not.toHaveBeenCalled();
    expectOperations(0, 0, 0);
    manualWarning();
  });

  it.each(["acceptation", "équipe", "client"])("refuse %s d'une empreinte groupée non capturée", async actor => {
    const other = group();
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    const response = await (actor === "client" ? client() : team(actor === "équipe" ? "CANCELLED" : "CONFIRMED"));
    expect(response.status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expect(other.status).toBe("PENDING");
    expectOperations(0, 0, 0);
  });

  it("ignore Checkout terminé d'un groupe, sans relivraison", async () => {
    const other = group();
    state.payment.stripeCheckoutSessionId = null;
    expect((await event("group")).status).toBe(200);
    expect([state.payment.stripePaymentId, other.payment.stripePaymentId]).toEqual([null, null]);
    manualWarning();
  });

  it.each(["payment_intent.succeeded", "payment_intent.payment_failed"])("ignore %s d'un groupe", async type => {
    const other = group(true);
    state.booking.status = other.status = "ACCEPTING";
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    const before = structuredClone([state.booking, other]);
    expect((await event(type, type, state.intent)).status).toBe(200);
    expect([state.booking, other]).toEqual(before);
    expect(invoices.ensureBookingInvoice).not.toHaveBeenCalled();
    manualWarning();
  });

  it.each(["refund.created", "refund.updated"])("ignore %s d'un groupe", async type => {
    const other = group(true);
    state.booking.status = other.status = "CANCELLED";
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    Object.assign(state.payment, { status: "SUCCEEDED", capturedAmount: 100 });
    stripe.refunds.list.mockResolvedValue({ data: [{ id: "re", status: "succeeded", amount: 16000 }] });
    const refund = { id: "re", status: "succeeded", amount: 16000, payment_intent: "pi", metadata: { bookingId: "b" } };
    expect((await event(type, type, refund)).status).toBe(200);
    expect(db.payment.update).not.toHaveBeenCalled();
    expect(state.payment).toMatchObject({ status: "SUCCEEDED", stripeRefundId: null, refundStatus: null });
    manualWarning();
  });
});

describe("R1 part de groupe déjà partiellement remboursée", () => {
  it("refuse l'annulation gratuite au lieu de rembourser 100 € de plus", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const other = group(true);
    state.booking.status = other.status = "CONFIRMED";
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    Object.assign(state.payment, { status: "SUCCEEDED", capturedAmount: 100 });
    stripe.refunds.list.mockResolvedValue({ data: [
      { id: "re_old", status: "succeeded", amount: 5000, metadata: { bookingId: "b" } },
    ] });
    expect((await client()).status).toBe(409);
    expect(state.booking.status).toBe("CONFIRMED");
    expectOperations(0, 0, 0);
  });
});

describe("R2 facture quel que soit l'ordre des webhooks", () => {
  beforeEach(() => {
    Object.assign(state.intent, { status: "succeeded", amount_received: 10000, amount_capturable: 0 });
  });

  it("payment_intent.succeeded avant checkout.session.completed", async () => {
    expect((await event("pi", "payment_intent.succeeded", state.intent)).status).toBe(200);
    expect((await event("cs")).status).toBe(200);
    expect(state.payment.stripePaymentId).toBe("pi");
    expect(invoices.ensureBookingInvoice).toHaveBeenCalledOnce();
  });

  it("checkout.session.completed avant payment_intent.succeeded", async () => {
    expect((await event("cs")).status).toBe(200);
    expect((await event("pi", "payment_intent.succeeded", state.intent)).status).toBe(200);
    expect(invoices.ensureBookingInvoice).toHaveBeenCalledOnce();
  });
});

describe("B1 nouvelle tentative de paiement sans webhook", () => {
  // Paiement intégral : le plan acompte demanderait un nouveau consentement.
  beforeEach(() => {
    flags.paymentPlan = false;
    return () => { flags.paymentPlan = true; };
  });

  it("rattache l'empreinte de la session terminée au lieu de la remplacer", async () => {
    expect((await pay()).status).toBe(409);
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
    expect(state.payment).toMatchObject({ stripeCheckoutSessionId: "cs", stripePaymentId: "pi", status: "PROCESSING" });
    expect(attempts.failCheckoutAttempt).toHaveBeenCalledOnce();
    expectOperations(0, 0);
  });

  it("expire la session encore ouverte avant d'en créer une autre", async () => {
    Object.assign(state.session, { status: "open", payment_intent: null });
    stripe.checkout.sessions.expire.mockResolvedValue({ ...state.session, status: "expired" });
    expect((await pay()).status).toBe(200);
    expect(stripe.checkout.sessions.expire).toHaveBeenCalledWith("cs");
    expect(stripe.checkout.sessions.expire.mock.invocationCallOrder[0])
      .toBeLessThan(stripe.checkout.sessions.create.mock.invocationCallOrder[0]);
    expect(state.payment).toMatchObject({ stripeCheckoutSessionId: "cs_2", stripePaymentId: null });
  });

  it("rattache la session terminée pendant son expiration", async () => {
    stripe.checkout.sessions.retrieve.mockResolvedValueOnce({ ...state.session, status: "open", payment_intent: null });
    stripe.checkout.sessions.expire.mockRejectedValueOnce(new Error("already complete"));
    expect((await pay()).status).toBe(409);
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
    expect(state.payment.stripePaymentId).toBe("pi");
  });

  it("crée une nouvelle session après une session expirée sans empreinte", async () => {
    Object.assign(state.session, { status: "expired", payment_intent: null });
    expect((await pay()).status).toBe(200);
    expect(stripe.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(state.payment.stripeCheckoutSessionId).toBe("cs_2");
  });
});

describe("B2 capture « processing »", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.payment.stripePaymentId = "pi";
  });

  it("acceptation : la place reste tenue puis le succès confirme", async () => {
    capture.mockImplementationOnce(async () => {
      state.intent.status = "processing";
      return structuredClone(state.intent);
    });
    expect((await team()).status).toBe(409);
    expect(state.booking.status).toBe("ACCEPTING");
    expectOperations(1, 0);
    Object.assign(state.intent, { status: "succeeded", amount_received: 10000, amount_capturable: 0 });
    expect((await event("ok", "payment_intent.succeeded", state.intent)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CONFIRMED", payment: { status: "SUCCEEDED", capturedAmount: 100 } });
  });

  it("acceptation : l'échec de la capture remet la demande en PENDING", async () => {
    capture.mockImplementationOnce(async () => {
      state.intent.status = "processing";
      return structuredClone(state.intent);
    });
    expect((await team()).status).toBe(409);
    expect(state.booking.status).toBe("ACCEPTING");
    state.intent.status = "requires_payment_method";
    expect((await event("ko", "payment_intent.payment_failed", state.intent)).status).toBe(200);
    expect(state.booking.status).toBe("PENDING");
  });

  it("annulation tardive : aucun décompte avant le webhook, puis retenue exacte", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2099-04-19T10:00:00Z"));
    capture.mockImplementationOnce(async () => {
      state.intent.status = "processing";
      return structuredClone(state.intent);
    });
    const response = await client();
    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body).toMatchObject({ pending: true });
    expect(body).not.toHaveProperty("amountRetained");
    expect(body).not.toHaveProperty("amountRefunded");
    expect(state.booking).toMatchObject({ status: "CANCELLING", cancellationOrigin: "CLIENT", payment: { status: "PROCESSING" } });
    Object.assign(state.intent, { status: "succeeded", amount_received: 5000, amount_capturable: 0 });
    expect((await event("late", "payment_intent.succeeded", state.intent)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "SUCCEEDED", capturedAmount: 50 } });
    expectOperations(1, 0, 0);
  });
});

describe("B3 remboursement : l'état relu chez Stripe fait foi", () => {
  it("un ancien refund.created en attente ne fait pas régresser un remboursement réussi", async () => {
    Object.assign(state.booking, { status: "CANCELLED", cancellationOrigin: "TEAM" });
    Object.assign(state.payment, {
      stripePaymentId: "pi", status: "REFUNDED", capturedAmount: 100, stripeRefundId: "re", refundStatus: "SUCCEEDED",
    });
    Object.assign(state.intent, { status: "succeeded", amount_received: 10000, amount_capturable: 0 });
    stripe.refunds.list.mockResolvedValue({ data: [{ id: "re", status: "succeeded", amount: 10000 }] });
    const stale = { id: "re", status: "pending", amount: 10000, payment_intent: "pi", metadata: { bookingId: "b" } };
    expect((await event("old", "refund.created", stale)).status).toBe(200);
    expect(state.payment).toMatchObject({ status: "REFUNDED", stripeRefundId: "re", refundStatus: "SUCCEEDED" });
  });
});

describe("B4 annulation équipe sans autorisation vérifiable", () => {
  it("refuse au lieu d'annoncer une libération sans opération Stripe", async () => {
    state.payment.stripeCheckoutSessionId = null;
    const response = await team("CANCELLED");
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("paymentAction");
    expect(state.booking.status).toBe("PENDING");
    expect(state.payment.status).toBe("PROCESSING");
    expectOperations(0, 0, 0);
  });
});

describe("U1 reprise d'une annulation équipe restée en CANCELLING", () => {
  it("reprend tout de suite, sans attendre 10 minutes", async () => {
    Object.assign(state.booking, { status: "CANCELLING", cancellationOrigin: "TEAM", updatedAt: new Date() });
    state.payment.stripePaymentId = "pi";
    expect((await team("CANCELLED")).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "REFUNDED" } });
    expectOperations(0, 1);
  });
});

describe("U2 échec de paiement pendant l'acceptation", () => {
  it("payment_intent.payment_failed remet la demande ACCEPTING en PENDING", async () => {
    state.booking.status = "ACCEPTING";
    state.payment.stripePaymentId = "pi";
    state.intent.status = "requires_payment_method";
    expect((await event("failed", "payment_intent.payment_failed", state.intent)).status).toBe(200);
    expect(state.booking.status).toBe("PENDING");
  });
});

// Correctifs de relecture du commit 0459221 (G1 à G8).
const LATE = Date.parse("2099-04-19T10:00:00Z");
const depositMetadata = (deposit: number, balance: number) => ({
  paymentPlan: "DEPOSIT_BALANCE", depositAmount: String(deposit), balanceAmount: String(balance), balanceDueDate: "2099-04-13",
  balanceMandateAccepted: "true", balanceMandateAcceptedAt: "2026-10-01T10:00:00Z", balanceMandateLegalVersion: "v1",
});

describe("G1 retenue « processing » refusée après la réponse 202", () => {
  it("termine l'annulation sans retenue et marque le paiement en échec", async () => {
    vi.spyOn(Date, "now").mockReturnValue(LATE);
    state.payment.stripePaymentId = "pi";
    capture.mockImplementationOnce(async () => {
      state.intent.status = "processing";
      return structuredClone(state.intent);
    });
    expect((await client()).ok).toBe(true);
    Object.assign(state.intent, { status: "requires_payment_method", amount_received: 0 });
    expect((await event("ko", "payment_intent.payment_failed", state.intent)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "FAILED", capturedAmount: 0 } });
    expect(reverseBookingLoyalty).toHaveBeenCalledTimes(1);
    expectOperations(1, 0, 0);
  });
});

describe("G2 retenue « processing » d'un plan acompte déjà annulé", () => {
  it.each([30, 50])("enregistre les %i € réellement encaissés", async deposit => {
    Object.assign(state.booking, {
      status: "CANCELLED", cancellationOrigin: "CLIENT", paymentPlan: "DEPOSIT_BALANCE",
      depositAmount: deposit, balanceAmount: 100 - deposit,
    });
    Object.assign(state.payment, { stripePaymentId: "pi", amount: deposit });
    Object.assign(state.intent, {
      status: "succeeded", amount: deposit * 100, amount_received: deposit * 100, amount_capturable: 0,
      metadata: { ...state.intent.metadata, ...depositMetadata(deposit, 100 - deposit) },
    });
    expect((await event("late", "payment_intent.succeeded", state.intent)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "SUCCEEDED", capturedAmount: deposit } });
    expect(invoices.ensureBookingInvoice).toHaveBeenCalledOnce();
  });
});

describe("G3 webhook de la retenue pendant la capture de l'annulation", () => {
  it("répond 200 avec la retenue exacte, sans double écriture", async () => {
    vi.spyOn(Date, "now").mockReturnValue(LATE);
    state.payment.stripePaymentId = "pi";
    capture.mockImplementationOnce(async () => {
      Object.assign(state.intent, { status: "succeeded", amount_received: 5000, amount_capturable: 0 });
      expect((await event("retained", "payment_intent.succeeded", state.intent)).status).toBe(200);
      return structuredClone(state.intent);
    });
    const response = await client();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, policy: "LATE", amountRetained: 50, amountRefunded: 0 });
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "SUCCEEDED", capturedAmount: 50 } });
    expect(db.payment.update).not.toHaveBeenCalled();
    expect(reverseBookingLoyalty).toHaveBeenCalledTimes(1);
    expectOperations(1, 0, 0);
  });
});

describe("G4 ancien échec local d'une autorisation valide", () => {
  it("accepte la demande avec une seule capture", async () => {
    Object.assign(state.payment, { stripePaymentId: "pi", status: "FAILED" });
    expect((await team()).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CONFIRMED", payment: { status: "SUCCEEDED", capturedAmount: 100 } });
    expectOperations(1, 0);
  });
});

describe("G5 rattachement interrompu avant l'enregistrement du plan acompte", () => {
  it("le rejeu complète le plan, puis l'acceptation capture 30 € et programme 70 €", async () => {
    Object.assign(state.session.metadata, depositMetadata(30, 70));
    state.session.amount_total = 3000;
    Object.assign(state.intent, {
      amount: 3000, amount_capturable: 3000, payment_method: "pm", metadata: { ...state.session.metadata },
    });
    Object.assign(state.payment, { stripePaymentId: "pi", amount: 30 });
    stripe.paymentMethods.retrieve.mockResolvedValue({ card: { last4: "4242" } });
    expect((await event("replay")).status).toBe(200);
    expect(state.booking).toMatchObject({
      paymentPlan: "DEPOSIT_BALANCE", depositAmount: 30, balanceAmount: 70, payment: { stripePaymentMethodId: "pm" },
    });
    expect((await team()).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CONFIRMED", payment: { status: "SUCCEEDED", capturedAmount: 30 } });
    expect(db.bookingInstallment.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ amount: 70 }) }));
    expectOperations(1, 0);
  });
});

describe("G6 webhook tardif d'une session remplacée", () => {
  it("rattache l'empreinte de A et l'expiration de B conserve la réservation", async () => {
    state.payment.stripeCheckoutSessionId = "cs_b";
    expect((await event("a")).status).toBe(200);
    expect(state.payment).toMatchObject({ stripeCheckoutSessionId: "cs", stripePaymentId: "pi", status: "PROCESSING" });
    const expired = { ...state.session, id: "cs_b", status: "expired", payment_intent: null };
    expect((await event("b", "checkout.session.expired", expired)).status).toBe(200);
    expect(db.booking.deleteMany).not.toHaveBeenCalled();
    expect(db.payment.deleteMany).not.toHaveBeenCalled();
    expect(state.booking).toMatchObject({ status: "PENDING", payment: { stripePaymentId: "pi" } });
  });

  it("ne remplace pas un paiement déjà rattaché à un autre PaymentIntent", async () => {
    Object.assign(state.payment, { stripeCheckoutSessionId: "cs_b", stripePaymentId: "pi_b" });
    expect((await event("a")).status).toBe(200);
    expect(state.payment).toMatchObject({ stripeCheckoutSessionId: "cs_b", stripePaymentId: "pi_b" });
  });
});

describe("G7 vrai échec pendant l'acceptation", () => {
  beforeEach(() => {
    flags.paymentPlan = false;
    return () => { flags.paymentPlan = true; };
  });

  it("le paiement passe en échec et une nouvelle session Checkout est créée", async () => {
    state.booking.status = "ACCEPTING";
    state.payment.stripePaymentId = "pi";
    state.intent.status = "requires_payment_method";
    expect((await event("ko", "payment_intent.payment_failed", state.intent)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "PENDING", payment: { status: "FAILED" } });
    expect((await pay()).status).toBe(200);
    expect(stripe.checkout.sessions.create).toHaveBeenCalledOnce();
    expect(state.payment).toMatchObject({ stripeCheckoutSessionId: "cs_2", stripePaymentId: null });
  });

  it("un ancien échec ne défait pas une autorisation valide", async () => {
    state.booking.status = "ACCEPTING";
    state.payment.stripePaymentId = "pi";
    const stale = { ...state.intent, status: "requires_payment_method" };
    expect((await event("stale", "payment_intent.payment_failed", stale)).status).toBe(200);
    expect(state.payment.status).toBe("PROCESSING");
  });
});

describe("G8 rattrapage : montant dû par la réservation", () => {
  it("refuse une session de 100 € pour une réservation de 120 €", async () => {
    state.booking.totalPrice = 120;
    expect((await team()).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expect(state.payment.stripePaymentId).toBeNull();
    expectOperations(0, 0);
  });
});
