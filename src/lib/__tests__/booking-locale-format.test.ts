import { describe, expect, it } from "vitest";
import { formatBookingAmount, formatBookingDateRanges, formatBookingDateSpan, formatBookingPrice, formatEuroAmount, formatEuroPrice, formatGermanDateRange, formatLongBookingDate, formatPawCount, formatShortBookingDate, MINUS_SIGN } from "@/lib/booking-locale-format";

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

  it("écrit l'anglais comme la barre du total : « 135 € », « 13.80 € »", () => {
    expect(formatBookingAmount(135, "en")).toBe("135 €");
    expect(formatBookingAmount(13.8, "en")).toBe("13.80 €");
    expect(formatBookingAmount(-13.5, "en")).toBe("−13.50 €");
  });

  // Revue Design de c63fdad : virgule décimale en espagnol, comme
  // Intl.NumberFormat("es-ES") et « 9,99 € » des textes Premium.
  it("écrit l'espagnol avec la virgule : « 135 € », « 13,80 € », « 9,99 € »", () => {
    expect(formatBookingAmount(135, "es")).toBe("135 €");
    expect(formatBookingAmount(13.8, "es")).toBe("13,80 €");
    expect(formatBookingAmount(9.99, "es")).toBe("9,99 €");
    expect(formatBookingAmount(-13.5, "es")).toBe("−13,50 €");
    expect(formatBookingPrice(9.99, "es")).toBe("9,99");
  });
});

