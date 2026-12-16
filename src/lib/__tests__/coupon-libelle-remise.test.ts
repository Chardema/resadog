import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-core";
import { getStoredPricingSummary } from "@/lib/booking-pricing-summary";
import { getCouponDiscountLabel, getDiscountSourceLabel } from "@/lib/offers";

// Revue Design de bc559ad (PR #58) : la ligne de remise affichait « Code promo
// CRPCTD89B67 » en EN, ES et DE (aucune clé ne contient le code).
const language = vi.hoisted(() => ({ locale: "en" as Locale }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: language.locale }),
}));

// Les étapes et la barre du bas sont sorties de la page dans components/booking.
const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8")).join("\n");

describe("ligne de remise d'un code promo", () => {
  // Code fixe : un code tiré au hasard sans deux lettres à la suite
  // (« T6R6O7D2T ») ne laisse aucun mot inconnu au traducteur, qui traduit
  // alors « Code promo » ; la dernière assertion du premier test échouait
  // alors au hasard.
  const code = "CRPCTD89B67";

  it("libellé écrit dans chaque langue autour d'un code quelconque", () => {
    expect(getCouponDiscountLabel(code, "fr")).toBe(`Code promo ${code}`);
    expect(getCouponDiscountLabel(code, "en")).toBe(`Promo code ${code}`);
    expect(getCouponDiscountLabel(code, "es")).toBe(`Código promocional ${code}`);
    expect(getCouponDiscountLabel(code, "de")).toBe(`Gutscheincode ${code}`);
    // Libellé français : admin, Checkout Stripe, partie française des e-mails.
    expect(getDiscountSourceLabel("COUPON", code)).toBe(`Code promo ${code}`);
    // Avant : aucune clé ne couvre le code, le traducteur laissait le français.
    expect(translateFrenchText(`Code promo ${code}`, "en")).toBe(`Code promo ${code}`);
  });

  it("récapitulatif : libellé de la langue dans un élément data-no-translate", () => {
    expect(booking).toMatch(/selectedCouponCode\s*\?\s*<span data-no-translate>\{getCouponDiscountLabel\(selectedCouponCode, locale\)\}<\/span>/);
    expect(booking).toContain("<span data-discount-label>{selectedDiscountLabel}</span>");
  });

  it("historique : code lu dans les notes, libellé dans la langue du client", async () => {
    const summary = getStoredPricingSummary({ totalPrice: 81, priceBeforeDiscounts: 90, discountSource: "COUPON", discountAmount: 9, notes: `Code promo: ${code}` });
    expect(summary).toMatchObject({ couponCode: code, discountLabel: `Code promo ${code}` });
    const { BookingHistoryView } = await import("@/components/dashboard/BookingHistoryView");
    const expected: Record<Locale, string> = { fr: "Code promo", en: "Promo code", es: "Código promocional", de: "Gutscheincode" };
    for (const locale of ["fr", "en", "es", "de"] as Locale[]) {
      language.locale = locale;
      const html = renderToString(createElement(BookingHistoryView, {
        bookings: [{
          id: "booking-remise-1",
          startDate: "2027-02-19T12:00:00.000Z",
          endDate: "2027-02-20T12:00:00.000Z",
          status: "CONFIRMED",
          serviceType: "BOARDING",
          pets: [{ name: "Biscuit" }],
          totalPrice: 81,
          createdAt: "2026-12-01T12:00:00.000Z",
          pricingSummary: summary!,
        }],
        filter: "all",
        onFilterChange: () => {},
        bookingToCancel: null,
        cancelConfirmed: false,
        cancelLoading: false,
        cancelError: "",
        onAskCancel: () => {},
        onCancelConfirmedChange: () => {},
        onConfirmCancel: () => {},
        onCloseCancel: () => {},
      }));
      expect(html).toContain(locale === "fr" ? `>Code promo ${code}<` : `<span data-no-translate="true">${expected[locale]} ${code}</span>`);
    }
  });
});
