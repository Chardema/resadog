import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COUPON_MESSAGE_CODES, COUPON_REASON_CODES, hasExpectedTotalChanged } from "@/lib/coupon-codes";
import { isCouponAcceptanceValid, signCouponAcceptance } from "@/lib/coupon-acceptance";

// Coupon : partie serveur du recalcul (brief coupon-recalcul, parties 4, 6,
// 10 et 15). Mêmes simulations que first-booking-routes.test.ts.
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rateLimit: vi.fn(),
  couponDiscountCalls: [] as Array<{ input: { totalAmount: number; quantity?: number }; result: { finalAmount: number } }>,
  prisma: {
    pet: { findMany: vi.fn() },
    coupon: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    userSubscription: { findUnique: vi.fn() },
    booking: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    availability: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: mocks.rateLimit }));
vi.mock("@/lib/db/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/pets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pets")>()),
  getPetProfileCompletion: () => ({ isComplete: true, missingFields: [] }),
  isPetBirthDateVerified: () => true,
}));
vi.mock("@/lib/payment-plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payment-plan")>()),
  isPaymentPlanEnabled: () => false,
}));
vi.mock("@/lib/first-booking-offer", () => ({
  getFirstBookingEligibility: vi.fn().mockResolvedValue({ eligible: false, reason: "PREVIOUS_BOOKING" }),
}));
// Chaque calcul de remise (validation et création) est relevé pour comparer
// la base et la quantité des deux côtés.
vi.mock("@/lib/coupon-pricing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/coupon-pricing")>();
  return {
    ...actual,
    calculateCouponDiscount: (input: Parameters<typeof actual.calculateCouponDiscount>[0]) => {
      const result = actual.calculateCouponDiscount(input);
      mocks.couponDiscountCalls.push({ input, result });
      return result;
    },
  };
});

import { POST as postBooking } from "@/app/api/bookings/route";
import { POST as postValidate } from "@/app/api/coupons/validate/route";
import { GET as getAutoCoupon } from "@/app/api/coupons/auto/route";

function futureDate(daysAhead: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
}

function jsonRequest(url: string, body: Record<string, unknown>) {
  return new NextRequest(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

const PETS = [
  { id: "dog1", name: "Rex", species: "DOG", birthDate: new Date("2020-05-10"), age: null },
  { id: "dog2", name: "Biscuit", species: "DOG", birthDate: new Date("2019-03-02"), age: null },
];

function coupon(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    code: "NOEL10",
    description: null,
    discountType: "PERCENTAGE",
    discountValue: 10,
    isActive: true,
    validFrom: null,
    validUntil: null,
    maxUses: null,
    currentUses: 0,
    minAmount: null,
    restrictedTo: [],
    applicableServices: [],
    ...overrides,
  };
}

type Quote = {
  serviceType: string;
  petIds: string[];
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  visitSlots?: Array<{ date: string; startTime: string; duration: number }>;
};

// Devis de n jours (ou n passages), loin de la dernière minute.
function quoteFor(serviceType: string, days: number, petIds: string[]): Quote {
  const start = futureDate(60);
  if (serviceType === "BOARDING") {
    return { serviceType, petIds, startDate: start, endDate: futureDate(60 + days), startTime: "18:00", endTime: "18:00" };
  }
  if (serviceType === "DROP_IN") {
    const visitSlots = Array.from({ length: days }, (_, index) => ({ date: futureDate(60 + index), startTime: "10:00", duration: 30 }));
    return { serviceType, petIds, startDate: start, endDate: futureDate(60 + days - 1), visitSlots };
  }
  return { serviceType, petIds, startDate: start, endDate: futureDate(60 + days - 1), startTime: "09:00", endTime: "17:00" };
}

function validateBody(quote: Quote, extra: Record<string, unknown> = {}) {
  const { serviceType, ...rest } = quote;
  return { code: "noel10", serviceType, quote: rest, ...extra };
}

function bookingBody(quote: Quote, extra: Record<string, unknown> = {}) {
  return {
    ...quote,
    expectedLastMinuteFee: 0,
    ...(quote.visitSlots ? { serviceDetails: { visitSlots: quote.visitSlots, serviceAddress: "12 rue des Lilas, 77700 Serris" } } : {}),
    ...extra,
  };
}

const validate = (body: Record<string, unknown>) => postValidate(jsonRequest("http://localhost/api/coupons/validate", body));
const book = (body: Record<string, unknown>) => postBooking(jsonRequest("http://localhost/api/bookings", body));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.couponDiscountCalls.length = 0;
  vi.stubEnv("AUTH_SECRET", "secret-de-test-coupon");
  mocks.auth.mockResolvedValue({ user: { id: "u1", email: "client@example.com" } });
  mocks.rateLimit.mockResolvedValue({ success: true, remaining: 19, resetIn: 3600 });
  mocks.prisma.pet.findMany.mockImplementation(async ({ where }) => PETS.filter((pet) => where.id.in.includes(pet.id)));
  mocks.prisma.coupon.findUnique.mockResolvedValue(coupon());
  mocks.prisma.userSubscription.findUnique.mockResolvedValue(null);
  mocks.prisma.booking.findMany.mockResolvedValue([]);
  mocks.prisma.availability.findMany.mockResolvedValue([]);
  mocks.prisma.booking.create.mockImplementation(async ({ data }) => ({ ...data, id: "new", pets: [], client: { name: null, email: "client@example.com" } }));
});

