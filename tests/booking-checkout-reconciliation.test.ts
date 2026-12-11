import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import Stripe from "stripe";
import { NextRequest } from "next/server";

// Acceptation et annulations sans dépendre du seul webhook
// checkout.session.completed : l'état est retrouvé chez Stripe (session
// Checkout) quand l'identifiant du PaymentIntent manque. Webhook absent, en
// retard, en double ou concurrent : jamais deux captures ni deux libérations,
// jamais de confirmation sans empreinte valide.
//
// Stripe et Prisma sont simulés : Stripe est un petit état en mémoire (session,
// PaymentIntent, remboursements) qui compte chaque appel ; seule la signature
// des webhooks utilise le SDK (localement). La base est un magasin en mémoire
// pour que les verrous (updateMany conditionnels) soient réels.

type Row = Record<string, unknown> & { id: string };
type Session = {
  id: string;
  object: "checkout.session";
  mode: string;
  status: "open" | "complete" | "expired";
  payment_intent: string | null;
  customer: string | null;
  metadata: Record<string, string>;
};
type Intent = {
  id: string;
  object: "payment_intent";
  status: string;
  amount: number;
  amount_capturable: number;
  amount_received: number;
  currency: string;
  payment_method: string;
  metadata: Record<string, string>;
};
type Refund = { id: string; object: "refund"; payment_intent: string; amount: number; status: string; metadata: Record<string, string> };
type Hook = (() => Promise<void> | void) | null;

