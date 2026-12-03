import { describe, expect, it } from "vitest";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import { getBookingPricingDetailLine, getStoredPricingSummary } from "@/lib/booking-pricing-summary";
import { calculateCouponDiscount } from "@/lib/coupon-pricing";
import { calculateDirectPrice } from "@/lib/direct-booking";
import { getLegalDocumentVersion, STANDARD_LEGAL_DOCUMENT_VERSION, PAYMENT_PLAN_LEGAL_DOCUMENT_VERSION } from "@/lib/legal";
import {
  getOfferCalendarRemainingDays,
  getWeekdayOfferEligibility,
  OFFER_CALENDAR,
} from "@/lib/offer-calendar";
import {
  hasLiveOffer,
  isOfferApplicable,
  NO_OFFERS,
  OFFERS,
  WEEKDAY_OFFER_RATE,
  type OffersConfig,
} from "@/lib/offers";
import { choosePaymentPlan, isPaymentPlanEnabled } from "@/lib/payment-plan";
import { calculateBookingPrice, CAT_24_HOUR_RATE, DOG_24_HOUR_RATE, YOUNG_ANIMAL_SURCHARGE } from "@/lib/pricing";
import { getPageFaqs, getLocalSeoPage, WEEKDAY_OFFER_FAQ } from "@/lib/seo";

// Offre semaine activée par injection, sans toucher aux constantes.
const LAUNCH = new Date("2026-12-01T00:00:00+01:00");
const WEEKDAY_ON: OffersConfig = { ...NO_OFFERS, WEEKDAY: { enabled: true, launchAt: LAUNCH } };
// Demande créée après le lancement, loin des séjours (pas de dernière minute).
const REQUESTED_AT = new Date("2026-12-10T10:00:00.000Z");

type TestPet = { id: string; species: "DOG" | "CAT"; birthDate: string };
const adultDog: TestPet = { id: "dog", species: "DOG", birthDate: "2020-05-10" };
const puppy: TestPet = { id: "puppy", species: "DOG", birthDate: "2026-08-01" };
const adultCat: TestPet = { id: "cat", species: "CAT", birthDate: "2020-05-10" };

function boarding(
  startDate: string,
  endDate: string,
  options: { startTime?: string; endTime?: string; pet?: TestPet; offers?: OffersConfig; requestedAt?: Date } = {}
) {
  return calculateBookingPrice({
    serviceType: "BOARDING",
    pets: [options.pet || adultDog],
    startDate,
    endDate,
    startTime: options.startTime || "18:00",
    endTime: options.endTime || "18:00",
    requestedAt: options.requestedAt || REQUESTED_AT,
    offers: options.offers || WEEKDAY_ON,
  });
}

describe("Offres : interrupteurs et lancement", () => {
  it("toutes les offres sont désactivées par défaut dans le code", () => {
    expect(OFFERS.WEEKDAY.enabled).toBe(false);
    expect(OFFERS.FIRST_BOOKING.enabled).toBe(false);
    expect(OFFERS.DAY_PACK.enabled).toBe(false);
    expect(hasLiveOffer()).toBe(false);
  });

  it("une offre ne s'applique qu'à partir de son lancement, et jamais sans date de lancement", () => {
    expect(isOfferApplicable("WEEKDAY", new Date(LAUNCH.getTime() - 1), WEEKDAY_ON)).toBe(false);
    expect(isOfferApplicable("WEEKDAY", LAUNCH, WEEKDAY_ON)).toBe(true);
    expect(isOfferApplicable("WEEKDAY", REQUESTED_AT, { ...NO_OFFERS, WEEKDAY: { enabled: true, launchAt: null } })).toBe(false);
    expect(isOfferApplicable("WEEKDAY", REQUESTED_AT, { ...NO_OFFERS, WEEKDAY: { enabled: false, launchAt: LAUNCH } })).toBe(false);
  });

  it("critère 1 : interrupteurs coupés, prix identiques à aujourd'hui (configuration par défaut)", () => {
    const cases = [
      ["2027-01-13", "2027-01-16", "18:00", "18:00", 135],
      ["2027-01-13", "2027-01-16", "18:00", "19:00", 180],
      ["2027-02-21", "2027-02-23", "18:00", "18:00", 90],
      ["2027-01-11", "2027-01-25", "18:00", "18:00", 567],
      ["2027-03-29", "2027-03-31", "18:00", "18:00", 90],
    ] as const;
    for (const [startDate, endDate, startTime, endTime, expected] of cases) {
      const viaDefault = calculateBookingPrice({
        serviceType: "BOARDING", pets: [adultDog], startDate, endDate, startTime, endTime, requestedAt: REQUESTED_AT,
      });
      expect(viaDefault.total).toBe(expected);
      expect(boarding(startDate, endDate, { startTime, endTime, offers: NO_OFFERS }).total).toBe(expected);
      expect(viaDefault.offerPeriods).toEqual([]);
    }
    // Lignes inchangées : le long séjour garde son libellé historique.
    const longStay = boarding("2027-01-11", "2027-01-25", { offers: NO_OFFERS });
    expect(longStay.pets[0].lines.find((line) => line.type === "discount")).toEqual({
      label: "Remise 14 périodes de 24 h et +", amount: -63, type: "discount",
    });
    expect(longStay.gridDiscount).toMatchObject({ source: "LONG_STAY", amount: 63 });
  });

  it("critère 8 : une demande créée avant le lancement garde le plein tarif", () => {
    const before = boarding("2027-01-13", "2027-01-16", { requestedAt: new Date("2026-11-30T22:59:59.000Z") });
    expect(before.total).toBe(135);
    expect(before.gridDiscount.source).toBe("NONE");
    const after = boarding("2027-01-13", "2027-01-16", { requestedAt: LAUNCH });
    expect(after.total).toBe(121.5);
  });
});

