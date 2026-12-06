import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// Resend n'est jamais appelé : seul le contenu des e-mails est construit.
vi.mock("resend", () => ({
  Resend: vi.fn(function ResendMock() {
    throw new Error("Resend ne doit pas être instancié.");
  }),
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import { translateFrenchText } from "@/lib/i18n";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { formatBookingAmount } from "@/lib/booking-locale-format";
import { formatPlanAmount, getDepositRequestPaymentRow } from "@/lib/payment-plan-text";
import { buildBookingInvoiceEmail, buildDayCareHoursGapEmail } from "@/lib/email";
import { DISNEY_COMPARISON } from "@/lib/disney-pages/comparison";
import { INTERNATIONAL_DISNEY_PAGES } from "@/lib/disney-pages";
import { PREMIUM_SUBSCRIPTION } from "@/lib/subscription-pricing";

// Revue Design de la PR #52 (7e3e3d6) : une seule écriture de l'euro en anglais
// et en espagnol, celle du site : montant, espace insécable, « € »
// (« 10 € », « 121.50 € »). Jamais « €10 » ni « 20€ ».
const visible = (text: string) => text.replace(/ /g, "~");
const GLUED_EURO = /€\d|\d€|\deuros?\b/;

describe("anglais : « 10 € », jamais « €10 »", () => {
  it("supplément de dernière minute, remises fidélité, prix Premium", () => {
    expect(visible(translateFrenchText(
      "Toutes les prestations : supplément unique de 10 € par réservation demandée moins de 24 h avant son début, quel que soit le nombre d’animaux ou de passages. Aucun supplément à partir de 24 h. Horaires de Paris, sous réserve de disponibilité.",
      "en"
    ))).toContain("a one-time 10~€ fee");
    expect(visible(translateFrenchText("24 euros de réduction", "en"))).toBe("24~€ discount");
    expect(visible(translateFrenchText("9,99 € débités aujourd'hui pour le premier mois. Paiement sécurisé par Stripe. Toute période commencée est due, sauf remboursement exceptionnel ou obligation légale.", "en")))
      .toMatch(/^9\.99~€ charged today/);
  });

  it("Premium : « −10% up to 20 € », dans l'offre et dans la FAQ", () => {
    expect(visible(translateFrenchText("-10% jusqu’à 20 €", "en"))).toBe("−10% up to 20~€");
    expect(visible(translateFrenchText(
      "Premium donne -10% jusqu’à 20 € par réservation, sans cumul avec une autre remise, les Pattes doublées, la priorité vacances, une demande de report prioritaire au moins 24h avant sous réserve de disponibilité, et le badge Premium.",
      "en"
    ))).toContain("Premium gives −10% up to 20~€ per reservation");
  });

  it("prix mensuel Premium : « 9.99 € » en anglais, « 9,99 € » ailleurs", () => {
    expect(visible(formatBookingAmount(PREMIUM_SUBSCRIPTION.monthlyPrice, "en"))).toBe("9.99~€");
    expect(visible(formatBookingAmount(PREMIUM_SUBSCRIPTION.monthlyPrice, "fr"))).toBe("9,99~€");
    const concept = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/concept/page.tsx"), "utf8");
    expect(concept).toContain('formatBookingAmount(PREMIUM_SUBSCRIPTION.monthlyPrice, locale === "en" ? "en" : "fr")');
  });

  it("e-mails et échéancier : « 90.00 € », « 10 € »", () => {
    expect(visible(formatPlanAmount(90, "en"))).toBe("90.00~€");
    expect(visible(formatPlanAmount(1121.5, "en"))).toBe("1,121.50~€");
    expect(visible(getDepositRequestPaymentRow({ depositAmount: 90, balanceAmount: 210, balanceDueDate: "2027-04-19" }, "en"))).toContain("90.00~€");
    const invoice = buildBookingInvoiceEmail(
      "Alex",
      { petName: "Rex", startDate: "4 janvier", endDate: "7 janvier", period: "4–7 janvier", totalPrice: 121.5 },
      { number: "LPD-1", amountPaid: 121.5, hostedUrl: "https://invoice.example.test/i/1" }
    );
    expect(visible(invoice.text)).toContain("Amount paid: 121.50~€");
    const gap = buildDayCareHoursGapEmail("PROPOSED", {
      clientName: "Camille", petName: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
      before: { startTime: "09:30", endTime: "19:30", total: 35 }, after: { startTime: "09:30", endTime: "23:30", total: 45 },
      gap: 10, deadlineAt: new Date("2026-12-11T19:00:00.000Z"), note: null, accountUrl: "https://example.test/b",
    }, "en");
    expect(visible(gap.subject)).toBe("New times: 10~€ to pay for Biscuit’s day care");
  });
});

describe("espagnol", () => {
  it("Premium : « −10 % hasta 20 € », dans l'offre et dans la FAQ", () => {
    expect(visible(translateFrenchText("-10 % jusqu’à 20 €", "es"))).toBe("−10~% hasta 20~€");
    expect(visible(translateFrenchText(
      "Premium donne -10% jusqu’à 20 € par réservation, sans cumul avec une autre remise, les Pattes doublées, la priorité vacances, une demande de report prioritaire au moins 24h avant sous réserve de disponibilité, et le badge Premium.",
      "es"
    ))).toContain("−10~% hasta 20~€ por reserva");
  });

  it("« 0 euros », pas « 0euros »", () => {
    expect(translateFrenchText("0 euro", "es")).toBe("0 euros");
  });

  it("« duración 1 hora » : « 1 hora » ne se coupe pas", () => {
    expect(visible(translateFrenchText("1 h", "es"))).toBe("1~hora");
    expect(visible(translateFrenchText("2 h", "es"))).toBe("2~horas");
  });

  it("« periodo » dans les textes du tunnel et des offres", () => {
    expect(translateFrenchText("Toute période de 24 h commencée est due : 24 h 01 compte deux périodes. Chiot de moins d’un an : +", "es"))
      .not.toMatch(/período/);
    expect(translateFrenchText("-10 % dès 14 périodes", "es")).toMatch(/periodos/);
    // Texte juridique (CGV) laissé tel quel.
    expect(translateFrenchText("Toute période commencée est due, sauf droit légal contraire ou remboursement exceptionnel accordé par", "es")).toContain("período");
  });
});

describe("aucune chaîne anglaise ou espagnole affichée avec « €10 » ou « 20€ »", () => {
  it.each([["en", enDictionary], ["es", esDictionary]] as const)("dictionnaire %s (écrit à la main et généré)", (locale, dictionary) => {
    const glued = Object.keys(dictionary)
      .map((source) => translateFrenchText(source, locale))
      .filter((text) => GLUED_EURO.test(text));
    expect(glued).toEqual([]);
  });

  it("pages Disney anglaise et espagnole, tableau comparatif", () => {
    for (const locale of ["en", "es"] as const) {
      expect(JSON.stringify(INTERNATIONAL_DISNEY_PAGES[locale]), locale).not.toMatch(GLUED_EURO);
      expect(JSON.stringify(DISNEY_COMPARISON[locale]), locale).not.toMatch(GLUED_EURO);
    }
  });

  it("e-mails : aucun « €${montant} » dans le code", () => {
    const email = fs.readFileSync(path.join(process.cwd(), "src/lib/email.ts"), "utf8");
    expect(email).not.toMatch(/€\$\{|€\d/);
  });
});