const { WEBHOOK_SECRET, db, stripeState, prismaMock, stripeMock, authState, emailMock, confirmationMock } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";

  const db = {
    bookings: new Map<string, Row>(),
    payments: new Map<string, Row>(),
    attempts: new Map<string, Row>(),
    events: new Map<string, Row>(),
  };

  const matchValue = (actual: unknown, expected: unknown): boolean => {
    if (expected === undefined) return true;
    if (expected === null) return actual == null;
    if (expected instanceof Date) return actual instanceof Date && actual.getTime() === expected.getTime();
    if (typeof expected === "object") {
      const ops = expected as Record<string, unknown>;
      if ("in" in ops && !(ops.in as unknown[]).includes(actual)) return false;
      if ("notIn" in ops && (ops.notIn as unknown[]).includes(actual)) return false;
      if ("not" in ops && matchValue(actual, ops.not)) return false;
      if ("lte" in ops && !((actual as Date).getTime() <= (ops.lte as Date).getTime())) return false;
      return true;
    }
    return actual === expected;
  };
  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, expected]) => matchValue(row[key], expected));
  const updateMany = (rows: Map<string, Row>) =>
    vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      let count = 0;
      for (const row of rows.values()) {
        if (!matches(row, where)) continue;
        Object.assign(row, data, { updatedAt: new Date() });
        count += 1;
      }
      return { count };
    });

  // Copies, comme Prisma : un objet lu ne change jamais après coup.
  const paymentOf = (bookingId: string) => {
    const payment = [...db.payments.values()].find((row) => row.bookingId === bookingId);
    return payment ? { ...payment } : null;
  };
  const readBooking = (id: string) => {
    const row = db.bookings.get(id);
    if (!row) return null;
    return {
      ...row,
      payment: paymentOf(id),
      client: { id: row.clientId, email: "client@example.test", name: "Client", subscription: null },
      pets: [{ name: "Rex" }],
      pet: null,
    };
  };

  const prismaMock = {
    booking: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => readBooking(where.id)),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const booking = readBooking(where.id);
        if (!booking) throw new Error(`Réservation ${where.id} absente`);
        return booking;
      }),
      findFirst: vi.fn(async ({ where }: { where: { id: string; clientId: string } }) => {
        return db.bookings.get(where.id)?.clientId === where.clientId ? readBooking(where.id) : null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        Object.assign(db.bookings.get(where.id)!, data);
        return readBooking(where.id);
      }),
      updateMany: updateMany(db.bookings),
    },
    payment: {
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = db.payments.get(where.id)!;
        Object.assign(row, data);
        return { ...row };
      }),
      updateMany: updateMany(db.payments),
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        [...db.payments.values()].filter((row) => matches(row, where)).map((row) => ({ ...row }))),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const row = [...db.payments.values()].find((candidate) => matches(candidate, where));
        return row ? { ...row } : null;
      }),
    },
    checkoutAttempt: { updateMany: updateMany(db.attempts) },
    coupon: { updateMany: vi.fn(async () => ({ count: 0 })) },
    user: { update: vi.fn(async () => ({})) },
    bookingInstallment: { upsert: vi.fn() },
    stripeWebhookEvent: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (db.events.has(data.id)) {
          const { Prisma } = await import("@prisma/client");
          throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
        }
        const row = { ...data, updatedAt: new Date() };
        db.events.set(data.id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = db.events.get(where.id);
        return row ? { ...row } : null;
      }),
      updateMany: updateMany(db.events),
      deleteMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        let count = 0;
        for (const [id, row] of db.events) {
          if (matches(row, where)) {
            db.events.delete(id);
            count += 1;
          }
        }
        return { count };
      }),
    },
    $transaction: vi.fn(async (operations: unknown): Promise<unknown> => {
      if (Array.isArray(operations)) return Promise.all(operations);
      return (operations as (tx: unknown) => unknown)(prismaMock);
    }),
  };

  // --- Stripe simulé --------------------------------------------------------
  const stripeState = {
    sessions: new Map<string, Session>(),
    intents: new Map<string, Intent>(),
    refunds: [] as Refund[],
    // Chaque appel d'écriture, même refusé, pour compter les doubles opérations.
    captures: [] as { id: string; idempotencyKey?: string }[],
    cancels: [] as { id: string; idempotencyKey?: string }[],
    refundCreates: [] as { paymentIntent: string; idempotencyKey?: string }[],
    expires: [] as string[],
    // Événements concurrents : exécutés pendant l'appel Stripe correspondant.
    onSessionRetrieve: null as Hook,
    onSessionExpire: null as Hook,
    unreachable: false,
  };
  const stripeError = (message: string) => Object.assign(new Error(message), { type: "StripeInvalidRequestError" });
  const reachable = () => {
    if (stripeState.unreachable) throw Object.assign(new Error("Connexion à Stripe impossible"), { type: "StripeConnectionError" });
  };
  const runHook = async (key: "onSessionRetrieve" | "onSessionExpire") => {
    const hook = stripeState[key];
    stripeState[key] = null;
    if (hook) await hook();
  };

  const stripeMock = {
    checkout: {
      sessions: {
        retrieve: vi.fn(async (id: string) => {
          reachable();
          await runHook("onSessionRetrieve");
          const session = stripeState.sessions.get(id);
          if (!session) throw stripeError(`No such checkout.session: ${id}`);
          return { ...session };
        }),
        expire: vi.fn(async (id: string) => {
          reachable();
          stripeState.expires.push(id);
          await runHook("onSessionExpire");
          const session = stripeState.sessions.get(id)!;
          if (session.status !== "open") throw stripeError(`Session ${id} is not open (${session.status})`);
          session.status = "expired";
          return { ...session };
        }),
      },
    },
    paymentIntents: {
      retrieve: vi.fn(async (id: string) => {
        reachable();
        const intent = stripeState.intents.get(id);
        if (!intent) throw stripeError(`No such payment_intent: ${id}`);
        return { ...intent };
      }),
      capture: vi.fn(async (id: string, params: { amount_to_capture?: number }, options?: { idempotencyKey?: string }) => {
        stripeState.captures.push({ id, idempotencyKey: options?.idempotencyKey });
        const intent = stripeState.intents.get(id)!;
        if (intent.status !== "requires_capture") throw stripeError(`PaymentIntent ${id} cannot be captured (${intent.status})`);
        const amount = params.amount_to_capture ?? intent.amount;
        Object.assign(intent, { status: "succeeded", amount_received: amount, amount_capturable: 0 });
        return { ...intent };
      }),
      cancel: vi.fn(async (id: string, _params: unknown, options?: { idempotencyKey?: string }) => {
        stripeState.cancels.push({ id, idempotencyKey: options?.idempotencyKey });
        const intent = stripeState.intents.get(id)!;
        if (intent.status === "succeeded" || intent.status === "canceled") {
          throw stripeError(`PaymentIntent ${id} cannot be canceled (${intent.status})`);
        }
        Object.assign(intent, { status: "canceled", amount_capturable: 0 });
        return { ...intent };
      }),
    },
    refunds: {
      list: vi.fn(async ({ payment_intent }: { payment_intent: string }) => ({
        data: stripeState.refunds.filter((refund) => refund.payment_intent === payment_intent),
      })),
      create: vi.fn(async (params: { payment_intent: string; amount?: number; metadata: Record<string, string> }, options?: { idempotencyKey?: string }) => {
        stripeState.refundCreates.push({ paymentIntent: params.payment_intent, idempotencyKey: options?.idempotencyKey });
        const intent = stripeState.intents.get(params.payment_intent)!;
        const refunded = stripeState.refunds
          .filter((refund) => refund.payment_intent === intent.id)
          .reduce((total, refund) => total + refund.amount, 0);
        const amount = params.amount ?? intent.amount_received - refunded;
        if (intent.status !== "succeeded" || amount <= 0 || refunded + amount > intent.amount_received) {
          throw stripeError(`Refund impossible on ${intent.id}`);
        }
        const refund: Refund = {
          id: `re_${stripeState.refunds.length + 1}`,
          object: "refund",
          payment_intent: intent.id,
          amount,
          status: "succeeded",
          metadata: params.metadata,
        };
        stripeState.refunds.push(refund);
        return { ...refund };
      }),
    },
    paymentMethods: {
      retrieve: vi.fn(async (id: string) => ({ id, card: { last4: "4242", brand: "visa" } })),
    },
  };

  const emailMock = {
    sendBookingConfirmationEmail: vi.fn(),
    sendBookingRequestEmail: vi.fn(),
    sendNewBookingAdminEmail: vi.fn(),
    sendBookingTeamCancellationEmail: vi.fn(),
    sendBookingRefundCompletedEmail: vi.fn(),
    sendBookingRefundFailedAdminEmail: vi.fn(),
    sendBookingDepositConfirmationEmail: vi.fn(),
    sendBookingAuthorizationExpiredEmail: vi.fn(),
    sendBookingAuthorizationAlertAdminEmail: vi.fn(),
    sendBookingBalanceEmail: vi.fn(),
    sendBookingBalanceAlertAdminEmail: vi.fn(),
    sendPaymentFailedEmail: vi.fn(),
    sendSubscriptionPaymentFailedAdminEmail: vi.fn(),
    sendSubscriptionRefundCompletedEmail: vi.fn(),
    sendDayCareHoursGapEmail: vi.fn(),
    sendDayCareHoursGapTeamEmail: vi.fn(),
  };

  // Verrou de confirmation simplifié (le vrai utilise des verrous Postgres) :
  // PENDING → ACCEPTING, uniquement avec un PaymentIntent rattaché.
  class BookingConfirmationError extends Error {
    constructor(public readonly code: string, message: string, public readonly blockedDates: string[] = []) {
      super(message);
    }
  }
  const confirmationMock = {
    BookingConfirmationError,
    claimBookingForConfirmation: vi.fn(async (bookingId: string) => {
      const row = db.bookings.get(bookingId);
      if (!row) throw new BookingConfirmationError("NOT_FOUND", "Réservation non trouvée");
      if (row.status === "CONFIRMED") return { booking: readBooking(bookingId)!, unchanged: true };
      if (row.status !== "PENDING") {
        throw new BookingConfirmationError("INVALID_STATUS", "Cette réservation ne peut pas être confirmée depuis son statut actuel.");
      }
      if (!paymentOf(bookingId)?.stripePaymentId) {
        throw new BookingConfirmationError("INVALID_PAYMENT", "Aucune autorisation Stripe n'est rattachée à cette réservation.");
      }
      row.status = "ACCEPTING";
      return { booking: readBooking(bookingId)!, unchanged: false };
    }),
    releaseBookingConfirmationClaim: vi.fn(async (bookingId: string) => {
      const row = db.bookings.get(bookingId);
      if (row?.status === "ACCEPTING") row.status = "PENDING";
    }),
  };

  return {
    WEBHOOK_SECRET: "whsec_test_dummy",
    db,
    stripeState,
    prismaMock,
    stripeMock,
    authState: { user: { id: "admin_1", role: "ADMIN" } as { id: string; role: string } },
    emailMock,
    confirmationMock,
  };
});

