import { expect, it, vi } from "vitest";

const { stripe, constructorSpy } = vi.hoisted(() => ({
  stripe: {
    paymentIntents: { retrieve: vi.fn(async () => ({
      status: "succeeded", amount_received: 1000, currency: "eur", latest_charge: { amount_refunded: 1000 },
    })) },
    refunds: { list: vi.fn(() => []) },
  },
  constructorSpy: vi.fn(),
}));

vi.mock("stripe", () => ({ default: constructorSpy }));
vi.mock("@/lib/stripe/config", () => ({ stripe }));
vi.mock("@/lib/db/prisma", () => {
  const empty = { findMany: async () => [] };
  const date = new Date("2026-01-01");
  return { prisma: {
    payment: { findMany: async () => [{
      id: "p", bookingId: "b", status: "SUCCEEDED", amount: 10, capturedAmount: 10,
      stripePaymentId: "pi", createdAt: date, updatedAt: date,
      booking: { startDate: date, endDate: date, client: { name: "Client" }, pets: [], status: "CONFIRMED" },
    }] },
    additionalCharge: empty, bookingInstallment: empty, bookingHoursProposal: empty,
    financeSettings: { findUnique: async () => null },
    financeStripeSnapshot: { ...empty, upsert: vi.fn() },
  } };
});

import { loadFinanceReport } from "@/lib/finance-server";

it("utilise le client partagé avec 10 secondes et sans relance pour les deux lectures", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_factice");
  try {
    await loadFinanceReport();
    expect(constructorSpy).not.toHaveBeenCalled();
    const options = { timeout: 10_000, maxNetworkRetries: 0 };
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith("pi", expect.anything(), options);
    expect(stripe.refunds.list).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi" }), options);
  } finally {
    vi.unstubAllEnvs();
  }
});
