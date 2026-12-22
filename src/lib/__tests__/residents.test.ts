import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import type { FirstBookingHistoryEntry } from "@/lib/first-booking-offer";
import { calculateBookingPrice } from "@/lib/pricing";
import {
  checkResidentCommune,
  getResidentDiscountCents,
  getResidentFinalAmount,
  getResidentOfferState,
  isResidentOfferEnabled,
  isResidentOfferService,
} from "@/lib/residents";
import {
  consumeResidentOffer,
  getResidentOfferUsage,
  isResidentOfferUsed,
  type ResidentIdentity,
  type ResidentOfferRepository,
} from "@/lib/residents-server";
import { RESIDENT_TEXTS, getResidentText } from "@/lib/residents-texts";

// Offre résidents : montants, prestations exclues, lecture de la commune,
// non-cumul, usage unique (demandes simultanées, compte créé après une
// simulation, reprise après refus), réglage coupé. Données fictives, base
// simulée en mémoire, aucun réseau.

const price = (priceBeforeDiscounts: number, supplements = 0, durationExtra = 0) => ({
  priceBeforeDiscounts, supplements, durationExtra,
});

const offer = (serviceType: string, priceBeforeDiscounts: number, extra: Partial<Parameters<typeof getResidentFinalAmount>[0]> = {}) =>
  getResidentFinalAmount({
    enabled: true,
    serviceType,
    commune: "MATCH",
    available: true,
    price: price(priceBeforeDiscounts),
    ...extra,
  });

describe("montant : 10 % une fois, hors options et suppléments", () => {
  it("35 € → 31,50 € et 15 € → 13,50 €", () => {
    expect(offer("DROP_IN", 35)).toBe(31.5);
    expect(offer("DAY_CARE", 15)).toBe(13.5);
  });

  it("hébergement et garde à domicile exclus", () => {
    expect(offer("BOARDING", 35)).toBeNull();
    expect(offer("HOUSE_SITTING", 35)).toBeNull();
    expect(isResidentOfferService("DROP_IN")).toBe(true);
    expect(isResidentOfferService("DAY_CARE")).toBe(true);
    expect(isResidentOfferService("BOARDING")).toBe(false);
    expect(isResidentOfferService("HOUSE_SITTING")).toBe(false);
  });

  it("suppléments et supplément de durée hors de la base", () => {
    expect(getResidentDiscountCents(price(40, 5))).toBe(350);
    expect(getResidentDiscountCents(price(45, 5, 5))).toBe(350);
    expect(getResidentFinalAmount({
      enabled: true, serviceType: "DROP_IN", commune: "MATCH", available: true, price: price(40, 5),
    })).toBe(36.5);
  });

  it("aucune remise si la commune n'est pas vérifiée ou l'offre déjà utilisée", () => {
    expect(offer("DROP_IN", 35, { commune: "AMBIGUOUS" })).toBeNull();
    expect(offer("DROP_IN", 35, { commune: "OUTSIDE" })).toBeNull();
    expect(offer("DROP_IN", 35, { commune: null })).toBeNull();
    expect(offer("DROP_IN", 35, { available: false })).toBeNull();
  });
});

describe("commune déclarée (méthode R2)", () => {
  it.each([
    "12 rue de la Paix, 77600 Bussy-Saint-Georges",
    "12 rue de la Paix\n77600 BUSSY SAINT GEORGES",
    "12 rue de la Paix, 77600   bussy-saint-georges  , France",
    "Bussy-Saint-Georges",
    "  bussy   saint   georges ",
    "12 rue de la Paix, Bussy-Saint-Georges 77600",
    "12 rue de la Paix, Bussy Saint Georges",
  ])("acceptée : %s", (address) => {
    expect(checkResidentCommune(address)).toBe("MATCH");
  });

  it.each([
    ["code postal 77600 seul", "12 rue de la Paix, 77600"],
    ["77600 sans adresse", "77600"],
    ["abréviation", "12 rue de la Paix, 77600 Bussy-St-Georges"],
    ["Bussy seul", "12 rue de la Paix, 77600 Bussy"],
    ["autre commune Bussy", "1 place, 77600 Bussy-Saint-Martin"],
    ["code postal incohérent", "12 rue de la Paix, 75011 Bussy-Saint-Georges"],
    ["rue seule", "12 rue de la Paix"],
    ["adresse vide", ""],
    ["pays seul", "France"],
  ])("à vérifier (R2) : %s", (_label, address) => {
    expect(checkResidentCommune(address)).toBe("AMBIGUOUS");
  });

  it("absente : à vérifier", () => {
    expect(checkResidentCommune(null)).toBe("AMBIGUOUS");
    expect(checkResidentCommune(undefined)).toBe("AMBIGUOUS");
  });

  it.each([
    "10 rue de Rivoli, 75001 Paris",
    "3 allée des Pins\n77400 Lagny-sur-Marne\nFrance",
    "5 rue Haute, 77600 Jossigny",
    "5 rue Haute, Torcy",
  ])("autre commune identifiée (R3) : %s", (address) => {
    expect(checkResidentCommune(address)).toBe("OUTSIDE");
  });
});

