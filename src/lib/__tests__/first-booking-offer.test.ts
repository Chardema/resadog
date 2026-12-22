import { beforeEach, describe, expect, it, vi } from "vitest";

// Base simulée en mémoire : comptes, réservations, verrous advisory.
const db = vi.hoisted(() => {
  type User = { id: string; email: string; phone: string | null; emailVerified: Date | null };
  type Booking = Record<string, unknown> & { id: string; clientId: string };
  const state = { users: [] as User[], bookings: [] as Booking[], locks: [] as string[] };
  const fake = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => state.users.find((user) => user.id === where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { email: { equals: string; mode: string } } }) => state.users
        .filter((user) => where.email.mode === "insensitive"
          ? user.email.toLowerCase() === where.email.equals.toLowerCase()
          : user.email === where.email.equals)
        .map((user) => ({ id: user.id }))),
    },
    booking: {
      findMany: vi.fn(async ({ where }: { where?: { clientId?: { in: string[] } } }) => (
        where?.clientId?.in ? state.bookings.filter((booking) => where.clientId!.in.includes(booking.clientId)) : []
      )),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const booking = state.bookings.find((candidate) => candidate.id === where.id);
        return booking ? { ...booking, client: state.users.find((user) => user.id === booking.clientId) } : null;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string | { in: string[] } }; data: Record<string, unknown> }) => {
        const ids = typeof where.id === "string" ? [where.id] : where.id.in;
        const matched = state.bookings.filter((booking) => ids.includes(booking.id));
        matched.forEach((booking) => Object.assign(booking, data));
        return { count: matched.length };
      }),
    },
    availability: { findMany: vi.fn(async () => []) },
    $queryRaw: vi.fn(async (_strings: TemplateStringsArray, suffix: string) => state.users
      .filter((user) => user.phone && user.phone.replace(/\D/g, "").endsWith(suffix.slice(1)))
      .map((user) => ({ id: user.id, phone: user.phone }))),
    $executeRaw: vi.fn(async (_strings: TemplateStringsArray, key: string) => {
      state.locks.push(key);
      return 1;
    }),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(fake)),
  };
  return { state, fake };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: db.fake }));