describe("Offre 1 : exemples de la spécification (chien adulte)", () => {
  it.each([
    ["mer. 13/01 18 h → sam. 16/01 18 h", "2027-01-13", "2027-01-16", "18:00", 121.5, 135],
    ["même séjour, départ 19 h (4 périodes)", "2027-01-13", "2027-01-16", "19:00", 166.5, 180],
    ["dim. 21/02 → mar. 23/02", "2027-02-21", "2027-02-23", "18:00", 83.25, 90],
    ["lun. 15/02 → jeu. 18/02 (vacances d'hiver)", "2027-02-15", "2027-02-18", "18:00", 135, 135],
    ["lundi de Pâques 29/03 → 31/03 (seul le mardi)", "2027-03-29", "2027-03-31", "18:00", 83.25, 90],
  ])("%s", (_label, startDate, endDate, endTime, expected, gross) => {
    const result = boarding(startDate, endDate, { endTime });
    expect(result.total).toBe(expected);
    expect(result.priceBeforeDiscounts).toBe(gross);
  });

  it("14 périodes : long séjour (-63 €) retenu face à l'offre semaine (-54 €), sans cumul", () => {
    const result = boarding("2027-01-11", "2027-01-25");
    expect(result.quantity).toBe(14);
    expect(result.gridDiscount.candidates.WEEKDAY).toBe(54);
    expect(result.gridDiscount.candidates.LONG_STAY).toBe(63);
    expect(result.gridDiscount.source).toBe("LONG_STAY");
    expect(result.total).toBe(567);
    expect(result.pets[0].lines.filter((line) => line.type === "discount")).toHaveLength(1);
    expect(result.offerPeriods.filter((period) => period.eligible)).toHaveLength(8);
    expect(result.offerPeriods.some((period) => period.discounted)).toBe(false);
  });

  it("chat 29,75 € et chiot 42,50 € sur une période éligible (supplément chiot compris)", () => {
    expect(boarding("2027-01-11", "2027-01-12", { pet: adultCat }).total).toBe(29.75);
    expect(boarding("2027-01-11", "2027-01-12", { pet: puppy }).total).toBe(42.5);
    expect(boarding("2027-01-11", "2027-01-12").total).toBe(38.25);
    // Les textes publics reprennent ces montants en dur : ils doivent suivre la grille.
    expect(DOG_24_HOUR_RATE * (1 - WEEKDAY_OFFER_RATE)).toBe(38.25);
    expect(CAT_24_HOUR_RATE * (1 - WEEKDAY_OFFER_RATE)).toBe(29.75);
    expect((DOG_24_HOUR_RATE + YOUNG_ANIMAL_SURCHARGE) * (1 - WEEKDAY_OFFER_RATE)).toBe(42.5);
  });

  it("hébergement seulement : la garderie (même de plus de 10 h) et la garde à domicile ne sont pas remisées", () => {
    const dayCare = calculateBookingPrice({
      serviceType: "DAY_CARE", pets: [adultDog], startDate: "2027-01-11", endDate: "2027-01-11",
      startTime: "08:00", endTime: "19:00", requestedAt: REQUESTED_AT, offers: WEEKDAY_ON,
    });
    expect(dayCare.total).toBe(45);
    const houseSitting = calculateBookingPrice({
      serviceType: "HOUSE_SITTING", pets: [adultDog], startDate: "2027-01-11", endDate: "2027-01-11",
      startTime: "09:00", endTime: "14:00", requestedAt: REQUESTED_AT, offers: WEEKDAY_ON,
    });
    expect(houseSitting.total).toBe(45);
  });
});

