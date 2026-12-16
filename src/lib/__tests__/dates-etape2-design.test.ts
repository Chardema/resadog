import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatStayMoment, formatTunnelDate } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Textes de Design pour une période (étape 2 de /booking), espaces
// insécables comprises : « 18 h », « 6 pm », « 18:00 Uhr », « 6. März »,
// et entre le mot de liaison et l'heure (« à 18 h », « at 6 pm », « a las 18:00 »).
const DESIGN: Record<Locale, string> = {
  fr: "samedi 6 mars à 18 h → mardi 9 mars à 10 h",
  en: "Saturday 6 March at 6 pm → Tuesday 9 March at 10 am",
  es: "sábado 6 de marzo a las 18:00 → martes 9 de marzo a las 10:00",
  de: "Samstag, 6. März, 18:00 Uhr → Dienstag, 9. März, 10:00 Uhr",
};

const period = (locale: Locale) =>
  `${formatStayMoment("2027-03-06", "18:00", locale)} → ${formatStayMoment("2027-03-09", "10:00", locale)}`;

describe("dates de l'étape 2 comme Design, sans majuscules parasites", () => {
  it.each(Object.entries(DESIGN) as Array<[Locale, string]>)("%s", (locale, expected) => {
    expect(period(locale)).toBe(expected);
  });

  it("aucune majuscule ajoutée hors allemand, « 1er » et jour sans zéro gardés", () => {
    expect(formatStayMoment("2027-04-01", "18:00", "fr")).toBe("jeudi 1er avril à 18 h");
    expect(formatTunnelDate("2027-04-01", "en")).toBe("Thursday 1 April");
    expect(formatTunnelDate("2027-04-01", "es")).toBe("jueves 1 de abril");
    expect(formatTunnelDate("2027-04-01", "de")).toBe("Donnerstag, 1. April");
    for (const locale of ["fr", "es"] as const) {
      expect(period(locale)).not.toMatch(/\p{Lu}/u);
    }
  });

  it("plus de classe capitalize (ni text-transform) sur les dates du tunnel", () => {
    const page = readFileSync(path.join(process.cwd(), "src/app/(site)/booking/page.tsx"), "utf8")
      + readFileSync(path.join(process.cwd(), "src/components/booking/DateSelector.tsx"), "utf8")
      + readFileSync(path.join(process.cwd(), "src/components/booking/AvailabilityCalendar.tsx"), "utf8");
    expect(page).not.toMatch(/capitalize|bookingDateCaseClass/);
  });

  // 7 cases de 44 px plus les espaces dépassent la carte à 320 px : la largeur
  // suit la colonne, seule la hauteur de 44 px reste imposée.
  it("cases du calendrier sans largeur minimale fixe", () => {
    const calendar = readFileSync(path.join(process.cwd(), "src/components/booking/AvailabilityCalendar.tsx"), "utf8");
    expect(calendar).not.toMatch(/min-w-11/);
  });

  // « … → dimanche / 4 avril à 10 h » : chaque date reste d'un bloc, la flèche
  // accrochée à la fin de la 1re date (jamais seule sur une ligne). inline-block
  // et pas whitespace-nowrap, une date allemande longue passe encore à la ligne.
  it("chaque date des résumés dans une span inline-block, sans whitespace-nowrap", () => {
    const page = readFileSync(path.join(process.cwd(), "src/components/booking/DateSelector.tsx"), "utf8");
    const stay = page.split("\n").find((line) => line.includes("formatStayMoment(config.startDate"));
    expect(stay).toContain('<span className="inline-block">{formatStayMoment(config.startDate, config.startTime, locale)}{"\\u00a0→"}</span> <span className="inline-block">{formatStayMoment(config.endDate, config.endTime, locale)}</span>');
    const days = page.split("\n").find((line) => line.includes("formatTunnelDate(config.startDate"));
    expect(days).toContain('<span className="inline-block">{formatTunnelDate(config.startDate, locale)}{dayCount > 1 ? "\\u00a0→" : ""}</span>');
    expect(days).toContain('<> <span className="inline-block">{formatTunnelDate(config.endDate, locale)}</span></>');
    expect(`${stay}${days}`).not.toContain("whitespace-nowrap");
  });

  // Retouche Design à 320 px : « jeudi 1er avril / à 18 h → », la coupure
  // tombe avant le mot de liaison, jamais entre lui et l'heure.
  it("mot de liaison et heure insécables : « à 18 h », « at 6 pm », « a las 18:00 »", () => {
    const glued = { fr: "à\u00a018\u00a0h", en: "at\u00a06\u00a0pm", es: "a\u00a0las\u00a018:00" } as const;
    for (const [locale, moment] of Object.entries(glued) as Array<[Locale, string]>) {
      // Dernière espace sécable juste avant le mot de liaison.
      const text = formatStayMoment("2027-04-01", "18:00", locale);
      expect(text.slice(text.lastIndexOf(" ") + 1)).toBe(moment);
    }
    expect(formatStayMoment("2027-04-01", "18:00", "fr")).toBe("jeudi 1er avril à\u00a018\u00a0h");
    expect(formatStayMoment("2027-04-01", "18:00", "de")).toBe("Donnerstag, 1.\u00a0April, 18:00\u00a0Uhr");
  });
});
