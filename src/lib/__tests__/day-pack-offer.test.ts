import { describe, expect, it } from "vitest";
import { resolveBookingTotal } from "@/lib/booking-discounts";
import { getBookingPricingDetailLine } from "@/lib/booking-pricing-summary";
import { calculateCouponDiscount } from "@/lib/coupon-pricing";
import { calculateDirectPrice } from "@/lib/direct-booking";
import { DAY_PACK_DAYS, DAY_PACK_PRICE, NO_OFFERS, OFFERS, type OffersConfig } from "@/lib/offers";
import { calculateBookingPrice, DOG_DAY_CARE_RATE, getDayPackHint } from "@/lib/pricing";
import { DAY_PACK_OFFER_FAQ, getLocalSeoPage, getPageFaqs } from "@/lib/seo";

// Forfait garderie activé par injection, sans toucher aux constantes.
const LAUNCH = new Date("2026-12-01T00:00:00+01:00");
const DAY_PACK_ON: OffersConfig = { ...NO_OFFERS, DAY_PACK: { enabled: true, launchAt: LAUNCH } };
// Demande créée après le lancement, loin des dates (pas de dernière minute).
const REQUESTED_AT = new Date("2026-12-10T10:00:00.000Z");

type TestPet = { id: string; species: "DOG" | "CAT"; birthDate: string };
const adultDog: TestPet = { id: "dog", species: "DOG", birthDate: "2020-05-10" };
const secondDog: TestPet = { id: "dog-2", species: "DOG", birthDate: "2019-03-02" };
const puppy: TestPet = { id: "puppy", species: "DOG", birthDate: "2026-08-01" };
const adultCat: TestPet = { id: "cat", species: "CAT", birthDate: "2020-05-10" };

function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// Garderie de `days` dates consécutives à partir du lun. 11/01/2027, 8 h → 18 h.
function dayCare(
  days: number,
  options: { pets?: TestPet[]; startDate?: string; endTime?: string; offers?: OffersConfig; requestedAt?: Date } = {}
) {
  const startDate = options.startDate || "2027-01-11";
  return calculateBookingPrice({
    serviceType: "DAY_CARE",
    pets: options.pets || [adultDog],
    startDate,
    endDate: addDays(startDate, days - 1),
    startTime: "08:00",
    endTime: options.endTime || "18:00",
    requestedAt: options.requestedAt || REQUESTED_AT,
    offers: options.offers || DAY_PACK_ON,
  });
}

describe("Offre 3 : interrupteur et lancement", () => {
  it("désactivée par défaut dans le code", () => {
    expect(OFFERS.DAY_PACK).toEqual({ enabled: false, launchAt: null });
  });

  it("critère 1 : interrupteur coupé, prix identiques à aujourd'hui (35 € par jour)", () => {
    for (const days of [1, 4, 5, 6, 7, 10]) {
      const viaDefault = calculateBookingPrice({
        serviceType: "DAY_CARE", pets: [adultDog], startDate: "2027-01-11", endDate: addDays("2027-01-11", days - 1),
        startTime: "08:00", endTime: "18:00", requestedAt: REQUESTED_AT,
      });
      expect(viaDefault.total).toBe(days * DOG_DAY_CARE_RATE);
      expect(viaDefault.gridDiscount.source).toBe("NONE");
      expect(viaDefault.dayPack.applies).toBe(false);
      expect(dayCare(days, { offers: NO_OFFERS }).total).toBe(days * DOG_DAY_CARE_RATE);
    }
    expect(dayCare(5, { pets: [puppy], offers: NO_OFFERS }).total).toBe(200);
    expect(dayCare(5, { pets: [adultDog, secondDog], offers: NO_OFFERS }).total).toBe(350);
  });

  it("critère 8 : une demande créée avant le lancement garde le plein tarif", () => {
    const before = dayCare(5, { requestedAt: new Date(LAUNCH.getTime() - 1) });
    expect(before.total).toBe(175);
    expect(before.gridDiscount.source).toBe("NONE");
    expect(dayCare(5, { requestedAt: LAUNCH }).total).toBe(150);
  });
});