// Encart Premium du tunnel (étape 3) et historique : « 121,50 € » et
// « −13,50 € » (virgule, espace insécable, vrai signe moins) en français, en
// allemand et en espagnol ; « 121.50 € » en anglais.
describe("montants de l’encart Premium et de l’historique", () => {
  it("français : « 121,50 € », « −13,50 € », « 135 € »", () => {
    expect(formatEuroAmount(121.5, "fr")).toBe("121,50 €");
    expect(`${MINUS_SIGN}${formatEuroAmount(13.5, "fr")}`).toBe("−13,50 €");
    expect(formatEuroAmount(135, "fr")).toBe("135 €");
    expect(formatEuroAmount(1121.5, "fr")).toBe("1 121,50 €");
    expect(formatEuroAmount(-13.5, "fr")).toBe("−13,50 €");
  });

  // Total du tunnel (barre du bas, récapitulatif, total à payer) : même
  // formateur que l'encart Premium, séparateur des milliers insécable et
  // visible (U+00A0, pas l'espace fine U+202F qui ne fait que 2 px dans Geist).
  it("français : total du tunnel « 1 121,50 € »", () => {
    expect(formatEuroAmount(1121.5, "fr")).toBe("1 121,50 €");
    expect(formatEuroAmount(1121.5, "fr")).not.toMatch(/[  ]/);
    expect(formatEuroAmount(12345, "fr")).toBe("12 345 €");
    expect(formatEuroAmount(-1121.5, "fr")).toBe("−1 121,50 €");
  });

  it("allemand : « 121,50 € », « −13,50 € »", () => {
    expect(formatEuroAmount(121.5, "de")).toBe("121,50 €");
    expect(`${MINUS_SIGN}${formatEuroAmount(13.5, "de")}`).toBe("−13,50 €");
    expect(formatEuroAmount(81, "de")).toBe("81 €");
  });

  it("allemand : point des milliers et vrai signe moins dans chaque fonction", () => {
    expect(formatEuroAmount(1121.5, "de")).toBe("1.121,50 €");
    expect(formatEuroAmount(-1121.5, "de")).toBe("−1.121,50 €");
    expect(formatBookingAmount(1121.5, "de")).toBe("1.121,50 €");
    expect(formatBookingAmount(-13.8, "de")).toBe("−13,80 €");
    expect(formatBookingAmount(-1121.5, "de")).toBe("−1.121,50 €");
    expect(formatBookingPrice(1121.5, "de")).toBe("1.121,50");
    expect(formatBookingPrice(-1121.5, "de")).toBe("−1.121,50");
    expect(formatBookingAmount(45, "de")).toBe("45 €");
  });

  it("anglais : « 121.50 € » ; espagnol : « 121,50 € », comme formatBookingAmount", () => {
    expect(formatEuroAmount(121.5, "en")).toBe("121.50 €");
    expect(formatEuroAmount(121.5, "es")).toBe("121,50 €");
    expect(formatEuroAmount(121.5, "es")).toBe(formatBookingAmount(121.5, "es"));
    expect(formatEuroAmount(1121.5, "es")).toBe(formatBookingAmount(1121.5, "es"));
  });

  // Espagnol exactement comme Intl.NumberFormat("es-ES", { style: "currency",
  // currency: "EUR" }) pour les montants à décimales.
  it("espagnol : identique à Intl es-ES", () => {
    const intl = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
    for (const value of [9.99, 16.5, 121.5, 1121.5, 12345.5]) expect(formatEuroAmount(value, "es")).toBe(intl.format(value));
  });

  // Règle décidée pour les milliers, montants entiers compris : FR « 1 121,50 € »
  // et « 1 105 € », DE « 1.121,50 € », EN « 1,121.50 € », ES comme es-ES : pas
  // de séparateur à 4 chiffres (« 1121,50 € »), point à partir de 5
  // (« 12.345,50 € »). Aucun prix ne change.
  it("milliers dans les quatre langues : 121,50, 1 121,50, 1 105 et 12 345,50", () => {
    const expected = {
      fr: ["121,50 €", "1 121,50 €", "1 105 €", "12 345,50 €", "16,50 €"],
      de: ["121,50 €", "1.121,50 €", "1.105 €", "12.345,50 €", "16,50 €"],
      en: ["121.50 €", "1,121.50 €", "1,105 €", "12,345.50 €", "16.50 €"],
      es: ["121,50 €", "1121,50 €", "1105 €", "12.345,50 €", "16,50 €"],
    } as const;
    for (const [locale, [small, total, premium, large, saving]] of Object.entries(expected)) {
      const l = locale as keyof typeof expected;
      expect(formatEuroAmount(121.5, l)).toBe(small);
      expect(formatEuroAmount(1121.5, l)).toBe(total);
      expect(formatEuroAmount(1105, l)).toBe(premium);
      expect(formatEuroAmount(12345.5, l)).toBe(large);
      expect(formatEuroAmount(16.5, l)).toBe(saving);
      expect(formatEuroAmount(-1121.5, l)).toBe(`−${total}`);
      expect(formatEuroAmount(1121.5, l)).not.toMatch(/ /);
      // Phrase « Réduction de … € appliquée » du code promo : même nombre.
      expect(`${formatEuroPrice(1121.5, l)} €`).toBe(total);
    }
  });

  // Badge de remise du tunnel : vrai signe moins dans toutes les langues,
  // jamais le trait d'union.
  it("badge de remise : « −13.50 € » en anglais, « −13,50 € » en espagnol", () => {
    expect(`${MINUS_SIGN}${formatEuroAmount(13.5, "en")}`).toBe("−13.50 €");
    expect(formatEuroAmount(-13.5, "en")).toBe("−13.50 €");
    expect(`${MINUS_SIGN}${formatEuroAmount(13.5, "es")}`).toBe("−13,50 €");
    expect(formatEuroAmount(-13.5, "es")).toBe("−13,50 €");
    expect(MINUS_SIGN).toBe("−");
  });

  it("valeur absente : « 0 € »", () => {
    expect(formatEuroAmount(undefined, "fr")).toBe("0 €");
    expect(formatEuroAmount(Number.NaN, "de")).toBe("0 €");
    expect(formatEuroAmount(null, "es")).toBe("0 €");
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
    expect(span(["2026-11-30", "2026-12-02"], "fr")).toBe("30 nov. au 2 déc.");
    expect(span(["2026-11-30", "2026-12-02"], "en")).toBe("30 Nov to 2 Dec");
    expect(span(["2026-11-30", "2026-12-02"], "es")).toBe("30 nov al 2 dic");
    expect(span(["2026-11-30", "2026-12-02"], "de")).toBe("30. Nov. – 2. Dez. 2026");
    expect(span(["2026-12-28", "2027-01-02"], "fr")).toBe("28 déc. au 2 janv.");
    expect(span(["2026-12-28", "2027-01-02"], "en")).toBe("28 Dec to 2 Jan");
    expect(span(["2026-12-28", "2027-01-02"], "es")).toBe("28 dic al 2 ene");
    expect(span(["2026-12-28", "2027-01-02"], "de")).toBe("28. Dez. 2026 – 2. Jan. 2027");
  });

  it("visites horaires : de la première à la dernière date, dans le désordre et en double", () => {
    const visits = ["2026-12-14", "2026-12-12", "2026-12-14", "2026-12-13"];
    expect(span(visits, "fr")).toBe("12 déc. au 14 déc.");
    expect(span(visits, "en")).toBe("12 Dec to 14 Dec");
    expect(span(visits, "es")).toBe("12 dic al 14 dic");
    expect(span(visits, "de")).toBe("12.–14. Dez. 2026");
    expect(span(["2026-12-05", "2026-12-05"], "de")).toBe("5. Dez. 2026");
    expect(span(["2026-12-05"], "fr")).toBe("5 déc.");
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
    expect(formatLongBookingDate(new Date("2026-12-05T12:00:00"), "fr")).toBe("samedi 5 décembre");
  });
});