describe("état affiché", () => {
  it("prestation exclue, déjà utilisée, à saisir, ambiguë, hors zone, appliquée", () => {
    expect(getResidentOfferState({ serviceType: "BOARDING", used: false, commune: "MATCH" })).toBe("NOT_ELIGIBLE");
    expect(getResidentOfferState({ serviceType: "DROP_IN", used: true, commune: "MATCH" })).toBe("USED");
    expect(getResidentOfferState({ serviceType: "DROP_IN", used: false, commune: null })).toBe("TO_CHECK");
    expect(getResidentOfferState({ serviceType: "DAY_CARE", used: false, commune: "AMBIGUOUS" })).toBe("AMBIGUOUS");
    expect(getResidentOfferState({ serviceType: "DAY_CARE", used: false, commune: "OUTSIDE" })).toBe("OUTSIDE");
    expect(getResidentOfferState({ serviceType: "DAY_CARE", used: false, commune: "MATCH" })).toBe("APPLIED");
  });
});

describe("une seule remise, la plus avantageuse", () => {
  const base = { originalAmount: 35, automaticFinalAmount: 35, isPremium: false };

  it("offre résidents retenue si elle donne le total le plus bas", () => {
    const result = selectBestBookingDiscount({ ...base, residentFinalAmount: 31.5 });
    expect(result.source).toBe("RESIDENT");
    expect(result.finalAmount).toBe(31.5);
    expect(result.discountAmount).toBe(3.5);
  });

  it("une remise plus avantageuse l'emporte, sans cumul", () => {
    const coupon = { code: "TEST5", discountType: "FIXED_AMOUNT" as const, finalAmount: 30 };
    const result = selectBestBookingDiscount({ ...base, residentFinalAmount: 31.5, coupon });
    expect(result.source).toBe("COUPON");
    expect(result.finalAmount).toBe(30);
    expect(selectBestBookingDiscount({ ...base, residentFinalAmount: 31.5, firstBookingFinalAmount: 28 }).source).toBe("FIRST_BOOKING");
  });

  it("à égalité, le code n'est pas consommé", () => {
    const coupon = { code: "TEST35", discountType: "FIXED_AMOUNT" as const, finalAmount: 31.5 };
    const tied = selectBestBookingDiscount({ ...base, residentFinalAmount: 31.5, coupon });
    expect(tied.source).toBe("RESIDENT");
    expect(tied.couponNotUsed).toBe(true);
  });

  it("dernière minute ajoutée une seule fois, après la remise", () => {
    const now = new Date("2027-04-10T00:00:00.000Z");
    const priced = calculateBookingPrice({
      serviceType: "DAY_CARE", pets: [{ id: "a", species: "DOG", age: 5 }],
      startDate: "2027-04-10", endDate: "2027-04-10", startTime: "09:00", endTime: "18:00", requestedAt: now,
    });
    const residentFinalAmount = getResidentFinalAmount({
      enabled: true, serviceType: "DAY_CARE", commune: "MATCH", available: true, price: priced,
    });
    const resolved = resolveBookingTotal({ price: priced, isPremium: false, residentFinalAmount });
    expect(resolved.selected.source).toBe("RESIDENT");
    expect(priced.lastMinuteFee).toBeGreaterThan(0);
    const discount = getResidentDiscountCents(priced) / 100;
    expect(resolved.finalTotal).toBe(Math.round((priced.priceBeforeDiscounts - discount + priced.lastMinuteFee) * 100) / 100);
  });
});

