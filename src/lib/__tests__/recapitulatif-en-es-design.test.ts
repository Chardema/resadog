import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyEnglishSpanishTypography, applyFrenchTypography } from "@/lib/i18n-core";
import { translateFrenchText } from "@/lib/i18n";
import { esDictionary } from "@/lib/i18n.es";
import { formatBookingAmount, formatShortBookingDate, MULTIPLICATION_SIGN } from "@/lib/booking-locale-format";

// Revue Design de la PR #52 (récapitulatif EN et ES, tarifs ES) : dates
// courtes d'un seul tenant, titre « Guardería de día », signe « × ».
// Les étapes et la barre du bas sont sorties de la page dans components/booking.
const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8")).join("\n");

describe("dates courtes du récapitulatif", () => {
  it("« 13 Dec », « 13 dic » et « 13 déc. » ne se coupent pas", () => {
    expect(formatShortBookingDate("2026-12-13", "en-GB")).toBe("13 Dec");
    expect(formatShortBookingDate("2026-12-13", "es-ES")).toMatch(/^13 dic\.?$/);
    expect(formatShortBookingDate("2026-12-13", "fr-FR")).toBe("13 déc.");
    expect(formatShortBookingDate("2026-12-13", "de-DE")).not.toMatch(/[  ]/);
  });

  it("« Dates concerned: 12 Dec to 13 Dec » sans espace avant les deux-points", () => {
    expect(translateFrenchText("Dates concernées : ", "en")).toBe("Dates concerned: ");
    expect(translateFrenchText("Dates concernées : ", "es")).toBe("Fechas: ");
    expect(booking).not.toMatch(/toLocaleDateString\(localeCode, \{\s*day: "2-digit",\s*month: "short"/);
  });
});

describe("titre de la garderie en espagnol", () => {
  it("« Guardería de día » avec une majuscule, écrit à la main", () => {
    expect(esDictionary["Garderie de jour"]).toBe("Guardería de día");
    expect(esDictionary["Garderie"]).toBe("Guardería");
    expect(translateFrenchText("Garderie de jour", "es")).toBe("Guardería de día");
    expect(translateFrenchText("Garderie", "es")).toBe("Guardería");
  });
});

describe("signe de multiplication", () => {
  it("« × » entouré d'espaces insécables dans le récapitulatif", () => {
    expect(MULTIPLICATION_SIGN).toBe(" × ");
    expect(booking).not.toMatch(/\} x \{|\} x \$\{|`\$\{count\} x /);
    expect(booking).toContain("{countUnit(details.breakdown, line.quantity || 1)}{MULTIPLICATION_SIGN}{formatAmount(line.unitPrice || 0)}");
    expect(booking).toContain('{t(mergedVisitLine.quantity > 1 ? "visites" : "visite")}{MULTIPLICATION_SIGN}{formatAmount(mergedVisitLine.unitPrice)}');
    expect(booking).toContain("`${count}${MULTIPLICATION_SIGN}${formatVisitDuration(Number(duration))}`");
  });

  it("« 2 24-hour periods × 45 € », « 2 visites × 24 € », « 2 × 1 h » dans chaque langue", () => {
    expect(`2 ${translateFrenchText("périodes de 24 h", "en")}${MULTIPLICATION_SIGN}${formatBookingAmount(45, "en")}`).toBe("2 24-hour periods × 45 €");
    expect(`2 ${translateFrenchText("visites", "es")}${MULTIPLICATION_SIGN}${formatBookingAmount(24, "es")}`).toBe("2 visitas × 24 €");
    expect(`2 visites${MULTIPLICATION_SIGN}${formatBookingAmount(24, "fr")}`).toBe("2 visites × 24 €");
    expect(translateFrenchText(`2${MULTIPLICATION_SIGN}1 h`, "en")).toBe("2\u00a0×\u00a01\u00a0hour");
    expect(translateFrenchText(`2${MULTIPLICATION_SIGN}1 h`, "es")).toBe("2\u00a0×\u00a01\u00a0hora");
    expect(applyFrenchTypography(`2${MULTIPLICATION_SIGN}1 h`)).toBe("2\u00a0×\u00a01\u00a0h");
  });

  it("les autres « × » écrits avec une espace normale deviennent insécables", () => {
    expect(applyFrenchTypography("2 × 45 € = 90 €")).toBe("2 × 45 € = 90 €");
    expect(applyEnglishSpanishTypography(" × ")).toBe(" × ");
    expect(translateFrenchText("2 × 45 €", "es")).toBe("2 × 45 €");
    // Une lettre « x » ne change pas.
    expect(applyFrenchTypography("Rex x Mia")).toBe("Rex x Mia");
  });
});