vi.mock("@/lib/stripe/config", async () => {
  const { default: StripeSdk } = await import("stripe");
  const sdk = new StripeSdk("sk_test_dummy");
  return { stripe: { ...stripeMock, webhooks: sdk.webhooks } };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: authState.user })) }));
vi.mock("@/lib/email", () => emailMock);
vi.mock("@/lib/booking-confirmation", () => confirmationMock);
vi.mock("@/lib/payment-plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payment-plan")>()),
  isPaymentPlanEnabled: () => false,
}));
vi.mock("@/lib/first-booking-offer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/first-booking-offer")>()),
  flagFirstBookingConflicts: vi.fn(async () => []),
}));
vi.mock("@/lib/loyalty-ledger", () => ({ awardBookingLoyalty: vi.fn(), reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/booking-invoices", () => ({ ensureBookingInvoice: vi.fn() }));
vi.mock("@/lib/booking-email-details", () => ({ getBookingEmailDetails: vi.fn(() => ({ petName: "Rex" })) }));
vi.mock("@/lib/complete-bookings", () => ({ completeBookings: vi.fn() }));
vi.mock("@/lib/direct-booking", () => ({ isDirectPayment: () => false }));

import { PATCH } from "@/app/api/admin/bookings/[bookingId]/status/route";
import { POST as cancelAsClient } from "@/app/api/bookings/[bookingId]/cancel/route";
import { POST as receiveWebhook } from "@/app/api/stripe/webhook/route";

const BOOKING_ID = "booking_1";
const SESSION_ID = "cs_test_1";
const INTENT_ID = "pi_test_1";
const AMOUNT_CENTS = 30000;
const params = { params: Promise.resolve({ bookingId: BOOKING_ID }) };

function seed() {
  db.bookings.clear();
  db.payments.clear();
  db.attempts.clear();
  db.events.clear();
  stripeState.sessions.clear();
  stripeState.intents.clear();
  stripeState.refunds.length = 0;
  stripeState.captures.length = 0;
  stripeState.cancels.length = 0;
  stripeState.refundCreates.length = 0;
  stripeState.expires.length = 0;
  stripeState.onSessionRetrieve = null;
  stripeState.onSessionExpire = null;
  stripeState.unreachable = false;

  db.bookings.set(BOOKING_ID, {
    id: BOOKING_ID,
    clientId: "user_1",
    status: "PENDING",
    serviceType: "BOARDING",
    totalPrice: 300,
    startDate: new Date("2027-06-10T00:00:00.000Z"),
    endDate: new Date("2027-06-15T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "18:00",
    specialRequests: null,
    notes: null,
    paymentPlan: "FULL",
    depositAmount: null,
    balanceAmount: null,
    balanceDueAt: null,
    depositPaid: false,
    couponRedeemedAt: null,
    cancellationOrigin: null,
    cancellationReason: null,
    cancelledAt: null,
    discountSource: null,
    firstBookingConflictAt: null,
    updatedAt: new Date(),
  });
  // État laissé par la route Checkout : session connue, PaymentIntent pas encore.
  db.payments.set("payment_1", {
    id: "payment_1",
    bookingId: BOOKING_ID,
    amount: 300,
    status: "PROCESSING",
    stripePaymentId: null,
    stripeCheckoutSessionId: SESSION_ID,
    stripeCustomerId: null,
    stripePaymentMethodId: null,
    paymentMethod: null,
    paidAt: null,
    capturedAmount: 0,
    refundedAt: null,
    refundAmount: 0,
    stripeRefundId: null,
    refundStatus: null,
    refundFailureReason: null,
  });
  db.attempts.set("attempt_1", { id: "attempt_1", stripeSessionId: SESSION_ID, status: "OPEN" });
  stripeState.sessions.set(SESSION_ID, {
    id: SESSION_ID,
    object: "checkout.session",
    mode: "payment",
    status: "open",
    payment_intent: null,
    customer: "cus_test",
    metadata: { bookingIds: BOOKING_ID, userId: "user_1", promoCode: "" },
  });
}

// Le client valide la page de paiement : empreinte posée chez Stripe.
function clientPays() {
  stripeState.intents.set(INTENT_ID, {
    id: INTENT_ID,
    object: "payment_intent",
    status: "requires_capture",
    amount: AMOUNT_CENTS,
    amount_capturable: AMOUNT_CENTS,
    amount_received: 0,
    currency: "eur",
    payment_method: "pm_card",
    metadata: { bookingIds: BOOKING_ID, userId: "user_1" },
  });
  Object.assign(stripeState.sessions.get(SESSION_ID)!, { status: "complete", payment_intent: INTENT_ID });
}

const booking = () => db.bookings.get(BOOKING_ID)!;
const payment = () => db.payments.get("payment_1")!;
const intent = () => stripeState.intents.get(INTENT_ID);
const session = () => stripeState.sessions.get(SESSION_ID)!;

const asAdmin = () => { authState.user = { id: "admin_1", role: "ADMIN" }; };
const asClient = () => { authState.user = { id: "user_1", role: "CLIENT" }; };

const patchStatus = (body: Record<string, unknown>) => {
  asAdmin();
  return PATCH(
    new NextRequest(`http://localhost/api/admin/bookings/${BOOKING_ID}/status`, { method: "PATCH", body: JSON.stringify(body) }),
    params
  );
};
const accept = () => patchStatus({ status: "CONFIRMED" });
const cancelAsTeam = () => patchStatus({ status: "CANCELLED", confirmed: true, reason: "Indisponibilité" });
const cancelByClient = () => {
  asClient();
  return cancelAsClient(
    new NextRequest(`http://localhost/api/bookings/${BOOKING_ID}/cancel`, { method: "POST", body: JSON.stringify({ confirmed: true }) }),
    params
  );
};

const deliver = (event: { id: string; type: string; data: { object: unknown } }) => {
  const body = JSON.stringify({ object: "event", ...event });
  return receiveWebhook(new NextRequest("http://localhost/api/stripe/webhook", {
    method: "POST",
    body,
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET }) },
  }));
};
// L'événement porte l'objet tel qu'il était à son émission.
const checkoutCompletedEvent = (id = "evt_checkout_completed") => ({
  id,
  type: "checkout.session.completed",
  data: { object: { ...session() } },
});
const paymentSucceededEvent = (id = "evt_payment_succeeded") => ({
  id,
  type: "payment_intent.succeeded",
  data: { object: { ...intent()! } },
});

// Jamais deux captures, deux libérations ou deux remboursements d'une même empreinte.
function expectNoDoubleStripeOperation() {
  for (const id of stripeState.intents.keys()) {
    expect(stripeState.captures.filter((call) => call.id === id).length).toBeLessThanOrEqual(1);
    expect(stripeState.cancels.filter((call) => call.id === id).length).toBeLessThanOrEqual(1);
    expect(stripeState.refundCreates.filter((call) => call.paymentIntent === id).length).toBeLessThanOrEqual(1);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  seed();
});

describe("webhook checkout.session.completed absent", () => {
  it("acceptation : l'empreinte est retrouvée chez Stripe et capturée une seule fois", async () => {
    clientPays();

    const response = await accept();

    expect(response.status).toBe(200);
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith(SESSION_ID);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
    expect(stripeState.captures).toEqual([{ id: INTENT_ID, idempotencyKey: `booking:${BOOKING_ID}:confirmation-capture` }]);
    expect(intent()!.status).toBe("succeeded");
    expect(booking().status).toBe("CONFIRMED");
    expect(payment()).toMatchObject({
      stripePaymentId: INTENT_ID,
      stripeCustomerId: "cus_test",
      status: "SUCCEEDED",
      capturedAmount: 300,
    });
    expect(db.attempts.get("attempt_1")!.status).toBe("COMPLETED");

    // Double clic : rien de plus chez Stripe.
    const again = await accept();
    expect(again.status).toBe(200);
    expect((await again.json()).unchanged).toBe(true);
    expectNoDoubleStripeOperation();
  });

  it("annulation par l'équipe : l'empreinte retrouvée est libérée une seule fois", async () => {
    clientPays();

    const response = await cancelAsTeam();

    expect(response.status).toBe(200);
    expect((await response.json()).cancellationPayment.action).toBe("AUTHORIZATION_RELEASED");
    expect(stripeState.cancels).toEqual([{ id: INTENT_ID, idempotencyKey: `booking:${BOOKING_ID}:team-release-authorization` }]);
    expect(intent()!.status).toBe("canceled");
    expect(stripeState.captures).toHaveLength(0);
    expect(booking()).toMatchObject({ status: "CANCELLED", cancellationOrigin: "TEAM" });
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "REFUNDED", capturedAmount: 0 });

    const again = await cancelAsTeam();
    expect((await again.json()).unchanged).toBe(true);
    expectNoDoubleStripeOperation();
  });

  it("annulation par le client : l'empreinte retrouvée est libérée une seule fois", async () => {
    clientPays();

    const response = await cancelByClient();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, policy: "FREE" });
    expect(stripeState.cancels).toEqual([{ id: INTENT_ID, idempotencyKey: `booking:${BOOKING_ID}:release-authorization` }]);
    expect(intent()!.status).toBe("canceled");
    expect(booking()).toMatchObject({ status: "CANCELLED", cancellationOrigin: "CLIENT" });
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "REFUNDED" });

    const again = await cancelByClient();
    expect((await again.json()).unchanged).toBe(true);
    expectNoDoubleStripeOperation();
  });

  it.each([
    ["l'équipe", cancelAsTeam],
    ["le client", cancelByClient],
  ])("annulation par %s pendant le paiement : la session ouverte est expirée, aucune empreinte ne peut naître", async (_label, cancel) => {
    const response = await cancel();

    expect(response.status).toBe(200);
    expect(stripeState.expires).toEqual([SESSION_ID]);
    expect(session().status).toBe("expired");
    expect(booking().status).toBe("CANCELLED");
    expect(stripeState.captures).toHaveLength(0);
    expect(stripeState.cancels).toHaveLength(0);
  });

  it("paiement terminé à l'instant de l'expiration : l'empreinte est rattachée puis libérée", async () => {
    stripeState.onSessionExpire = clientPays;

    const response = await cancelByClient();

    expect(response.status).toBe(200);
    expect(session().status).toBe("complete");
    expect(stripeState.cancels).toEqual([{ id: INTENT_ID, idempotencyKey: `booking:${BOOKING_ID}:release-authorization` }]);
    expect(intent()!.status).toBe("canceled");
    expect(payment().stripePaymentId).toBe(INTENT_ID);
    expect(booking().status).toBe("CANCELLED");
    expectNoDoubleStripeOperation();
  });

  it("Stripe injoignable à l'annulation : demande restaurée, rien n'est annulé à l'aveugle", async () => {
    clientPays();
    stripeState.unreachable = true;

    const team = await cancelAsTeam();
    expect(team.status).toBe(502);
    expect(booking()).toMatchObject({ status: "PENDING", cancellationOrigin: null });

    const client = await cancelByClient();
    expect(client.status).toBe(500);
    expect(booking()).toMatchObject({ status: "PENDING", cancellationOrigin: null });
    expect(intent()!.status).toBe("requires_capture");
    expect(stripeState.cancels).toHaveLength(0);
  });
});