describe("validation et création : même quantité, même base, même montant", () => {
  const coupons = [
    { label: "pourcentage", overrides: { discountType: "PERCENTAGE", discountValue: 10 } },
    { label: "valeur fixe par jour", overrides: { discountType: "FIXED_AMOUNT", discountValue: 3 } },
    { label: "tarif personnalisé", overrides: { discountType: "CUSTOM_TOTAL", discountValue: 31.5 } },
  ];
  const cases = ["DAY_CARE", "BOARDING", "DROP_IN"].flatMap((serviceType) =>
    [1, 3, 5, 25].flatMap((days) =>
      // Pension : un seul animal (BOARDING_MAX_PETS).
      (serviceType === "BOARDING" ? [["dog1"]] : [["dog1"], ["dog1", "dog2"]]).flatMap((petIds) =>
        coupons.map((c) => ({ serviceType, days, petIds, ...c }))
      )
    )
  );

  it.each(cases)("$serviceType, $days jour(s), $petIds.length animal(aux), $label", async ({ serviceType, days, petIds, overrides }) => {
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon(overrides));
    const quote = quoteFor(serviceType, days, petIds);

    const validation = await validate(validateBody(quote));
    expect(validation.status).toBe(200);
    const validated = await validation.json();
    const validationCall = mocks.couponDiscountCalls[0];

    const creation = await book(bookingBody(quote, { promoCode: "NOEL10" }));
    expect(creation.status).toBe(200);
    const creationCall = mocks.couponDiscountCalls[1];
    const stored = mocks.prisma.booking.create.mock.calls[0][0].data;

    expect(mocks.couponDiscountCalls).toHaveLength(2);
    expect(validationCall.input.quantity).toBe(creationCall.input.quantity);
    expect(validationCall.input.totalAmount).toBe(creationCall.input.totalAmount);
    expect(validationCall.result.finalAmount).toBe(creationCall.result.finalAmount);
    expect(validated.quantity).toBe(creationCall.input.quantity);
    expect(validated.originalAmount).toBe(stored.priceBeforeDiscounts);
    expect(validated.finalAmount).toBe(creationCall.result.finalAmount);
    if (stored.discountSource === "COUPON") expect(stored.totalPrice).toBe(validated.finalAmount);
  });

  it("pension à deux animaux : refusée des deux côtés, sans reasonCode à la validation", async () => {
    const quote = quoteFor("BOARDING", 3, ["dog1", "dog2"]);
    const validation = await validate(validateBody(quote));
    expect(validation.status).toBe(400);
    await expect(validation.json()).resolves.toMatchObject({ code: "QUOTE_INVALID" });
    expect((await book(bookingBody(quote, { promoCode: "NOEL10" }))).status).toBe(400);
  });

  it("le total et la durée envoyés par la page sont ignorés quand le devis est là", async () => {
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon({ discountType: "FIXED_AMOUNT", discountValue: 3 }));
    const quote = quoteFor("DAY_CARE", 5, ["dog1"]);
    const response = await validate(validateBody(quote, { totalAmount: 1, duration: 1 }));
    const data = await response.json();
    expect(data.quantity).toBe(5);
    expect(data.discountAmount).toBe(15);
    expect(data.originalAmount).toBeGreaterThan(1);
  });

  it("sans devis (ancien onglet) : ancienne règle, total et durée de la page", async () => {
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon({ discountType: "FIXED_AMOUNT", discountValue: 3 }));
    const response = await validate({ code: "NOEL10", serviceType: "DAY_CARE", totalAmount: 200, duration: 4 });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ originalAmount: 200, quantity: 4, discountAmount: 12, finalAmount: 188 });
    expect(mocks.prisma.pet.findMany).not.toHaveBeenCalled();
  });

  it("devis d'un animal d'un autre compte, sans dates ou trop long : 400 QUOTE_INVALID sans reasonCode (M-F)", async () => {
    mocks.prisma.pet.findMany.mockResolvedValue([]);
    const foreign = await validate(validateBody(quoteFor("DAY_CARE", 3, ["dog1"])));
    expect(foreign.status).toBe(400);
    const data = await foreign.json();
    expect(data.code).toBe("QUOTE_INVALID");
    expect(data.reasonCode).toBeUndefined();

    mocks.prisma.pet.findMany.mockImplementation(async ({ where }) => PETS.filter((pet) => where.id.in.includes(pet.id)));
    const long = { ...quoteFor("DAY_CARE", 1, ["dog1"]), endDate: futureDate(60 + 400) };
    expect((await validate(validateBody(long))).status).toBe(400);
    const missing = await validate({ code: "NOEL10", serviceType: "DAY_CARE", quote: { petIds: ["dog1"] } });
    expect(missing.status).toBe(400);
    expect(mocks.prisma.coupon.findUnique).not.toHaveBeenCalled();
  });
});

