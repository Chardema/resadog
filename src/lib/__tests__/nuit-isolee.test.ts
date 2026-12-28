import { describe, expect, it, vi } from "vitest";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import {
  assessIsolatedNight,
  getIsolatedNightDays,
  hasIsolatedNightChanged,
  isInIsolatedNightWindow,
  isIsolatedNightDay,
  isIsolatedNightEnabled,
  recheckIsolatedNight,
} from "@/lib/nuit-isolee";
import { assessIsolatedNightInDb } from "@/lib/nuit-isolee-server";
import { ISOLATED_NIGHT_TEXTS, getIsolatedNightText } from "@/lib/nuit-isolee-texts";
import { calculateBookingPrice, getIsolatedNightDiscount } from "@/lib/pricing";

// Nuit isolée : fenêtre, bornes de 24 h, changements d'heure de Paris,
// exclusions, non-cumul, réglage coupé, recontrôle. Horloge injectée, base
// simulée, aucun réseau.

const DOG = { id: "pet-dog", species: "DOG" as const, age: 5 };
const CAT = { id: "pet-cat", species: "CAT" as const, age: 5 };
const booked = (date: string) => ({ date, reason: "BOOKED" as const });

// Nuit du 10 avril 2027 (heure d'été de Paris, début à 10 h = 08:00 UTC).
const NIGHT = "2027-04-10";
const NEIGHBOURS = [booked("2027-04-09"), booked("2027-04-11")];

const assess = (overrides: Partial<Parameters<typeof assessIsolatedNight>[0]> = {}) =>
  assessIsolatedNight({
    enabled: true,
    serviceType: "BOARDING",
    pets: [DOG],
    startDate: NIGHT,
    endDate: "2027-04-11",
    startTime: "10:00",
    quantity: 1,
    now: new Date("2027-04-05T09:00:00.000Z"),
    entries: NEIGHBOURS,
    ...overrides,
  });

function total(pet: typeof DOG | typeof CAT, now: Date) {
  const price = calculateBookingPrice({
    serviceType: "BOARDING", pets: [pet], startDate: NIGHT, endDate: "2027-04-11",
    startTime: "10:00", endTime: "10:00", requestedAt: now,
  });
  const decision = assessIsolatedNight({
    enabled: true, serviceType: "BOARDING", pets: [pet], startDate: NIGHT, endDate: "2027-04-11",
    startTime: "10:00", quantity: 1, now, entries: NEIGHBOURS,
  });
  return resolveBookingTotal({
    price,
    isPremium: false,
    isolatedNightDiscount: decision.eligible ? decision.discount : null,
  });
}

describe("remise", () => {
  it("15 % arrondis au centime", () => {
    expect(getIsolatedNightDiscount("DOG")).toBe(6.75);
    expect(getIsolatedNightDiscount("CAT")).toBe(5.25);
  });

  it("exactement 24 h avant : 38,25 € (chien) et 29,75 € (chat), sans supplément", () => {
    const now = new Date("2027-04-09T08:00:00.000Z");
    expect(total(DOG, now).finalTotal).toBe(38.25);
    expect(total(CAT, now).finalTotal).toBe(29.75);
    expect(total(DOG, now).selected.source).toBe("ISOLATED_NIGHT");
  });

  it("à 23 h 59 avant : supplément de 10 € ajouté après la remise (48,25 € et 39,75 €)", () => {
    const now = new Date("2027-04-09T08:01:00.000Z");
    expect(total(DOG, now).finalTotal).toBe(48.25);
    expect(total(CAT, now).finalTotal).toBe(39.75);
  });

  it("une seule remise : un code plus avantageux l'emporte", () => {
    const price = calculateBookingPrice({
      serviceType: "BOARDING", pets: [DOG], startDate: NIGHT, endDate: "2027-04-11",
      startTime: "10:00", endTime: "10:00", requestedAt: new Date("2027-04-05T09:00:00.000Z"),
    });
    const best = selectBestBookingDiscount({
      originalAmount: price.priceBeforeDiscounts,
      automaticFinalAmount: price.priceBeforeDiscounts,
      coupon: { code: "FICTIF", discountType: "FIXED_AMOUNT" as const, finalAmount: 30 },
      isPremium: false,
      isolatedNightFinalAmount: price.priceBeforeDiscounts - 6.75,
    });
    expect(best.source).toBe("COUPON");
    expect(best.finalAmount).toBe(30);
    expect(best.couponNotUsed).toBe(false);
  });

  it("une remise isolée plus avantageuse qu'un code : le code n'est pas consommé", () => {
    const best = selectBestBookingDiscount({
      originalAmount: 45,
      automaticFinalAmount: 45,
      coupon: { code: "FICTIF", discountType: "FIXED_AMOUNT" as const, finalAmount: 42 },
      isPremium: false,
      isolatedNightFinalAmount: 38.25,
    });
    expect(best.source).toBe("ISOLATED_NIGHT");
    expect(best.couponNotUsed).toBe(true);
  });

  it("sans remise isolée, le total est celui d'avant", () => {
    const price = calculateBookingPrice({
      serviceType: "BOARDING", pets: [DOG], startDate: NIGHT, endDate: "2027-04-11",
      startTime: "10:00", endTime: "10:00", requestedAt: new Date("2027-04-05T09:00:00.000Z"),
    });
    expect(resolveBookingTotal({ price, isPremium: false }).finalTotal)
      .toBe(resolveBookingTotal({ price, isPremium: false, isolatedNightDiscount: null }).finalTotal);
    expect(resolveBookingTotal({ price, isPremium: false }).finalTotal).toBe(45);
  });
});

