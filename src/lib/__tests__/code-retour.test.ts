import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import {
  checkReturnCodeEligibility,
  computeReturnCodeNight,
  getReturnCodeCandidate,
  getReturnCodeExpiry,
  getReturnCodeFloorNote,
  isReturnCodeEnabled,
  pickReturnCodeCredit,
  type ReturnCodePlan,
  type ReturnCodeRecord,
} from "@/lib/code-retour";
import {
  checkReturnCode,
  consumeReturnCode,
  isReturnCodePlanAvailable,
  quoteReturnCode,
  releaseReturnCodeUse,
  type ReturnCodeIdentity,
  type ReturnCodeRepository,
} from "@/lib/code-retour-server";
import {
  RETURN_CODE_NAME,
  RETURN_CODE_TEXTS,
  formatReturnCodeDeadline as formatDeadline,
  getReturnCodeText,
  returnCodePrice as formatPrice,
} from "@/lib/code-retour-texts";
import type { FirstBookingHistoryEntry } from "@/lib/first-booking-offer";
import { calculateBookingPrice } from "@/lib/pricing";

// Code de retour en hébergement : exemples chiffrés du document, bénéficiaire,
// non-cumul, consommation unique du code et du crédit (deux onglets, compte et
// simulation sans compte, retour de paiement répété), réglage coupé. Données
// fictives, base simulée en mémoire, aucun réseau, aucun envoi.

const night = (nightCents: number, initialDiscount: boolean, creditCents = 0) =>
  computeReturnCodeNight({ nightCents, initialDiscount, creditCents });