describe("webhook en retard (après la réconciliation)", () => {
  it("après l'acceptation : le paiement capturé reste capturé, aucun e-mail de demande", async () => {
    clientPays();
    expect((await accept()).status).toBe(200);

    expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    expect((await deliver(paymentSucceededEvent())).status).toBe(200);

    expect(booking().status).toBe("CONFIRMED");
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "SUCCEEDED", capturedAmount: 300 });
    expect(emailMock.sendBookingRequestEmail).not.toHaveBeenCalled();
    expect(emailMock.sendNewBookingAdminEmail).not.toHaveBeenCalled();
    expect(stripeState.captures).toHaveLength(1);
    expectNoDoubleStripeOperation();
  });

  it("après l'annulation : l'empreinte libérée n'est pas réactivée et ne peut plus être capturée", async () => {
    clientPays();
    expect((await cancelAsTeam()).status).toBe(200);

    expect((await deliver(checkoutCompletedEvent())).status).toBe(200);

    expect(booking().status).toBe("CANCELLED");
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "REFUNDED" });
    expect(emailMock.sendBookingRequestEmail).not.toHaveBeenCalled();

    const accepted = await accept();
    expect(accepted.status).toBe(409);
    expect(stripeState.captures).toHaveLength(0);
    expect(stripeState.cancels).toHaveLength(1);
    expectNoDoubleStripeOperation();
  });
});