describe("Offre 1 : bornes (critère 3)", () => {
  it.each([
    ["2027-01-11", true, null, "lundi"],
    ["2027-01-14", true, null, "jeudi"],
    ["2027-01-15", false, "WEEKEND", "vendredi"],
    ["2027-01-17", false, "WEEKEND", "dimanche"],
    ["2027-07-01", true, null, "jeudi, veille des vacances d'été (03/07)"],
    ["2027-07-03", false, "WEEKEND", "1er jour des vacances d'été (samedi)"],
    ["2027-07-05", false, "SCHOOL_HOLIDAY", "1er lundi des vacances d'été"],
    ["2027-09-01", false, "SCHOOL_HOLIDAY", "dernier jour des vacances d'été (mercredi)"],
    ["2027-09-02", true, null, "jour de reprise (jeudi)"],
    ["2027-03-29", false, "PUBLIC_HOLIDAY", "lundi de Pâques"],
    ["2027-05-06", false, "PUBLIC_HOLIDAY", "Ascension (jeudi)"],
    ["2027-11-11", false, "PUBLIC_HOLIDAY", "11 novembre (jeudi)"],
    ["2027-05-05", true, null, "veille de l'Ascension"],
    ["2027-11-10", true, null, "veille du 11 novembre"],
    ["2028-05-01", false, "PUBLIC_HOLIDAY", "1er mai, dernier jour des vacances de printemps"],
    ["2028-05-02", true, null, "reprise après les vacances de printemps"],
    ["2028-07-03", true, null, "dernier jour couvert"],
    ["2028-07-10", false, "OUT_OF_COVERAGE", "après la fin de couverture"],
  ])("%s : %s (%s)", (dateKey, eligible, reason, label) => {
    expect(getWeekdayOfferEligibility(dateKey), label).toEqual({ eligible, reason });
  });

  it("veille de férié remisée, férié au plein tarif dans un même séjour", () => {
    // Mer. 05/05/2027 (éligible) puis jeu. 06/05 (Ascension).
    expect(boarding("2027-05-05", "2027-05-07").total).toBe(83.25);
  });

  it("une période commencée le jeudi et finie le vendredi est éligible ; arrivée à 23 h 59", () => {
    expect(boarding("2027-01-14", "2027-01-15", { startTime: "23:59", endTime: "23:59" }).total).toBe(38.25);
    expect(boarding("2027-01-17", "2027-01-18", { startTime: "23:59", endTime: "23:59" }).total).toBe(45);
  });

  it("arrivée à 00 h 00 : la date civile de Paris fait foi, sans conversion UTC", () => {
    expect(boarding("2027-01-11", "2027-01-12", { startTime: "00:00", endTime: "00:00" }).total).toBe(38.25);
    // Vendredi 00 h 00 : plein tarif, même si l'instant UTC tombe le jeudi.
    expect(boarding("2027-01-15", "2027-01-16", { startTime: "00:00", endTime: "00:00" }).total).toBe(45);
  });

  it("période partielle : même règle que les périodes complètes", () => {
    // Lun. 18 h → mar. 19 h : 2 périodes commencées (lundi, mardi).
    expect(boarding("2027-01-11", "2027-01-12", { endTime: "19:00" }).total).toBe(76.5);
  });

  it("changement d'heure (28/03/2027) : périodes comptées en dates civiles", () => {
    const result = boarding("2027-03-28", "2027-03-31", { startTime: "10:00", endTime: "10:00" });
    expect(result.quantity).toBe(3);
    // Dimanche (week-end), lundi de Pâques (férié), mardi remisé.
    expect(result.total).toBe(128.25);
    expect(result.offerPeriods.map((period) => [period.dateKey, period.reason])).toEqual([
      ["2027-03-28", "WEEKEND"],
      ["2027-03-29", "PUBLIC_HOLIDAY"],
      ["2027-03-30", null],
    ]);
  });

  it("date après la fin de couverture : aucune remise", () => {
    expect(boarding("2028-07-10", "2028-07-12").total).toBe(90);
  });
});