describe("montant minimum : même base (prix avant remises) des deux côtés", () => {
  // Garderie 5 jours, un chien : prix avant remises relu par la validation.
  async function priceBeforeDiscounts(quote: Quote) {
    const response = await validate(validateBody(quote));
    return (await response.json()).originalAmount as number;
  }

  it.each([
    { label: "juste atteint : accepté des deux côtés", delta: 0, accepted: true },
    { label: "dépassé d'un centime : refusé des deux côtés", delta: 0.01, accepted: false },
  ])("$label", async ({ delta, accepted }) => {
    const quote = quoteFor("DAY_CARE", 5, ["dog1"]);
    const base = await priceBeforeDiscounts(quote);
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon({ minAmount: Math.round((base + delta) * 100) / 100 }));

    const validation = await validate(validateBody(quote));
    const creation = await book(bookingBody(quote, { promoCode: "NOEL10" }));
    expect(validation.status === 200).toBe(accepted);
    expect(creation.status === 200).toBe(accepted);
    if (!accepted) {
      const [v, c] = [await validation.json(), await creation.json()];
      expect(v).toMatchObject({ reasonCode: "COUPON_MIN_AMOUNT", reasonParams: { min: base + delta } });
      expect(c).toMatchObject({ reasonCode: "COUPON_MIN_AMOUNT", reasonParams: { min: base + delta } });
    }
  });

  it("la base est le prix avant remises, pas le total remisé (long séjour)", async () => {
    const quote = quoteFor("BOARDING", 25, ["dog1"]);
    const base = await priceBeforeDiscounts(quote);
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon({ minAmount: base }));
    expect((await validate(validateBody(quote))).status).toBe(200);
    expect((await book(bookingBody(quote, { promoCode: "NOEL10" }))).status).toBe(200);
  });
});

