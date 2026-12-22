import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import { getCouponRefusal } from "@/lib/coupon-pricing";
import {
  checkReferralAttachment,
  generateReferralCode,
  getReferralCreditValidUntil,
  getReferralEligibleCents,
  getReferralExpiry,
  getReferralFinalAmount,
  getReferrerStatus,
  isReferralEnabled,
  isReferralExpired,
  meetsReferralThreshold,
  normalizeReferralCode,
  REFERRAL_AMOUNT,
  shouldCreditReferrer,
} from "@/lib/parrainage";
import {
  attachReferralCode,
  creditReferralAfterEvent,
  creditReferralForBooking,
  getRefereeOffer,
  listReferrals,
  type ReferralCreditCandidate,
  type ReferralCreditInput,
  type ReferralCreditRepository,
} from "@/lib/parrainage-server";
import { REFERRAL_TEXTS, getReferralText } from "@/lib/parrainage-texts";
import { calculateBookingPrice } from "@/lib/pricing";

// Parrainage : seuil strict hors options et suppléments, refus (propre code,
// double attribution), crédit unique quel que soit l'ordre des événements,
// échéance de chaque avantage, non-cumul, réglage coupé. Données fictives,
// base simulée en mémoire, aucun réseau.

const ISSUED = new Date("2027-01-10T10:00:00.000Z");
const EXPIRY = getReferralExpiry(ISSUED);
const JUST_BEFORE = new Date(EXPIRY.getTime() - 1);

const price = (priceBeforeDiscounts: number, supplements = 0, durationExtra = 0) => ({
  priceBeforeDiscounts, supplements, durationExtra,
});

describe("seuil : strictement plus de 40 €, hors options et suppléments, avant remise", () => {
  it("40,00 € refusé, 40,01 € accepté", () => {
    expect(meetsReferralThreshold(price(40))).toBe(false);
    expect(meetsReferralThreshold(price(40.01))).toBe(true);
  });

  it("40 € de garde plus un supplément : toujours refusé", () => {
    expect(meetsReferralThreshold(price(45, 5))).toBe(false);
    expect(meetsReferralThreshold(price(50, 0, 10))).toBe(false);
    expect(getReferralEligibleCents(price(45, 5))).toBe(4000);
  });

  it("40,01 € de garde plus un supplément : accepté", () => {
    expect(meetsReferralThreshold(price(45.01, 5))).toBe(true);
  });

  it("prix réels : garderie chiot 40 € dont 5 € de supplément refusée, pension adulte 45 € acceptée", () => {
    const now = new Date("2027-03-01T09:00:00.000Z");
    const dayCarePuppy = calculateBookingPrice({
      serviceType: "DAY_CARE", pets: [{ id: "p", species: "DOG", age: 0, birthDate: "2026-12-01" }],
      startDate: "2027-04-10", endDate: "2027-04-10", startTime: "09:00", endTime: "17:00", requestedAt: now,
    });
    expect(dayCarePuppy.priceBeforeDiscounts).toBe(40);
    expect(dayCarePuppy.supplements).toBe(5);
    expect(getReferralFinalAmount({ active: true, price: dayCarePuppy })).toBeNull();

    const boarding = calculateBookingPrice({
      serviceType: "BOARDING", pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-04-10", endDate: "2027-04-11", startTime: "09:00", endTime: "09:00", requestedAt: now,
    });
    expect(boarding.supplements).toBe(0);
    expect(getReferralFinalAmount({ active: true, price: boarding })).toBe(35);
  });

  it("le supplément de dernière minute ne compte pas dans le seuil", () => {
    const now = new Date("2027-04-10T00:00:00.000Z");
    const lastMinute = calculateBookingPrice({
      serviceType: "DAY_CARE", pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-04-10", endDate: "2027-04-10", startTime: "09:00", endTime: "17:00", requestedAt: now,
    });
    expect(lastMinute.lastMinuteFee).toBe(10);
    expect(lastMinute.total).toBe(45);
    expect(getReferralFinalAmount({ active: true, price: lastMinute })).toBeNull();
  });

  it("avantage inactif : aucun candidat", () => {
    expect(getReferralFinalAmount({ active: false, price: price(80) })).toBeNull();
    expect(getReferralFinalAmount({ active: true, price: price(80) })).toBe(70);
  });
});

