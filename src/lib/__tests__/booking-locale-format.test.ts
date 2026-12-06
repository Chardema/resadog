import { describe, expect, it } from "vitest";
import { formatBookingAmount, formatBookingDateSpan, formatEuroAmount, formatGermanDateRange, formatLongBookingDate, minusSign } from "@/lib/booking-locale-format";

// Encart Premium du tunnel (étape 3) et historique : « 121,50 € » et
// « −13,50 € » (virgule, espace insécable, vrai signe moins) en français et
// en allemand ; l’anglais et l’espagnol gardent formatBookingAmount.
describe("montants de l’encart Premium et de l’historique", () => {
  it("français : « 121,50 € », « −13,50 € », « 135 € »", () => {
    expect(formatEuroAmount(121.5, "fr")).toBe("121,50\u00a0€");
    expect(`${minusSign("fr")}${formatEuroAmount(13.5, "fr")}`).toBe("\u221213,50\u00a0€");
    expect(formatEuroAmount(135, "fr")).toBe("135\u00a0€");
    expect(formatEuroAmount(1121.5, "fr")).toBe("1\u202f121,50\u00a0€");
  });

  it("allemand : « 121,50 € », « −13,50 € »", () => {
    expect(formatEuroAmount(121.5, "de")).toBe("121,50\u00a0€");
    expect(`${minusSign("de")}${formatEuroAmount(13.5, "de")}`).toBe("\u221213,50\u00a0€");
    expect(formatEuroAmount(81, "de")).toBe("81\u00a0€");
  });

  it("anglais et espagnol inchangés", () => {
    for (const locale of ["en", "es"] as const) {
      expect(formatEuroAmount(121.5, locale)).toBe(formatBookingAmount(121.5, locale));
      expect(formatEuroAmount(121.5, locale)).toBe("121.50€");
      expect(minusSign(locale)).toBe("-");
    }
  });

  it("valeur absente : « 0 € »", () => {
    expect(formatEuroAmount(undefined, "fr")).toBe("0\u00a0€");
    expect(formatEuroAmount(Number.NaN, "de")).toBe("0\u00a0€");
  });
});

describe("plages de dates allemandes", () => {
  const range = (start: string, end: string, withYear: boolean) =>
    formatGermanDateRange(new Date(start), new Date(end), withYear).replace(/\u00a0/g, " ").replace(/\u2060/g, "");

  it("un seul mois : « 18.–21. Dez. »", () => {
    expect(range("2026-12-18T12:00:00", "2026-12-21T12:00:00", false)).toBe("18.–21. Dez.");
    expect(range("2026-12-18T12:00:00", "2026-12-21T12:00:00", true)).toBe("18.–21. Dez. 2026");
  });

  it("deux mois, deux années, un seul jour", () => {
    expect(range("2026-11-30T12:00:00", "2026-12-02T12:00:00", true)).toBe("30. Nov. – 2. Dez. 2026");
    expect(range("2026-12-28T12:00:00", "2027-01-02T12:00:00", true)).toBe("28. Dez. 2026 – 2. Jan. 2027");
    expect(range("2026-12-28T12:00:00", "2027-01-02T12:00:00", false)).toBe("28. Dez. – 2. Jan.");
    expect(range("2026-12-12T12:00:00", "2026-12-12T12:00:00", true)).toBe("12. Dez. 2026");
  });

  it("espaces insécables dans chaque date, gluon après le tiret", () => {
    expect(formatGermanDateRange(new Date("2026-12-18T12:00:00"), new Date("2026-12-21T12:00:00"), true)).toBe("18.–\u206021.\u00a0Dez.\u00a02026");
  });
});