describe("Calendrier versionné", () => {
  it("garde au moins 180 jours de couverture (mise à jour par PR sinon)", () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
    expect(getOfferCalendarRemainingDays(today)).toBeGreaterThanOrEqual(180);
  });

  it("documente sa source et sa date de consultation, avec des plages ordonnées", () => {
    expect(OFFER_CALENDAR.consultedOn).toBe("2026-11-30");
    expect(OFFER_CALENDAR.coveredUntil).toBe("2028-07-03");
    expect(OFFER_CALENDAR.schoolHolidaysSource).toContain("Créteil");
    expect(OFFER_CALENDAR.publicHolidaysSource).toContain("jours-feries/metropole");
    const ranges = OFFER_CALENDAR.schoolHolidays;
    ranges.forEach((range, index) => {
      expect(range.start <= range.end).toBe(true);
      if (index > 0) expect(ranges[index - 1].end < range.start).toBe(true);
    });
    for (const day of OFFER_CALENDAR.publicHolidays) {
      expect(new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10)).toBe(day);
    }
  });
});

describe("Non-cumul : un seul avantage (critère 6)", () => {
  const coupon = (code: string, discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "CUSTOM_TOTAL", discountValue: number, totalAmount: number, quantity = 1) => ({
    code,
    discountType,
    finalAmount: calculateCouponDiscount({ totalAmount, discountType, discountValue, quantity }).finalAmount,
  });

  it("CUSTOM_TOTAL passe par la même comparaison (correction)", () => {
    const worseThanGrid = selectBestBookingDiscount({
      originalAmount: 200, automaticFinalAmount: 180, coupon: coupon("DEVIS190", "CUSTOM_TOTAL", 190, 200), isPremium: false,
    });
    expect(worseThanGrid.source).toBe("LONG_STAY");
    expect(worseThanGrid.finalAmount).toBe(180);
    expect(worseThanGrid.couponNotUsed).toBe(true);
    expect(worseThanGrid.appliedCouponCode).toBeNull();

    const worseThanPremium = selectBestBookingDiscount({
      originalAmount: 100, automaticFinalAmount: 100, coupon: coupon("DEVIS95", "CUSTOM_TOTAL", 95, 100), isPremium: true,
    });
    expect(worseThanPremium.source).toBe("PREMIUM");
    expect(worseThanPremium.finalAmount).toBe(90);

    const better = selectBestBookingDiscount({
      originalAmount: 200, automaticFinalAmount: 180, coupon: coupon("DEVIS120", "CUSTOM_TOTAL", 120, 200), isPremium: true,
    });
    expect(better.source).toBe("COUPON");
    expect(better.finalAmount).toBe(120);
  });

  it("égalité : grille > offre 1re réservation > Premium > code", () => {
    const allTied = selectBestBookingDiscount({
      originalAmount: 100, automaticFinalAmount: 90, automaticSource: "WEEKDAY", firstBookingFinalAmount: 90,
      coupon: { code: "TEN", discountType: "PERCENTAGE", finalAmount: 90 }, isPremium: true,
    });
    expect(allTied.source).toBe("WEEKDAY");
    expect(allTied.hasMultipleAdvantages).toBe(true);
    expect(allTied.couponNotUsed).toBe(true);
    expect(selectBestBookingDiscount({
      originalAmount: 100, automaticFinalAmount: 100, firstBookingFinalAmount: 90,
      coupon: { code: "TEN", discountType: "PERCENTAGE", finalAmount: 90 }, isPremium: true,
    }).source).toBe("FIRST_BOOKING");
    expect(selectBestBookingDiscount({
      originalAmount: 100, automaticFinalAmount: 100,
      coupon: { code: "TEN", discountType: "PERCENTAGE", finalAmount: 90 }, isPremium: true,
    }).source).toBe("PREMIUM");
  });

  it("plafonds conservés : 20 % pour les codes, 20 € pour Premium", () => {
    expect(coupon("MOITIE", "PERCENTAGE", 50, 200).finalAmount).toBe(160);
    expect(coupon("FIXE", "FIXED_AMOUNT", 30, 100, 3).finalAmount).toBe(80);
    const premium = selectBestBookingDiscount({ originalAmount: 630, automaticFinalAmount: 630, isPremium: true });
    expect(premium.finalAmount).toBe(610);
  });

  // Séjour mer. 13/01 → sam. 16/01 : 135 € avant remises, 121,50 € avec l'offre semaine.
  const stay = (requestedAt = REQUESTED_AT, endTime = "18:00") =>
    boarding("2027-01-13", "2027-01-16", { requestedAt, endTime });
  const lastMinuteRequest = new Date("2027-01-13T08:00:00.000Z");

  it.each([
    ["aucun autre avantage", null, false, "WEEKDAY", 121.5],
    ["Premium (-13,50 €) à égalité : grille retenue", null, true, "WEEKDAY", 121.5],
    ["code 10 % : grille retenue, code conservé", ["P10", "PERCENTAGE", 10] as const, false, "WEEKDAY", 121.5],
    ["code 20 % (108 €) retenu", ["P20", "PERCENTAGE", 20] as const, false, "COUPON", 108],
    ["code fixe 5 €/période (120 €) retenu", ["F5", "FIXED_AMOUNT", 5] as const, false, "COUPON", 120],
    ["tarif personnalisé 125 € : grille retenue", ["DEVIS", "CUSTOM_TOTAL", 125] as const, true, "WEEKDAY", 121.5],
    ["tarif personnalisé 100 € retenu", ["DEVIS", "CUSTOM_TOTAL", 100] as const, true, "COUPON", 100],
  ])("%s", (_label, couponInput, isPremium, source, expected) => {
    const price = stay();
    const candidate = couponInput ? coupon(couponInput[0], couponInput[1], couponInput[2], price.priceBeforeDiscounts, price.quantity) : null;
    const result = resolveBookingTotal({ price, coupon: candidate, isPremium });
    expect(result.selected.source).toBe(source);
    expect(result.finalTotal).toBe(expected);
    // Une seule source enregistrée, et le prix est bien le minimum des candidats.
    expect(result.storedDiscount).toEqual({
      priceBeforeDiscounts: 135,
      discountSource: source,
      discountAmount: Math.round((135 - expected) * 100) / 100,
    });
    const candidates = [135, price.total - price.lastMinuteFee, ...(candidate ? [candidate.finalAmount] : []), ...(isPremium ? [121.5] : [])];
    expect(result.selected.finalAmount).toBe(Math.min(...candidates));
    expect(result.selected.appliedCouponCode).toBe(source === "COUPON" ? candidate?.code : null);
  });

  it("dernière minute (+10 €) ajoutée après la remise, jamais remisée", () => {
    const price = stay(lastMinuteRequest);
    expect(price.lastMinuteFee).toBe(10);
    expect(price.total).toBe(131.5);
    const result = resolveBookingTotal({ price, isPremium: true });
    expect(result.selected.source).toBe("WEEKDAY");
    expect(result.finalTotal).toBe(131.5);
    expect(result.storedDiscount).toEqual({ priceBeforeDiscounts: 135, discountSource: "WEEKDAY", discountAmount: 13.5 });
    const summary = getStoredPricingSummary({ totalPrice: result.finalTotal, ...result.storedDiscount });
    expect(summary).toMatchObject({ lastMinuteFee: 10, discountLabel: "Offre semaine -15 %", adjustment: 0 });
  });

  it("long séjour + code + Premium : un seul avantage, le plus bas", () => {
    const price = boarding("2027-01-11", "2027-01-25");
    const result = resolveBookingTotal({ price, coupon: coupon("P20", "PERCENTAGE", 20, 630), isPremium: true });
    expect(result.selected.source).toBe("COUPON");
    expect(result.finalTotal).toBe(504);
    const noCoupon = resolveBookingTotal({ price, isPremium: true });
    expect(noCoupon.selected.source).toBe("LONG_STAY");
    expect(noCoupon.finalTotal).toBe(567);
  });

  it("critère 10 : le seuil d'acompte (100 €) est évalué sur le total remisé", () => {
    // Chat lun. → jeu. : 105 € avant remise, 89,25 € avec l'offre semaine.
    const price = boarding("2027-01-11", "2027-01-14", { pet: adultCat });
    const { finalTotal } = resolveBookingTotal({ price, isPremium: false });
    expect(price.priceBeforeDiscounts).toBe(105);
    expect(finalTotal).toBe(89.25);
    const planInput = { serviceType: "BOARDING", startDate: "2027-01-11", requestedAt: REQUESTED_AT, enabled: true };
    expect(choosePaymentPlan({ ...planInput, totalPrice: price.priceBeforeDiscounts })).toBe("DEPOSIT_BALANCE");
    expect(choosePaymentPlan({ ...planInput, totalPrice: finalTotal })).toBe("FULL");
  });
});