describe("une seule remise, la plus avantageuse", () => {
  const base = { originalAmount: 60, automaticFinalAmount: 60, isPremium: false };

  it("parrainage retenu s'il donne le total le plus bas", () => {
    const result = selectBestBookingDiscount({ ...base, referralFinalAmount: 50 });
    expect(result.source).toBe("REFERRAL");
    expect(result.finalAmount).toBe(50);
    expect(result.discountAmount).toBe(REFERRAL_AMOUNT);
  });

  it("un code plus avantageux l'emporte ; à égalité le parrainage passe et le code reste intact", () => {
    const coupon = { code: "TEST20", discountType: "FIXED_AMOUNT" as const, finalAmount: 40 };
    expect(selectBestBookingDiscount({ ...base, referralFinalAmount: 50, coupon }).source).toBe("COUPON");
    const tie = { ...coupon, finalAmount: 50 };
    const tied = selectBestBookingDiscount({ ...base, referralFinalAmount: 50, coupon: tie });
    expect(tied.source).toBe("REFERRAL");
    expect(tied.couponNotUsed).toBe(true);
  });

  it("crédit du parrain non retenu : le code n'est pas appliqué, il reste intact", () => {
    const credit = { code: "PARRAIN-ABCDEF", discountType: "FIXED_AMOUNT" as const, finalAmount: 50 };
    const result = selectBestBookingDiscount({ ...base, automaticFinalAmount: 48, automaticSource: "LONG_STAY", coupon: credit });
    expect(result.source).toBe("LONG_STAY");
    expect(result.appliedCouponCode).toBeNull();
    expect(result.couponNotUsed).toBe(true);
  });

  it("dernière minute ajoutée une seule fois, après la remise", () => {
    const now = new Date("2027-04-10T00:00:00.000Z");
    const priced = calculateBookingPrice({
      serviceType: "BOARDING", pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-04-10", endDate: "2027-04-11", startTime: "09:00", endTime: "09:00", requestedAt: now,
    });
    const referralFinalAmount = getReferralFinalAmount({ active: true, price: priced });
    const resolved = resolveBookingTotal({ price: priced, isPremium: false, referralFinalAmount });
    expect(resolved.selected.source).toBe("REFERRAL");
    expect(resolved.finalTotal).toBe(45 - 10 + 10);
  });
});

describe("réglage PARRAINAGE_ACTIF", () => {
  it("absent ou autre que « true » : désactivé", () => {
    expect(isReferralEnabled({})).toBe(false);
    expect(isReferralEnabled({ PARRAINAGE_ACTIF: "" })).toBe(false);
    expect(isReferralEnabled({ PARRAINAGE_ACTIF: "1" })).toBe(false);
    expect(isReferralEnabled({ PARRAINAGE_ACTIF: "true" })).toBe(true);
  });

  it("désactivé : prix strictement inchangé", () => {
    const now = new Date("2027-03-01T09:00:00.000Z");
    const priced = calculateBookingPrice({
      serviceType: "BOARDING", pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-04-10", endDate: "2027-04-17", startTime: "09:00", endTime: "09:00", requestedAt: now,
    });
    const before = resolveBookingTotal({ price: priced, isPremium: false });
    const off = resolveBookingTotal({
      price: priced,
      isPremium: false,
      referralFinalAmount: getReferralFinalAmount({ active: false, price: priced }),
    });
    expect(off).toEqual(before);
  });

  it("désactivé : aucun crédit, aucune lecture de la base", async () => {
    const previous = process.env.PARRAINAGE_ACTIF;
    delete process.env.PARRAINAGE_ACTIF;
    try {
      const db = new Proxy({}, { get: () => { throw new Error("base lue"); } });
      await expect(creditReferralAfterEvent("booking-1", db as never)).resolves.toBe(false);
    } finally {
      if (previous !== undefined) process.env.PARRAINAGE_ACTIF = previous;
    }
  });
});