describe("Offre 3 : montants de la règle (critère 4)", () => {
  it.each([
    [4, 140, "NONE"],
    [5, 150, "DAY_PACK"],
    [6, 185, "DAY_PACK"],
    [7, 220, "DAY_PACK"],
    [10, 300, "DAY_PACK"],
  ])("chien adulte, %i jours consécutifs = %i €", (days, expected, source) => {
    const price = dayCare(days);
    expect(price.total).toBe(expected);
    expect(price.priceBeforeDiscounts).toBe(days * DOG_DAY_CARE_RATE);
    expect(price.gridDiscount.source).toBe(source);
    expect(price.gridDiscount.amount).toBe(days * DOG_DAY_CARE_RATE - expected);
  });

  it("constantes : bloc de 5 jours à 150 €", () => {
    expect(DAY_PACK_DAYS).toBe(5);
    expect(DAY_PACK_PRICE).toBe(150);
  });

  it("week-end compris s'il tombe dans la plage (ven. 08/01 → mar. 12/01/2027)", () => {
    expect(dayCare(5, { startDate: "2027-01-08" }).total).toBe(150);
  });

  it("chiot : supplément conservé, 5 jours = 175 €", () => {
    const price = dayCare(5, { pets: [puppy] });
    expect(price.priceBeforeDiscounts).toBe(200);
    expect(price.total).toBe(175);
  });

  it("deux chiens sur 5 jours = 300 €", () => {
    const price = dayCare(5, { pets: [adultDog, secondDog] });
    expect(price.total).toBe(300);
    expect(price.pets.map((pet) => pet.total)).toEqual([150, 150]);
  });

  it("chat exclu : 5 jours au tarif habituel", () => {
    const price = dayCare(5, { pets: [adultCat] });
    expect(price.total).toBe(150);
    expect(price.gridDiscount.source).toBe("NONE");
  });

  it("journées de plus de 10 h (tarif 24 h) exclues", () => {
    const price = dayCare(5, { endTime: "18:01" });
    expect(price.total).toBe(225);
    expect(price.gridDiscount.source).toBe("NONE");
    expect(price.dayPack.applies).toBe(false);
    // Exactement 10 h : forfait appliqué.
    expect(dayCare(5, { endTime: "18:00" }).total).toBe(150);
  });

  it("réservation mixte chien + chat : seul le chien est remisé", () => {
    const price = dayCare(5, { pets: [adultDog, adultCat] });
    expect(price.priceBeforeDiscounts).toBe(325);
    expect(price.total).toBe(300);
    const [dog, cat] = price.pets;
    expect(dog.total).toBe(150);
    expect(cat.total).toBe(150);
    expect(cat.lines.some((line) => line.type === "discount")).toBe(false);
  });

  it("une seule ligne de remise, au nom du forfait", () => {
    const discountLines = dayCare(10).pets[0].lines.filter((line) => line.type === "discount");
    expect(discountLines).toEqual([{ label: "Forfait garderie 5 jours consécutifs (chien)", amount: -50, type: "discount" }]);
  });

  it("dernière minute ajoutée après le forfait, jamais remisée", () => {
    const price = dayCare(5, { requestedAt: new Date("2027-01-11T05:00:00.000Z") });
    expect(price.lastMinuteFee).toBe(10);
    expect(price.total).toBe(160);
    expect(resolveBookingTotal({ price, isPremium: true }).finalTotal).toBe(160);
  });
});

describe("Offre 3 : non-cumul (critère 6)", () => {
  const coupon = (code: string, discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "CUSTOM_TOTAL", discountValue: number, totalAmount: number, quantity = 1) => ({
    code,
    discountType,
    finalAmount: calculateCouponDiscount({ totalAmount, discountType, discountValue, quantity }).finalAmount,
  });

  it("chien adulte 5 jours : Premium 157,50 €, forfait 150 € retenu", () => {
    const price = dayCare(5);
    const result = resolveBookingTotal({ price, isPremium: true });
    expect(result.selected.source).toBe("DAY_PACK");
    expect(result.finalTotal).toBe(150);
    expect(result.selected.hasMultipleAdvantages).toBe(true);
    expect(result.storedDiscount).toEqual({ priceBeforeDiscounts: 175, discountSource: "DAY_PACK", discountAmount: 25 });
  });

  it("10 jours : Premium 330 € (plafond 20 €), forfait 300 € retenu", () => {
    const result = resolveBookingTotal({ price: dayCare(10), isPremium: true });
    expect(result.selected.source).toBe("DAY_PACK");
    expect(result.finalTotal).toBe(300);
  });

  it("chiot 5 jours : forfait 175 € face à Premium 180 € ; un code 20 % (160 €) l'emporte", () => {
    const price = dayCare(5, { pets: [puppy] });
    expect(resolveBookingTotal({ price, isPremium: true }).finalTotal).toBe(175);
    expect(resolveBookingTotal({ price, isPremium: true }).selected.source).toBe("DAY_PACK");
    const withCode = resolveBookingTotal({ price, coupon: coupon("P20", "PERCENTAGE", 20, 200), isPremium: true });
    expect(withCode.selected.source).toBe("COUPON");
    expect(withCode.finalTotal).toBe(160);
    expect(withCode.storedDiscount).toEqual({ priceBeforeDiscounts: 200, discountSource: "COUPON", discountAmount: 40 });
  });

  it.each([
    ["code 10 % : forfait retenu, code conservé", ["P10", "PERCENTAGE", 10] as const, "DAY_PACK", 150],
    ["code fixe 5 €/jour (150 €) à égalité : forfait retenu", ["F5", "FIXED_AMOUNT", 5] as const, "DAY_PACK", 150],
    ["tarif personnalisé 155 € : forfait retenu", ["DEVIS", "CUSTOM_TOTAL", 155] as const, "DAY_PACK", 150],
    ["tarif personnalisé 140 € retenu", ["DEVIS", "CUSTOM_TOTAL", 140] as const, "COUPON", 140],
  ])("chien adulte 5 jours, %s", (_label, [code, type, value], source, expected) => {
    const price = dayCare(5);
    const candidate = coupon(code, type, value, price.priceBeforeDiscounts, price.quantity);
    const result = resolveBookingTotal({ price, coupon: candidate, isPremium: false });
    expect(result.selected.source).toBe(source);
    expect(result.finalTotal).toBe(expected);
    expect(result.selected.finalAmount).toBe(Math.min(175, 150, candidate.finalAmount));
    expect(result.selected.couponNotUsed).toBe(source !== "COUPON");
  });

  it("réservation mixte : la réservation entière reste soumise au non-cumul", () => {
    // 325 € avant remises : forfait 300 €, Premium 305 €, code 20 % 260 €.
    const price = dayCare(5, { pets: [adultDog, adultCat] });
    expect(resolveBookingTotal({ price, isPremium: true }).finalTotal).toBe(300);
    const withCode = resolveBookingTotal({ price, coupon: coupon("P20", "PERCENTAGE", 20, 325), isPremium: true });
    expect(withCode.selected.source).toBe("COUPON");
    expect(withCode.finalTotal).toBe(260);
  });

  it("facture et Checkout : un seul nom de remise", () => {
    expect(getBookingPricingDetailLine({ totalPrice: 150, priceBeforeDiscounts: 175, discountSource: "DAY_PACK", discountAmount: 25 }))
      .toBe("Détail facturation : prix avant remise 175,00 EUR ; Forfait garderie 5 jours : -25,00 EUR ; prix net : 150,00 EUR");
  });
});