describe("fenêtre de réservation (jours de Paris)", () => {
  const inWindow = (startDate: string, now: string, startTime = "10:00") =>
    isInIsolatedNightWindow({ startDate, startTime, now: new Date(now) });

  it("J-8 exclu, J-7 inclus, J inclus", () => {
    expect(inWindow("2027-04-10", "2027-04-02T09:00:00.000Z")).toBe(false);
    expect(inWindow("2027-04-10", "2027-04-03T09:00:00.000Z")).toBe(true);
    expect(inWindow("2027-04-10", "2027-04-10T05:00:00.000Z")).toBe(true);
  });

  it("le début doit rester à venir", () => {
    expect(inWindow("2027-04-10", "2027-04-10T08:00:00.000Z")).toBe(false);
    expect(inWindow("2027-04-10", "2027-04-10T07:59:00.000Z")).toBe(true);
    expect(inWindow("2027-04-10", "2027-04-11T09:00:00.000Z")).toBe(false);
  });

  it("minuit de Paris : 23 h 59 la veille de J-8 est exclu, 00 h 00 est inclus", () => {
    // 2 avril 23:59 Paris (UTC+2) = 21:59Z : J-8 par rapport au 10 avril.
    expect(inWindow("2027-04-10", "2027-04-02T21:59:00.000Z")).toBe(false);
    expect(inWindow("2027-04-10", "2027-04-02T22:00:00.000Z")).toBe(true);
  });

  it("passage à l'heure d'été (28 mars 2027)", () => {
    // 27 mars 23:30 UTC = 28 mars 00:30 à Paris (UTC+1) : J = 28 mars.
    const now = "2027-03-27T23:30:00.000Z";
    expect(inWindow("2027-04-04", now)).toBe(true);
    expect(inWindow("2027-04-05", now)).toBe(false);
    // 27 mars 22:59 UTC = 27 mars 23:59 à Paris : J = 27 mars.
    expect(inWindow("2027-04-03", "2027-03-27T22:59:00.000Z")).toBe(true);
    expect(inWindow("2027-04-04", "2027-03-27T22:59:00.000Z")).toBe(false);
  });

  it("passage à l'heure d'hiver (31 octobre 2027)", () => {
    // 30 octobre 22:30 UTC = 31 octobre 00:30 à Paris (UTC+2) : J = 31 octobre.
    const now = "2027-10-30T22:30:00.000Z";
    expect(inWindow("2027-11-07", now)).toBe(true);
    expect(inWindow("2027-11-08", now)).toBe(false);
    // 31 octobre 23:30 UTC = 1er novembre 00:30 à Paris (UTC+1).
    expect(inWindow("2027-11-08", "2027-10-31T23:30:00.000Z")).toBe(true);
    expect(inWindow("2027-11-09", "2027-10-31T23:30:00.000Z")).toBe(false);
  });

  it("24 h exactes à travers le changement d'heure : pas de supplément", () => {
    // Début le 28 mars à 10 h Paris (déjà UTC+2, 08:00Z) ; 24 h avant = 27 mars 08:00Z.
    const price = (requestedAt: string) => calculateBookingPrice({
      serviceType: "BOARDING", pets: [DOG], startDate: "2027-03-28", endDate: "2027-03-29",
      startTime: "10:00", endTime: "10:00", requestedAt: new Date(requestedAt),
    }).lastMinuteFee;
    expect(price("2027-03-27T08:00:00.000Z")).toBe(0);
    expect(price("2027-03-27T08:01:00.000Z")).toBe(10);
  });
});