describe("réglage RESIDENTS_BUSSY_ACTIF", () => {
  it("absent ou autre que « true » : désactivé", () => {
    expect(isResidentOfferEnabled({})).toBe(false);
    expect(isResidentOfferEnabled({ RESIDENTS_BUSSY_ACTIF: "" })).toBe(false);
    expect(isResidentOfferEnabled({ RESIDENTS_BUSSY_ACTIF: "1" })).toBe(false);
    expect(isResidentOfferEnabled({ RESIDENTS_BUSSY_ACTIF: "true" })).toBe(true);
  });

  it("désactivé : prix strictement inchangé", () => {
    const now = new Date("2027-03-01T09:00:00.000Z");
    for (const serviceType of ["DROP_IN", "DAY_CARE"] as const) {
      const priced = calculateBookingPrice({
        serviceType, pets: [{ id: "a", species: "DOG", age: 5 }],
        startDate: "2027-04-10", endDate: "2027-04-10", startTime: "09:00", endTime: "18:00", requestedAt: now,
      });
      const before = resolveBookingTotal({ price: priced, isPremium: false });
      const off = resolveBookingTotal({
        price: priced,
        isPremium: false,
        residentFinalAmount: getResidentFinalAmount({
          enabled: isResidentOfferEnabled({}), serviceType, commune: "MATCH", available: true, price: priced,
        }),
      });
      expect(off).toEqual(before);
    }
  });

  it("désactivé : le tunnel et les routes n'ajoutent rien", () => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
    expect(read("src/app/(site)/booking/layout.tsx")).toMatch(/isResidentOfferEnabled\(\)/);
    expect(read("src/app/api/residents/route.ts")).toMatch(/isResidentOfferEnabled\(\)[\s\S]*404/);
    expect(read("src/app/api/bookings/route.ts")).toMatch(/isResidentOfferEnabled\(\)/);
    // Paiement : une demande déjà remisée reste contrôlée, réglage coupé ou non.
    expect(read("src/app/api/stripe/checkout/route.ts")).not.toMatch(/isResidentOfferEnabled\(\)/);
    expect(read("src/app/api/stripe/webhook/route.ts")).toMatch(/isResidentOfferEnabled\(\)/);
  });
});

// --- Base simulée --------------------------------------------------------------

type MemoryBooking = FirstBookingHistoryEntry & { clientId: string };

function booking(id: string, clientId: string, overrides: Partial<MemoryBooking> = {}): MemoryBooking {
  return {
    id,
    clientId,
    createdAt: new Date("2027-01-10T10:00:00.000Z"),
    status: "PENDING",
    cancellationOrigin: null,
    depositPaid: false,
    discountSource: "RESIDENT",
    firstBookingConflictAt: null,
    payment: { status: "PROCESSING", stripePaymentId: `pi_${id}`, paymentMethod: "card" },
    ...overrides,
  };
}

function memoryRepository(users: ResidentIdentity[], bookings: MemoryBooking[]) {
  // Clés uniques emailKey et bookingId, comme en base.
  const uses = new Map<string, { emailKey: string; userId: string; bookingId: string }>();
  let writes = 0;
  const linked = (a: ResidentIdentity, b: ResidentIdentity) =>
    a.id === b.id || a.email.trim().toLowerCase() === b.email.trim().toLowerCase() || (Boolean(a.phone) && a.phone === b.phone);
  const repository: ResidentOfferRepository = {
    findUser: async (userId) => users.find((user) => user.id === userId) ?? null,
    loadHistory: async (user) => bookings.filter((entry) => {
      const owner = users.find((candidate) => candidate.id === entry.clientId);
      return owner ? linked(owner, user) : false;
    }),
    findUse: async (emailKey) => {
      const use = uses.get(emailKey);
      if (!use) return null;
      return { bookingId: use.bookingId, booking: bookings.find((entry) => entry.id === use.bookingId) ?? null };
    },
    createUse: async (input) => {
      if ([...uses.values()].some((use) => use.bookingId === input.bookingId)) return "BOOKING_RECORDED";
      if (uses.has(input.emailKey)) return "EMAIL_TAKEN";
      uses.set(input.emailKey, input);
      writes += 1;
      return "CREATED";
    },
    transferUse: async (input) => {
      const use = uses.get(input.emailKey);
      if (!use || use.bookingId !== input.fromBookingId) return false;
      uses.set(input.emailKey, { emailKey: input.emailKey, userId: input.userId, bookingId: input.toBookingId });
      writes += 1;
      return true;
    },
  };
  return { repository, uses, writes: () => writes };
}