describe("webhook en double", () => {
  it("rejoué et livré en parallèle après une acceptation réconciliée : un seul rattachement, une seule capture", async () => {
    clientPays();
    expect((await accept()).status).toBe(200);

    const event = checkoutCompletedEvent();
    const deliveries = await Promise.all([deliver(event), deliver(event)]);
    const replay = await deliver(event);

    for (const response of [...deliveries, replay]) expect([200, 409]).toContain(response.status);
    expect(await replay.json()).toMatchObject({ duplicate: true });
    expect(booking().status).toBe("CONFIRMED");
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "SUCCEEDED" });
    expect(emailMock.sendBookingRequestEmail).not.toHaveBeenCalled();
    expect(stripeState.captures).toHaveLength(1);

    // Une nouvelle acceptation ne recapture pas.
    expect((await (await accept()).json()).unchanged).toBe(true);
    expectNoDoubleStripeOperation();
  });

  it("livré avant l'acceptation puis rejoué : un seul e-mail de demande, une seule capture", async () => {
    clientPays();
    const event = checkoutCompletedEvent();
    expect((await deliver(event)).status).toBe(200);
    expect((await deliver(event)).status).toBe(200);

    expect((await accept()).status).toBe(200);

    expect(emailMock.sendBookingRequestEmail).toHaveBeenCalledTimes(1);
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled();
    expect(stripeState.captures).toHaveLength(1);
    expect(payment().status).toBe("SUCCEEDED");
    expectNoDoubleStripeOperation();
  });
});

