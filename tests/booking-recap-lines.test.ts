import { describe, expect, it } from "vitest";
import { getMergedVisitLine, getPetSubtotalBeforeDiscounts, type RecapPetDetail } from "@/lib/booking-recap-lines";
import { calculateBookingPrice, LAST_MINUTE_FEE, LAST_MINUTE_LABEL } from "@/lib/pricing";
import { resolveBookingTotal } from "@/lib/booking-discounts";
import { calculateCouponDiscount } from "@/lib/coupon-pricing";
import { formatEuroAmount, MULTIPLICATION_SIGN } from "@/lib/booking-locale-format";
import { translateFrenchText } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-core";

// Récapitulatif du tunnel (visite à domicile, promenade) : la ligne des
// passages montre le prix unitaire réel, la dernière minute reste sur sa
// propre ligne, sous-total et total sont ceux du calcul serveur.

const dog = { id: "chien-1", species: "DOG" as const, age: 4 };
// Demande le 08/12/2026 à 08:00 (Paris) : une visite le jour même à 09:00 est
// de dernière minute, une visite le 20/12 ne l'est pas.
const requestedAt = new Date("2026-12-08T07:00:00.000Z");

type Slot = { date: string; startTime: string; duration: number };

// Même construction que calculatePriceDetailForPet (src/app/(site)/booking/page.tsx),
// pour un seul animal ou l'animal principal.
function price(serviceType: "DROP_IN" | "DOG_WALKING", slots: Slot[]) {
  const priceResult = calculateBookingPrice({
    serviceType,
    pets: [dog],
    pricingContextPets: [dog],
    startDate: slots[0].date,
    endDate: slots[slots.length - 1].date,
    visitSlots: slots,
    requestedAt,
  });
  const petPrice = priceResult.pets[0];
  const priceLines: RecapPetDetail["priceLines"] = petPrice.rateGroups.map((group) => ({
    amount: group.total,
    type: group.type,
    total: group.total,
  }));
  if (priceResult.durationExtra > 0) {
    priceLines.push({ amount: priceResult.durationExtra, type: "surcharge", total: priceResult.durationExtra });
  }
  if (priceResult.lastMinuteFee > 0) {
    priceLines.push({ amount: priceResult.lastMinuteFee, type: "surcharge", total: priceResult.lastMinuteFee });
  }
  const detail: RecapPetDetail = {
    total: petPrice.total + priceResult.durationExtra + priceResult.lastMinuteFee,
    surchargeTotal: priceResult.lastMinuteFee,
    discountTotal: priceLines
      .filter((line) => line.type === "discount" && line.amount < 0)
      .reduce((sum, line) => sum + Math.abs(line.amount), 0),
    priceLines,
  };
  const line = getMergedVisitLine({
    priceLines,
    durationExtraTotal: priceResult.durationExtra,
    slotDurations: slots.map((slot) => slot.duration),
  });
  return { priceResult, detail, line, subtotal: getPetSubtotalBeforeDiscounts(detail) };
}

const today = (startTime: string, duration = 30): Slot => ({ date: "2026-12-08", startTime, duration });
const later = (date: string, duration = 30): Slot => ({ date, startTime: "09:00", duration });

// Total affiché = total de l'API (même résolution des remises que /api/bookings).
function apiTotal(priceResult: ReturnType<typeof calculateBookingPrice>, options: { couponPercent?: number; isPremium?: boolean } = {}) {
  const coupon = options.couponPercent
    ? {
        code: "TEST10",
        discountType: "PERCENTAGE" as const,
        finalAmount: calculateCouponDiscount({
          totalAmount: priceResult.priceBeforeDiscounts,
          discountType: "PERCENTAGE",
          discountValue: options.couponPercent,
          quantity: priceResult.quantity,
        }).finalAmount,
      }
    : null;
  return resolveBookingTotal({ price: priceResult, coupon, isPremium: options.isPremium ?? false });
}