import { getFirstBookingOfferFinalAmount, resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import { claimBookingForConfirmation } from "@/lib/booking-confirmation";
import { calculateDirectPrice } from "@/lib/direct-booking";
import {
  findFirstBookingConflict,
  flagFirstBookingConflicts,
  getFirstBookingEligibility,
  hasFirstBookingRight,
  isConsumingBooking,
  normalizePhone,
  recheckFirstBookingAtCheckout,
  type FirstBookingHistoryEntry,
} from "@/lib/first-booking-offer";
import { FIRST_BOOKING_OFFER_SERVICES, NO_OFFERS, OFFERS, type OffersConfig } from "@/lib/offers";
import { REFERRAL_CONFLICT_ADMIN_MESSAGE } from "@/lib/parrainage-server";
import { calculateBookingPrice } from "@/lib/pricing";
import { getLocalSeoPage, getPageFaqs, FIRST_BOOKING_OFFER_FAQ } from "@/lib/seo";

const LAUNCH = new Date("2026-12-01T00:00:00+01:00");
const FIRST_BOOKING_ON: OffersConfig = { ...NO_OFFERS, FIRST_BOOKING: { enabled: true, launchAt: LAUNCH } };
const ALL_ON: OffersConfig = {
  WEEKDAY: { enabled: true, launchAt: LAUNCH },
  FIRST_BOOKING: { enabled: true, launchAt: LAUNCH },
  DAY_PACK: { enabled: true, launchAt: LAUNCH },
};
const REQUESTED_AT = new Date("2026-12-10T10:00:00.000Z");

function entry(overrides: Partial<FirstBookingHistoryEntry> = {}): FirstBookingHistoryEntry {
  return {
    id: "b1",
    createdAt: new Date("2026-12-05T10:00:00Z"),
    status: "PENDING",
    cancellationOrigin: null,
    depositPaid: false,
    discountSource: null,
    firstBookingConflictAt: null,
    payment: null,
    ...overrides,
  };
}

const authorized = { status: "PROCESSING" as const, stripePaymentId: "pi_1", paymentMethod: null };

describe("Offre 2 : statuts consommants (spec §3)", () => {
  it.each([
    ["ACCEPTING", entry({ status: "ACCEPTING", payment: authorized })],
    ["CONFIRMED", entry({ status: "CONFIRMED", depositPaid: true })],
    ["IN_PROGRESS", entry({ status: "IN_PROGRESS", depositPaid: true })],
    ["COMPLETED", entry({ status: "COMPLETED", depositPaid: true })],
    ["CANCELLING client après acceptation", entry({ status: "CANCELLING", cancellationOrigin: "CLIENT", depositPaid: true })],
    ["CANCELLED client après acceptation", entry({ status: "CANCELLED", cancellationOrigin: "CLIENT", depositPaid: true })],
    ["CANCELLED solde impayé (PAYMENT_DEFAULT)", entry({ status: "CANCELLED", cancellationOrigin: "PAYMENT_DEFAULT", depositPaid: true })],
    ["PENDING paiement autorisé (PROCESSING + PaymentIntent)", entry({ status: "PENDING", payment: authorized })],
    ["PENDING paiement SUCCEEDED", entry({ status: "PENDING", payment: { status: "SUCCEEDED", stripePaymentId: "pi_1", paymentMethod: null } })],
    ["réservation directe admin (CONFIRMED, non payée)", entry({ status: "CONFIRMED", payment: { status: "PENDING", stripePaymentId: null, paymentMethod: "DIRECT_CASH" } })],
    ["réservation directe annulée par le client (non-présentation)", entry({ status: "CANCELLED", cancellationOrigin: "CLIENT", payment: { status: "SUCCEEDED", stripePaymentId: null, paymentMethod: "DIRECT_BANK_TRANSFER" } })],
  ])("consommante : %s", (_label, booking) => {
    expect(isConsumingBooking(booking)).toBe(true);
    expect(hasFirstBookingRight([booking])).toBe(false);
  });

  it.each([
    ["PENDING sans paiement", entry({ status: "PENDING" })],
    ["PENDING Checkout ouvert, pas encore autorisé", entry({ status: "PENDING", payment: { status: "PROCESSING", stripePaymentId: null, paymentMethod: null } })],
    ["PENDING autorisation expirée", entry({ status: "PENDING", payment: { status: "EXPIRED", stripePaymentId: "pi_1", paymentMethod: null } })],
    ["EXPIRED", entry({ status: "EXPIRED", payment: { status: "EXPIRED", stripePaymentId: "pi_1", paymentMethod: null } })],
    ["refus par l'équipe (CANCELLED TEAM)", entry({ status: "CANCELLED", cancellationOrigin: "TEAM", payment: { status: "REFUNDED", stripePaymentId: "pi_1", paymentMethod: null } })],
    ["annulation par l'équipe après acceptation", entry({ status: "CANCELLED", cancellationOrigin: "TEAM", depositPaid: true })],
    ["refus en cours (CANCELLING TEAM)", entry({ status: "CANCELLING", cancellationOrigin: "TEAM", payment: authorized })],
    ["annulation client avant acceptation", entry({ status: "CANCELLED", cancellationOrigin: "CLIENT", payment: { status: "REFUNDED", stripePaymentId: "pi_1", paymentMethod: null } })],
    ["annulation client tardive avant acceptation (50 % capturés)", entry({ status: "CANCELLED", cancellationOrigin: "CLIENT", payment: { status: "SUCCEEDED", stripePaymentId: "pi_1", paymentMethod: null } })],
  ])("non consommante : %s", (_label, booking) => {
    expect(isConsumingBooking(booking)).toBe(false);
    expect(hasFirstBookingRight([booking])).toBe(true);
  });

  it("la demande elle-même est ignorée au Checkout", () => {
    const self = entry({ id: "self", status: "PENDING", payment: authorized });
    expect(hasFirstBookingRight([self], "self")).toBe(true);
    expect(hasFirstBookingRight([self, entry({ id: "other", status: "COMPLETED" })], "self")).toBe(false);
  });
});

describe("Offre 2 : montant et non-cumul", () => {
  it("-10 % du prix avant remises, hébergement seul, sans plafond", () => {
    expect(FIRST_BOOKING_OFFER_SERVICES).toEqual(["BOARDING"]);
    expect(getFirstBookingOfferFinalAmount({ serviceType: "BOARDING", priceBeforeDiscounts: 180, eligible: true })).toBe(162);
    expect(getFirstBookingOfferFinalAmount({ serviceType: "BOARDING", priceBeforeDiscounts: 1260, eligible: true })).toBe(1134);
    expect(getFirstBookingOfferFinalAmount({ serviceType: "BOARDING", priceBeforeDiscounts: 45.55, eligible: true })).toBe(40.99);
    expect(getFirstBookingOfferFinalAmount({ serviceType: "BOARDING", priceBeforeDiscounts: 180, eligible: false })).toBeNull();
    for (const serviceType of ["DAY_CARE", "HOUSE_SITTING", "DROP_IN", "DOG_WALKING"]) {
      expect(getFirstBookingOfferFinalAmount({ serviceType, priceBeforeDiscounts: 180, eligible: true })).toBeNull();
    }
  });

  const dog = { id: "dog", species: "DOG" as const, birthDate: "2020-05-10" };
  const priceFor = (startDate: string, endDate: string, offers = ALL_ON) => calculateBookingPrice({
    serviceType: "BOARDING", pets: [dog], startDate, endDate, startTime: "18:00", endTime: "18:00", requestedAt: REQUESTED_AT, offers,
  });
  const resolve = (price: ReturnType<typeof priceFor>, extra: Partial<Parameters<typeof resolveBookingTotal>[0]> = {}) => resolveBookingTotal({
    price,
    firstBookingFinalAmount: getFirstBookingOfferFinalAmount({ serviceType: "BOARDING", priceBeforeDiscounts: price.priceBeforeDiscounts, eligible: true }),
    isPremium: false,
    ...extra,
  });

  it("mer. → sam. (3 périodes) : offre 1 et offre 2 à 121,50 €, l'offre 1 (grille) est retenue", () => {
    const { selected, finalTotal, storedDiscount } = resolve(priceFor("2027-01-13", "2027-01-16"));
    expect(finalTotal).toBe(121.5);
    expect(selected.source).toBe("WEEKDAY");
    expect(storedDiscount).toEqual({ priceBeforeDiscounts: 135, discountSource: "WEEKDAY", discountAmount: 13.5 });
  });

  it("4 nuits de semaine (180 €) : offre 1 = 153 € retenue ; offre 2 = Premium = 162 €", () => {
    const price = priceFor("2027-01-11", "2027-01-15");
    expect(price.priceBeforeDiscounts).toBe(180);
    expect(resolve(price, { isPremium: true }).finalTotal).toBe(153);
    // Sans offre 1 : égalité offre 2 / Premium, l'offre 2 l'emporte (grille > offre 2 > Premium > code).
    const withoutWeekday = priceFor("2027-01-11", "2027-01-15", FIRST_BOOKING_ON);
    const premiumTie = resolve(withoutWeekday, { isPremium: true });
    expect(premiumTie.finalTotal).toBe(162);
    expect(premiumTie.selected.source).toBe("FIRST_BOOKING");
    const couponTie = resolve(withoutWeekday, { coupon: { code: "DIX", discountType: "PERCENTAGE", finalAmount: 162 } });
    expect(couponTie.selected.source).toBe("FIRST_BOOKING");
    expect(couponTie.selected.couponNotUsed).toBe(true);
  });

  it("long séjour à égalité (14 périodes) : la remise de grille est retenue, l'offre 2 n'est pas reportée", () => {
    const price = priceFor("2027-01-11", "2027-01-25", FIRST_BOOKING_ON);
    const { selected, finalTotal } = resolve(price);
    expect(finalTotal).toBe(567);
    expect(selected.source).toBe("LONG_STAY");
  });

  it("un code plus avantageux l'emporte ; dernière minute ajoutée après la remise", () => {
    const price = { ...priceFor("2027-01-11", "2027-01-15", FIRST_BOOKING_ON), lastMinuteFee: 10, total: 190 };
    const { selected, finalTotal } = resolve(price, { coupon: { code: "VINGT", discountType: "PERCENTAGE", finalAmount: 144 } });
    expect(selected.source).toBe("COUPON");
    expect(finalTotal).toBe(154);
    expect(resolve(price).finalTotal).toBe(172);
  });

  it("le moteur sans offre 2 renvoie le prix d'aujourd'hui", () => {
    expect(selectBestBookingDiscount({ originalAmount: 180, automaticFinalAmount: 180, isPremium: false }).finalAmount).toBe(180);
    expect(selectBestBookingDiscount({ originalAmount: 180, automaticFinalAmount: 180, firstBookingFinalAmount: null, isPremium: false }).source).toBe("NONE");
  });

  it("réservation directe admin : offre 2 jamais appliquée (critère 9)", () => {
    const input = { serviceType: "BOARDING" as const, startDate: "2027-01-11", endDate: "2027-01-15", startTime: "18:00", endTime: "18:00" };
    const direct = calculateDirectPrice(input, [dog], REQUESTED_AT, FIRST_BOOKING_ON);
    expect(direct.total).toBe(180);
    expect(direct.gridDiscount.source).toBe("NONE");
  });
});

describe("Offre 2 : normalisation du téléphone", () => {
  it.each([
    ["06 12 34 56 78", "33612345678"],
    ["06.12.34.56.78", "33612345678"],
    ["+33 6 12 34 56 78", "33612345678"],
    ["+33 (0)6 12 34 56 78", "33612345678"],
    ["0033612345678", "33612345678"],
    ["+32 470 12 34 56", "32470123456"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("numéro absent ou trop court : pas de comparaison", () => {
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("12 34")).toBeNull();
  });
});

const VERIFIED = new Date("2026-11-01T00:00:00Z");

function seed(users: typeof db.state.users, bookings: typeof db.state.bookings = []) {
  db.state.users = users;
  db.state.bookings = bookings;
  db.state.locks = [];
}

function booking(id: string, clientId: string, overrides: Partial<FirstBookingHistoryEntry> & Record<string, unknown> = {}) {
  return { ...entry({ id }), clientId, ...overrides };
}

const eligibility = (userId: string | null, extra: Partial<Parameters<typeof getFirstBookingEligibility>[0]> = {}) =>
  getFirstBookingEligibility({ userId, serviceType: "BOARDING", requestedAt: REQUESTED_AT, offers: FIRST_BOOKING_ON, ...extra });

describe("Offre 2 : éligibilité calculée par le serveur", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seed([{ id: "u1", email: "Client@Example.com", phone: "06 12 34 56 78", emailVerified: VERIFIED }]);
  });

  it("interrupteur coupé (constantes du code) ou lancement à venir : jamais éligible, aucune requête", async () => {
    expect(OFFERS.FIRST_BOOKING).toEqual({ enabled: false, launchAt: null });
    await expect(getFirstBookingEligibility({ userId: "u1", serviceType: "BOARDING" })).resolves.toEqual({ eligible: false, reason: "OFFER_INACTIVE" });
    await expect(eligibility("u1", { requestedAt: new Date("2026-11-30T22:59:59Z") })).resolves.toMatchObject({ reason: "OFFER_INACTIVE" });
    expect(db.fake.user.findUnique).not.toHaveBeenCalled();
  });

  it("nouveau client connecté, e-mail vérifié, sans réservation : éligible", async () => {
    await expect(eligibility("u1")).resolves.toEqual({ eligible: true, reason: null });
  });

  it("visiteur non connecté : non éligible", async () => {
    await expect(eligibility(null)).resolves.toEqual({ eligible: false, reason: "NOT_SIGNED_IN" });
  });

  it("e-mail non vérifié : non éligible", async () => {
    db.state.users[0].emailVerified = null;
    await expect(eligibility("u1")).resolves.toEqual({ eligible: false, reason: "EMAIL_NOT_VERIFIED" });
  });

  it("prestation hors liste (garderie) : non éligible", async () => {
    await expect(eligibility("u1", { serviceType: "DAY_CARE" })).resolves.toEqual({ eligible: false, reason: "SERVICE_EXCLUDED" });
  });

  it("toutes prestations : une garderie acceptée consomme le droit", async () => {
    db.state.bookings = [booking("b1", "u1", { status: "COMPLETED", depositPaid: true })];
    await expect(eligibility("u1")).resolves.toEqual({ eligible: false, reason: "PREVIOUS_BOOKING" });
  });

  it("client avec une réservation directe admin : non éligible", async () => {
    db.state.bookings = [booking("direct_1", "u1", { status: "CONFIRMED", payment: { status: "SUCCEEDED", stripePaymentId: null, paymentMethod: "DIRECT_CASH" } })];
    await expect(eligibility("u1")).resolves.toMatchObject({ eligible: false });
  });

  it("refus par l'équipe puis nouvelle demande : toujours éligible", async () => {
    db.state.bookings = [booking("b1", "u1", { status: "CANCELLED", cancellationOrigin: "TEAM", payment: { status: "REFUNDED", stripePaymentId: "pi_1", paymentMethod: null } })];
    await expect(eligibility("u1")).resolves.toEqual({ eligible: true, reason: null });
  });

  it("autre compte au même téléphone (format différent) avec une réservation : non éligible", async () => {
    db.state.users.push({ id: "u2", email: "autre@example.com", phone: "+33 6 12 34 56 78", emailVerified: VERIFIED });
    db.state.bookings = [booking("b2", "u2", { status: "CONFIRMED", depositPaid: true })];
    await expect(eligibility("u1")).resolves.toEqual({ eligible: false, reason: "PREVIOUS_BOOKING" });
  });

  it("téléphone voisin (mêmes 9 derniers chiffres, autre indicatif) : pas confondu", async () => {
    db.state.users.push({ id: "u2", email: "autre@example.com", phone: "+32 6 12 34 56 78", emailVerified: VERIFIED });
    db.state.bookings = [booking("b2", "u2", { status: "CONFIRMED", depositPaid: true })];
    await expect(eligibility("u1")).resolves.toEqual({ eligible: true, reason: null });
  });

  it("autre compte au même e-mail en casse différente : non éligible", async () => {
    db.state.users.push({ id: "u3", email: "client@example.com", phone: null, emailVerified: VERIFIED });
    db.state.bookings = [booking("b3", "u3", { status: "PENDING", payment: authorized })];
    await expect(eligibility("u1")).resolves.toEqual({ eligible: false, reason: "PREVIOUS_BOOKING" });
    expect(db.fake.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { email: { equals: "client@example.com", mode: "insensitive" } },
    }));
  });

  it("compte sans téléphone : seul l'e-mail est comparé", async () => {
    db.state.users[0].phone = null;
    await expect(eligibility("u1")).resolves.toEqual({ eligible: true, reason: null });
    expect(db.fake.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("Offre 2 : concurrence (verrou, autorisation, acceptation)", () => {
  const start = new Date("2027-01-11T00:00:00Z");
  const end = new Date("2027-01-15T00:00:00Z");
  const discounted = (id: string, createdAt: string, overrides: Record<string, unknown> = {}) => booking(id, "u1", {
    createdAt: new Date(createdAt),
    discountSource: "FIRST_BOOKING",
    serviceType: "BOARDING",
    startDate: start,
    endDate: end,
    startTime: "18:00",
    endTime: "18:00",
    specialRequests: null,
    updatedAt: new Date(createdAt),
    // Forme de l'include Prisma de claimBookingForConfirmation (lue par la porte d'acceptation).
    pets: [],
    pet: null,
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    seed([{ id: "u1", email: "client@example.com", phone: "0612345678", emailVerified: VERIFIED }]);
  });

  it("Checkout : revérification sous verrou (e-mail et téléphone normalisés)", async () => {
    db.state.bookings = [discounted("A", "2026-12-10T10:00:00Z")];
    await expect(recheckFirstBookingAtCheckout({ id: "A", clientId: "u1" }, db.fake as never)).resolves.toBe(true);
    expect(db.fake.$transaction).toHaveBeenCalledTimes(1);
    expect(db.state.locks).toEqual(["first-booking:email:client@example.com", "first-booking:phone:33612345678"]);
  });

  it("Checkout : droit perdu si une autre demande a été autorisée entre-temps", async () => {
    db.state.bookings = [
      discounted("A", "2026-12-10T10:00:00Z"),
      discounted("B", "2026-12-10T10:05:00Z", { payment: authorized }),
    ];
    await expect(recheckFirstBookingAtCheckout({ id: "A", clientId: "u1" }, db.fake as never)).resolves.toBe(false);
  });

  it("Checkout : e-mail devenu non vérifié = droit perdu", async () => {
    db.state.users[0].emailVerified = null;
    db.state.bookings = [discounted("A", "2026-12-10T10:00:00Z")];
    await expect(recheckFirstBookingAtCheckout({ id: "A", clientId: "u1" }, db.fake as never)).resolves.toBe(false);
  });

  it("deux demandes simultanées : les deux Checkout passent, la 2e autorisation est signalée, une seule acceptée", async () => {
    db.state.bookings = [
      discounted("A", "2026-12-10T10:00:00Z"),
      discounted("B", "2026-12-10T10:00:30Z"),
    ];
    // Aucun paiement autorisé : chaque Checkout garde le droit.
    await expect(recheckFirstBookingAtCheckout({ id: "A", clientId: "u1" }, db.fake as never)).resolves.toBe(true);
    await expect(recheckFirstBookingAtCheckout({ id: "B", clientId: "u1" }, db.fake as never)).resolves.toBe(true);

    // B est autorisée en premier : rien à signaler.
    Object.assign(db.state.bookings[1], { payment: { ...authorized, stripePaymentId: "pi_B" } });
    await expect(flagFirstBookingConflicts("u1", db.fake as never)).resolves.toEqual([]);

    // A est autorisée ensuite : la demande la plus récente (B) perd le droit.
    Object.assign(db.state.bookings[0], { payment: { ...authorized, stripePaymentId: "pi_A" } });
    await expect(flagFirstBookingConflicts("u1", db.fake as never)).resolves.toEqual(["B"]);
    expect(db.state.bookings[1].firstBookingConflictAt).toBeInstanceOf(Date);
    expect(db.state.bookings[0].firstBookingConflictAt).toBeNull();
    // Signalement idempotent.
    await expect(flagFirstBookingConflicts("u1", db.fake as never)).resolves.toEqual([]);

    // Acceptation admin : B bloquée, A acceptée.
    await expect(claimBookingForConfirmation("B")).rejects.toMatchObject({ code: "FIRST_BOOKING_CONFLICT" });
    expect(db.state.bookings[1].status).toBe("PENDING");
    const claim = await claimBookingForConfirmation("A");
    expect(claim.booking.status).toBe("ACCEPTING");
    expect(db.state.bookings[0].status).toBe("ACCEPTING");
  });

  it("acceptation bloquée si une réservation (même sans remise) a déjà été acceptée", async () => {
    db.state.bookings = [
      discounted("A", "2026-12-10T10:00:00Z", { payment: authorized }),
      booking("G", "u1", { status: "CONFIRMED", depositPaid: true, createdAt: new Date("2026-12-11T00:00:00Z") }),
    ];
    expect(findFirstBookingConflict(db.state.bookings[0] as unknown as FirstBookingHistoryEntry, db.state.bookings as unknown as FirstBookingHistoryEntry[])?.id).toBe("G");
    await expect(claimBookingForConfirmation("A")).rejects.toMatchObject({ code: "FIRST_BOOKING_CONFLICT" });
  });

  it("refus de l'autre demande : la demande signalée redevient acceptable", async () => {
    db.state.bookings = [
      discounted("A", "2026-12-10T10:00:00Z", { status: "CANCELLED", cancellationOrigin: "TEAM", payment: authorized }),
      discounted("B", "2026-12-10T10:00:30Z", { payment: authorized, firstBookingConflictAt: new Date() }),
    ];
    const claim = await claimBookingForConfirmation("B");
    expect(claim.booking.status).toBe("ACCEPTING");
  });

  it("parrainage : deux demandes autorisées en parallèle, une seule acceptée", async () => {
    db.state.bookings = [
      discounted("A", "2026-12-10T10:00:00Z", { discountSource: "REFERRAL", payment: { ...authorized, stripePaymentId: "pi_A" } }),
      discounted("B", "2026-12-10T10:00:30Z", { discountSource: "REFERRAL", payment: { ...authorized, stripePaymentId: "pi_B" } }),
    ];
    await expect(claimBookingForConfirmation("B")).rejects.toMatchObject({ code: "FIRST_BOOKING_CONFLICT", message: REFERRAL_CONFLICT_ADMIN_MESSAGE });
    expect(db.state.bookings[1].status).toBe("PENDING");
    expect(db.state.locks).toContain("first-booking:email:client@example.com");
    await expect(claimBookingForConfirmation("A")).resolves.toMatchObject({ unchanged: false });
    await expect(claimBookingForConfirmation("B")).rejects.toMatchObject({ code: "FIRST_BOOKING_CONFLICT" });
  });

  it("parrainage : acceptation bloquée si une autre garde est déjà acceptée, possible si elle a été refusée", async () => {
    db.state.bookings = [
      discounted("A", "2026-12-10T10:00:00Z", { discountSource: "REFERRAL", payment: authorized }),
      booking("G", "u1", { status: "CONFIRMED", depositPaid: true, createdAt: new Date("2026-12-11T00:00:00Z") }),
    ];
    await expect(claimBookingForConfirmation("A")).rejects.toMatchObject({ code: "FIRST_BOOKING_CONFLICT" });
    Object.assign(db.state.bookings[1], { status: "CANCELLED", cancellationOrigin: "TEAM" });
    await expect(claimBookingForConfirmation("A")).resolves.toMatchObject({ unchanged: false });
  });

  it("une demande sans offre 2 n'est jamais contrôlée à l'acceptation", async () => {
    db.state.bookings = [
      booking("C", "u1", { status: "CONFIRMED", depositPaid: true }),
      discounted("N", "2026-12-10T10:00:00Z", { discountSource: "NONE", payment: authorized }),
    ];
    await expect(claimBookingForConfirmation("N")).resolves.toMatchObject({ unchanged: false });
    expect(db.state.locks.some((key) => key.startsWith("first-booking:"))).toBe(false);
  });
});

describe("Offre 2 : textes publics conditionnés à l'offre", () => {
  it("FAQ (et données structurées) : question ajoutée seulement quand l'offre est active", () => {
    const page = getLocalSeoPage("pension-chien-77")!;
    expect(getPageFaqs(page)).not.toContain(FIRST_BOOKING_OFFER_FAQ);
    expect(getPageFaqs(page, REQUESTED_AT, FIRST_BOOKING_ON)).toContain(FIRST_BOOKING_OFFER_FAQ);
    expect(getPageFaqs(page, new Date("2026-11-30T12:00:00Z"), FIRST_BOOKING_ON)).not.toContain(FIRST_BOOKING_OFFER_FAQ);
  });
});