describe("codes de raison (reasonCode) de chaque refus", () => {
  const past = new Date(Date.now() - 86_400_000);
  const future = new Date(Date.now() + 86_400_000);
  const refusals = [
    { reasonCode: "COUPON_INVALID", coupon: null, validateStatus: 404 },
    { reasonCode: "COUPON_INACTIVE", coupon: coupon({ isActive: false }), validateStatus: 400 },
    { reasonCode: "COUPON_NOT_YET_VALID", coupon: coupon({ validFrom: future }), validateStatus: 400 },
    { reasonCode: "COUPON_EXPIRED", coupon: coupon({ validUntil: past }), validateStatus: 400 },
    { reasonCode: "COUPON_MAX_USES", coupon: coupon({ maxUses: 5, currentUses: 5 }), validateStatus: 400 },
    { reasonCode: "COUPON_MIN_AMOUNT", coupon: coupon({ minAmount: 5000 }), validateStatus: 400 },
    { reasonCode: "COUPON_ACCOUNT_RESTRICTED", coupon: coupon({ restrictedTo: ["autre@example.com"] }), validateStatus: 403 },
    { reasonCode: "COUPON_SERVICE_NOT_APPLICABLE", coupon: coupon({ applicableServices: ["BOARDING"] }), validateStatus: 400 },
  ];

  it.each(refusals)("$reasonCode : validation et création", async ({ reasonCode, coupon: storedCoupon, validateStatus }) => {
    mocks.prisma.coupon.findUnique.mockResolvedValue(storedCoupon);
    const quote = quoteFor("DAY_CARE", 3, ["dog1"]);

    const validation = await validate(validateBody(quote));
    expect(validation.status).toBe(validateStatus);
    const v = await validation.json();
    expect(v.reasonCode).toBe(reasonCode);
    expect(typeof v.error).toBe("string");

    const creation = await book(bookingBody(quote, { promoCode: "NOEL10" }));
    expect(creation.status).toBe(400);
    const c = await creation.json();
    expect(c.reasonCode).toBe(reasonCode);
    expect(typeof c.error).toBe("string");
    expect(mocks.prisma.booking.create).not.toHaveBeenCalled();
    if (reasonCode === "COUPON_MIN_AMOUNT") {
      expect(v.reasonParams).toEqual({ min: 5000 });
      expect(c.reasonParams).toEqual({ min: 5000 });
    } else {
      expect(v.reasonParams).toBeUndefined();
      expect(c.reasonParams).toBeUndefined();
    }
  });

  it("COUPON_INVALID et COUPON_INACTIVE séparés dans /api/bookings, textes français gardés", async () => {
    const quote = quoteFor("DAY_CARE", 3, ["dog1"]);
    mocks.prisma.coupon.findUnique.mockResolvedValue(null);
    await expect((await book(bookingBody(quote, { promoCode: "X" }))).json()).resolves.toEqual({ error: "Code promo invalide", reasonCode: "COUPON_INVALID" });
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon({ isActive: false }));
    await expect((await book(bookingBody(quote, { promoCode: "X" }))).json()).resolves.toEqual({ error: "Ce code promo n'est plus actif", reasonCode: "COUPON_INACTIVE" });
  });

  it("COUPON_COMMON_DATES_REQUIRED : code avec des dates différentes par animal", async () => {
    const quote = quoteFor("DAY_CARE", 3, ["dog1"]);
    const response = await book(bookingBody(quote, { promoCode: "NOEL10", pricingPetIds: ["dog1", "dog2"] }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ reasonCode: "COUPON_COMMON_DATES_REQUIRED" });
  });

  it("chaque code de la liste partagée est émis par un test ci-dessus", () => {
    expect([...refusals.map((r) => r.reasonCode), "COUPON_COMMON_DATES_REQUIRED"].sort()).toEqual([...COUPON_REASON_CODES].sort());
  });

  it("erreurs hors coupon sans reasonCode : 401, 429, demande incomplète", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    const unauthenticated = await validate({ code: "NOEL10" });
    expect(unauthenticated.status).toBe(401);
    expect((await unauthenticated.json()).reasonCode).toBeUndefined();

    mocks.rateLimit.mockResolvedValueOnce({ success: false, remaining: 0, resetIn: 10 });
    const limited = await validate(validateBody(quoteFor("DAY_CARE", 1, ["dog1"])));
    expect(limited.status).toBe(429);
    expect((await limited.json()).reasonCode).toBeUndefined();

    const incomplete = await validate({ code: "NOEL10" });
    expect(incomplete.status).toBe(400);
    await expect(incomplete.json()).resolves.toEqual({ error: "Code et montant requis" });
  });
});

describe("codes de message de succès (messageCode)", () => {
  it.each([
    { messageCode: "COUPON_PERCENT", overrides: { discountType: "PERCENTAGE", discountValue: 10 }, days: 1, params: () => ({ value: 10 }) },
    { messageCode: "COUPON_FIXED", overrides: { discountType: "FIXED_AMOUNT", discountValue: 3 }, days: 3, params: () => ({ amount: 9 }) },
    { messageCode: "COUPON_CAPPED", overrides: { discountType: "FIXED_AMOUNT", discountValue: 40 }, days: 1, params: (d: { discountAmount: number }) => ({ amount: d.discountAmount }) },
    { messageCode: "COUPON_CUSTOM_TOTAL", overrides: { discountType: "CUSTOM_TOTAL", discountValue: 31.5 }, days: 3, params: () => ({ amount: 31.5 }) },
  ])("$messageCode", async ({ messageCode, overrides, days, params }) => {
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon(overrides));
    const response = await validate(validateBody(quoteFor("DAY_CARE", days, ["dog1"])));
    const data = await response.json();
    expect(data.messageCode).toBe(messageCode);
    expect(data.messageParams).toEqual(params(data));
    expect(typeof data.message).toBe("string");
    expect(data.capped).toBe(messageCode === "COUPON_CAPPED");
  });

  it("la liste partagée contient exactement ces quatre codes", () => {
    expect([...COUPON_MESSAGE_CODES].sort()).toEqual(["COUPON_CAPPED", "COUPON_CUSTOM_TOTAL", "COUPON_FIXED", "COUPON_PERCENT"]);
  });
});