describe("webhook arrivé pendant la réconciliation", () => {
  it("acceptation : le rattachement concurrent ne change rien, une seule capture", async () => {
    clientPays();
    stripeState.onSessionRetrieve = async () => {
      expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    };

    const response = await accept();

    expect(response.status).toBe(200);
    expect(stripeState.captures).toHaveLength(1);
    expect(booking().status).toBe("CONFIRMED");
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "SUCCEEDED" });
    expectNoDoubleStripeOperation();
  });

  it("annulation client : la demande déjà en cours d'annulation ne reçoit pas l'accusé de réception, une seule libération", async () => {
    clientPays();
    stripeState.onSessionRetrieve = async () => {
      expect(booking().status).toBe("CANCELLING");
      expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    };

    const response = await cancelByClient();

    expect(response.status).toBe(200);
    expect(emailMock.sendBookingRequestEmail).not.toHaveBeenCalled();
    expect(stripeState.cancels).toHaveLength(1);
    expect(intent()!.status).toBe("canceled");
    expect(booking().status).toBe("CANCELLED");
    expectNoDoubleStripeOperation();
  });
});

describe("paiement déjà capturé chez Stripe (webhook absent)", () => {
  const capturedAtStripe = () => {
    clientPays();
    // Capture faite lors d'une tentative précédente, réponse perdue.
    Object.assign(intent()!, { status: "succeeded", amount_received: AMOUNT_CENTS, amount_capturable: 0 });
  };

  it("acceptation : aucune nouvelle capture, la réservation est confirmée avec le montant encaissé", async () => {
    capturedAtStripe();

    const response = await accept();

    expect(response.status).toBe(200);
    expect(stripeState.captures).toHaveLength(0);
    expect(booking().status).toBe("CONFIRMED");
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "SUCCEEDED", capturedAmount: 300 });
  });

  it("annulation par l'équipe : remboursement unique, aucune libération", async () => {
    capturedAtStripe();

    const response = await cancelAsTeam();

    expect(response.status).toBe(200);
    expect(stripeState.refundCreates).toEqual([{ paymentIntent: INTENT_ID, idempotencyKey: `booking:${BOOKING_ID}:team-cancellation-refund` }]);
    expect(stripeState.refunds[0].amount).toBe(AMOUNT_CENTS);
    expect(stripeState.cancels).toHaveLength(0);
    expect(payment()).toMatchObject({ status: "REFUNDED", refundAmount: 300, capturedAmount: 300 });

    await cancelAsTeam();
    expect(stripeState.refundCreates).toHaveLength(1);
    expectNoDoubleStripeOperation();
  });

  it("annulation par le client : remboursement unique, aucune libération", async () => {
    capturedAtStripe();

    const response = await cancelByClient();

    expect(response.status).toBe(200);
    expect(stripeState.refundCreates).toEqual([{ paymentIntent: INTENT_ID, idempotencyKey: `booking:${BOOKING_ID}:client-cancellation-refund` }]);
    expect(stripeState.cancels).toHaveLength(0);
    expect(payment()).toMatchObject({ status: "REFUNDED", refundAmount: 300 });
    expectNoDoubleStripeOperation();
  });
});

describe("annulation après acceptation", () => {
  it("par l'équipe : un remboursement, aucune libération ; les webhooks en retard ne l'effacent pas", async () => {
    clientPays();
    expect((await accept()).status).toBe(200);

    const response = await cancelAsTeam();

    expect(response.status).toBe(200);
    expect(stripeState.captures).toHaveLength(1);
    expect(stripeState.cancels).toHaveLength(0);
    expect(stripeState.refundCreates).toHaveLength(1);
    expect(payment()).toMatchObject({ status: "REFUNDED", refundAmount: 300 });

    expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    expect((await deliver(paymentSucceededEvent())).status).toBe(200);

    expect(booking().status).toBe("CANCELLED");
    expect(payment()).toMatchObject({ status: "REFUNDED", refundAmount: 300 });
    expect(await (await cancelAsTeam()).json()).toMatchObject({ unchanged: true });
    expectNoDoubleStripeOperation();
  });

  it("par le client : un remboursement, aucune libération ; le webhook de capture en retard ne l'efface pas", async () => {
    clientPays();
    expect((await accept()).status).toBe(200);

    const response = await cancelByClient();

    expect(response.status).toBe(200);
    expect(stripeState.refundCreates).toHaveLength(1);
    expect(stripeState.cancels).toHaveLength(0);
    expect(payment()).toMatchObject({ status: "REFUNDED", refundAmount: 300 });

    expect((await deliver(paymentSucceededEvent())).status).toBe(200);

    expect(booking().status).toBe("CANCELLED");
    expect(payment().status).toBe("REFUNDED");
    expectNoDoubleStripeOperation();
  });
});