describe("Offre 3 : calculateur", () => {
  it("à 4 jours : le 5e jour consécutif porte le total à 150 € (chiot 175 €)", () => {
    expect(getDayPackHint(dayCare(4).dayPack, false)).toEqual({ kind: "NEXT_DAY", day: 5, totalAtNextDay: 150 });
    expect(getDayPackHint(dayCare(4, { pets: [puppy] }).dayPack, true)).toEqual({ kind: "NEXT_DAY", day: 5, totalAtNextDay: 175 });
  });

  it("avant 5 jours, le forfait est indiqué ; au-delà, rien sauf avant un bloc complet", () => {
    for (const days of [1, 2, 3]) expect(getDayPackHint(dayCare(days).dayPack, false)).toEqual({ kind: "OFFER" });
    expect(getDayPackHint(dayCare(5).dayPack, false)).toBeNull();
    expect(getDayPackHint(dayCare(6).dayPack, false)).toBeNull();
    expect(getDayPackHint(dayCare(9).dayPack, false)).toEqual({ kind: "NEXT_DAY", day: 10, totalAtNextDay: 300 });
  });

  it("rien sans offre active, ni pour une journée de plus de 10 h", () => {
    expect(getDayPackHint(dayCare(4, { offers: NO_OFFERS }).dayPack, false)).toBeNull();
    expect(getDayPackHint(dayCare(4, { endTime: "19:00" }).dayPack, false)).toBeNull();
  });
});

describe("Offre 3 : réservations directes admin (critère 9)", () => {
  it("forfait appliqué (remise de grille), même calcul que le serveur", () => {
    const input = { serviceType: "DAY_CARE" as const, startDate: "2027-01-11", endDate: "2027-01-15", startTime: "08:00", endTime: "18:00" };
    const direct = calculateDirectPrice(input, [adultDog], REQUESTED_AT, DAY_PACK_ON);
    expect(direct.total).toBe(150);
    expect(direct.gridDiscount).toMatchObject({ source: "DAY_PACK", amount: 25 });
    expect(direct.total).toBe(dayCare(5).total);
    expect(calculateDirectPrice(input, [adultDog], REQUESTED_AT).total).toBe(175);
  });
});

describe("Offre 3 : textes publics conditionnés à l'offre", () => {
  it("FAQ (et données structurées) : question ajoutée aux pages garderie seulement quand l'offre est active", () => {
    const page = getLocalSeoPage("garde-chien-77")!;
    expect(getPageFaqs(page)).toBe(page.faqs);
    expect(getPageFaqs(page, REQUESTED_AT, DAY_PACK_ON)).toEqual([...page.faqs, DAY_PACK_OFFER_FAQ]);
    expect(getPageFaqs(page, new Date(LAUNCH.getTime() - 1), DAY_PACK_ON)).toBe(page.faqs);
    const catPage = getLocalSeoPage("garde-chat-77")!;
    expect(getPageFaqs(catPage, REQUESTED_AT, DAY_PACK_ON)).toBe(catPage.faqs);
  });
});