describe("limite de 20 validations par heure : revalidation du même code accepté exemptée", () => {
  const quote = quoteFor("DAY_CARE", 3, ["dog1"]);

  it("première validation comptée, revalidations avec le jeton non comptées", async () => {
    const first = await (await validate(validateBody(quote))).json();
    expect(mocks.rateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.rateLimit).toHaveBeenCalledWith("coupon:u1", { maxRequests: 20, windowSeconds: 3600 });
    expect(typeof first.acceptedToken).toBe("string");

    for (let i = 0; i < 25; i += 1) {
      const again = await validate(validateBody(quoteFor("DAY_CARE", 1 + (i % 5), ["dog1"]), { acceptedToken: first.acceptedToken }));
      expect(again.status).toBe(200);
    }
    expect(mocks.rateLimit).toHaveBeenCalledTimes(1);
  });

  it("limite atteinte : la revalidation du code accepté passe, un autre code est refusé en 429", async () => {
    const { acceptedToken } = await (await validate(validateBody(quote))).json();
    mocks.rateLimit.mockResolvedValue({ success: false, remaining: 0, resetIn: 1800 });
    expect((await validate(validateBody(quote, { acceptedToken }))).status).toBe(200);
    expect((await validate(validateBody(quote, { code: "AUTRE", acceptedToken }))).status).toBe(429);
    expect((await validate(validateBody(quote))).status).toBe(429);
  });

  it("revalidation refusée (montant minimum) : toujours exemptée, reasonCode rendu", async () => {
    const { acceptedToken } = await (await validate(validateBody(quote))).json();
    mocks.rateLimit.mockClear();
    mocks.prisma.coupon.findUnique.mockResolvedValue(coupon({ minAmount: 5000 }));
    const response = await validate(validateBody(quote, { acceptedToken }));
    expect(response.status).toBe(400);
    expect((await response.json()).reasonCode).toBe("COUPON_MIN_AMOUNT");
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });

  it("jeton d'un autre compte, d'un autre code, modifié ou expiré : compté", async () => {
    const { acceptedToken } = await (await validate(validateBody(quote))).json();
    mocks.rateLimit.mockClear();
    mocks.auth.mockResolvedValue({ user: { id: "u2", email: "client@example.com" } });
    await validate(validateBody(quote, { acceptedToken }));
    expect(mocks.rateLimit).toHaveBeenCalledTimes(1);

    expect(isCouponAcceptanceValid(acceptedToken, "u1", "NOEL10")).toBe(true);
    expect(isCouponAcceptanceValid(acceptedToken, "u1", "noel10")).toBe(true);
    expect(isCouponAcceptanceValid(acceptedToken, "u1", "AUTRE")).toBe(false);
    const tampered = `${acceptedToken.slice(0, -1)}${acceptedToken.endsWith("A") ? "B" : "A"}`;
    expect(isCouponAcceptanceValid(tampered, "u1", "NOEL10")).toBe(false);
    const old = signCouponAcceptance("u1", "NOEL10", Date.now() - 25 * 3600 * 1000);
    expect(isCouponAcceptanceValid(old, "u1", "NOEL10")).toBe(false);
    expect(isCouponAcceptanceValid(undefined, "u1", "NOEL10")).toBe(false);
  });

  it("refus : aucun jeton rendu", async () => {
    mocks.prisma.coupon.findUnique.mockResolvedValue(null);
    expect((await (await validate(validateBody(quote))).json()).acceptedToken).toBeUndefined();
  });
});

