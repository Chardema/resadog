import { afterAll, describe, expect, it, vi } from "vitest";

// Sans STRIPE_SECRET_KEY, le module du rapport financier doit se charger et
// afficher l'avertissement habituel : le client Stripe partagé n'est pas
// construit à l'import. Le vrai module src/lib/stripe/config.ts est utilisé
// (non simulé) ; aucun appel réseau n'est possible sans clé.

const { savedKey, prismaMock } = vi.hoisted(() => {
  const savedKey = process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_SECRET_KEY;
  const payment = {
    id: "payment_1",
    bookingId: "booking_1",
    amount: 300,
    capturedAmount: 300,
    refundAmount: 0,
    status: "SUCCEEDED",
    paidAt: new Date("2027-04-01T10:00:00.000Z"),
    refundedAt: null,
    createdAt: new Date("2027-03-30T10:00:00.000Z"),
    updatedAt: new Date("2027-04-01T10:00:00.000Z"),
    paymentMethod: null,
    stripePaymentId: "pi_finance",
    booking: {
      id: "booking_1",
      status: "CONFIRMED",
      serviceType: "BOARDING",
      startDate: new Date("2027-04-26T00:00:00.000Z"),
      endDate: new Date("2027-05-01T00:00:00.000Z"),
      client: { name: "Client", email: "client@example.test" },
      pets: [{ name: "Rex" }],
      pet: null,
    },
  };
  return {
    savedKey,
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

vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

afterAll(() => {
  if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = savedKey;
});

describe("rapport financier sans clé Stripe", () => {
  it("se charge sans planter et signale la lecture Stripe incomplète", async () => {
    const { loadFinanceReport } = await import("@/lib/finance-server");

    const report = await loadFinanceReport(true);

    expect(report.warnings).toContain(
      "Lecture Stripe incomplète pour 1 paiement(s). Les dernières données connues ou des estimations sont affichées."
    );
  });
});