describe("jamais de confirmation sans empreinte valide chez Stripe", () => {
  it("client encore sur la page de paiement : refus, la session reste ouverte", async () => {
    const response = await accept();

    expect(response.status).toBe(409);
    expect(booking().status).toBe("PENDING");
    expect(session().status).toBe("open");
    expect(stripeState.captures).toHaveLength(0);
  });

  it("session expirée sans paiement : refus", async () => {
    session().status = "expired";

    const response = await accept();

    expect(response.status).toBe(409);
    expect(booking().status).toBe("PENDING");
    expect(payment().stripePaymentId).toBeNull();
  });

  it("empreinte annulée chez Stripe : refus, aucune capture", async () => {
    clientPays();
    intent()!.status = "canceled";

    const response = await accept();

    expect(response.status).toBe(409);
    expect(booking().status).toBe("PENDING");
    expect(stripeState.captures).toHaveLength(0);
  });

  it("Stripe injoignable : refus, aucune capture", async () => {
    clientPays();
    stripeState.unreachable = true;

    const response = await accept();

    expect(response.status).toBe(502);
    expect(booking().status).toBe("PENDING");
    expect(payment().stripePaymentId).toBeNull();
    expect(stripeState.captures).toHaveLength(0);
  });

  it("session d'une autre réservation : refus, rien n'est rattaché", async () => {
    clientPays();
    session().metadata = { bookingIds: "booking_other", userId: "user_1", promoCode: "" };

    const response = await accept();

    expect(response.status).toBe(502);
    expect(booking().status).toBe("PENDING");
    expect(payment().stripePaymentId).toBeNull();
    expect(stripeState.captures).toHaveLength(0);
  });
});

