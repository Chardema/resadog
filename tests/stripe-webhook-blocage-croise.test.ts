import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { NextRequest } from "next/server";

// Validation interrompue après la capture Stripe : le webhook la termine, sauf
// si un hébergement et une garderie tombent le même jour. Stripe simulé (seule
// la vérification de signature est réelle, locale), réservations en mémoire.
type Stored = Record<string, unknown> & { id: string; status: string; serviceType: string; startDate: Date; endDate: Date; updatedAt: Date };

const { WEBHOOK_SECRET, store, locks, prismaMock, emailMock, invoiceMock, loyaltyMock, refundMock } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";
  const store = { bookings: [] as Stored[] };
  const locks: string[] = [];
  const prismaMock = {
    stripeWebhookEvent: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    payment: { updateMany: vi.fn() },
    bookingInstallment: { upsert: vi.fn() },
    user: { update: vi.fn() },
    booking: {
      updateMany: vi.fn(async ({ where, data }: { where: { id: string | { in: string[] }; status?: string; updatedAt?: Date | { lte: Date } }; data: object }) => {
        const ids = typeof where.id === "string" ? [where.id] : where.id.in;
        const rows = store.bookings.filter((row) => ids.includes(row.id) && (!where.status || row.status === where.status) && (
          !where.updatedAt || (where.updatedAt instanceof Date ? +row.updatedAt === +where.updatedAt : row.updatedAt <= where.updatedAt.lte)
        ));
        // Comme @updatedAt : chaque écriture change la date.
        rows.forEach((row) => Object.assign(row, data, { updatedAt: new Date(Math.max(Date.now(), +row.updatedAt + 1)) }));
        return { count: rows.length };
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const row = store.bookings.find(({ id }) => id === where.id);
        return row ? { ...row } : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => ({ ...store.bookings.find(({ id }) => id === where.id)! })),
      findMany: vi.fn(async ({ where }: {
        where: { id: { not: string }; OR: { status: { in: string[] }; serviceType: { in: string[] } }[]; startDate: { lte: Date }; endDate: { gte: Date } };
      }) => store.bookings.filter((row) =>
        row.id !== where.id.not &&
        where.OR.some(({ status, serviceType }) => status.in.includes(row.status) && serviceType.in.includes(row.serviceType)) &&
        row.startDate <= where.startDate.lte && row.endDate >= where.endDate.gte
      )),
    },
    $executeRaw: vi.fn(async (_query: TemplateStringsArray, key: string) => { locks.push(key); }),
    $transaction: vi.fn(),
  };
  prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof prismaMock) => unknown) => callback(prismaMock));
  return {
    WEBHOOK_SECRET: "whsec_test_dummy",
    store,
    locks,
    prismaMock,
    emailMock: {
      sendBookingAcceptanceConflictAdminEmail: vi.fn(),
      sendBookingConfirmationEmail: vi.fn(),
      sendBookingDepositConfirmationEmail: vi.fn(),
    },
    invoiceMock: { ensureBookingInvoice: vi.fn() },
    loyaltyMock: { awardBookingLoyalty: vi.fn() },
    refundMock: vi.fn(),
  };
});

vi.mock("@/lib/stripe/config", async () => {
  const { default: StripeSdk } = await import("stripe");
  return { stripe: { webhooks: new StripeSdk("sk_test_dummy").webhooks, refunds: { create: refundMock }, paymentIntents: { cancel: refundMock } } };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/email", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/email")>();
  // Aucun autre envoi possible : seuls ces trois e-mails peuvent partir d'ici.
  return { ...Object.fromEntries(Object.keys(original).map((name) => [name, vi.fn()])), ...emailMock };
});
vi.mock("@/lib/booking-invoices", () => invoiceMock);
vi.mock("@/lib/loyalty-ledger", () => loyaltyMock);
vi.mock("@/lib/parrainage-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/parrainage-server")>()),
  creditReferralAfterEvent: vi.fn(),
}));
vi.mock("@/lib/extra-night-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/extra-night-server")>()),
  getExtraNightEmailOffer: vi.fn(async () => null),
}));

import { POST } from "@/app/api/stripe/webhook/route";

const booking = (id: string, serviceType: string, start: string, end: string, status: string, extra: object = {}): Stored => ({
  id, serviceType, status, updatedAt: new Date(),
  startDate: new Date(`${start}T00:00:00.000Z`), endDate: new Date(`${end}T00:00:00.000Z`),
  startTime: "08:00", endTime: "18:00", specialRequests: null, totalPrice: 50, paymentPlan: "FULL", clientId: "user_1",
  client: { email: "client@example.test", name: "Client" }, pets: [{ name: "Rex" }], pet: null,
  payment: { id: "payment_1", stripePaymentId: "pi_1", stripePaymentMethodId: null },
  ...extra,
});