describe("calcul sur une nuit, en centimes", () => {
  it("45 € → 40,50 € → 36,45 €", () => {
    const result = night(4500, true);
    expect(result.afterInitialCents).toBe(4050);
    expect(result.codeDiscountCents).toBe(405);
    expect(result.afterCodeCents).toBe(3645);
    expect(result.finalNightCents).toBe(3645);
  });

  it("10 € de crédit : 6,45 € utilisés, 3,55 € gardés, nuit à 30 €", () => {
    const result = night(4500, true, 1000);
    expect(result.creditUsedCents).toBe(645);
    expect(result.creditRemainingCents).toBe(355);
    expect(result.finalNightCents).toBe(3000);
    expect(result.codeDiscountLostCents).toBe(0);
  });

  it("dernière minute ajoutée après : 40 €", () => {
    const selected = selectBestBookingDiscount({
      originalAmount: 45,
      automaticFinalAmount: 40.5,
      automaticSource: "LONG_STAY",
      isPremium: false,
      returnCode: { finalAmount: 36.45, creditUsedCents: 645 },
    });
    expect(selected.source).toBe("RETURN_CODE");
    expect(selected.finalAmount).toBe(30);
    expect(selected.returnCodeCreditUsedCents).toBe(645);
    const resolved = resolveBookingTotal({
      price: { priceBeforeDiscounts: 45, total: 50.5, lastMinuteFee: 10, gridDiscount: { source: "LONG_STAY" } },
      isPremium: false,
      returnCode: { finalAmount: 36.45, creditUsedCents: 645 },
    });
    expect(resolved.finalTotal).toBe(40);
  });

  it("sans remise initiale : 40,50 € puis 30,50 € avec 10 € de crédit", () => {
    expect(night(4500, false).afterCodeCents).toBe(4050);
    const withCredit = night(4500, false, 1000);
    expect(withCredit.creditUsedCents).toBe(1000);
    expect(withCredit.creditRemainingCents).toBe(0);
    expect(withCredit.finalNightCents).toBe(3050);
  });

  it("2 € de crédit : 34,45 €", () => {
    const result = night(4500, true, 200);
    expect(result.creditUsedCents).toBe(200);
    expect(result.finalNightCents).toBe(3445);
  });

  it("chat 35 € → 31,50 € → 30 € : plancher atteint, reste du code perdu, aucun crédit débité", () => {
    const result = night(3500, true, 1000);
    expect(result.afterInitialCents).toBe(3150);
    expect(result.codeDiscountCents).toBe(150);
    expect(result.codeDiscountLostCents).toBe(165);
    expect(result.afterCodeCents).toBe(3000);
    expect(result.finalNightCents).toBe(3000);
    expect(result.creditUsedCents).toBe(0);
    expect(result.creditRemainingCents).toBe(1000);
    const note = getReturnCodeFloorNote(result);
    expect(note).toContain("plancher de 30 €");
    expect(note).toContain("1,65 €");
    expect(note).toContain("non reportés");
    expect(getReturnCodeFloorNote(night(4500, true))).toBeNull();
  });

  it("chat sans remise initiale : 31,50 €, crédit utilisé jusqu'à 30 € seulement", () => {
    const result = night(3500, false, 1000);
    expect(result.codeDiscountCents).toBe(350);
    expect(result.codeDiscountLostCents).toBe(0);
    expect(result.creditUsedCents).toBe(150);
    expect(result.creditRemainingCents).toBe(850);
    expect(result.finalNightCents).toBe(3000);
  });

  it("chien au plancher : nuit à 32 € après remise initiale, code limité à 2 €", () => {
    const result = night(3556, true, 1000);
    expect(result.afterInitialCents).toBe(3200);
    expect(result.codeDiscountCents).toBe(200);
    expect(result.codeDiscountLostCents).toBe(120);
    expect(result.finalNightCents).toBe(3000);
    expect(result.creditUsedCents).toBe(0);
  });

  it("nuit déjà sous 30 € après la remise initiale : aucune remise du code, prix non relevé", () => {
    const result = night(3200, true, 1000);
    expect(result.afterInitialCents).toBe(2880);
    expect(result.codeDiscountCents).toBe(0);
    expect(result.finalNightCents).toBe(2880);
    expect(result.creditUsedCents).toBe(0);
  });

  it("jamais sous 30 € la nuit, chien comme chat, avec ou sans crédit", () => {
    for (const nightCents of [3000, 3100, 3333, 3500, 3600, 4500, 5000]) {
      for (const initialDiscount of [false, true]) {
        for (const creditCents of [0, 200, 1000, 5000]) {
          const result = night(nightCents, initialDiscount, creditCents);
          expect(result.finalNightCents).toBeGreaterThanOrEqual(Math.min(3000, result.afterInitialCents));
          expect(result.codeDiscountCents + result.codeDiscountLostCents).toBe(Math.round(result.afterInitialCents / 10));
        }
      }
    }
  });

  it("chat en hébergement long : remise du code limitée à une nuit, reste non reporté sur les autres nuits", () => {
    const priced = calculateBookingPrice({
      serviceType: "BOARDING",
      pets: [{ id: "a", species: "CAT", age: 5 }],
      startDate: "2027-03-01",
      endDate: "2027-03-16",
      startTime: "10:00",
      endTime: "10:00",
      requestedAt: new Date("2027-01-01T09:00:00.000Z"),
    });
    expect(priced.gridDiscount.source).toBe("LONG_STAY");
    const candidate = getReturnCodeCandidate({ price: priced, species: "CAT", creditCents: 1000 });
    expect(candidate.night.codeDiscountCents).toBe(150);
    expect(candidate.creditUsedCents).toBe(0);
    expect(Math.round((priced.total - priced.lastMinuteFee - candidate.finalAmount) * 100)).toBe(150);
  });

  it("une nuit seulement : les autres nuits gardent leur tarif", () => {
    const priced = calculateBookingPrice({
      serviceType: "BOARDING",
      pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-03-01",
      endDate: "2027-03-04",
      startTime: "10:00",
      endTime: "10:00",
      requestedAt: new Date("2027-01-01T09:00:00.000Z"),
    });
    const candidate = getReturnCodeCandidate({ price: priced, species: "DOG", creditCents: 0 });
    expect(candidate.night.codeDiscountCents).toBe(450);
    expect(Math.round((priced.priceBeforeDiscounts - candidate.finalAmount) * 100)).toBe(450);
  });

  it("remise longue durée acquise : appliquée d'abord, code sur le restant", () => {
    const priced = calculateBookingPrice({
      serviceType: "BOARDING",
      pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-03-01",
      endDate: "2027-03-16",
      startTime: "10:00",
      endTime: "10:00",
      requestedAt: new Date("2027-01-01T09:00:00.000Z"),
    });
    expect(priced.gridDiscount.source).toBe("LONG_STAY");
    const candidate = getReturnCodeCandidate({ price: priced, species: "DOG", creditCents: 0 });
    expect(candidate.night.codeDiscountCents).toBe(405);
    const resolved = resolveBookingTotal({ price: priced, isPremium: false, returnCode: candidate });
    expect(resolved.selected.source).toBe("RETURN_CODE");
    expect(resolved.finalTotal).toBe(Math.round((priced.total - 4.05) * 100) / 100);
  });
});