describe("rattachement d'un code", () => {
  it("refus : code inconnu, propre code, déjà parrainé, première garde consommée", () => {
    const ok = { codeOwnerId: "u-parrain", refereeIdentityIds: ["u-filleul"], refereeAlreadyReferred: false, refereeHasFirstRight: true };
    expect(checkReferralAttachment(ok)).toBeNull();
    expect(checkReferralAttachment({ ...ok, codeOwnerId: null })).toBe("INVALID");
    expect(checkReferralAttachment({ ...ok, codeOwnerId: "u-filleul" })).toBe("OWN_CODE");
    // Second compte du même client (même e-mail ou téléphone).
    expect(checkReferralAttachment({ ...ok, refereeIdentityIds: ["u-filleul", "u-parrain"] })).toBe("OWN_CODE");
    expect(checkReferralAttachment({ ...ok, refereeAlreadyReferred: true })).toBe("ALREADY_REFERRED");
    expect(checkReferralAttachment({ ...ok, refereeHasFirstRight: false })).toBe("NOT_FIRST");
  });

  it("code lisible, saisie normalisée", () => {
    const code = generateReferralCode(() => 0.5);
    expect(code).toMatch(/^PATTE-[A-HJKMNP-Z2-9]{6}$/);
    expect(normalizeReferralCode(" patte-ab cd ")).toBe("PATTE-ABCD");
  });

  type Row = { id: string; code: string; referrerId: string; refereeId: string; createdAt: Date; expiresAt: Date };

  function fakeDb(options: { codes: Record<string, string>; referrals?: Row[]; raceOnCreate?: boolean }) {
    const referrals = [...(options.referrals ?? [])];
    const users = ["u-parrain", "u-filleul", "u-autre"].map((id) => ({ id, email: `${id}@example.test`, phone: null }));
    return {
      referrals,
      db: {
        referralCode: {
          findUnique: async ({ where }: { where: { code: string } }) => (
            options.codes[where.code] ? { userId: options.codes[where.code] } : null
          ),
        },
        user: {
          findUnique: async ({ where }: { where: { id: string } }) => users.find((user) => user.id === where.id) ?? null,
          findMany: async ({ where }: { where: { email?: { equals: string } } }) => (
            users.filter((user) => !where.email || user.email === where.email.equals).map(({ id }) => ({ id }))
          ),
        },
        booking: { findMany: async () => [] },
        referral: {
          findUnique: async ({ where }: { where: { refereeId: string } }) => (
            referrals.find((row) => row.refereeId === where.refereeId) ?? null
          ),
          create: async ({ data }: { data: Omit<Row, "id"> }) => {
            if (options.raceOnCreate || referrals.some((row) => row.refereeId === data.refereeId)) {
              const { Prisma } = await import("@prisma/client");
              throw new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "test" });
            }
            const row = { id: `r-${referrals.length + 1}`, ...data };
            referrals.push(row);
            return row;
          },
        },
      },
    };
  }

  it("rattachement accepté : échéance à 90 jours de l'émission", async () => {
    const { db, referrals } = fakeDb({ codes: { "PATTE-AAAAAA": "u-parrain" } });
    const result = await attachReferralCode({ userId: "u-filleul", code: "patte-aaaaaa", now: ISSUED }, db as never);
    expect(result).toEqual({ ok: true, expiresAt: EXPIRY });
    expect(referrals).toHaveLength(1);
  });

  it("propre code refusé", async () => {
    const { db } = fakeDb({ codes: { "PATTE-AAAAAA": "u-filleul" } });
    await expect(attachReferralCode({ userId: "u-filleul", code: "PATTE-AAAAAA", now: ISSUED }, db as never))
      .resolves.toEqual({ ok: false, reason: "OWN_CODE" });
  });

  it("double attribution refusée, y compris deux saisies simultanées", async () => {
    const existing: Row = { id: "r-1", code: "PATTE-AAAAAA", referrerId: "u-parrain", refereeId: "u-filleul", createdAt: ISSUED, expiresAt: EXPIRY };
    const { db } = fakeDb({ codes: { "PATTE-BBBBBB": "u-autre" }, referrals: [existing] });
    await expect(attachReferralCode({ userId: "u-filleul", code: "PATTE-BBBBBB", now: ISSUED }, db as never))
      .resolves.toEqual({ ok: false, reason: "ALREADY_REFERRED" });

    const raced = fakeDb({ codes: { "PATTE-BBBBBB": "u-autre" }, raceOnCreate: true });
    await expect(attachReferralCode({ userId: "u-filleul", code: "PATTE-BBBBBB", now: ISSUED }, raced.db as never))
      .resolves.toEqual({ ok: false, reason: "ALREADY_REFERRED" });
  });

  it("code inconnu refusé", async () => {
    const { db } = fakeDb({ codes: {} });
    await expect(attachReferralCode({ userId: "u-filleul", code: "PATTE-ZZZZZZ", now: ISSUED }, db as never))
      .resolves.toEqual({ ok: false, reason: "INVALID" });
  });

  it("avantage du filleul : actif juste avant l'échéance, expiré à l'instant exact", async () => {
    const existing: Row = { id: "r-1", code: "PATTE-AAAAAA", referrerId: "u-parrain", refereeId: "u-filleul", createdAt: ISSUED, expiresAt: EXPIRY };
    const { db } = fakeDb({ codes: {}, referrals: [existing] });
    await expect(getRefereeOffer("u-filleul", JUST_BEFORE, db as never)).resolves.toMatchObject({ active: true });
    await expect(getRefereeOffer("u-filleul", EXPIRY, db as never)).resolves.toMatchObject({ active: false, reason: "EXPIRED" });
  });
});

