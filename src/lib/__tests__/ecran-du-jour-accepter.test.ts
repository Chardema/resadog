import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Route d'acceptation existante, appelée par l'écran du jour. Tout est simulé :
// ni Stripe réel, ni e-mail, ni base.
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findUnique: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  retrieve: vi.fn(),
  capture: vi.fn(),
  transaction: vi.fn(),
  sendConfirmation: vi.fn(),
  award: vi.fn(),
  assertTestMode: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { booking: { findUnique: mocks.findUnique, updateMany: vi.fn() }, $transaction: mocks.transaction },
}));
vi.mock("@/lib/stripe/config", () => ({
  stripe: { paymentIntents: { retrieve: mocks.retrieve, capture: mocks.capture } },
}));
vi.mock("@/lib/email", () => ({
  sendBookingConfirmationEmail: mocks.sendConfirmation,
  sendBookingRefundCompletedEmail: vi.fn(),
  sendBookingTeamCancellationEmail: vi.fn(),
}));
vi.mock("@/lib/booking-confirmation", () => ({
  BookingConfirmationError: class extends Error {},
  claimBookingForConfirmation: mocks.claim,
  releaseBookingConfirmationClaim: mocks.release,
}));
vi.mock("@/lib/loyalty-ledger", () => ({ awardBookingLoyalty: mocks.award, reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/booking-email-details", () => ({ getBookingEmailDetails: () => ({}) }));
vi.mock("@/lib/complete-bookings", () => ({ completeBookings: vi.fn() }));
vi.mock("@/lib/team-booking-cancellation", () => ({
  processTeamCancellationPayment: vi.fn(),
  TeamCancellationPaymentError: class extends Error {},
}));
vi.mock("@/lib/booking-balance", () => ({
  ensureBalanceInstallment: vi.fn(),
  isDepositBalanceBooking: (booking: { paymentPlan?: string }) => booking.paymentPlan === "DEPOSIT_BALANCE",
  sendDepositConfirmationEmail: vi.fn(),
}));
vi.mock("@/lib/authorization-expiry", () => ({
  expireBookingAuthorization: vi.fn(),
  isAuthorizationExpiryEnabled: () => true,
}));
vi.mock("@/lib/payment-plan-stripe-guard", () => ({ assertPaymentPlanStripeTestMode: mocks.assertTestMode }));
vi.mock("@/lib/deposit-cancellation", () => ({
  claimBalanceForCancellation: vi.fn(),
  DepositCancellationError: class extends Error {},
  restoreBalanceAfterFailedCancellation: vi.fn(),
}));

import { PATCH } from "@/app/api/admin/bookings/[bookingId]/status/route";

const booking = (overrides: Record<string, unknown> = {}) => ({
  id: "bk_1",
  status: "PENDING",
  paymentPlan: "FULL",
  cancellationOrigin: null,
  client: { email: "client@example.test", name: "Julie" },
  pets: [],
  pet: null,
  payment: { id: "pay_1", stripePaymentId: "pi_test", paymentMethod: "CARD", paidAt: null },
  ...overrides,
});

// Même corps que l'écran du jour (AdminTodayScreen) pour « Oui, accepter ».
const accept = () =>
  PATCH(
    new Request("http://localhost/api/admin/bookings/bk_1/status", {
      method: "PATCH",
      body: JSON.stringify({ status: "CONFIRMED" }),
    }) as never,
    { params: Promise.resolve({ bookingId: "bk_1" }) },
  );

describe("écran du jour : Accepter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.auth.mockResolvedValue({ user: { id: "admin", role: "ADMIN" } });
    mocks.findUnique.mockResolvedValue(booking());
    mocks.claim.mockResolvedValue({ booking: booking({ status: "ACCEPTING" }), unchanged: false });
    mocks.retrieve.mockResolvedValue({ status: "requires_capture" });
    mocks.capture.mockResolvedValue({ status: "succeeded", amount_received: 9000 });
    mocks.transaction.mockResolvedValue(booking({ status: "CONFIRMED" }));
  });

  it("capture une seule fois avec la clé d'idempotence existante", async () => {
    const response = await accept();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.confirmationEmailSent).toBe(true);
    expect(mocks.capture).toHaveBeenCalledTimes(1);
    expect(mocks.capture).toHaveBeenCalledWith("pi_test", {}, { idempotencyKey: "booking:bk_1:confirmation-capture" });
  });

  it("client : accès refusé", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "client", role: "CLIENT" } });
    const response = await accept();
    expect(response.status).toBe(403);
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it("paiement en deux fois hors mode test : bloqué, rien n'est débité", async () => {
    mocks.findUnique.mockResolvedValue(booking({ paymentPlan: "DEPOSIT_BALANCE" }));
    mocks.assertTestMode.mockImplementation(() => {
      throw new Error("clé non test");
    });
    const response = await accept();
    expect(response.status).toBe(503);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it("capture refusée : message du serveur, verrou rendu", async () => {
    mocks.capture.mockRejectedValue(new Error("carte refusée"));
    mocks.retrieve.mockResolvedValueOnce({ status: "requires_capture" }).mockResolvedValueOnce({ status: "requires_capture" });
    const response = await accept();
    expect(response.status).toBe(502);
    expect((await response.json()).error).toBe("Impossible de capturer le paiement");
    expect(mocks.release).toHaveBeenCalledWith("bk_1");
  });

  it("l'écran envoie ce corps à cette route, une seule fois par clic", () => {
    const screen = readFileSync("src/components/admin/AdminTodayScreen.tsx", "utf8");
    expect(screen).toContain("fetch(`/api/admin/bookings/${sheet.request.id}/status`");
    expect(screen).toContain('{ status: "CONFIRMED" }');
    expect(screen).toContain('{ status: "CANCELLED", reason: refusalReason, confirmed: true }');
    expect(screen).toContain("submitting.current");
  });

  it("l'écran dit « e-mail de refus » après un refus, pas « mise en cours »", () => {
    const screen = readFileSync("src/components/admin/AdminTodayScreen.tsx", "utf8");
    expect(screen).toContain("L'e-mail de refus n'a pas pu partir :");
    expect(screen).not.toContain("mise en cours");
    expect(screen).toContain("Réservation acceptée, mais l'email n'a pas pu partir :");
  });

  it("Échap ferme la fenêtre : écouteur posé puis retiré, rien pendant un envoi", () => {
    const screen = readFileSync("src/components/admin/AdminTodayScreen.tsx", "utf8");
    expect(screen).toContain('document.addEventListener("keydown", onKeyDown)');
    expect(screen).toContain('document.removeEventListener("keydown", onKeyDown)');
    expect(screen).toContain('event.key === "Escape"');
    expect(screen).toContain("if (!sheetOpen || working) return;");
  });
});