describe("éligibilité", () => {
  it("une nuit libre entre deux nuits occupées, seule : éligible", () => {
    expect(assess()).toEqual({ eligible: true, discount: 6.75 });
    expect(assess({ pets: [CAT] })).toEqual({ eligible: true, discount: 5.25 });
  });

  it("deux nuits libres consécutives : non éligible", () => {
    expect(assess({ entries: [booked("2027-04-09"), booked("2027-04-12")] })).toEqual({ eligible: false, reason: "NOT_ISOLATED" });
    expect(assess({ entries: [booked("2027-04-08")] })).toEqual({ eligible: false, reason: "NOT_ISOLATED" });
  });

  it("une seule voisine occupée : non éligible", () => {
    expect(assess({ entries: [booked("2027-04-09")] }).eligible).toBe(false);
    expect(assess({ entries: [booked("2027-04-11")] }).eligible).toBe(false);
  });

  it("nuit déjà prise : non éligible", () => {
    expect(assess({ entries: [...NEIGHBOURS, booked(NIGHT)] }).eligible).toBe(false);
  });

  it("un blocage manuel voisin n'est pas une nuit occupée", () => {
    expect(assess({ entries: [{ date: "2027-04-09", reason: "BLOCKED" }, booked("2027-04-11")] }).eligible).toBe(false);
  });

  it("séjour multiple, plusieurs animaux, autre prestation : non éligible", () => {
    expect(assess({ endDate: "2027-04-12" })).toEqual({ eligible: false, reason: "NOT_SINGLE_NIGHT" });
    expect(assess({ quantity: 2 })).toEqual({ eligible: false, reason: "NOT_SINGLE_NIGHT" });
    expect(assess({ pets: [DOG, CAT] })).toEqual({ eligible: false, reason: "NOT_SINGLE_NIGHT" });
    expect(assess({ serviceType: "DOG_WALKING" })).toEqual({ eligible: false, reason: "NOT_SINGLE_NIGHT" });
  });

  it("hors fenêtre : non éligible", () => {
    expect(assess({ now: new Date("2027-04-02T09:00:00.000Z") })).toEqual({ eligible: false, reason: "OUT_OF_WINDOW" });
  });

  it("repère du calendrier : mêmes règles côté navigateur", () => {
    const unavailable = new Set(["2027-04-09", "2027-04-11"]);
    expect(isIsolatedNightDay(NIGHT, unavailable, new Set())).toBe(true);
    expect(isIsolatedNightDay(NIGHT, unavailable, new Set(["2027-04-09"]))).toBe(false);
    expect(isIsolatedNightDay("2027-04-12", unavailable, new Set())).toBe(false);
    const now = new Date("2027-04-05T09:00:00.000Z");
    expect(getIsolatedNightDays({ unavailable, noDeparture: new Set(), now })).toEqual([NIGHT]);
    expect(getIsolatedNightDays({ unavailable, noDeparture: new Set(), now: new Date("2027-04-02T09:00:00.000Z") })).toEqual([]);
  });
});