describe("crédit du parrain : une seule fois, garde réalisée et payée", () => {
  type Booking = ReferralCreditCandidate["booking"];

  function memoryRepository(booking: Booking) {
    const state = { booking, creditedAt: null as Date | null, ledger: new Map<string, ReferralCreditInput>() };
    const repository: ReferralCreditRepository = {
      async findCandidate() {
        return { referralId: "r-1", referrerId: "u-parrain", referrerEmail: "parrain@example.test", creditedAt: state.creditedAt, booking: state.booking };
      },
      async hasCredit(bookingId) {
        return state.ledger.has(`${bookingId}:REFERRAL_CREDIT`);
      },
      async createCredit(input) {
        // Clé unique (bookingId, type) du registre de fidélité.
        await Promise.resolve();
        const key = `${input.bookingId}:REFERRAL_CREDIT`;
        if (state.ledger.has(key)) return false;
        state.ledger.set(key, input);
        state.creditedAt = input.issuedAt;
        return true;
      },
    };
    return { state, repository };
  }

  const paid = { status: "SUCCEEDED" };

  it("événements répétés : un seul crédit", async () => {
    const { state, repository } = memoryRepository({ status: "COMPLETED", payment: paid, installments: [] });
    const results = [];
    for (let index = 0; index < 4; index += 1) results.push(await creditReferralForBooking("b-1", repository, ISSUED));
    expect(results).toEqual([true, false, false, false]);
    expect(state.ledger.size).toBe(1);
  });

  it("événements simultanés : la clé unique ne laisse passer qu'un crédit", async () => {
    const { state, repository } = memoryRepository({ status: "COMPLETED", payment: paid, installments: [] });
    const racing: ReferralCreditRepository = { ...repository, hasCredit: async () => false, findCandidate: async () => ({ ...(await repository.findCandidate("b-1"))!, creditedAt: null }) };
    const results = await Promise.all([1, 2, 3].map(() => creditReferralForBooking("b-1", racing, ISSUED)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(state.ledger.size).toBe(1);
  });

  it("dans le désordre : rien avant la fin de garde et le paiement complet", async () => {
    const { state, repository } = memoryRepository({ status: "CONFIRMED", payment: { status: "PROCESSING" }, installments: [{ status: "SCHEDULED" }] });
    expect(await creditReferralForBooking("b-1", repository, ISSUED)).toBe(false);
    state.booking = { status: "COMPLETED", payment: { status: "PROCESSING" }, installments: [{ status: "SCHEDULED" }] };
    expect(await creditReferralForBooking("b-1", repository, ISSUED)).toBe(false);
    state.booking = { status: "COMPLETED", payment: paid, installments: [{ status: "SCHEDULED" }] };
    expect(await creditReferralForBooking("b-1", repository, ISSUED)).toBe(false);
    state.booking = { status: "COMPLETED", payment: paid, installments: [{ status: "SUCCEEDED" }] };
    expect(await creditReferralForBooking("b-1", repository, ISSUED)).toBe(true);
    expect(await creditReferralForBooking("b-1", repository, ISSUED)).toBe(false);
    expect(state.ledger.size).toBe(1);
  });

  it("garde annulée : aucun crédit", async () => {
    for (const status of ["CANCELLING", "CANCELLED", "EXPIRED"]) {
      const { state, repository } = memoryRepository({ status, payment: { status: "REFUNDED" }, installments: [] });
      expect(await creditReferralForBooking("b-1", repository, ISSUED)).toBe(false);
      expect(state.ledger.size).toBe(0);
    }
    expect(shouldCreditReferrer({ status: "CANCELLED", payment: paid, installments: [] })).toBe(false);
  });

  it("crédit de 10 €, valable 90 jours à partir de sa propre émission", async () => {
    const { state, repository } = memoryRepository({ status: "COMPLETED", payment: paid, installments: [] });
    await creditReferralForBooking("b-1", repository, ISSUED, () => 0);
    const credit = [...state.ledger.values()][0];
    expect(credit.amount).toBe(10);
    expect(credit.code).toMatch(/^PARRAIN-/);
    expect(credit.validUntil).toEqual(JUST_BEFORE);
  });

  it("code de crédit : accepté juste avant l'échéance, refusé à l'instant exact", () => {
    const coupon = {
      code: "PARRAIN-AAAAAA", isActive: true, validFrom: null, validUntil: getReferralCreditValidUntil(ISSUED),
      maxUses: 1, currentUses: 0, minAmount: null, restrictedTo: ["parrain@example.test"], applicableServices: [],
      discountType: "FIXED_AMOUNT" as const, discountValue: 10,
    };
    const context = { userEmail: "parrain@example.test", priceBeforeDiscounts: 50 };
    expect(getCouponRefusal(coupon, { ...context, now: JUST_BEFORE })).toBeNull();
    expect(getCouponRefusal(coupon, { ...context, now: EXPIRY })).toEqual({ reasonCode: "COUPON_EXPIRED" });
    expect(getCouponRefusal(coupon, { ...context, userEmail: "autre@example.test", now: ISSUED })?.reasonCode).toBe("COUPON_ACCOUNT_RESTRICTED");
  });
});

describe("statut vu par le parrain", () => {
  const credit = { expiresAt: EXPIRY, used: false };

  it("échéance : disponible juste avant, expiré à l'instant exact", () => {
    expect(isReferralExpired(EXPIRY, JUST_BEFORE)).toBe(false);
    expect(isReferralExpired(EXPIRY, EXPIRY)).toBe(true);
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: "COMPLETED", credit, now: JUST_BEFORE })).toBe("AVAILABLE");
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: "COMPLETED", credit, now: EXPIRY })).toBe("EXPIRED");
  });

  it("en attente, annulé, utilisé", () => {
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: "CONFIRMED", credit: null, now: ISSUED })).toBe("PENDING");
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: null, credit: null, now: ISSUED })).toBe("PENDING");
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: "CANCELLED", credit: null, now: ISSUED })).toBe("CANCELLED");
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: null, credit: null, now: EXPIRY })).toBe("EXPIRED");
    expect(getReferrerStatus({ referralExpiresAt: EXPIRY, bookingStatus: "COMPLETED", credit: { ...credit, used: true }, now: ISSUED })).toBe("USED");
  });

  it("aucune date ni identité du filleul exposée", async () => {
    const db = {
      referral: {
        findMany: async () => [
          { id: "r-1", expiresAt: EXPIRY, bookingId: "b-1", booking: { status: "COMPLETED" } },
          { id: "r-2", expiresAt: EXPIRY, bookingId: "b-2", booking: { status: "CANCELLED" } },
        ],
      },
      loyaltyTransaction: {
        findMany: async () => [{
          bookingId: "b-1", amount: 10, createdAt: ISSUED,
          coupon: { code: "PARRAIN-AAAAAA", validUntil: JUST_BEFORE, currentUses: 0, maxUses: 1 },
        }],
      },
    };
    const rows = await listReferrals("u-parrain", JUST_BEFORE, db as never);
    expect(rows.map((row) => row.status)).toEqual(["AVAILABLE", "CANCELLED"]);
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(["credit", "id", "status"]);
    expect(rows[0].credit).toEqual({ code: "PARRAIN-AAAAAA", amount: 10, issuedAt: ISSUED, expiresAt: EXPIRY });
  });
});