describe("corrections de la revue", () => {
  it.each([
    ["l'équipe", "findUnique" as const, () => cancelAsTeam()],
    ["le client", "findFirst" as const, () => cancelByClient()],
  ])("C3 : annulation par %s : la session Checkout publiée juste avant le verrou est vue et expirée", async (_label, read, cancel) => {
    // Ancienne session expirée sans paiement ; la route Checkout publie une
    // nouvelle session juste après la première lecture de l'annulation.
    session().status = "expired";
    const readMock = prismaMock.booking[read] as unknown as Mock<(args: unknown) => Promise<unknown>>;
    const readBooking = readMock.getMockImplementation()!;
    let published = false;
    readMock.mockImplementation(async (args) => {
      const snapshot = await readBooking(args);
      if (!published && (args as { include?: { payment?: boolean } }).include?.payment) {
        published = true;
        stripeState.sessions.set("cs_new", { ...session(), id: "cs_new", status: "open", payment_intent: null });
        payment().stripeCheckoutSessionId = "cs_new";
      }
      return snapshot;
    });

    const response = await cancel().finally(() => readMock.mockImplementation(readBooking));

    expect(published).toBe(true);
    expect(response.status).toBe(200);
    expect(booking().status).toBe("CANCELLED");
    expect(stripeState.expires).toEqual(["cs_new"]);
    expect(stripeState.sessions.get("cs_new")!.status).toBe("expired");
  });

  // PaymentIntent historique (paiement groupé) partagé par deux réservations.
  const shareIntentWithSecondBooking = () => {
    clientPays();
    intent()!.metadata = { bookingIds: `${BOOKING_ID},booking_2`, userId: "user_1" };
    session().metadata = { ...session().metadata, bookingIds: `${BOOKING_ID},booking_2` };
    db.bookings.set("booking_2", { ...booking(), id: "booking_2" });
    db.payments.set("payment_2", { ...payment(), id: "payment_2", bookingId: "booking_2", stripePaymentId: INTENT_ID });
    payment().stripePaymentId = INTENT_ID;
  };

  it("C4 : PaymentIntent partagé : l'acceptation est refusée, rien n'est capturé ni crédité", async () => {
    shareIntentWithSecondBooking();

    const response = await accept();

    expect(response.status).toBe(409);
    expect(stripeState.captures).toHaveLength(0);
    expect(booking().status).toBe("PENDING");
    expect(payment().status).not.toBe("SUCCEEDED");
  });

  it("C4 : PaymentIntent partagé déjà encaissé : l'annulation par l'équipe ne rembourse pas l'autre réservation", async () => {
    shareIntentWithSecondBooking();
    Object.assign(intent()!, { status: "succeeded", amount_received: AMOUNT_CENTS, amount_capturable: 0 });
    for (const [bookingId, paymentId] of [[BOOKING_ID, "payment_1"], ["booking_2", "payment_2"]]) {
      db.bookings.get(bookingId)!.status = "CONFIRMED";
      Object.assign(db.payments.get(paymentId)!, { status: "SUCCEEDED", capturedAmount: 300 });
    }

    const response = await cancelAsTeam();

    expect(response.status).toBe(409);
    expect(stripeState.refundCreates).toHaveLength(0);
    expect(booking().status).toBe("CONFIRMED");
    expect(db.bookings.get("booking_2")!.status).toBe("CONFIRMED");
  });

  // Nouvelle tentative de paiement enregistrée pendant que l'ancienne session
  // (terminée, webhook absent) est relue chez Stripe.
  const replaceSessionDuringRetrieve = () => {
    stripeState.onSessionRetrieve = () => {
      stripeState.sessions.set("cs_new", { ...session(), id: "cs_new", status: "open", payment_intent: null });
      payment().stripeCheckoutSessionId = "cs_new";
    };
  };

  it("D5 : session remplacée pendant la réconciliation : l'ancien PaymentIntent n'est ni rattaché ni capturé", async () => {
    clientPays();
    replaceSessionDuringRetrieve();

    const response = await accept();

    expect(response.status).toBe(502);
    expect(stripeState.captures).toHaveLength(0);
    expect(booking().status).toBe("PENDING");
    expect(payment()).toMatchObject({ stripePaymentId: null, stripeCheckoutSessionId: "cs_new" });
  });

  it("D5 : webhook de l'ancienne session après remplacement : rien n'est rattaché", async () => {
    clientPays();
    const oldSessionEvent = checkoutCompletedEvent();
    payment().stripeCheckoutSessionId = "cs_new";

    expect((await deliver(oldSessionEvent)).status).toBe(200);

    expect(payment()).toMatchObject({ stripePaymentId: null, stripeCheckoutSessionId: "cs_new" });
  });

  // Ancien PaymentIntent de la réservation (session remplacée depuis).
  const oldIntent = (status: string) => ({
    id: "pi_old",
    object: "payment_intent",
    status,
    amount: AMOUNT_CENTS,
    amount_capturable: 0,
    amount_received: status === "succeeded" ? AMOUNT_CENTS : 0,
    currency: "eur",
    payment_method: "pm_card",
    metadata: { bookingIds: BOOKING_ID, userId: "user_1" },
  });

  it("D2 : payment_intent.succeeded d'un ancien PaymentIntent ne confirme pas la demande en cours d'acceptation", async () => {
    clientPays();
    expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    booking().status = "ACCEPTING";

    const response = await deliver({ id: "evt_old_succeeded", type: "payment_intent.succeeded", data: { object: oldIntent("succeeded") } });

    expect(response.status).toBe(200);
    expect(booking()).toMatchObject({ status: "ACCEPTING", depositPaid: false });
    expect(emailMock.sendBookingConfirmationEmail).not.toHaveBeenCalled();
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "PROCESSING" });
  });

  it("D2 : payment_intent.payment_failed en retard n'efface pas un paiement capturé", async () => {
    clientPays();
    expect((await accept()).status).toBe(200);
    expect(payment().status).toBe("SUCCEEDED");

    const response = await deliver({ id: "evt_late_failed", type: "payment_intent.payment_failed", data: { object: { ...intent()!, status: "requires_payment_method" } } });

    expect(response.status).toBe(200);
    expect(payment()).toMatchObject({ status: "SUCCEEDED", capturedAmount: 300 });
    expect(booking().status).toBe("CONFIRMED");
  });

  it("D2 : payment_intent.payment_failed d'un ancien PaymentIntent ne rend pas la demande en cours d'acceptation", async () => {
    clientPays();
    expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    booking().status = "ACCEPTING";

    const response = await deliver({ id: "evt_old_failed", type: "payment_intent.payment_failed", data: { object: oldIntent("requires_payment_method") } });

    expect(response.status).toBe(200);
    expect(booking().status).toBe("ACCEPTING");
    expect(payment()).toMatchObject({ stripePaymentId: INTENT_ID, status: "PROCESSING" });
  });

  it("C2 : reprise d'une annulation tardive après une capture de la retenue : rien n'est remboursé sur la retenue", async () => {
    // Prestation dans moins de 48 h : annulation tardive, 50 % retenus.
    const tomorrow = new Date();
    tomorrow.setUTCHours(0, 0, 0, 0);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    Object.assign(booking(), { startDate: tomorrow, endDate: new Date(tomorrow.getTime() + 2 * 86_400_000) });
    clientPays();
    expect((await deliver(checkoutCompletedEvent())).status).toBe(200);
    // Stripe capture la retenue, mais la réponse est perdue.
    stripeMock.paymentIntents.capture.mockImplementationOnce(async (id: string, captureParams: { amount_to_capture?: number }, options?: { idempotencyKey?: string }) => {
      stripeState.captures.push({ id, idempotencyKey: options?.idempotencyKey });
      Object.assign(intent()!, { status: "succeeded", amount_received: captureParams.amount_to_capture, amount_capturable: 0 });
      throw Object.assign(new Error("Connexion à Stripe impossible"), { type: "StripeConnectionError" });
    });

    const first = await cancelByClient();
    expect(first.status).toBe(500);
    expect(booking().status).toBe("PENDING");
    expect(intent()!.amount_received).toBe(AMOUNT_CENTS / 2);

    const retry = await cancelByClient();

    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ policy: "LATE", amountRefunded: 0, amountRetained: 150 });
    expect(stripeState.refundCreates).toHaveLength(0);
    expect(booking().status).toBe("CANCELLED");
    expect(payment()).toMatchObject({ status: "SUCCEEDED", capturedAmount: 150, refundAmount: 0 });
  });

  it("D1 : capture encore en traitement chez Stripe : ni paiement réussi ni confirmation", async () => {
    clientPays();
    stripeMock.paymentIntents.capture.mockImplementationOnce(async (id: string, _params: unknown, options?: { idempotencyKey?: string }) => {
      stripeState.captures.push({ id, idempotencyKey: options?.idempotencyKey });
      Object.assign(intent()!, { status: "processing", amount_capturable: 0, amount_received: 0 });
      return { ...intent()! };
    });

    const response = await accept();

    expect(response.status).toBe(409);
    expect(booking().status).toBe("PENDING");
    expect(payment().status).not.toBe("SUCCEEDED");
    expect(payment().capturedAmount).toBe(0);
    expect(stripeState.captures).toHaveLength(1);
  });
});
