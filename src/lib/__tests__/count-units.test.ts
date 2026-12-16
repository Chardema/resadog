import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { countUnit } from "@/lib/count-units";
import { translateFrenchText, type Locale } from "@/lib/i18n";

// Le navigateur traduit chaque nœud de texte : « 1 », « jour », « x 45 € ».
// L'unité affichée est donc countUnit(…) passée au traducteur de la langue.
const shown = (pluralUnit: string, count: number, locale: Locale) =>
  `${count} ${translateFrenchText(countUnit(pluralUnit, count), locale)}`;

const expectForms = (pluralUnit: string, forms: Record<Locale, [string, string]>) => {
  for (const [locale, [one, two]] of Object.entries(forms) as [Locale, [string, string]][]) {
    expect(shown(pluralUnit, 1, locale), `${locale} 1`).toBe(`1 ${one}`);
    expect(shown(pluralUnit, 2, locale), `${locale} 2`).toBe(`2 ${two}`);
  }
};

describe("countUnit", () => {
  it("garde le pluriel au-delà de 1, le singulier pour 1", () => {
    expect(countUnit("jours", 1)).toBe("jour");
    expect(countUnit("jours", 2)).toBe("jours");
    expect(countUnit("jours", 0)).toBe("jour");
    expect(countUnit("unité", 1)).toBe("unité");
  });
});

describe("récapitulatif du tunnel (ligne « 1 jour x 45 € »)", () => {
  // Les étapes et la barre du bas sont sorties de la page dans components/booking.
  const page = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(file, "utf8")).join("\n");

  it("passe l'unité par countUnit avec la quantité de la ligne", () => {
    expect(page).toContain("{line.quantity || 1} {countUnit(details.breakdown, line.quantity || 1)}{MULTIPLICATION_SIGN}{formatAmount(line.unitPrice || 0)}");
    expect(page).not.toContain("{line.quantity || 1} {details.breakdown} x");
  });

  it("garde à domicile et garderie : jour / jours", () => {
    expectForms("jours", {
      fr: ["jour", "jours"],
      en: ["day", "days"],
      es: ["día", "días"],
      de: ["Tag", "Tage"],
    });
  });

  it("hébergement : période / périodes de 24 h", () => {
    expectForms("périodes de 24 h", {
      fr: ["période de 24 h", "périodes de 24 h"],
      en: ["24-hour period", "24-hour periods"],
      es: ["periodo de 24\u00a0h", "periodos de 24\u00a0h"],
      de: ["Tag à 24\u00a0Std.", "Tage à 24\u00a0Std."],
    });
  });

  it("visites : visite / visites", () => {
    expectForms("visites", {
      fr: ["visite", "visites"],
      en: ["visit", "visits"],
      es: ["visita", "visitas"],
      de: ["Hausbesuch", "Hausbesuche"],
    });
  });

  it("promenades : promenade / promenades", () => {
    expectForms("promenades", {
      fr: ["promenade", "promenades"],
      en: ["walk", "walks"],
      es: ["paseo", "paseos"],
      de: ["Gassirunde", "Gassirunden"],
    });
  });
});

describe("admin : réservations (« 2 passages »)", () => {
  it("n'accole plus « s » au mot, qui devenait « Besuchs » en allemand", () => {
    const page = fs.readFileSync("src/app/(admin)/admin/bookings/page.tsx", "utf8");
    expect(page).toContain('{visitSlots.length} {countUnit("passages", visitSlots.length)}</p>');
    expect(page).not.toContain('passage{visitSlots.length > 1 ? "s" : ""}');
    expectForms("passages", {
      fr: ["passage", "passages"],
      en: ["visit", "visits"],
      es: ["visita", "visitas"],
      de: ["Besuch", "Besuche"],
    });
  });
});

describe("admin : simulateur de visites chats (« 2 chats · 3 visites »)", () => {
  it("n'accole plus « s » à « chat » ni à « visite »", () => {
    const simulator = fs.readFileSync("src/components/admin/CatVisitSimulator.tsx", "utf8");
    expect(simulator).toContain('{quote.catCount} {countUnit("chats", quote.catCount)} · {quote.quantity} {countUnit("visites", quote.quantity)} de');
    expect(simulator).not.toMatch(/chat\{quote\.catCount > 1|visite\{quote\.quantity > 1/);
    expectForms("chats", {
      fr: ["chat", "chats"],
      en: ["cat", "cats"],
      es: ["gato", "gatos"],
      de: ["Katze", "Katzen"],
    });
  });
});