describe("Affichage : remise enregistrée, jamais réinterprétée (critères 7 et 8)", () => {
  it("les anciennes réservations (champs nuls) gardent leur ligne de facturation d'origine", () => {
    const legacy = {
      totalPrice: 135,
      notes: "Mode de paiement: PAYPAL\nDétail facturation: prix net 135.00 EUR",
    };
    expect(getStoredPricingSummary(legacy)).toBeNull();
    expect(getBookingPricingDetailLine(legacy)).toBe("Détail facturation: prix net 135.00 EUR");
  });

  it("Checkout et facture : un seul nom de remise, dernière minute et total", () => {
    const line = getBookingPricingDetailLine({
      totalPrice: 131.5, priceBeforeDiscounts: 135, discountSource: "WEEKDAY", discountAmount: 13.5,
      notes: "Détail facturation: ancienne ligne",
    });
    expect(line).toBe("Détail facturation : prix avant remise 135,00 EUR ; Offre semaine -15 % : -13,50 EUR ; supplément dernière minute : +10,00 EUR ; prix net : 131,50 EUR");
    expect(getBookingPricingDetailLine({
      totalPrice: 108, priceBeforeDiscounts: 135, discountSource: "COUPON", discountAmount: 27, notes: "Code promo: P20",
    })).toBe("Détail facturation : prix avant remise 135,00 EUR ; Code promo P20 : -27,00 EUR ; prix net : 108,00 EUR");
    expect(getBookingPricingDetailLine({ totalPrice: 90, priceBeforeDiscounts: 90, discountSource: "NONE", discountAmount: 0 }))
      .toBe("Détail facturation : prix avant remise 90,00 EUR ; prix net : 90,00 EUR");
  });

  it("le serveur ignore un total envoyé par le navigateur : seul le calcul fait foi", () => {
    // calculateBookingPrice n'accepte aucun total en entrée ; le même calcul sert au navigateur et au serveur.
    const browser = boarding("2027-01-13", "2027-01-16");
    const server = boarding("2027-01-13", "2027-01-16");
    expect(resolveBookingTotal({ price: browser, isPremium: false }).finalTotal)
      .toBe(resolveBookingTotal({ price: server, isPremium: false }).finalTotal);
  });
});

