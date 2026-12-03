import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  eligibility: vi.fn(),
  recheck: vi.fn(),
  claimCheckoutAttempt: vi.fn(),
  sessionsExpire: vi.fn(),
  sessionsUpdate: vi.fn(),
  prisma: {
    pet: { findMany: vi.fn() },
    coupon: { findUnique: vi.fn() },
    userSubscription: { findUnique: vi.fn() },
    booking: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    availability: { findMany: vi.fn() },
    checkoutAttempt: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/pets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pets")>()),
  getPetProfileCompletion: () => ({ isComplete: true, missingFields: [] }),
  isPetBirthDateVerified: () => true,
}));
// Paiement intégral : le plan acompte (aperçu) exigerait une clé Stripe de test.
vi.mock("@/lib/payment-plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payment-plan")>()),
  isPaymentPlanEnabled: () => false,
}));
vi.mock("@/lib/first-booking-offer", () => ({
  getFirstBookingEligibility: mocks.eligibility,
  recheckFirstBookingAtCheckout: mocks.recheck,
}));
vi.mock("@/lib/checkout-attempts", () => ({
  CheckoutAttemptBusyError: class extends Error {},
  claimCheckoutAttempt: mocks.claimCheckoutAttempt,
  failCheckoutAttempt: vi.fn(),
}));
vi.mock("@/lib/stripe/config", () => ({
  stripe: { checkout: { sessions: { expire: mocks.sessionsExpire, update: mocks.sessionsUpdate, retrieve: vi.fn(), create: vi.fn() } } },
}));

import { POST as postBooking } from "@/app/api/bookings/route";
import { POST as postCheckout } from "@/app/api/stripe/checkout/route";
import { getLegalDocumentVersion } from "@/lib/legal";

function futureDate(daysAhead: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
}

function jsonRequest(url: string, body: Record<string, unknown>) {
  return new NextRequest(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

// 4 périodes de 24 h, loin de la dernière minute : 180 € pour un chien adulte.
const boardingBody = {
  serviceType: "BOARDING",
  petIds: ["dog"],
  startDate: futureDate(60),
  endDate: futureDate(64),
  startTime: "18:00",
  endTime: "18:00",
  expectedLastMinuteFee: 0,
};

describe("POST /api/bookings : offre 1re réservation", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "u1", email: "client@example.com" } });
    mocks.prisma.pet.findMany.mockResolvedValue([{ id: "dog", name: "Rex", species: "DOG", birthDate: new Date("2020-05-10"), age: null }]);
    mocks.prisma.userSubscription.findUnique.mockResolvedValue(null);
    mocks.prisma.booking.findMany.mockResolvedValue([]);
    mocks.prisma.availability.findMany.mockResolvedValue([]);
    mocks.prisma.booking.create.mockImplementation(async ({ data }) => ({ ...data, id: "new", pets: [], client: { name: null, email: "client@example.com" } }));
    // Par défaut, implémentation réelle : interrupteurs du code coupés.
    const actual = await vi.importActual<typeof import("@/lib/first-booking-offer")>("@/lib/first-booking-offer");
    mocks.eligibility.mockImplementation(actual.getFirstBookingEligibility);
  });

  it("interrupteur coupé : prix d'aujourd'hui, aucune remise, aucune requête d'éligibilité en base", async () => {
    const response = await postBooking(jsonRequest("http://localhost/api/bookings", boardingBody));
    expect(response.status).toBe(200);
    const data = mocks.prisma.booking.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ totalPrice: 180, priceBeforeDiscounts: 180, discountSource: "NONE", discountAmount: 0 });
  });

  it("client éligible : -10 % enregistré comme source unique FIRST_BOOKING", async () => {
    mocks.eligibility.mockResolvedValue({ eligible: true, reason: null });
    const response = await postBooking(jsonRequest("http://localhost/api/bookings", { ...boardingBody, expectFirstBookingOffer: true }));
    expect(response.status).toBe(200);
    expect(mocks.eligibility).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", serviceType: "BOARDING" }));
    const data = mocks.prisma.booking.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ totalPrice: 162, depositAmount: 162, priceBeforeDiscounts: 180, discountSource: "FIRST_BOOKING", discountAmount: 18 });
  });

  it("le total envoyé par le navigateur est ignoré", async () => {
    mocks.eligibility.mockResolvedValue({ eligible: true, reason: null });
    await postBooking(jsonRequest("http://localhost/api/bookings", { ...boardingBody, expectFirstBookingOffer: true, totalPrice: 1, depositAmount: 1 }));
    expect(mocks.prisma.booking.create.mock.calls[0][0].data.totalPrice).toBe(162);
  });

  it("droit perdu depuis l'affichage : 409, le client revalide le nouveau prix", async () => {
    mocks.eligibility.mockResolvedValue({ eligible: false, reason: "PREVIOUS_BOOKING" });
    const response = await postBooking(jsonRequest("http://localhost/api/bookings", { ...boardingBody, expectFirstBookingOffer: true }));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "FIRST_BOOKING_OFFER_CHANGED", firstBookingEligible: false });
    expect(mocks.prisma.booking.create).not.toHaveBeenCalled();
  });

  it("e-mail non vérifié : demande créée au prix normal", async () => {
    mocks.eligibility.mockResolvedValue({ eligible: false, reason: "EMAIL_NOT_VERIFIED" });
    const response = await postBooking(jsonRequest("http://localhost/api/bookings", { ...boardingBody, expectFirstBookingOffer: false }));
    expect(response.status).toBe(200);
    expect(mocks.prisma.booking.create.mock.calls[0][0].data).toMatchObject({ totalPrice: 180, discountSource: "NONE" });
  });
});