describe("réglage serveur", () => {
  it("absent ou autre que « true » : désactivé", () => {
    expect(isIsolatedNightEnabled({})).toBe(false);
    expect(isIsolatedNightEnabled({ NUIT_ISOLEE_ACTIVE: "" })).toBe(false);
    expect(isIsolatedNightEnabled({ NUIT_ISOLEE_ACTIVE: "false" })).toBe(false);
    expect(isIsolatedNightEnabled({ NUIT_ISOLEE_ACTIVE: "true" })).toBe(true);
  });

  it("désactivé : aucune lecture de la base, aucune remise", async () => {
    const db = new Proxy({}, { get: () => { throw new Error("base lue"); } });
    const result = await assessIsolatedNightInDb(db as never, {
      enabled: false, serviceType: "BOARDING", pets: [DOG], startDate: NIGHT, endDate: "2027-04-11",
      startTime: "10:00", quantity: 1, now: new Date("2027-04-05T09:00:00.000Z"),
    });
    expect(result).toEqual({ eligible: false, reason: "DISABLED" });
  });

  it("demande hors règle : aucune lecture de la base", async () => {
    const db = new Proxy({}, { get: () => { throw new Error("base lue"); } });
    const result = await assessIsolatedNightInDb(db as never, {
      enabled: true, serviceType: "BOARDING", pets: [DOG], startDate: NIGHT, endDate: "2027-04-13",
      startTime: "10:00", quantity: 3, now: new Date("2027-04-05T09:00:00.000Z"),
    });
    expect(result.eligible).toBe(false);
  });
});

describe("nuit voisine libérée et nuit prise", () => {
  it("le nouvel accord n'est demandé que si le prix change", () => {
    expect(hasIsolatedNightChanged({ browserExpects: true, eligible: false, totalWith: 38.25, totalWithout: 45 })).toBe(true);
    expect(hasIsolatedNightChanged({ browserExpects: true, eligible: true, totalWith: 38.25, totalWithout: 45 })).toBe(false);
    expect(hasIsolatedNightChanged({ browserExpects: false, eligible: false, totalWith: 45, totalWithout: 45 })).toBe(false);
    expect(hasIsolatedNightChanged({ browserExpects: true, eligible: false, totalWith: 30, totalWithout: 30 })).toBe(false);
  });

  it("recontrôle au paiement", () => {
    expect(recheckIsolatedNight(NIGHT, NEIGHBOURS)).toBe("OK");
    expect(recheckIsolatedNight(NIGHT, [booked("2027-04-11")])).toBe("LOST");
    expect(recheckIsolatedNight(NIGHT, [booked("2027-04-09")])).toBe("LOST");
    expect(recheckIsolatedNight(NIGHT, [...NEIGHBOURS, booked(NIGHT)])).toBe("TAKEN");
  });

  it("une garderie voisine n'est pas une nuit occupée, sur la nuit choisie elle la prend", () => {
    const dayCare = (date: string) => ({ date, reason: "OTHER_SERVICE" as const });
    expect(recheckIsolatedNight(NIGHT, [booked("2027-04-09"), dayCare("2027-04-11")])).toBe("LOST");
    expect(recheckIsolatedNight(NIGHT, [...NEIGHBOURS, dayCare(NIGHT)])).toBe("TAKEN");
  });
});

describe("textes", () => {
  const locales = ["fr", "en", "es", "de"] as const;

  it("les quatre langues ont les mêmes clés", () => {
    const keys = Object.keys(ISOLATED_NIGHT_TEXTS.fr).sort();
    for (const locale of locales) expect(Object.keys(ISOLATED_NIGHT_TEXTS[locale]).sort()).toEqual(keys);
  });

  it("aucun tiret long ni demi-tiret, aucune mention de débit au clic", () => {
    for (const locale of locales) {
      for (const text of Object.values(ISOLATED_NIGHT_TEXTS[locale])) {
        expect(text).not.toMatch(/[–—]/);
        expect(text.toLowerCase()).not.toMatch(/aucun débit|débité 0|no charge|kein abbuchung/);
      }
    }
  });

  it("le supplément est nommé dans le texte de dernière minute", () => {
    expect(getIsolatedNightText("fr", "i2", { montant: "10 €" })).toContain("10 €");
    expect(getIsolatedNightText("fr", "i3")).toBe("Une nuit voisine vient de se libérer. La remise ne s’applique plus. Vérifiez le nouveau prix avant de payer.");
  });
});

vi.useRealTimers();