describe("usage unique", () => {
  it("simulation et création de demande : rien n'est écrit", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const memory = memoryRepository(users, []);
    await expect(getResidentOfferUsage("u1", memory.repository)).resolves.toBe("AVAILABLE");
    await expect(getResidentOfferUsage("u1", memory.repository)).resolves.toBe("AVAILABLE");
    await expect(getResidentOfferUsage("inconnu", memory.repository)).resolves.toBeNull();
    expect(memory.writes()).toBe(0);
  });

  it("vérification de commune en échec : pas de remise, rien d'écrit", async () => {
    const memory = memoryRepository([{ id: "u1", email: "client@example.test", phone: null }], []);
    const commune = checkResidentCommune("12 rue de la Paix, 77600");
    expect(offer("DROP_IN", 35, { commune })).toBeNull();
    expect(memory.writes()).toBe(0);
  });

  it("déclaration de commune en échec : offre non consommée, gardée pour une déclaration corrigée", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const bookings: MemoryBooking[] = [];
    const memory = memoryRepository(users, bookings);
    for (const address of ["12 rue de la Paix, 77600", "3 rue Jean Jaurès, 77600 Bussy-St-Georges", "8 avenue du Parc, 77600 Bussy"]) {
      expect(offer("DROP_IN", 35, { commune: checkResidentCommune(address) })).toBeNull();
    }
    await expect(getResidentOfferUsage("u1", memory.repository)).resolves.toBe("AVAILABLE");
    expect(memory.writes()).toBe(0);
    const corrected = checkResidentCommune("12 rue de la Paix, 77600 Bussy-Saint-Georges");
    expect(corrected).toBe("MATCH");
    expect(offer("DROP_IN", 35, { commune: corrected })).toBe(31.5);
    bookings.push(booking("visite", "u1"));
    await expect(consumeResidentOffer({ id: "visite", clientId: "u1" }, memory.repository)).resolves.toBe("CONSUMED");
  });

  it("deux demandes simultanées (visite et garderie) : une seule obtient l'offre", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const bookings = [booking("visite", "u1"), booking("garderie", "u1")];
    const memory = memoryRepository(users, bookings);
    const results = await Promise.all([
      consumeResidentOffer({ id: "visite", clientId: "u1" }, memory.repository),
      consumeResidentOffer({ id: "garderie", clientId: "u1" }, memory.repository),
    ]);
    expect(results.filter((result) => result === "CONSUMED")).toHaveLength(1);
    expect(results.filter((result) => result === "CONFLICT")).toHaveLength(1);
    expect(memory.uses.size).toBe(1);
  });

  it("idempotent : autorisation puis acceptation de la même demande", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const bookings = [booking("visite", "u1")];
    const memory = memoryRepository(users, bookings);
    await expect(consumeResidentOffer({ id: "visite", clientId: "u1" }, memory.repository)).resolves.toBe("CONSUMED");
    bookings[0].status = "ACCEPTING";
    await expect(consumeResidentOffer({ id: "visite", clientId: "u1" }, memory.repository)).resolves.toBe("CONSUMED");
    expect(memory.writes()).toBe(1);
  });

  it("compte créé après une simulation sans compte : même e-mail normalisé, offre déjà utilisée", async () => {
    // Le second compte n'est relié au premier que par la clé unique de l'e-mail.
    const guest = { id: "invite", email: "  Client@Example.TEST ", phone: null };
    const account = { id: "compte", email: "client@example.test", phone: null };
    const bookings = [booking("visite", "invite", { status: "CONFIRMED", depositPaid: true })];
    const memory = memoryRepository([guest, account], bookings);
    memory.repository.loadHistory = async (user) => bookings.filter((entry) => entry.clientId === user.id);
    await expect(consumeResidentOffer({ id: "visite", clientId: "invite" }, memory.repository)).resolves.toBe("CONSUMED");
    expect([...memory.uses.keys()]).toEqual(["client@example.test"]);
    await expect(isResidentOfferUsed(account, memory.repository)).resolves.toBe(true);
    await expect(getResidentOfferUsage("compte", memory.repository)).resolves.toBe("USED");
    bookings.push(booking("garderie", "compte"));
    await expect(consumeResidentOffer({ id: "garderie", clientId: "compte" }, memory.repository)).resolves.toBe("CONFLICT");
  });

  it("compte lié par le téléphone avec une demande déjà acceptée : refus", async () => {
    const first = { id: "u1", email: "a@example.test", phone: "+33600000000" };
    const second = { id: "u2", email: "b@example.test", phone: "+33600000000" };
    const bookings = [booking("visite", "u1", { status: "CONFIRMED", depositPaid: true }), booking("garderie", "u2")];
    const memory = memoryRepository([first, second], bookings);
    await expect(getResidentOfferUsage("u2", memory.repository)).resolves.toBe("USED");
    await expect(consumeResidentOffer({ id: "garderie", clientId: "u2" }, memory.repository)).resolves.toBe("CONFLICT");
  });

  it("demande refusée ou expirée avant acceptation : l'offre est reprise par la suivante", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const bookings = [booking("visite", "u1"), booking("garderie", "u1")];
    const memory = memoryRepository(users, bookings);
    await expect(consumeResidentOffer({ id: "visite", clientId: "u1" }, memory.repository)).resolves.toBe("CONSUMED");
    await expect(getResidentOfferUsage("u1", memory.repository)).resolves.toBe("USED");
    bookings[0].status = "CANCELLED";
    bookings[0].cancellationOrigin = "TEAM";
    await expect(isResidentOfferUsed(users[0], memory.repository, "garderie")).resolves.toBe(false);
    await expect(consumeResidentOffer({ id: "garderie", clientId: "u1" }, memory.repository)).resolves.toBe("CONSUMED");
    expect(memory.uses.get("client@example.test")?.bookingId).toBe("garderie");

    bookings[1].status = "EXPIRED";
    bookings.push(booking("visite-2", "u1"));
    await expect(consumeResidentOffer({ id: "visite-2", clientId: "u1" }, memory.repository)).resolves.toBe("CONSUMED");
  });

  it("annulation par le client après acceptation : l'offre reste utilisée", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const bookings = [booking("visite", "u1", { status: "CANCELLED", cancellationOrigin: "CLIENT", depositPaid: true })];
    const memory = memoryRepository(users, bookings);
    await expect(getResidentOfferUsage("u1", memory.repository)).resolves.toBe("USED");
  });

  it("paiement pas encore autorisé : rien n'est consommé", async () => {
    const users = [{ id: "u1", email: "client@example.test", phone: null }];
    const bookings = [booking("visite", "u1", { payment: { status: "PENDING", stripePaymentId: null, paymentMethod: null } })];
    const memory = memoryRepository(users, bookings);
    await expect(getResidentOfferUsage("u1", memory.repository)).resolves.toBe("AVAILABLE");
    expect(memory.writes()).toBe(0);
  });
});