describe("POST /api/stripe/checkout : revérification de l'offre 1re réservation", () => {
  const discountedBooking = {
    id: "A",
    clientId: "u1",
    status: "PENDING",
    serviceType: "BOARDING",
    startDate: new Date(`${futureDate(60)}T00:00:00Z`),
    endDate: new Date(`${futureDate(64)}T00:00:00Z`),
    startTime: "18:00",
    endTime: "18:00",
    totalPrice: 162,
    priceBeforeDiscounts: 180,
    discountSource: "FIRST_BOOKING",
    discountAmount: 18,
    notes: null,
    pets: [{ id: "dog", name: "Rex" }],
    pet: null,
    payment: null,
    client: { id: "u1", email: "client@example.com", name: "Client", stripeCustomerId: "cus_1" },
  };
  const checkoutBody = { bookingIds: ["A"], legalAccepted: true, legalVersion: getLegalDocumentVersion() };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "u1", email: "client@example.com" } });
    mocks.prisma.booking.findMany.mockResolvedValue([discountedBooking]);
    mocks.sessionsUpdate.mockResolvedValue({});
  });

  it("droit perdu : 409, session ouverte expirée, aucune session réutilisée ni créée", async () => {
    mocks.recheck.mockResolvedValue(false);
    mocks.sessionsExpire.mockResolvedValue({ id: "cs_open", status: "expired" });
    mocks.prisma.checkoutAttempt.findUnique.mockResolvedValue({ bookingId: "A", status: "OPEN", stripeSessionId: "cs_open" });
    const response = await postCheckout(jsonRequest("http://localhost/api/stripe/checkout", checkoutBody));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "FIRST_BOOKING_OFFER_LOST" });
    expect(mocks.recheck).toHaveBeenCalledWith(expect.objectContaining({ id: "A", clientId: "u1" }));
    expect(mocks.sessionsExpire).toHaveBeenCalledWith("cs_open");
    expect(mocks.claimCheckoutAttempt).not.toHaveBeenCalled();
  });

  it("droit conservé : la session ouverte est réutilisée après la revérification", async () => {
    mocks.recheck.mockResolvedValue(true);
    mocks.claimCheckoutAttempt.mockResolvedValue({ kind: "REUSE", checkoutUrl: "https://checkout.test/cs_open", sessionId: "cs_open" });
    const response = await postCheckout(jsonRequest("http://localhost/api/stripe/checkout", checkoutBody));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ reused: true, sessionId: "cs_open" });
    expect(mocks.recheck).toHaveBeenCalledTimes(1);
    expect(mocks.sessionsExpire).not.toHaveBeenCalled();
  });

  it("réservation sans offre 2 : aucune revérification", async () => {
    mocks.prisma.booking.findMany.mockResolvedValue([{ ...discountedBooking, discountSource: "NONE", totalPrice: 180 }]);
    mocks.claimCheckoutAttempt.mockResolvedValue({ kind: "REUSE", checkoutUrl: "https://checkout.test/cs", sessionId: "cs" });
    const response = await postCheckout(jsonRequest("http://localhost/api/stripe/checkout", checkoutBody));
    expect(response.status).toBe(200);
    expect(mocks.recheck).not.toHaveBeenCalled();
  });
});