describe("une seule remise, la plus avantageuse", () => {
  const base = { originalAmount: 135, automaticFinalAmount: 135, isPremium: false };
  const returnCode = { finalAmount: 130.5, creditUsedCents: 1000 };

  it("nuit isolée ou nuit en plus plus avantageuse : retenue, code gardé (C4), aucun crédit débité", () => {
    for (const key of ["extraNightFinalAmount", "isolatedNightFinalAmount"] as const) {
      const result = selectBestBookingDiscount({ ...base, returnCode, [key]: 126 });
      expect(result.source).not.toBe("RETURN_CODE");
      expect(result.returnCodeNotUsed).toBe(true);
      expect(result.returnCodeCreditUsedCents).toBe(0);
      expect(result.finalAmount).toBe(126);
    }
  });

  it("à égalité avec la nuit en plus : l'autre offre est retenue, code gardé", () => {
    const result = selectBestBookingDiscount({ ...base, returnCode, extraNightFinalAmount: 130.5 });
    expect(result.source).toBe("EXTRA_NIGHT");
    expect(result.returnCodeNotUsed).toBe(true);
  });

  it("code retenu face à un code promo moins avantageux, sans cumul", () => {
    const coupon = { code: "TEST2", discountType: "FIXED_AMOUNT" as const, finalAmount: 133 };
    const result = selectBestBookingDiscount({ ...base, returnCode, coupon });
    expect(result.source).toBe("RETURN_CODE");
    expect(result.couponNotUsed).toBe(true);
    expect(result.finalAmount).toBe(120.5);
  });
});

// --- Bénéficiaire ----------------------------------------------------------------

const SENT_AT = new Date("2026-12-21T13:30:00.000Z");
const CODE: ReturnCodeRecord = {
  id: "rc1",
  code: "RETOUR-TEST1",
  userId: "u1",
  emailKey: "client@example.test",
  sentAt: SENT_AT,
  expiresAt: getReturnCodeExpiry(SENT_AT),
};
const OLD = { id: "ancienne", createdAt: new Date("2026-06-01T10:00:00.000Z") };

const eligibility = (overrides: Partial<Parameters<typeof checkReturnCodeEligibility>[0]> = {}) =>
  checkReturnCodeEligibility({
    code: CODE,
    ownsCode: true,
    consumingBookings: [OLD],
    used: false,
    now: new Date("2027-01-05T10:00:00.000Z"),
    serviceType: "BOARDING",
    petCount: 1,
    ...overrides,
  });

describe("bénéficiaire identifié côté serveur", () => {
  it("valable 30 jours à compter de l'envoi : avant l'expiration oui, à l'expiration non", () => {
    expect(CODE.expiresAt.toISOString()).toBe("2027-01-20T13:30:00.000Z");
    expect(eligibility({ now: new Date(CODE.expiresAt.getTime() - 1) })).toEqual({ ok: true });
    expect(eligibility({ now: CODE.expiresAt })).toEqual({ ok: false, reason: "EXPIRED" });
  });

  it("code inconnu, compte tiers, déjà utilisé", () => {
    expect(eligibility({ code: null })).toEqual({ ok: false, reason: "UNKNOWN" });
    expect(eligibility({ ownsCode: false })).toEqual({ ok: false, reason: "OTHER_CLIENT" });
    expect(eligibility({ used: true })).toEqual({ ok: false, reason: "USED" });
  });

  it("première visite : refus", () => {
    expect(eligibility({ consumingBookings: [] })).toEqual({ ok: false, reason: "FIRST_VISIT" });
  });

  it("garderie, visite et plusieurs animaux : refus", () => {
    expect(eligibility({ serviceType: "DAY_CARE" })).toEqual({ ok: false, reason: "SERVICE" });
    expect(eligibility({ serviceType: "DROP_IN" })).toEqual({ ok: false, reason: "SERVICE" });
    expect(eligibility({ petCount: 2 })).toEqual({ ok: false, reason: "PETS" });
  });

  it("réservation dans les trois mois avant l'envoi : refus", () => {
    const recent = { id: "recente", createdAt: new Date("2026-10-01T10:00:00.000Z") };
    expect(eligibility({ consumingBookings: [OLD, recent] })).toEqual({ ok: false, reason: "RECENT_BOOKING" });
    const limit = { id: "limite", createdAt: new Date("2026-09-21T13:29:59.999Z") };
    expect(eligibility({ consumingBookings: [limit] })).toEqual({ ok: true });
  });
});