describe("récapitulatif : ligne des passages de même durée", () => {
  it("visite de 30 min de dernière minute : 1 × 16 €, sous-total 16 €, supplément 10 €, total 26 €", () => {
    const { priceResult, line, subtotal } = price("DROP_IN", [today("09:00")]);
    expect(priceResult.lastMinuteFee).toBe(LAST_MINUTE_FEE);
    expect(line).toEqual({ quantity: 1, unitPrice: 16, total: 16 });
    expect(subtotal).toBe(16);
    expect(subtotal).toBe(priceResult.priceBeforeDiscounts);
    expect(apiTotal(priceResult).finalTotal).toBe(26);
    expect(priceResult.total).toBe(26);
  });

  it("même visite sans dernière minute : 1 × 16 €, total 16 €", () => {
    const { priceResult, line, subtotal } = price("DROP_IN", [later("2026-12-20")]);
    expect(priceResult.lastMinuteFee).toBe(0);
    expect(line).toEqual({ quantity: 1, unitPrice: 16, total: 16 });
    expect(subtotal).toBe(16);
    expect(apiTotal(priceResult).finalTotal).toBe(16);
  });

  it("3 passages de 30 min dont le premier de dernière minute : 3 × 16 €, sous-total 48 €, total 58 €", () => {
    const { priceResult, line, subtotal } = price("DROP_IN", [today("09:00"), later("2026-12-09"), later("2026-12-10")]);
    expect(line).toEqual({ quantity: 3, unitPrice: 16, total: 48 });
    expect(subtotal).toBe(48);
    expect(priceResult.lastMinuteFee).toBe(10);
    expect(apiTotal(priceResult).finalTotal).toBe(58);
  });

  it("3 passages sans dernière minute : 3 × 16 €, total 48 €", () => {
    const { priceResult, line, subtotal } = price("DROP_IN", [later("2026-12-20"), later("2026-12-21"), later("2026-12-22")]);
    expect(line).toEqual({ quantity: 3, unitPrice: 16, total: 48 });
    expect(subtotal).toBe(48);
    expect(apiTotal(priceResult).finalTotal).toBe(48);
  });

  it("2 passages de 60 min de dernière minute : prix unitaire 24 € (16 € + 8 € de durée), total 58 €", () => {
    const { priceResult, line, subtotal } = price("DROP_IN", [today("09:00", 60), later("2026-12-09", 60)]);
    expect(line).toEqual({ quantity: 2, unitPrice: 24, total: 48 });
    expect(subtotal).toBe(48);
    expect(apiTotal(priceResult).finalTotal).toBe(58);
  });

  it("passages de durées différentes : pas de ligne fusionnée (tarif 2 × 16 € et supplément de durée 8 € à part)", () => {
    const { priceResult, detail, line, subtotal } = price("DROP_IN", [today("09:00", 30), later("2026-12-09", 60)]);
    expect(line).toBeNull();
    const baseLines = detail.priceLines.filter((priceLine) => priceLine.type === "base");
    expect(baseLines).toHaveLength(1);
    expect(priceResult.pets[0].rateGroups[0]).toMatchObject({ unitPrice: 16, quantity: 2, total: 32 });
    expect(priceResult.durationExtra).toBe(8);
    expect(subtotal).toBe(40);
    expect(apiTotal(priceResult).finalTotal).toBe(50);
  });

  it("promenade de 30 min de dernière minute : 1 × 15 €, sous-total 15 €, total 25 €", () => {
    const { priceResult, line, subtotal } = price("DOG_WALKING", [today("09:00")]);
    expect(line).toEqual({ quantity: 1, unitPrice: 15, total: 15 });
    expect(subtotal).toBe(15);
    expect(apiTotal(priceResult).finalTotal).toBe(25);
  });

  it("code promo 10 % : ligne et sous-total inchangés, remise avant le supplément (16 − 1,60 + 10 = 24,40 €)", () => {
    const { priceResult, line, subtotal } = price("DROP_IN", [today("09:00")]);
    expect(line).toEqual({ quantity: 1, unitPrice: 16, total: 16 });
    expect(subtotal).toBe(16);
    const resolved = apiTotal(priceResult, { couponPercent: 10 });
    expect(resolved.selected.discountAmount).toBe(1.6);
    expect(resolved.finalTotal).toBe(24.4);
  });

  it("Premium, 3 passages de dernière minute : ligne 3 × 16 €, remise sur 48 €, supplément après remise", () => {
    const { priceResult, line } = price("DROP_IN", [today("09:00"), later("2026-12-09"), later("2026-12-10")]);
    expect(line).toEqual({ quantity: 3, unitPrice: 16, total: 48 });
    const resolved = apiTotal(priceResult, { isPremium: true });
    expect(resolved.selected.originalAmount).toBe(48);
    expect(resolved.finalTotal).toBe(Math.round((48 - resolved.selected.discountAmount + 10) * 100) / 100);
  });

  it("ancien calcul (total ÷ passages) donnait 26 € : la dernière minute n'entre plus dans le prix unitaire", () => {
    const { detail, line } = price("DROP_IN", [today("09:00")]);
    expect(detail.total / 1).toBe(26);
    expect(line?.unitPrice).toBe(16);
  });

  it.each<Locale>(["fr", "en", "es", "de"])("texte de la ligne et libellé du supplément en %s", (locale) => {
    const { line } = price("DROP_IN", [today("09:00")]);
    const text = `${line!.quantity} ${translateFrenchText("visite", locale)}${MULTIPLICATION_SIGN}${formatEuroAmount(line!.unitPrice, locale)}`;
    expect(text).toContain(formatEuroAmount(16, locale));
    expect(text).not.toContain("26");
    if (locale !== "fr") expect(translateFrenchText(LAST_MINUTE_LABEL, locale)).not.toBe(LAST_MINUTE_LABEL);
  });
});

describe("phrase des Pattes", () => {
  it("EN : « 1 euro = 1 Paw point » au singulier", () => {
    expect(translateFrenchText("1 euro = 1 Patte", "en")).toBe("1 euro = 1 Paw point");
    expect(translateFrenchText("1 euro = 2 Pattes", "en")).toBe("1 euro = 2 Paw points");
  });
});