// Nombre de Pattes : même séparateur des milliers que les montants (revue
// Design de c63fdad) : FR « 1 121 » (U+00A0), EN « 1,121 », ES « 1121 »
// (es-ES), DE « 1.121 ».
describe("nombre de Pattes", () => {
  it("1121 et 2210 dans les quatre langues", () => {
    const expected = {
      fr: ["1 121", "2 210"],
      en: ["1,121", "2,210"],
      es: ["1121", "2210"],
      de: ["1.121", "2.210"],
    } as const;
    for (const [locale, [paws, premiumPaws]] of Object.entries(expected)) {
      const l = locale as keyof typeof expected;
      expect(formatPawCount(1121, l)).toBe(paws);
      expect(formatPawCount(2210, l)).toBe(premiumPaws);
      expect(formatPawCount(1121, l)).not.toMatch(/ /);
    }
  });

  it("même séparateur que les montants entiers (« 1 105 € » et « 1 105 Pattes »)", () => {
    for (const locale of ["fr", "en", "es", "de"] as const) {
      expect(`${formatPawCount(1105, locale)} €`).toBe(formatEuroAmount(1105, locale));
      expect(`${formatPawCount(12345, locale)} €`).toBe(formatEuroAmount(12345, locale));
    }
  });

  it("petits nombres sans séparateur : « 300 », « 0 »", () => {
    for (const locale of ["fr", "en", "es", "de"] as const) {
      expect(formatPawCount(300, locale)).toBe("300");
      expect(formatPawCount(0, locale)).toBe("0");
    }
  });
});

// Date courte de main (#52) avec la règle des dates de #56 : jour sans zéro,
// « 1er » en français, espace insécable entre le jour et le mois.
describe("date courte d'un seul tenant", () => {
  it("jour à un chiffre sans zéro devant", () => {
    expect(formatShortBookingDate("2026-12-05", "fr-FR")).toBe("5\u00a0déc.");
    expect(formatShortBookingDate("2026-12-05", "en-GB")).toBe("5\u00a0Dec");
    expect(formatShortBookingDate("2026-12-05", "es-ES")).toBe("5\u00a0dic");
    expect(formatShortBookingDate("2026-12-05", "de-DE")).toBe("5.\u00a0Dez.");
  });

  it("« 1er » en français seulement", () => {
    expect(formatShortBookingDate("2026-12-01", "fr-FR")).toBe("1er\u00a0déc.");
    expect(formatShortBookingDate("2026-12-01", "en-GB")).toBe("1\u00a0Dec");
    expect(formatShortBookingDate("2026-12-01", "es-ES")).toBe("1\u00a0dic");
    expect(formatShortBookingDate("2026-12-01", "de-DE")).toBe("1.\u00a0Dez.");
    expect(formatShortBookingDate("2026-12-10", "fr-FR")).toBe("10\u00a0déc.");
  });

  it("plages du récapitulatif : chaque date d'un seul tenant", () => {
    expect(formatBookingDateSpan(["2026-11-30", "2026-12-01"], "fr")).toBe("30\u00a0nov. au 1er\u00a0déc.");
    expect(formatBookingDateRanges(["2026-12-05", "2026-12-06", "2026-12-09"], "en")).toBe("5\u00a0Dec to 6\u00a0Dec, 9\u00a0Dec");
  });
});