describe("crédit de parrainage", () => {
  const now = new Date("2027-01-05T10:00:00.000Z");

  it("crédit disponible qui expire le premier ; expiré ou épuisé ignoré", () => {
    const credits = [
      { couponId: "tard", remainingCents: 1000, expiresAt: new Date("2027-03-01T00:00:00.000Z") },
      { couponId: "tot", remainingCents: 500, expiresAt: new Date("2027-02-01T00:00:00.000Z") },
      { couponId: "expire", remainingCents: 1000, expiresAt: new Date("2027-01-01T00:00:00.000Z") },
      { couponId: "vide", remainingCents: 0, expiresAt: new Date("2027-01-15T00:00:00.000Z") },
    ];
    expect(pickReturnCodeCredit(credits, now)?.couponId).toBe("tot");
    expect(pickReturnCodeCredit([credits[2], credits[3]], now)).toBeNull();
  });
});

// --- Base simulée --------------------------------------------------------------

type MemoryBooking = FirstBookingHistoryEntry & { clientId: string };

function booking(id: string, clientId: string, overrides: Partial<MemoryBooking> = {}): MemoryBooking {
  return {
    id,
    clientId,
    createdAt: new Date("2027-01-05T10:00:00.000Z"),
    status: "PENDING",
    cancellationOrigin: null,
    depositPaid: false,
    discountSource: "RETURN_CODE",
    firstBookingConflictAt: null,
    payment: { status: "PROCESSING", stripePaymentId: `pi_${id}`, paymentMethod: "card" },
    ...overrides,
  };
}

const pastStay = (clientId: string) => booking("ancienne", clientId, {
  createdAt: new Date("2026-06-01T10:00:00.000Z"),
  status: "COMPLETED",
  depositPaid: true,
  discountSource: "NONE",
});

const NOW = new Date("2027-01-05T10:00:00.000Z");
const CREDIT_EXPIRY = new Date("2027-02-14T10:00:00.000Z");

function memoryRepository(users: ReturnCodeIdentity[], bookings: MemoryBooking[], codes: ReturnCodeRecord[] = [CODE]) {
  // Clés uniques emailKey, returnCodeId et bookingId, comme en base.
  const uses = new Map<string, {
    emailKey: string; userId: string; returnCodeId: string; bookingId: string;
    codeDiscountCents: number; creditCouponId: string | null; creditUsedCents: number;
  }>();
  const coupons = new Map([["parrain1", { ownerId: "u1", remainingCents: 1000, expiresAt: CREDIT_EXPIRY }]]);
  let writes = 0;
  const linked = (a: ReturnCodeIdentity, b: ReturnCodeIdentity) =>
    a.id === b.id || a.email.trim().toLowerCase() === b.email.trim().toLowerCase() || (Boolean(a.phone) && a.phone === b.phone);
  const repository: ReturnCodeRepository = {
    findUser: async (userId) => users.find((user) => user.id === userId) ?? null,
    findCode: async (code) => codes.find((entry) => entry.code === code) ?? null,
    loadHistory: async (user) => bookings.filter((entry) => {
      const owner = users.find((candidate) => candidate.id === entry.clientId);
      return owner ? linked(owner, user) : false;
    }),
    findUseByBooking: async (bookingId) => {
      const use = [...uses.values()].find((entry) => entry.bookingId === bookingId);
      return use ? { ...use, booking: bookings.find((entry) => entry.id === bookingId) ?? null } : null;
    },
    findUse: async (emailKey) => {
      const use = uses.get(emailKey);
      if (!use) return null;
      return { ...use, booking: bookings.find((entry) => entry.id === use.bookingId) ?? null };
    },
    listCredits: async (userId) => [...coupons.entries()]
      .filter(([, coupon]) => coupon.ownerId === userId)
      .map(([couponId, coupon]) => ({ couponId, remainingCents: coupon.remainingCents, expiresAt: coupon.expiresAt })),
    createUse: async (input) => {
      if ([...uses.values()].some((use) => use.bookingId === input.bookingId)) return "BOOKING_RECORDED";
      if (uses.has(input.emailKey) || [...uses.values()].some((use) => use.returnCodeId === input.returnCodeId)) return "TAKEN";
      uses.set(input.emailKey, input);
      writes += 1;
      return "CREATED";
    },
    deleteUse: async (bookingId) => {
      let deleted = false;
      for (const [key, use] of uses) {
        if (use.bookingId === bookingId) {
          uses.delete(key);
          writes += 1;
          deleted = true;
        }
      }
      return deleted;
    },
    debitCredit: async ({ couponId, usedCents, now }) => {
      const coupon = coupons.get(couponId);
      if (!coupon || now >= coupon.expiresAt || coupon.remainingCents < usedCents) return false;
      coupon.remainingCents -= usedCents;
      writes += 1;
      return true;
    },
    restoreCredit: async ({ couponId, cents }) => {
      const coupon = coupons.get(couponId);
      if (coupon) coupon.remainingCents += cents;
      writes += 1;
    },
  };
  return { repository, uses, coupons, writes: () => writes };
}

