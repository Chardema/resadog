import { describe, expect, it } from "vitest";
import { formatBookingAmount, formatBookingPrice } from "@/lib/booking-locale-format";

// Montants français : espace insécable avant « € », virgule décimale et vrai
// signe moins ; aucun prix ne change, seulement l'écriture.
describe("montants en français", () => {
  it("écrit « 135 € », « 9,99 € », « +5 € » et « −13,50 € »", () => {
    expect(formatBookingAmount(135, "fr")).toBe("135 €");
    expect(formatBookingAmount(9.99, "fr")).toBe("9,99 €");
    expect(`+${formatBookingAmount(5, "fr")}`).toBe("+5 €");
    expect(formatBookingAmount(-13.5, "fr")).toBe("−13,50 €");
    expect(formatBookingAmount(undefined, "fr")).toBe("0 €");
    expect(formatBookingPrice(9.99, "fr")).toBe("9,99");
  });

  it("écrit l'anglais et l'espagnol comme la barre du total : « 135 € », « 13.80 € »", () => {
    for (const locale of ["en", "es"] as const) {
      expect(formatBookingAmount(135, locale)).toBe("135\u00a0€");
      expect(formatBookingAmount(13.8, locale)).toBe("13.80\u00a0€");
      expect(formatBookingAmount(-13.5, locale)).toBe("-13.50\u00a0€");
    }
  });
});
