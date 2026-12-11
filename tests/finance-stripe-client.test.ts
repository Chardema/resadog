import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Un seul client Stripe dans le code applicatif : le rapport financier lit
// Stripe avec le client partagé (src/lib/stripe/config.ts), en gardant ses
// réglages de lecture (10 s, aucune nouvelle tentative). Stripe et Prisma sont
// simulés ; le paquet stripe lui-même l'est aussi, pour qu'un client créé à
// part ne puisse jamais joindre le réseau.

const { sharedStripe, stripeConstructions, prismaMock } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  const booking = {
    id: "booking_1",
    status: "CONFIRMED",
    serviceType: "BOARDING",
    startDate: new Date("2027-04-26T00:00:00.000Z"),
    endDate: new Date("2027-05-01T00:00:00.000Z"),
    client: { name: "Client", email: "client@example.test" },
    pets: [{ name: "Rex" }],
    pet: null,
  };
  const payment = {
    id: "payment_1",
    bookingId: "booking_1",
    amount: 300,
    capturedAmount: 300,
    refundAmount: 50,
    status: "PARTIALLY_REFUNDED",
    paidAt: new Date("2027-04-01T10:00:00.000Z"),
    refundedAt: new Date("2027-04-02T10:00:00.000Z"),
    createdAt: new Date("2027-03-30T10:00:00.000Z"),
    updatedAt: new Date("2027-04-02T10:00:00.000Z"),
    paymentMethod: null,
    stripePaymentId: "pi_finance",
    booking,
  };
  return {
    stripeConstructions: [] as unknown[],
    sharedStripe: {
      paymentIntents: { retrieve: vi.fn() },
      refunds: { list: vi.fn() },
    },
    prismaMock: {
      payment: { findMany: vi.fn(async () => [payment]) },
      additionalCharge: { findMany: vi.fn(async () => []) },
      bookingInstallment: { findMany: vi.fn(async () => []) },
      bookingHoursProposal: { findMany: vi.fn(async () => []) },
      financeSettings: { findUnique: vi.fn(async () => null) },
      financeStripeSnapshot: { findMany: vi.fn(async () => []), upsert: vi.fn(async () => ({})) },
    },
  };
});

vi.mock("stripe", () => ({
  default: class DedicatedStripeClient {
    paymentIntents = { retrieve: () => Promise.reject(new Error("client Stripe dédié")) };
    refunds = { list: () => { throw new Error("client Stripe dédié"); } };
    constructor(...args: unknown[]) {
      stripeConstructions.push(args);
    }
  },
}));
vi.mock("@/lib/stripe/config", () => ({ stripe: sharedStripe }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

import { loadFinanceReport } from "@/lib/finance-server";

const READ_OPTIONS = { timeout: 10000, maxNetworkRetries: 0 };

describe("rapport financier : client Stripe partagé", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stripeConstructions.length = 0;
    sharedStripe.paymentIntents.retrieve.mockResolvedValue({
      id: "pi_finance",
      status: "succeeded",
      currency: "eur",
      amount_received: 30000,
      latest_charge: {
        amount_refunded: 5000,
        disputed: false,
        balance_transaction: { created: 1806573600, currency: "eur", fee: 450 },
      },
    });
    sharedStripe.refunds.list.mockImplementation(() => (async function* () {
      yield { id: "re_1", status: "succeeded", amount: 5000, created: 1806660000, metadata: { bookingId: "booking_1" }, balance_transaction: { fee: 0 } };
    })());
  });

  it("lit le PaymentIntent et ses remboursements avec le client partagé, 10 s et sans nouvelle tentative", async () => {
    const report = await loadFinanceReport(true);

    expect(stripeConstructions).toHaveLength(0);
    expect(sharedStripe.paymentIntents.retrieve).toHaveBeenCalledWith(
      "pi_finance",
      { expand: ["latest_charge.balance_transaction"] },
      READ_OPTIONS
    );
    expect(sharedStripe.refunds.list).toHaveBeenCalledWith(
      { payment_intent: "pi_finance", limit: 100, expand: ["data.balance_transaction"] },
      READ_OPTIONS
    );
    expect(report.warnings.join(" ")).not.toContain("Lecture Stripe incomplète");
    expect(prismaMock.financeStripeSnapshot.upsert).toHaveBeenCalledTimes(1);
  });

  it("Stripe indisponible : avertissement, comme avant", async () => {
    sharedStripe.paymentIntents.retrieve.mockRejectedValue(new Error("timeout"));

    const report = await loadFinanceReport(true);

    expect(report.warnings).toContain(
      "Lecture Stripe incomplète pour 1 paiement(s). Les dernières données connues ou des estimations sont affichées."
    );
  });

  it("aucun autre « new Stripe(...) » dans le code applicatif", () => {
    const root = process.cwd();
    const list = (dir: string): string[] => readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return entry === "__tests__" ? [] : list(path);
      return /\.(ts|tsx|js|mjs)$/.test(entry) ? [relative(root, path)] : [];
    });
    const constructors = list(join(root, "src"))
      .filter((file) => /new\s+Stripe\s*\(/.test(readFileSync(join(root, file), "utf8")));
    expect(constructors).toEqual(["src/lib/stripe/config.ts"]);
  });
});