const paymentEvent = (type: string, status: string, eventId: string) => {
  const body = JSON.stringify({
    id: eventId, object: "event", type,
    data: { object: { id: "pi_1", object: "payment_intent", status, amount_received: 5000, payment_method: null, metadata: { bookingIds: "payee" } } },
  });
  return POST(new NextRequest("http://localhost/api/stripe/webhook", {
    method: "POST", body,
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET }) },
  }));
};
const paymentSucceeded = (eventId = "evt_1") => paymentEvent("payment_intent.succeeded", "succeeded", eventId);
const paymentFailed = () => paymentEvent("payment_intent.payment_failed", "requires_payment_method", "evt_failed");
const paidStatus = () => store.bookings.find(({ id }) => id === "payee")!.status;

beforeEach(() => {
  vi.clearAllMocks();
  locks.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  prismaMock.stripeWebhookEvent.create.mockResolvedValue({});
  prismaMock.stripeWebhookEvent.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.stripeWebhookEvent.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
});

describe("payment_intent.succeeded : hébergement et garderie le même jour", () => {
  it.each([
    ["garderie le jour de l'arrivée", booking("payee", "DAY_CARE", "2027-03-10", "2027-03-10", "ACCEPTING"), "CONFIRMED"],
    ["garderie le jour du départ", booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING"), "IN_PROGRESS"],
    ["garderie le jour du départ, séjour terminé", booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING"), "COMPLETED"],
    ["acompte", booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING", {
      paymentPlan: "DEPOSIT_BALANCE", depositAmount: 15, balanceAmount: 35, balanceDueAt: new Date("2027-03-05T00:00:00Z"),
    }), "CONFIRMED"],
  ])("%s : pas de confirmation, équipe prévenue, rien pour le client", async (_label, paid, otherStatus) => {
    store.bookings = [{ ...paid }, booking("sejour", "BOARDING", "2027-03-10", "2027-03-12", otherStatus)];

    expect((await paymentSucceeded()).status).toBe(200);

    // En attente : l'équipe peut refuser ou accepter la demande.
    expect(paidStatus()).toBe("PENDING");
    expect(emailMock.sendBookingAcceptanceConflictAdminEmail).toHaveBeenCalledTimes(1);
    expect(emailMock.sendBookingAcceptanceConflictAdminEmail).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: "payee", petName: "Rex", capturedAmount: 50 }),
      { idempotencyKey: "booking-acceptance-conflict-payee" }
    );
    expect(emailMock.sendBookingConfirmationEmail).not.toHaveBeenCalled();
    expect(emailMock.sendBookingDepositConfirmationEmail).not.toHaveBeenCalled();
    expect(invoiceMock.ensureBookingInvoice).not.toHaveBeenCalled();
    expect(prismaMock.bookingInstallment.upsert).not.toHaveBeenCalled();
    expect(loyaltyMock.awardBookingLoyalty).not.toHaveBeenCalled();
    expect(refundMock).not.toHaveBeenCalled();
    // Le paiement encaissé reste enregistré.
    expect(prismaMock.payment.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SUCCEEDED", capturedAmount: 50 }) }));
  });

  it("sens inverse : hébergement payé, garderie acceptée le jour du départ", async () => {
    store.bookings = [booking("payee", "BOARDING", "2027-03-10", "2027-03-12", "ACCEPTING"), booking("garderie", "DAY_CARE", "2027-03-12", "2027-03-12", "CONFIRMED")];

    await paymentSucceeded();

    expect(paidStatus()).toBe("PENDING");
    expect(emailMock.sendBookingAcceptanceConflictAdminEmail).toHaveBeenCalledTimes(1);
  });

  it("rejeu de Stripe : ni confirmation, ni facture, ni seconde alerte, même si le jour s'est libéré", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING"), booking("sejour", "BOARDING", "2027-03-10", "2027-03-12", "CONFIRMED")];
    await paymentSucceeded();
    store.bookings[1].status = "CANCELLED";

    expect((await paymentSucceeded("evt_2")).status).toBe(200);

    expect(paidStatus()).toBe("PENDING");
    expect(emailMock.sendBookingAcceptanceConflictAdminEmail).toHaveBeenCalledTimes(1);
    expect(emailMock.sendBookingConfirmationEmail).not.toHaveBeenCalled();
    expect(invoiceMock.ensureBookingInvoice).not.toHaveBeenCalled();
  });

  it.each([
    ["PENDING", 0], ["CANCELLING", 0], ["CANCELLED", 0], ["EXPIRED", 0],
    ["CONFIRMED", 1], ["IN_PROGRESS", 1], ["COMPLETED", 1],
  ])("facture selon le statut en base : %s, %i envoi", async (status, invoices) => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", status)];

    expect((await paymentSucceeded()).status).toBe(200);

    expect(paidStatus()).toBe(status);
    expect(invoiceMock.ensureBookingInvoice).toHaveBeenCalledTimes(invoices);
  });

  it("écriture ordinaire pendant l'alerte (plan d'acompte) : la demande est quand même libérée", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING"), booking("sejour", "BOARDING", "2027-03-10", "2027-03-12", "CONFIRMED")];
    emailMock.sendBookingAcceptanceConflictAdminEmail.mockImplementationOnce(async () => {
      await prismaMock.booking.updateMany({ where: { id: "payee" }, data: { paymentPlan: "DEPOSIT_BALANCE", depositAmount: 15 } });
    });

    expect((await paymentSucceeded()).status).toBe(200);

    expect(paidStatus()).toBe("PENDING");
    expect(invoiceMock.ensureBookingInvoice).not.toHaveBeenCalled();
  });

  it("acceptation relancée par l'équipe pendant l'alerte : sa prise n'est pas libérée, Stripe rejoue", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING"), booking("sejour", "BOARDING", "2027-03-10", "2027-03-12", "CONFIRMED")];
    emailMock.sendBookingAcceptanceConflictAdminEmail.mockImplementationOnce(async () => {
      // Demande libérée par un autre rejeu, jour libéré, puis reprise par la route d'acceptation.
      await prismaMock.booking.updateMany({ where: { id: "payee" }, data: { status: "PENDING" } });
      await prismaMock.booking.updateMany({ where: { id: "sejour" }, data: { status: "CANCELLED" } });
      await prismaMock.booking.updateMany({ where: { id: "payee" }, data: { status: "ACCEPTING" } });
    });

    expect((await paymentSucceeded()).status).toBe(500);

    expect(paidStatus()).toBe("ACCEPTING");
    expect(invoiceMock.ensureBookingInvoice).not.toHaveBeenCalled();
    expect(prismaMock.stripeWebhookEvent.deleteMany).toHaveBeenCalled();

    // Rejeu : une acceptation restée interrompue est terminée, jamais bloquée.
    expect((await paymentSucceeded()).status).toBe(200);
    expect(paidStatus()).toBe("CONFIRMED");
    expect(emailMock.sendBookingAcceptanceConflictAdminEmail).toHaveBeenCalledTimes(1);
  });

  it("alerte en échec : 500 et demande inchangée, le rejeu renvoie l'alerte avec la même clé", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING"), booking("sejour", "BOARDING", "2027-03-10", "2027-03-12", "CONFIRMED")];
    emailMock.sendBookingAcceptanceConflictAdminEmail.mockRejectedValueOnce(new Error("Resend indisponible"));

    expect((await paymentSucceeded()).status).toBe(500);
    expect(paidStatus()).toBe("ACCEPTING");
    expect(prismaMock.stripeWebhookEvent.deleteMany).toHaveBeenCalled();

    expect((await paymentSucceeded()).status).toBe(200);
    expect(paidStatus()).toBe("PENDING");
    const keys = emailMock.sendBookingAcceptanceConflictAdminEmail.mock.calls.map(([, options]) => options.idempotencyKey);
    expect(keys).toEqual(["booking-acceptance-conflict-payee", "booking-acceptance-conflict-payee"]);
  });

  it("sans conflit : confirmée sous verrou, client prévenu et facturé une seule fois malgré un rejeu", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-13", "2027-03-13", "ACCEPTING"), booking("sejour", "BOARDING", "2027-03-10", "2027-03-12", "CONFIRMED")];

    await paymentSucceeded();
    await paymentSucceeded("evt_2");

    expect(paidStatus()).toBe("CONFIRMED");
    expect(locks).toEqual(["booking-confirmation:BOARDING:2027-03-13", "booking-confirmation:DAY_CARE:2027-03-13"]);
    expect(emailMock.sendBookingConfirmationEmail).toHaveBeenCalledTimes(1);
    expect(invoiceMock.ensureBookingInvoice).toHaveBeenCalled();
    expect(emailMock.sendBookingAcceptanceConflictAdminEmail).not.toHaveBeenCalled();
  });
});

describe("payment_intent.payment_failed : prise d'acceptation", () => {
  it("échec reçu en retard pendant une acceptation : la prise reste en place", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING")];

    expect((await paymentFailed()).status).toBe(200);

    expect(paidStatus()).toBe("ACCEPTING");
  });

  it("prise abandonnée depuis plus de 10 minutes : la demande repasse en attente", async () => {
    store.bookings = [booking("payee", "DAY_CARE", "2027-03-12", "2027-03-12", "ACCEPTING", { updatedAt: new Date(Date.now() - 11 * 60 * 1000) })];

    expect((await paymentFailed()).status).toBe(200);

    expect(paidStatus()).toBe("PENDING");
  });
});