const CLIENT = { id: "u1", email: "client@example.test", phone: null };

async function planFor(repository: ReturnCodeRepository, userId = "u1", nightPrice = 45, species = "DOG", longStay = false) {
  const quote = await quoteReturnCode({
    userId,
    code: " retour-test1 ",
    now: NOW,
    serviceType: "BOARDING",
    pets: [{ species }],
    price: {
      priceBeforeDiscounts: nightPrice,
      total: longStay ? nightPrice * 0.9 : nightPrice,
      lastMinuteFee: 0,
      gridDiscount: { source: longStay ? "LONG_STAY" : "NONE" },
    },
    withCredit: true,
  }, repository);
  if (!quote.ok) throw new Error(quote.reason);
  return quote.plan;
}

describe("validation : rien n'est écrit", () => {
  it("simulation et création de la demande", async () => {
    const memory = memoryRepository([CLIENT], [pastStay("u1")]);
    const check = await checkReturnCode({ userId: "u1", code: "retour-test1", now: NOW, withCredit: true }, memory.repository);
    expect(check.ok).toBe(true);
    const plan = await planFor(memory.repository);
    expect(plan.codeDiscountCents).toBe(450);
    expect(plan.creditUsedCents).toBe(1000);
    expect(plan.creditRemainingCents).toBe(0);
    expect(plan.codeExpiresAt).toBe("2027-01-20T13:30:00.000Z");
    expect(memory.writes()).toBe(0);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(1000);
  });

  it("crédit lu seulement si le parrainage est actif", async () => {
    const memory = memoryRepository([CLIENT], [pastStay("u1")]);
    const check = await checkReturnCode({ userId: "u1", code: "RETOUR-TEST1", now: NOW, withCredit: false }, memory.repository);
    expect(check.ok && check.credit).toBeNull();
  });

  it("compte tiers : le code d'un autre client est refusé", async () => {
    const other = { id: "u2", email: "autre@example.test", phone: null };
    const memory = memoryRepository([CLIENT, other], [pastStay("u1"), booking("ancienne-2", "u2", { status: "COMPLETED", createdAt: OLD.createdAt })]);
    await expect(checkReturnCode({ userId: "u2", code: "RETOUR-TEST1", now: NOW, withCredit: true }, memory.repository))
      .resolves.toEqual({ ok: false, reason: "OTHER_CLIENT" });
  });
});

