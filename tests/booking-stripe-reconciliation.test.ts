import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { db, stripe, mail } = vi.hoisted(() => ({
  db: {
    booking: {
      findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(),
      deleteMany: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
    },
    payment: { deleteMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    checkoutAttempt: { updateMany: vi.fn() },
    stripeWebhookEvent: { create: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
    availability: { findMany: vi.fn(async () => []) },
    emailLog: { findMany: vi.fn(async () => []) },
    bookingInstallment: { upsert: vi.fn() },
    $executeRaw: vi.fn(), $transaction: vi.fn(),
  },
  stripe: {
    checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn() } },
    charges: { retrieve: vi.fn() },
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

vi.mock("@/lib/authorization-expiry", () => ({ scanBookingAuthorizations: async () => null }));
vi.mock("@/lib/google-review-requests", () => ({}));

import { GET as cleanup } from "@/app/api/cron/cleanup-bookings/route";
import { PATCH } from "@/app/api/admin/bookings/[bookingId]/status/route";
import { GET } from "@/app/api/admin/bookings/route";
import { POST as cancel } from "@/app/api/bookings/[bookingId]/cancel/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";

const fixture = () => {
  const metadata: Record<string, string> = { bookingIds: "b", userId: "u" };
  const payment = {
    id: "p", bookingId: "b", status: "PROCESSING", amount: 100, currency: "eur", capturedAmount: 0,
    stripeCheckoutSessionId: "cs" as string | null, stripeCustomerId: "cus", stripePaymentId: null as string | null,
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
const { capture, cancel: release } = stripe.paymentIntents;
function expectOperations(captures: number, releases: number, refunds = 0) {
  expect(capture).toHaveBeenCalledTimes(captures);
  expect(release).toHaveBeenCalledTimes(releases);
  expect(stripe.refunds.create).toHaveBeenCalledTimes(refunds);
}

afterEach(() => {
  vi.unstubAllEnvs();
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

  it.each(["client", "équipe"])("D2 expire le Checkout ouvert avant annulation %s", async actor => {
    Object.assign(state.session, { status: "open", payment_intent: null });
    stripe.checkout.sessions.expire.mockResolvedValue({ ...state.session, status: "expired" });
    expect((await (actor === "client" ? client() : team("CANCELLED"))).status).toBe(200);
    expect(stripe.checkout.sessions.expire).toHaveBeenCalledWith("cs");
    expect(state.booking.status).toBe("CANCELLED");
    expectOperations(0, 0);
  });

  it.each(["client", "équipe"])("D2 annule un Checkout expiré sans webhook (%s)", async actor => {
    Object.assign(state.session, { status: "expired", payment_intent: null });
    expect((await (actor === "client" ? client() : team("CANCELLED"))).status).toBe(200);
    expect(stripe.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(state.booking.status).toBe("CANCELLED");
    expectOperations(0, 0);
  });

  it("D2 libère côté équipe un PROCESSING sans session", async () => {
    state.payment.stripeCheckoutSessionId = null;
    expect((await team("CANCELLED")).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "REFUNDED" } });
    expectOperations(0, 0);
  });

  it("D2 maintient le refus client sans session ni autorisation", async () => {
    state.payment.stripeCheckoutSessionId = null;
    expect((await client()).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
  });

  it("D2 reprend le paiement terminé pendant l’expiration", async () => {
    stripe.checkout.sessions.retrieve.mockResolvedValueOnce({ ...state.session, status: "open", payment_intent: null });
    stripe.checkout.sessions.expire.mockRejectedValueOnce(new Error("already complete"));
    expect((await client()).status).toBe(200);
    expect(state.payment.stripePaymentId).toBe("pi");
    expectOperations(0, 1);
  });

  it("D2 ne libère rien si le Checkout reste ouvert", async () => {
    Object.assign(state.session, { status: "open", payment_intent: null });
    stripe.checkout.sessions.expire.mockRejectedValueOnce(new Error("timeout"));
    expect((await client()).status).not.toBe(200);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
  });

  it.each(["client", "équipe"])("C3 refuse une session publiée pendant l’annulation %s", async actor => {
    state.payment.stripeCheckoutSessionId = null;
    state.payment.status = "PENDING";
    db.booking.updateMany.mockImplementationOnce(async args => {
      state.payment.stripeCheckoutSessionId = "cs_new";
      return write(state.booking, args);
    });
    expect((await (actor === "client" ? client() : team("CANCELLED"))).status).toBe(409);
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
  });

  it.each(["réponse perdue", "écriture finale refusée"])("C2 conserve la retenue après %s", async failure => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2099-04-19T10:00:00Z"));
    state.payment.stripePaymentId = "pi";
    capture.mockImplementationOnce(async (_, { amount_to_capture }) => {
      Object.assign(state.intent, { status: "succeeded", amount_received: amount_to_capture, amount_capturable: 0 });
      if (failure === "réponse perdue") throw new Error("timeout");
      return state.intent;
    });
    if (failure !== "réponse perdue") db.payment.update.mockRejectedValueOnce(new Error("rollback"));
    expect((await client()).status).toBe(500);
    expect(state.booking.status).toBe("PENDING");
    expect(state.intent.amount_received).toBe(5000);
    expect(await (await client()).json()).toMatchObject({ amountRefunded: 0, amountRetained: 50 });
    expect(state.booking).toMatchObject({ status: "CANCELLED", payment: { status: "SUCCEEDED", capturedAmount: 50 } });
    expectOperations(1, 0);
  });

  it("D1 ignore le succès historique remboursé depuis", async () => {
    state.booking.status = "ACCEPTING";
    state.payment.stripePaymentId = "pi";
    const success = { ...state.intent, status: "succeeded", amount_received: 10000, latest_charge: "ch" };
    stripe.charges.retrieve.mockResolvedValue({ id: "ch", payment_intent: "pi", amount_refunded: 10000, refunded: true });
    expect((await event("old", "payment_intent.succeeded", success)).status).toBe(200);
    expect(state.booking.status).toBe("ACCEPTING");
    expect(mail.sendBookingConfirmationEmail).not.toHaveBeenCalled();
    expect(stripe.charges.retrieve).toHaveBeenCalledWith("ch");
  });
});

describe("C1 nettoyage des demandes anciennes", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "test");
    db.booking.findMany.mockImplementationOnce(async () => [structuredClone(state.booking)]).mockResolvedValue([]);
    db.payment.deleteMany.mockResolvedValue({ count: 1 });
    db.booking.deleteMany.mockResolvedValue({ count: 1 });
  });
  const clean = async () => (await cleanup(new NextRequest("http://localhost/api/cron/cleanup-bookings", {
    headers: { authorization: "Bearer test" },
  }))).json();

  it("C1 rattache l’empreinte au lieu de supprimer la demande", async () => {
    expect((await clean()).deletedAbandoned).toBe(0);
    expect(state.payment.stripePaymentId).toBe("pi");
    expect(db.payment.deleteMany).not.toHaveBeenCalled();
    expect(db.booking.deleteMany).not.toHaveBeenCalled();
    expectOperations(0, 0);
  });

  it.each(["open", "timeout"])("C1 conserve le Checkout en cas de %s", async status => {
    if (status === "timeout") stripe.checkout.sessions.retrieve.mockRejectedValueOnce(new Error("timeout"));
    else state.session.status = status;
    expect((await clean()).deletedAbandoned).toBe(0);
    expect(db.payment.deleteMany).not.toHaveBeenCalled();
    expect(stripe.checkout.sessions.expire).not.toHaveBeenCalled();
  });

  it("C1 préserve un PROCESSING historique sans session vérifiable", async () => {
    state.payment.stripeCheckoutSessionId = null;
    expect((await clean()).deletedAbandoned).toBe(0);
    expect(db.payment.deleteMany).not.toHaveBeenCalled();
  });

  it("C1 limite la suppression à la session expirée vérifiée", async () => {
    Object.assign(state.session, { status: "expired", payment_intent: null });
    expect((await clean()).deletedAbandoned).toBe(1);
    expect(db.payment.deleteMany).toHaveBeenCalledWith({ where: expect.objectContaining({
      stripeCheckoutSessionId: "cs", stripePaymentId: null,
    }) });
  });
});

describe("C4 ancien Checkout partagé", () => {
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

  it("C4 rattache le groupe historique sans dupliquer la session unique", async () => {
    const other = group();
    state.payment.stripeCheckoutSessionId = null;
    expect((await event("group")).status).toBe(200);
    expect([state.payment.stripePaymentId, other.payment.stripePaymentId]).toEqual(["pi", "pi"]);
    expect((await event("group-replay")).status).toBe(200);
    expectOperations(0, 0);
  });

  it("C4 ventile la capture et ne répare que la demande ACCEPTING", async () => {
    const other = group(true);
    state.booking.status = "ACCEPTING";
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    expect((await event("capture", "payment_intent.succeeded", state.intent)).status).toBe(200);
    expect(state.booking).toMatchObject({ status: "CONFIRMED", payment: { capturedAmount: 100, status: "SUCCEEDED" } });
    expect(other).toMatchObject({ status: "PENDING", payment: { capturedAmount: 60, status: "SUCCEEDED" } });
    expect(mail.sendBookingConfirmationEmail).toHaveBeenCalledOnce();
  });

  it.each(["acceptation", "équipe", "client"])("C4 réconcilie la seule part encaissée pour %s", async actor => {
    const other = group(true);
    const response = await (actor === "client" ? client() : team(actor === "équipe" ? "CANCELLED" : "CONFIRMED"));
    expect(response.status).toBe(200);
    expect(state.payment).toMatchObject({ capturedAmount: 100, stripePaymentId: "pi" });
    expect(other.status).toBe("PENDING");
    const cancelling = actor !== "acceptation";
    expectOperations(0, 0, cancelling ? 1 : 0);
    if (cancelling) expect(stripe.refunds.create.mock.calls[0][0]).toMatchObject({ amount: 10000, metadata: { bookingId: "b" } });
  });

  it.each(["acceptation", "équipe", "client"])("C4 rattache sans manipuler toute l’empreinte pour %s", async actor => {
    const other = group();
    const response = await (actor === "client" ? client() : team(actor === "équipe" ? "CANCELLED" : "CONFIRMED"));
    expect(response.status).toBe(409);
    expect(state.payment.stripePaymentId).toBe("pi");
    expect(other.payment.stripePaymentId).toBe("pi");
    expect(state.booking.status).toBe("PENDING");
    expectOperations(0, 0);
  });

  it("C4 exclut les remboursements de la deuxième réservation", async () => {
    const other = group(true);
    state.payment.stripePaymentId = other.payment.stripePaymentId = "pi";
    stripe.refunds.list.mockResolvedValueOnce({ data: [
      { id: "re2", status: "succeeded", amount: 6000, metadata: { bookingId: other.id } },
    ] });
    expect((await team("CANCELLED")).status).toBe(200);
    expect(stripe.refunds.create.mock.calls[0][0]).toMatchObject({ amount: 10000 });
    expect(state.payment).toMatchObject({ capturedAmount: 100, refundAmount: 100 });
  });

  it.each(["client", "montant", "session"])("C4 écarte le groupe incohérent (%s)", async invalid => {
    const other = group();
    if (invalid === "client") other.clientId = "autre";
    if (invalid === "montant") other.payment.amount = 99;
    if (invalid === "session") other.payment.stripeCheckoutSessionId = "cs_new";
    expect((await event("group")).status).toBe(200);
    expect(state.payment.stripePaymentId).toBeNull();
    expect(other.payment.stripePaymentId).toBeNull();
    expectOperations(0, 0);
  });
});
