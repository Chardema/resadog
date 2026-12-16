import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { NextRequest } from "next/server";

// Liste Q4 de 07-relecture-dev.md : les chemins autres que la route
// d'acceptation ne passent jamais une demande PENDING en « acceptée » et ne
// capturent rien sur elle, même avec un dossier incomplet. Stripe simulé (seule
// la vérification de signature du webhook est réelle, locale), Prisma simulé.
const { WEBHOOK_SECRET, prismaMock, txMock, stripeMock, emailMock } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";
  const txMock = {
    booking: { updateMany: vi.fn() },
    payment: { update: vi.fn(), updateMany: vi.fn() },
  };
  return {
    WEBHOOK_SECRET: "whsec_test_dummy",
    txMock,
    prismaMock: {
      stripeWebhookEvent: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
      payment: { updateMany: vi.fn(), findFirst: vi.fn() },
      booking: { updateMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn() },
      bookingInstallment: { upsert: vi.fn(), findMany: vi.fn() },
      user: { update: vi.fn() },
      $transaction: vi.fn(async (callback: (tx: typeof txMock) => unknown) => callback(txMock)),
    },
    stripeMock: {
      paymentIntents: { retrieve: vi.fn(), capture: vi.fn(), cancel: vi.fn(), create: vi.fn() },
      paymentMethods: { retrieve: vi.fn() },
      refunds: { create: vi.fn() },
    },
    emailMock: {
      sendBookingConfirmationEmail: vi.fn(),
      sendBookingDepositConfirmationEmail: vi.fn(),
      sendBookingAuthorizationExpiredEmail: vi.fn(),
      sendBookingAuthorizationAlertAdminEmail: vi.fn(),
      sendBookingRefundCompletedEmail: vi.fn(),
      sendBookingRefundFailedAdminEmail: vi.fn(),
      sendBookingTeamCancellationEmail: vi.fn(),
      sendBookingRequestEmail: vi.fn(),
      sendNewBookingAdminEmail: vi.fn(),
      sendPaymentFailedEmail: vi.fn(),
      sendSubscriptionPaymentFailedAdminEmail: vi.fn(),
      sendSubscriptionRefundCompletedEmail: vi.fn(),
    },
  };
});

vi.mock("@/lib/stripe/config", async () => {
  const { default: StripeSdk } = await import("stripe");
  const sdk = new StripeSdk("sk_test_dummy");
  return { stripe: { webhooks: sdk.webhooks, ...stripeMock } };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/email", () => emailMock);
vi.mock("@/lib/booking-invoices", () => ({ ensureBookingInvoice: vi.fn(async () => null) }));
vi.mock("@/lib/loyalty-ledger", () => ({ awardBookingLoyalty: vi.fn(), reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "user_1", role: "CLIENT" } })) }));

import { POST as WEBHOOK } from "@/app/api/stripe/webhook/route";
import { POST as CANCEL } from "@/app/api/bookings/[bookingId]/cancel/route";
import { collectBalances } from "@/lib/balance-collection";

// Demande en attente dont le dossier ne passerait pas la porte.
const incompleteBooking = {
  id: "booking_1",
  status: "PENDING",
  serviceType: "BOARDING",
  totalPrice: 300,
  startDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
  endDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
  startTime: "10:00",
  endTime: "18:00",
  paymentPlan: "FULL",
  client: { email: "client@example.test", name: "Client", emailVerified: null, subscription: null },
  pets: [{ name: "Rex", weight: null, birthDateVerifiedAt: null }],
  pet: null,
  payment: { id: "payment_1", amount: 300, capturedAmount: 0, status: "PROCESSING", stripePaymentId: "pi_full", paymentMethod: null, refundedAt: null },
};

const confirmedTransitions = () => [
  ...prismaMock.booking.updateMany.mock.calls,
  ...txMock.booking.updateMany.mock.calls,
].filter(([args]) => args?.data?.status === "CONFIRMED");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  prismaMock.stripeWebhookEvent.create.mockResolvedValue({});
  prismaMock.stripeWebhookEvent.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.stripeWebhookEvent.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.payment.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.booking.updateMany.mockResolvedValue({ count: 1 });
  txMock.booking.updateMany.mockResolvedValue({ count: 1 });
  txMock.payment.update.mockResolvedValue({});
});

describe("webhook payment_intent.succeeded : répare seulement ACCEPTING", () => {
  it("une demande PENDING (capture faite hors du site) ne passe jamais en CONFIRMED", async () => {
    // Aucune ligne ACCEPTING : la réparation ne trouve rien.
    prismaMock.booking.updateMany.mockImplementation(async ({ where }: { where: { status?: string } }) => ({
      count: where.status === "ACCEPTING" ? 0 : 1,
    }));
    const body = JSON.stringify({
      id: "evt_pi_succeeded",
      object: "event",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_full", object: "payment_intent", status: "succeeded", amount_received: 30000, payment_method: null, metadata: { bookingIds: "booking_1" } } },
    });

    const response = await WEBHOOK(new NextRequest("http://localhost/api/stripe/webhook", {
      method: "POST",
      body,
      headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET }) },
    }));

    expect(response.status).toBe(200);
    const confirmations = confirmedTransitions();
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0][0].where).toEqual({ id: "booking_1", status: "ACCEPTING" });
    expect(emailMock.sendBookingConfirmationEmail).not.toHaveBeenCalled();
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
  });
});

describe("annulation par le client d'une demande PENDING incomplète", () => {
  it("autorisation libérée, jamais capturée, jamais acceptée, même tardive", async () => {
    prismaMock.booking.findFirst.mockResolvedValue(incompleteBooking);
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_full", status: "requires_capture", amount: 30000 });
    stripeMock.paymentIntents.cancel.mockResolvedValue({ id: "pi_full", status: "canceled" });

    const response = await CANCEL(
      new NextRequest("http://localhost/api/bookings/booking_1/cancel", { method: "POST", body: JSON.stringify({ confirmed: true }) }),
      { params: Promise.resolve({ bookingId: "booking_1" }) }
    );

    expect(response.status).toBe(200);
    expect(stripeMock.paymentIntents.cancel).toHaveBeenCalledTimes(1);
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(confirmedTransitions()).toHaveLength(0);
  });
});

describe("prélèvement du solde : en aval de la porte", () => {
  it("ne lit que des réservations CONFIRMED (jamais une demande PENDING)", async () => {
    prismaMock.bookingInstallment.findMany.mockResolvedValue([]);

    await collectBalances({ dryRun: true });

    expect(prismaMock.bookingInstallment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ booking: { status: "CONFIRMED", paymentPlan: "DEPOSIT_BALANCE" } }),
    }));
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
  });
});