describe("consommation unique du code et du crédit", () => {
  it("deux onglets : une seule demande obtient le code, le crédit est débité une fois", async () => {
    const bookings = [pastStay("u1"), booking("onglet-1", "u1"), booking("onglet-2", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan = await planFor(memory.repository);
    const results = await Promise.all([
      consumeReturnCode({ id: "onglet-1", clientId: "u1", plan }, NOW, memory.repository),
      consumeReturnCode({ id: "onglet-2", clientId: "u1", plan }, NOW, memory.repository),
    ]);
    expect(results.filter((result) => result === "CONSUMED")).toHaveLength(1);
    expect(results.filter((result) => result === "CONFLICT")).toHaveLength(1);
    expect(memory.uses.size).toBe(1);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(0);
  });

  it("compte créé après une simulation sans compte : même e-mail normalisé, code déjà utilisé", async () => {
    const guest = { id: "u1", email: "  Client@Example.TEST ", phone: null };
    const account = { id: "compte", email: "client@example.test", phone: null };
    const bookings = [pastStay("u1"), booking("invite-1", "u1")];
    const memory = memoryRepository([guest, account], bookings);
    memory.repository.loadHistory = async (user) => bookings.filter((entry) => entry.clientId === user.id || user.id === "compte");
    const plan = await planFor(memory.repository);
    await expect(consumeReturnCode({ id: "invite-1", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    expect([...memory.uses.keys()]).toEqual(["client@example.test"]);
    await expect(checkReturnCode({ userId: "compte", code: "RETOUR-TEST1", now: NOW, withCredit: true }, memory.repository))
      .resolves.toEqual({ ok: false, reason: "USED" });
    bookings.push(booking("compte-1", "compte"));
    await expect(consumeReturnCode({ id: "compte-1", clientId: "compte", plan }, NOW, memory.repository)).resolves.toBe("CONFLICT");
  });

  it("retour de paiement répété : rien de plus n'est débité", async () => {
    const bookings = [pastStay("u1"), booking("demande", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    memory.coupons.get("parrain1")!.remainingCents = 2000;
    const plan = await planFor(memory.repository);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    }
    // Nuit à 45 € sans remise initiale : 10,50 € de crédit utilisés, une seule fois.
    expect(plan.creditUsedCents).toBe(1050);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(950);
    expect(memory.writes()).toBe(2);
  });

  it("échec définitif (crédit plus disponible) : ni code ni crédit consommés", async () => {
    const bookings = [pastStay("u1"), booking("demande", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan = await planFor(memory.repository);
    memory.coupons.get("parrain1")!.remainingCents = 300;
    await expect(isReturnCodePlanAvailable({ id: "demande", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe(false);
    await expect(consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONFLICT");
    expect(memory.uses.size).toBe(0);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(300);
  });

  it("demande refusée avant acceptation : code et crédit repris par la suivante", async () => {
    const bookings = [pastStay("u1"), booking("premiere", "u1"), booking("seconde", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan = await planFor(memory.repository);
    await expect(consumeReturnCode({ id: "premiere", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    await expect(isReturnCodePlanAvailable({ id: "seconde", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe(false);
    bookings[1].status = "CANCELLED";
    bookings[1].cancellationOrigin = "TEAM";
    await expect(isReturnCodePlanAvailable({ id: "seconde", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe(true);
    await expect(consumeReturnCode({ id: "seconde", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    expect(memory.uses.get("client@example.test")?.bookingId).toBe("seconde");
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(0);
  });

  it.each([
    ["CANCELLED", "TEAM"],
    ["EXPIRED", null],
  ] as const)("demande terminée (%s) : crédit rendu une seule fois, même code expiré", async (status, origin) => {
    const bookings = [pastStay("u1"), booking("demande", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan = await planFor(memory.repository);
    await consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository);
    const release = () => releaseReturnCodeUse({ id: "demande", clientId: "u1" }, memory.repository);
    // En attente ou acceptée : rien n'est rendu.
    await expect(release()).resolves.toBe(false);
    bookings[1].status = status;
    bookings[1].cancellationOrigin = origin;
    await expect(release()).resolves.toBe(true);
    await expect(release()).resolves.toBe(false);
    expect(memory.uses.size).toBe(0);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(1000);
  });

  it("suppression par l'équipe : une demande en attente rend son crédit, une garde terminée non", async () => {
    const bookings = [pastStay("u1"), booking("demande", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan = await planFor(memory.repository);
    await consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository);
    const release = () => releaseReturnCodeUse({ id: "demande", clientId: "u1" }, memory.repository, { deleting: true });
    bookings[1].status = "COMPLETED";
    await expect(release()).resolves.toBe(false);
    bookings[1].status = "PENDING";
    await expect(release()).resolves.toBe(true);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(1000);
  });

  it("e-mail changé depuis : le crédit est tout de même rendu", async () => {
    const bookings = [pastStay("u1"), booking("demande", "u1")];
    const users = [{ ...CLIENT }];
    const memory = memoryRepository(users, bookings);
    const plan = await planFor(memory.repository);
    await consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository);
    users[0].email = "nouvelle-adresse@example.test";
    await expect(consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    await expect(releaseReturnCodeUse({ id: "demande", clientId: "u1" }, memory.repository, { deleting: true })).resolves.toBe(true);
    expect(memory.uses.size).toBe(0);
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(1000);
  });

  it("reliquat gardé avec son échéance initiale", async () => {
    const bookings = [pastStay("u1"), booking("demande", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan: ReturnCodePlan = { ...(await planFor(memory.repository)), creditUsedCents: 645, creditRemainingCents: 355 };
    await expect(consumeReturnCode({ id: "demande", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    const coupon = memory.coupons.get("parrain1");
    expect(coupon?.remainingCents).toBe(355);
    expect(coupon?.expiresAt).toEqual(CREDIT_EXPIRY);
  });
});

describe("plancher de 30 € : reste perdu, jamais reporté", () => {
  it("chat au plancher : code consommé, reste perdu, crédit non débité, code refusé ensuite", async () => {
    const bookings = [pastStay("u1"), booking("chat", "u1"), booking("suivante", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    const plan = await planFor(memory.repository, "u1", 35, "CAT", true);
    expect(plan.codeDiscountCents).toBe(150);
    expect(plan.codeDiscountLostCents).toBe(165);
    expect(plan.creditUsedCents).toBe(0);
    expect(plan.creditCouponId).toBeNull();
    await expect(consumeReturnCode({ id: "chat", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    // Crédit non utilisé à cause du plancher : pas débité par ce code.
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(1000);
    // Le reste de remise n'est pas reporté sur une autre réservation.
    await expect(checkReturnCode({ userId: "u1", code: "RETOUR-TEST1", now: NOW, withCredit: true }, memory.repository))
      .resolves.toEqual({ ok: false, reason: "USED" });
    await expect(consumeReturnCode({ id: "suivante", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONFLICT");
  });

  it("chien au plancher : crédit utilisé jusqu'à 30 € seulement, le reste n'est pas reporté sur une autre nuit", async () => {
    const bookings = [pastStay("u1"), booking("chien", "u1")];
    const memory = memoryRepository([CLIENT], bookings);
    memory.coupons.get("parrain1")!.remainingCents = 2000;
    const plan = await planFor(memory.repository, "u1", 135, "DOG", true);
    // 45 € → 40,50 € → 36,45 € → 30 € : 6,45 € de crédit sur cette nuit seulement.
    expect(plan.codeDiscountCents).toBe(405);
    expect(plan.codeDiscountLostCents).toBe(0);
    expect(plan.creditUsedCents).toBe(645);
    expect(plan.creditRemainingCents).toBe(1355);
    await expect(consumeReturnCode({ id: "chien", clientId: "u1", plan }, NOW, memory.repository)).resolves.toBe("CONSUMED");
    expect(memory.coupons.get("parrain1")?.remainingCents).toBe(1355);
  });
});

describe("réglage CODE_RETOUR_ACTIF", () => {
  it("absent ou autre que « true » : désactivé", () => {
    expect(isReturnCodeEnabled({})).toBe(false);
    expect(isReturnCodeEnabled({ CODE_RETOUR_ACTIF: "" })).toBe(false);
    expect(isReturnCodeEnabled({ CODE_RETOUR_ACTIF: "1" })).toBe(false);
    expect(isReturnCodeEnabled({ CODE_RETOUR_ACTIF: "TRUE" })).toBe(false);
    expect(isReturnCodeEnabled({ CODE_RETOUR_ACTIF: "true" })).toBe(true);
  });

  it("désactivé : prix strictement inchangé", () => {
    for (const endDate of ["2027-03-02", "2027-03-16"]) {
      const priced = calculateBookingPrice({
        serviceType: "BOARDING",
        pets: [{ id: "a", species: "DOG", age: 5 }],
        startDate: "2027-03-01",
        endDate,
        startTime: "10:00",
        endTime: "10:00",
        requestedAt: new Date("2027-01-01T09:00:00.000Z"),
      });
      const before = resolveBookingTotal({ price: priced, isPremium: false });
      const off = resolveBookingTotal({
        price: priced,
        isPremium: false,
        returnCode: isReturnCodeEnabled({}) ? getReturnCodeCandidate({ price: priced, species: "DOG", creditCents: 0 }) : null,
      });
      expect(off).toEqual(before);
      expect(off.selected.returnCodeNotUsed).toBe(false);
      expect(off.selected.returnCodeCreditUsedCents).toBe(0);
    }
  });

  it("désactivé : le tunnel et les routes n'ajoutent rien", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    expect(read("src/app/(site)/booking/layout.tsx")).toMatch(/isReturnCodeEnabled\(\)/);
    expect(read("src/app/api/code-retour/route.ts")).toMatch(/isReturnCodeEnabled\(\)[\s\S]*404/);
    expect(read("src/app/api/bookings/route.ts")).toMatch(/isReturnCodeEnabled\(\)/);
    // Paiement : une demande déjà remisée reste contrôlée, réglage coupé ou non.
    expect(read("src/app/api/stripe/checkout/route.ts")).not.toMatch(/isReturnCodeEnabled\(\)/);
    expect(read("src/app/api/stripe/webhook/route.ts")).toMatch(/isReturnCodeEnabled\(\)/);
  });

  it("refus sans détail : la route ne renvoie pas la raison", () => {
    const route = readFileSync(join(process.cwd(), "src/app/api/code-retour/route.ts"), "utf8");
    expect(route).toContain('"REFUSED"');
    expect(route).not.toMatch(/reason/);
  });
});

describe("base : clés uniques et migration additive", () => {
  const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8");

  it("clé unique sur l'e-mail normalisé, le code et la réservation", () => {
    const model = schema.slice(schema.indexOf("model ReturnCodeUse"));
    expect(model).toMatch(/emailKey\s+String\s+@unique/);
    expect(model).toMatch(/returnCodeId\s+String\s+@unique/);
    expect(model).toMatch(/bookingId\s+String\s+@unique/);
  });

  it("migration additive avec retour arrière", () => {
    const root = join(process.cwd(), "prisma/migrations");
    const name = readdirSync(root).find((entry) => entry.endsWith("_add_return_code"));
    expect(name).toBeDefined();
    const dir = join(root, name!);
    const sql = readFileSync(join(dir, "migration.sql"), "utf8");
    expect(sql).not.toMatch(/DROP|TRUNCATE|DELETE FROM|ALTER COLUMN/);
    expect(sql).toContain("ADD VALUE IF NOT EXISTS 'RETURN_CODE'");
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "returnCodePlan"');
    expect(readFileSync(join(dir, "down.sql"), "utf8")).toContain('DROP TABLE IF EXISTS "ReturnCodeUse"');
  });
});

describe("textes", () => {
  it("mêmes clés dans les quatre langues, sans tiret long ni demi-tiret", () => {
    const keys = Object.keys(RETURN_CODE_TEXTS.fr).sort();
    for (const locale of ["en", "es", "de"] as const) {
      expect(Object.keys(RETURN_CODE_TEXTS[locale]).sort()).toEqual(keys);
    }
    for (const texts of Object.values(RETURN_CODE_TEXTS)) {
      for (const text of Object.values(texts)) expect(text).not.toMatch(/[\u2014\u2013]/);
    }
    expect(RETURN_CODE_NAME).not.toMatch(/[\u2014\u2013]/);
  });

  it("C2 et C4 : variables conservées, échéance à l'heure de Paris, sans arrondi à minuit", () => {
    const expiration = "2027-01-20T13:30:00.000Z";
    // Espaces insécables du formatage remplacés pour la lecture.
    const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
    const formatReturnCodeDeadline = (value: string, locale: "fr" | "en" | "es" | "de") => plain(formatDeadline(value, locale));
    const returnCodePrice = (cents: number, locale: "fr") => plain(formatPrice(cents, locale));
    expect(formatReturnCodeDeadline(expiration, "fr")).toBe("20 janvier 2027 à 14 h 30 (Paris)");
    expect(formatReturnCodeDeadline(expiration, "en")).toBe("20 January 2027 at 2:30 pm (Paris time)");
    expect(formatReturnCodeDeadline(expiration, "es")).toBe("20 de enero de 2027 a las 14:30 (hora de París)");
    expect(formatReturnCodeDeadline(expiration, "de")).toBe("20. Januar 2027 um 14:30 Uhr (Pariser Zeit)");
    expect(formatReturnCodeDeadline("2027-07-20T22:05:00.000Z", "fr")).toBe("21 juillet 2027 à 0 h 05 (Paris)");
    expect(plain(getReturnCodeText("fr", "c2", {
      utilise: returnCodePrice(645, "fr"),
      reste: returnCodePrice(355, "fr"),
      expiration: formatReturnCodeDeadline(expiration, "fr"),
    }))).toBe("Crédit utilisé : 6,45 €. Il vous reste 3,55 € jusqu’au 20 janvier 2027 à 14 h 30 (Paris).");
    expect(plain(getReturnCodeText("es", "c4", { expiration: formatReturnCodeDeadline(expiration, "es") })))
      .toBe("La oferta aplicada es más ventajosa. Su código sigue disponible hasta el 20 de enero de 2027 a las 14:30 (hora de París).");
  });
});