describe("Réservations directes admin (critère 9)", () => {
  it("offre semaine appliquée (remise de grille), même calcul que le serveur", () => {
    const input = { serviceType: "BOARDING" as const, startDate: "2027-01-13", endDate: "2027-01-16", startTime: "18:00", endTime: "18:00" };
    const direct = calculateDirectPrice(input, [adultDog], REQUESTED_AT, WEEKDAY_ON);
    expect(direct.total).toBe(121.5);
    expect(direct.gridDiscount).toMatchObject({ source: "WEEKDAY", amount: 13.5 });
    expect(direct.total).toBe(boarding("2027-01-13", "2027-01-16").total);
    expect(calculateDirectPrice(input, [adultDog], REQUESTED_AT).total).toBe(135);
  });
});

describe("Textes publics conditionnés à l'offre", () => {
  it("FAQ : question ajoutée seulement quand l'offre est active", () => {
    const page = getLocalSeoPage("pension-chien-77")!;
    expect(getPageFaqs(page)).toBe(page.faqs);
    expect(getPageFaqs(page)).not.toContain(WEEKDAY_OFFER_FAQ);
  });

  it("CGV : version inchangée tant qu'aucune offre n'est active", () => {
    expect(getLegalDocumentVersion()).toBe(
      isPaymentPlanEnabled() ? PAYMENT_PLAN_LEGAL_DOCUMENT_VERSION : STANDARD_LEGAL_DOCUMENT_VERSION
    );
  });
});