describe("base : clés uniques et migration additive", () => {
  const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8");
  const dir = join(process.cwd(), "prisma/migrations", readdirSync(join(process.cwd(), "prisma/migrations")).find((name) => name.endsWith("_add_referral"))!);

  it("un crédit par garde (registre de fidélité), un parrainage par filleul et par garde", () => {
    const ledger = schema.slice(schema.indexOf("model LoyaltyTransaction"));
    expect(ledger.slice(0, ledger.indexOf("\n}"))).toContain("@@unique([bookingId, type])");
    const referral = schema.slice(schema.indexOf("model Referral {"));
    const body = referral.slice(0, referral.indexOf("\n}"));
    expect(body).toMatch(/refereeId\s+String\s+@unique/);
    expect(body).toMatch(/bookingId\s+String\?\s+@unique/);
    expect(schema).toContain("REFERRAL_CREDIT");
  });

  it("migration sans suppression ni modification de colonne existante", () => {
    const sql = readFileSync(join(dir, "migration.sql"), "utf8");
    expect(sql).not.toMatch(/\bDROP\b|ALTER TABLE "(User|Booking|LoyaltyTransaction|Coupon)"/i);
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "Referral"');
    expect(readFileSync(join(dir, "down.sql"), "utf8")).toContain('DROP TABLE IF EXISTS "Referral"');
  });
});

