import { beforeEach, describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import { NextRequest } from "next/server";

// Retard à la reprise : un paiement annulé chez Stripe clôt la décision.
// Stripe simulé : seule la vérification de signature est réelle (locale).
const { WEBHOOK_SECRET, prismaMock, stripeMock } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";
  return {
    WEBHOOK_SECRET: "whsec_test_dummy",
    prismaMock: {
      stripeWebhookEvent: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
      latePickupFee: { updateMany: vi.fn() },
      payment: { updateMany: vi.fn(), findFirst: vi.fn() },
      booking: { updateMany: vi.fn(), findUnique: vi.fn() },
      $transaction: vi.fn(),
    },
    stripeMock: { paymentIntents: { retrieve: vi.fn(), cancel: vi.fn() } },
  };
});
vi.mock("@/lib/stripe/config", async () => {
  const { default: StripeSdk } = await import("stripe");
  return { stripe: { webhooks: new StripeSdk("sk_test_dummy").webhooks, ...stripeMock } };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

import { POST } from "@/app/api/stripe/webhook/route";

const canceled = {
  id: "pi_retard", object: "payment_intent", status: "canceled", last_payment_error: null,
  metadata: { type: "late_pickup_fee", latePickupFeeId: "fee_1", latePickupBookingId: "booking_1" },
};

const post = () => {
  const body = JSON.stringify({ id: "evt_retard", object: "event", type: "payment_intent.canceled", data: { object: canceled } });
  return POST(new NextRequest("http://localhost/api/stripe/webhook", {
    method: "POST",
    body,
    headers: { "stripe-signature": Stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET }) },
  }));
};

describe("webhook payment_intent.canceled : retard à la reprise", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.spyOn(console, "error").mockImplementation(() => {});
    prismaMock.stripeWebhookEvent.create.mockResolvedValue({});
    prismaMock.stripeWebhookEvent.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.stripeWebhookEvent.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.latePickupFee.updateMany.mockResolvedValue({ count: 1 });
    stripeMock.paymentIntents.retrieve.mockResolvedValue(canceled);
  });

  it.each(["true", ""])("réglage « %s » : la décision en attente est close, la réservation intacte", async (value) => {
    vi.stubEnv("RETARD_REPRISE_ACTIF", value);
    expect((await post()).status).toBe(200);
    expect(prismaMock.latePickupFee.updateMany).toHaveBeenCalledWith({
      where: { id: "fee_1", status: "PROCESSING" },
      data: { status: "REFUSED", failureCode: "canceled", stripePaymentIntentId: "pi_retard" },
    });
    expect(stripeMock.paymentIntents.cancel).not.toHaveBeenCalled();
    expect(prismaMock.payment.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.booking.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("base indisponible : 500 pour que Stripe rejoue l'événement", async () => {
    prismaMock.latePickupFee.updateMany.mockRejectedValue(new Error("base indisponible"));
    expect((await post()).status).toBe(500);
  });
});