describe("base : clés uniques et migration additive", () => {
  const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8");

  it("clé unique sur l'e-mail normalisé et sur la réservation", () => {
    const model = schema.slice(schema.indexOf("model ResidentOfferUse"));
    expect(model).toMatch(/emailKey\s+String\s+@unique/);
    expect(model).toMatch(/bookingId\s+String\s+@unique/);
  });

  it("migration additive avec retour arrière", () => {
    const root = join(process.cwd(), "prisma/migrations");
    const name = readdirSync(root).find((entry) => entry.endsWith("_add_resident_offer"));
    expect(name).toBeDefined();
    const dir = join(root, name!);
    const sql = readFileSync(join(dir, "migration.sql"), "utf8");
    expect(sql).not.toMatch(/DROP|ALTER TABLE "Booking"/);
    expect(sql).toContain("ADD VALUE IF NOT EXISTS 'RESIDENT'");
    expect(readFileSync(join(dir, "down.sql"), "utf8")).toContain('DROP TABLE IF EXISTS "ResidentOfferUse"');
  });
});

describe("textes", () => {
  it("mêmes clés dans les quatre langues, sans tiret long ni demi-tiret", () => {
    const keys = Object.keys(RESIDENT_TEXTS.fr).sort();
    for (const locale of ["en", "es", "de"] as const) {
      expect(Object.keys(RESIDENT_TEXTS[locale]).sort()).toEqual(keys);
    }
    for (const texts of Object.values(RESIDENT_TEXTS)) {
      for (const text of Object.values(texts)) expect(text).not.toMatch(/[—–]/);
    }
  });

  it("prix inséré dans « Continuer à {prix} »", () => {
    expect(getResidentText("fr", "continueAt", { prix: "35,00 €" })).toBe("Continuer à 35,00 €");
    expect(getResidentText("de", "continueAt", { prix: "35,00 €" })).toBe("Weiter für 35,00 €");
  });
});