// Dates du récapitulatif du tunnel et de la fenêtre « tarif incorrect » :
// plus de « 2026-12-12 bis 2026-12-13 » affiché au visiteur.
describe("dates d’une réservation dans la langue affichée", () => {
  const span = (dateKeys: string[], locale: "fr" | "en" | "es" | "de") =>
    formatBookingDateSpan(dateKeys, locale).replace(/\u00a0/g, " ").replace(/\u2060/g, "");

  it("un jour", () => {
    expect(span(["2026-12-12", "2026-12-12"], "fr")).toBe("12 déc.");
    expect(span(["2026-12-12", "2026-12-12"], "en")).toBe("12 Dec");
    expect(span(["2026-12-12", "2026-12-12"], "es")).toBe("12 dic");
    expect(span(["2026-12-12", "2026-12-12"], "de")).toBe("12. Dez. 2026");
  });

  it("deux jours", () => {
    expect(span(["2026-12-12", "2026-12-13"], "fr")).toBe("12 déc. au 13 déc.");
    expect(span(["2026-12-12", "2026-12-13"], "en")).toBe("12 Dec to 13 Dec");
    expect(span(["2026-12-12", "2026-12-13"], "es")).toBe("12 dic al 13 dic");
    expect(span(["2026-12-12", "2026-12-13"], "de")).toBe("12.–13. Dez. 2026");
  });

  it("mois et années différents", () => {
    expect(span(["2026-11-30", "2026-12-02"], "fr")).toBe("30 nov. au 02 déc.");
    expect(span(["2026-11-30", "2026-12-02"], "en")).toBe("30 Nov to 02 Dec");
    expect(span(["2026-11-30", "2026-12-02"], "es")).toBe("30 nov al 02 dic");
    expect(span(["2026-11-30", "2026-12-02"], "de")).toBe("30. Nov. – 2. Dez. 2026");
    expect(span(["2026-12-28", "2027-01-02"], "fr")).toBe("28 déc. au 02 janv.");
    expect(span(["2026-12-28", "2027-01-02"], "en")).toBe("28 Dec to 02 Jan");
    expect(span(["2026-12-28", "2027-01-02"], "es")).toBe("28 dic al 02 ene");
    expect(span(["2026-12-28", "2027-01-02"], "de")).toBe("28. Dez. 2026 – 2. Jan. 2027");
  });

  it("visites horaires : de la première à la dernière date, dans le désordre et en double", () => {
    const visits = ["2026-12-14", "2026-12-12", "2026-12-14", "2026-12-13"];
    expect(span(visits, "fr")).toBe("12 déc. au 14 déc.");
    expect(span(visits, "en")).toBe("12 Dec to 14 Dec");
    expect(span(visits, "es")).toBe("12 dic al 14 dic");
    expect(span(visits, "de")).toBe("12.–14. Dez. 2026");
    expect(span(["2026-12-05", "2026-12-05"], "de")).toBe("5. Dez. 2026");
    expect(span(["2026-12-05"], "fr")).toBe("05 déc.");
  });

  it("aucune date : chaîne vide, jamais d’AAAA-MM-JJ", () => {
    for (const locale of ["fr", "en", "es", "de"] as const) {
      expect(formatBookingDateSpan([], locale)).toBe("");
      expect(formatBookingDateSpan(["", ""], locale)).toBe("");
      expect(formatBookingDateSpan(["2026-12-12", "2026-12-13"], locale)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });
});

describe("date longue de la carte « Prochaine réservation »", () => {
  it("chaque langue, espace insécable après « 12. » en allemand", () => {
    const date = new Date("2026-12-12T12:00:00");
    expect(formatLongBookingDate(date, "de")).toBe("Samstag, 12.\u00a0Dezember");
    expect(formatLongBookingDate(date, "fr")).toBe("samedi 12 décembre");
    expect(formatLongBookingDate(date, "en")).toBe("Saturday 12 December");
    expect(formatLongBookingDate(date, "es")).toBe("sábado, 12 de diciembre");
    expect(formatLongBookingDate(new Date("2026-12-05T12:00:00"), "fr")).toBe("samedi 05 décembre");
  });
});
