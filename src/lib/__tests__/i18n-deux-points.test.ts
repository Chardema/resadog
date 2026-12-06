import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n-core";

// Resend n'est jamais appelé : seul le contenu des e-mails est vérifié.
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

// Écran de la garderie rendu dans la langue choisie, avec le vrai traducteur.
let currentLocale: Locale = "en";
vi.mock("@/components/providers/LanguageProvider", async () => {
  const { translateFrenchText } = await import("@/lib/i18n");
  return { useLanguage: () => ({ t: (text: string) => translateFrenchText(text, currentLocale), locale: currentLocale }) };
});
let parkHours: ParkHoursResponse | null = null;
vi.mock("@/components/booking/useParkHours", () => ({ useParkHours: () => parkHours }));

import { translateFrenchText } from "@/lib/i18n";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { labelColon } from "@/lib/booking-locale-format";
import { buildParkClosing, type ParkHoursResponse } from "@/lib/park-hours";
import { buildBookingInvoiceEmail, buildPaymentPlanEmail } from "@/lib/email";
import { PAYMENT_PLAN_LOCALES, getDepositConfirmationSection } from "@/lib/payment-plan-text";

const spaceBeforeColon = /[   ]:/;
const day = "2026-12-07";

// Phrase « Fermeture du parc le … : 22 h 00 » de l'écran garderie, espaces
// insécables écrites « ~ » pour les voir dans les attentes.
async function renderClosing(locale: Locale) {
  currentLocale = locale;
  parkHours = { status: "OK", closings: [buildParkClosing(day, 22 * 60)] };
  const { DayCarePickup } = await import("@/components/booking/DayCarePickup");
  const html = renderToStaticMarkup(createElement(DayCarePickup, {
    startDate: day,
    endDate: day,
    startTime: "09:00",
    endTime: "23:00",
    pets: [{ id: "biscuit", species: "DOG", age: 4 }],
    pickupChoice: "PARK_CLOSING",
    onTimesChange: () => {},
    onPickupChange: () => {},
  }));
  return html.match(/<p class="font-bold">([^<]*)<\/p>/)?.[1]?.replace(/ /g, "~");
}

describe("deux-points en anglais et en espagnol", () => {
  it("fermeture du parc : « Monday 7 December: 10 pm », sans espace avant les deux-points", async () => {
    expect(await renderClosing("en")).toBe("Park closing on Monday 7 December: 10~pm");
    expect(await renderClosing("es")).toBe("Cierre del parque el lunes, 7 de diciembre: 22:00");
    // Le français garde son espace, insécable.
    expect(await renderClosing("fr")).toBe("Fermeture du parc le lundi 7 décembre~: 22~h~00");
  });

  it("labelColon : espace insécable en français seulement", () => {
    expect(labelColon("fr")).toBe(" :");
    expect(labelColon("en")).toBe(":");
    expect(labelColon("es")).toBe(":");
  });

  it("dictionnaires et fragments assemblés avec un libellé français", () => {
    for (const dictionary of [enDictionary, esDictionary]) {
      expect(Object.entries(dictionary).filter(([, value]) => spaceBeforeColon.test(value))).toEqual([]);
    }
    expect(translateFrenchText("Votre sélection :", "en")).toBe("Your selection:");
    expect(translateFrenchText("Adresse : ", "es")).toBe("Dirección: ");
    expect(translateFrenchText(" : 🐕 35 €", "en")).toBe(": 🐕 35\u00a0€");
    expect(translateFrenchText("Dates concernées : ", "es")).not.toMatch(spaceBeforeColon);
    expect(translateFrenchText("Votre sélection :", "fr")).toBe("Votre sélection :");
  });

  it("e-mails : « Label: valeur » en anglais et en espagnol, « Libellé : valeur » en français", () => {
    const sections = Object.fromEntries(
      PAYMENT_PLAN_LOCALES.map((locale) => [locale, getDepositConfirmationSection({ depositAmount: 90, balanceAmount: 210, balanceDueDate: "2027-04-19", depositCapturedDate: "2026-11-27" }, locale)])
    ) as Record<(typeof PAYMENT_PLAN_LOCALES)[number], ReturnType<typeof getDepositConfirmationSection>>;
    const plan = buildPaymentPlanEmail({ subject: "Test", userName: "Anna", sections, url: "http://localhost/dashboard" });
    const [fr, foreign] = plan.text.split("────────── ENGLISH ──────────");
    expect(fr).toMatch(/\S :/);
    expect(foreign).not.toMatch(spaceBeforeColon);
    for (const locale of ["en", "es"] as const) {
      const html = plan.html.slice(plan.html.indexOf(`<section lang="${locale}">`));
      expect(html.slice(0, html.indexOf("</section>"))).not.toMatch(/[  ]:<\/strong>/);
    }

    const invoice = buildBookingInvoiceEmail(
      "Anna",
      { petName: "Biscuit", startDate: "2026-12-07", endDate: "2026-12-08", totalPrice: 45, bookingId: "booking-fictif-0001" },
      { number: "F-1", amountPaid: 45, hostedUrl: "http://localhost/facture" }
    );
    const english = invoice.text.slice(invoice.text.indexOf("ENGLISH"));
    expect(english).toContain("Invoice: F-1\nBooking: #TIF-0001\nPet: Biscuit");
    expect(english).not.toMatch(spaceBeforeColon);
    expect(invoice.text.slice(0, invoice.text.indexOf("ENGLISH"))).toContain("Facture : F-1");
  });
});