describe("textes", () => {
  const locales = ["fr", "en", "es", "de"] as const;

  it("les quatre langues ont les mêmes clés", () => {
    const keys = Object.keys(REFERRAL_TEXTS.fr).sort();
    for (const locale of locales) expect(Object.keys(REFERRAL_TEXTS[locale]).sort()).toEqual(keys);
  });

  it("aucun tiret long ni demi-tiret, aucune mention de débit au clic", () => {
    for (const locale of locales) {
      for (const text of Object.values(REFERRAL_TEXTS[locale])) {
        expect(text).not.toMatch(/[–—]/);
        expect(text.toLowerCase()).not.toMatch(/aucun débit|débité 0|no charge|kein abbuchung|sin cargo/);
      }
    }
  });

  it("français tel que fourni", () => {
    expect(getReferralText("fr", "p1")).toBe("Votre proche économise 10 € sur sa première garde de plus de 40 €, hors options et suppléments. Vous recevez 10 € de crédit une fois la garde réalisée et payée.");
    expect(getReferralText("fr", "p2")).toBe("Chaque avantage est valable 90 jours à partir de sa date d’émission.");
    expect(getReferralText("fr", "p4", { montant: "10 €", expiration: "10 avril 2027" })).toBe("Votre crédit de 10 € reste disponible jusqu’au 10 avril 2027.");
  });
});