describe("expectedTotal dans /api/bookings", () => {
  const quote = quoteFor("BOARDING", 4, ["dog1"]);

  async function serverTotal() {
    await book(bookingBody(quote, { promoCode: "NOEL10" }));
    const total = mocks.prisma.booking.create.mock.calls[0][0].data.totalPrice as number;
    vi.clearAllMocks();
    mocks.prisma.booking.create.mockImplementation(async ({ data }) => ({ ...data, id: "new", pets: [], client: { name: null, email: "client@example.com" } }));
    return total;
  }

  it("égal (écart de 0,01 € au plus) : créée", async () => {
    const total = await serverTotal();
    expect((await book(bookingBody(quote, { promoCode: "NOEL10", expectedTotal: total }))).status).toBe(200);
    expect((await book(bookingBody(quote, { promoCode: "NOEL10", expectedTotal: total + 0.01 }))).status).toBe(200);
    expect(mocks.prisma.booking.create).toHaveBeenCalledTimes(2);
  });

  it("différent : 409 PRICE_CHANGED avec newTotal, rien n'est créé ni mis à jour", async () => {
    const total = await serverTotal();
    const response = await book(bookingBody(quote, { promoCode: "NOEL10", expectedTotal: total + 0.02 }));
    expect(response.status).toBe(409);
    const data = await response.json();
    expect(data).toMatchObject({ code: "PRICE_CHANGED", newTotal: total });
    expect(data.error).toContain("Le prix a changé");
    expect(mocks.prisma.booking.create).not.toHaveBeenCalled();
    expect(mocks.prisma.booking.update).not.toHaveBeenCalled();
  });

  it("différent avec un doublon en attente : pas de mise à jour du doublon", async () => {
    const total = await serverTotal();
    mocks.prisma.booking.findMany.mockResolvedValue([{ id: "old", pets: [{ id: "dog1" }], petId: "dog1", payment: null }]);
    const response = await book(bookingBody(quote, { promoCode: "NOEL10", expectedTotal: total - 5 }));
    expect(response.status).toBe(409);
    expect(mocks.prisma.booking.update).not.toHaveBeenCalled();
  });

  it("absent : créée sans contrôle", async () => {
    expect((await book(bookingBody(quote, { promoCode: "NOEL10" }))).status).toBe(200);
  });

  it("offre 1re réservation changée : FIRST_BOOKING_OFFER_CHANGED passe avant PRICE_CHANGED", async () => {
    const { getFirstBookingEligibility } = await import("@/lib/first-booking-offer");
    vi.mocked(getFirstBookingEligibility).mockResolvedValueOnce({ eligible: true, reason: null } as never);
    const response = await book(bookingBody(quote, { expectFirstBookingOffer: false, expectedTotal: 1 }));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "FIRST_BOOKING_OFFER_CHANGED" });
    expect(mocks.prisma.booking.create).not.toHaveBeenCalled();
  });

  it("tolérance en centimes", () => {
    expect(hasExpectedTotalChanged(100, 100.01)).toBe(false);
    expect(hasExpectedTotalChanged(0.1 + 0.2, 0.3)).toBe(false);
    expect(hasExpectedTotalChanged(100, 100.02)).toBe(true);
  });
});

describe("/api/coupons/auto : reasonCode pour l'équipe", () => {
  const assigned = (overrides: Record<string, unknown>) => ({ id: "u1", autoApplyCoupon: coupon(overrides) });

  it.each([
    { reasonCode: "NONE_ASSIGNED", user: { id: "u1", autoApplyCoupon: null }, logged: false },
    { reasonCode: "INACTIVE", user: assigned({ isActive: false }), logged: true },
    { reasonCode: "NOT_YET_VALID_OR_EXPIRED", user: assigned({ validUntil: new Date(Date.now() - 1000) }), logged: true },
    { reasonCode: "MAX_USES", user: assigned({ maxUses: 1, currentUses: 1 }), logged: true },
    { reasonCode: "ACCOUNT_RESTRICTED", user: assigned({ restrictedTo: ["autre@example.com"] }), logged: true },
  ])("$reasonCode", async ({ reasonCode, user, logged }) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    mocks.prisma.user.findUnique.mockResolvedValue(user);
    const response = await getAutoCoupon();
    await expect(response.json()).resolves.toEqual({ autoCoupon: null, reasonCode });
    if (logged) {
      expect(info).toHaveBeenCalledWith("[coupons/auto] coupon automatique non appliqué", { reasonCode });
      // Aucune donnée personnelle : ni compte, ni e-mail, ni code.
      expect(JSON.stringify(info.mock.calls)).not.toMatch(/u1|client@example\.com|NOEL10/);
    } else {
      expect(info).not.toHaveBeenCalled();
    }
    info.mockRestore();
  });

  it("coupon valable : rendu sans reasonCode", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue(assigned({}));
    const data = await (await getAutoCoupon()).json();
    expect(data.autoCoupon).toMatchObject({ code: "NOEL10" });
    expect(data.reasonCode).toBeUndefined();
  });
});
