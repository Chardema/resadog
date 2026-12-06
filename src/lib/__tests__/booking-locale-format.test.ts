import { describe, expect, it } from "vitest";
import { formatBookingAmount, formatBookingPrice, formatEuroAmount, formatEuroPrice, formatGermanDateRange, formatLongBookingDate, formatPawCount, MINUS_SIGN } from "@/lib/booking-locale-format";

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
      expect(formatBookingAmount(-13.5, locale)).toBe("\u221213.50\u00a0€");
    }
  });
});

// Encart Premium du tunnel (étape 3) et historique : « 121,50 € » et
// « −13,50 € » (virgule, espace insécable, vrai signe moins) en français et
// en allemand ; l’anglais et l’espagnol gardent formatBookingAmount.
describe("montants de l’encart Premium et de l’historique", () => {
  it("français : « 121,50 € », « −13,50 € », « 135 € »", () => {
    expect(formatEuroAmount(121.5, "fr")).toBe("121,50\u00a0€");
    expect(`${MINUS_SIGN}${formatEuroAmount(13.5, "fr")}`).toBe("\u221213,50\u00a0€");
    expect(formatEuroAmount(135, "fr")).toBe("135\u00a0€");
    expect(formatEuroAmount(1121.5, "fr")).toBe("1\u00a0121,50\u00a0€");
    expect(formatEuroAmount(-13.5, "fr")).toBe("\u221213,50\u00a0€");
  });

  // Total du tunnel (barre du bas, récapitulatif, total à payer) : même
  // formateur que l'encart Premium, séparateur des milliers insécable et
  // visible (U+00A0, pas l'espace fine U+202F qui ne fait que 2 px dans Geist).
  it("français : total du tunnel « 1 121,50 € »", () => {
    expect(formatEuroAmount(1121.5, "fr")).toBe("1\u00a0121,50\u00a0€");
    expect(formatEuroAmount(1121.5, "fr")).not.toMatch(/[ \u202f]/);
    expect(formatEuroAmount(12345, "fr")).toBe("12\u00a0345\u00a0€");
    expect(formatEuroAmount(-1121.5, "fr")).toBe("\u22121\u00a0121,50\u00a0€");
  });

  it("allemand : « 121,50 € », « −13,50 € »", () => {
    expect(formatEuroAmount(121.5, "de")).toBe("121,50\u00a0€");
    expect(`${MINUS_SIGN}${formatEuroAmount(13.5, "de")}`).toBe("\u221213,50\u00a0€");
    expect(formatEuroAmount(81, "de")).toBe("81\u00a0€");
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

  it("anglais et espagnol : formatBookingAmount, « 121.50 € »", () => {
    for (const locale of ["en", "es"] as const) {
      expect(formatEuroAmount(121.5, locale)).toBe(formatBookingAmount(121.5, locale));
      expect(formatEuroAmount(121.5, locale)).toBe("121.50\u00a0€");
    }
  });

  // Règle décidée pour les milliers, montants entiers compris : FR « 1 121,50 € »
  // et « 1 105 € », DE « 1.121,50 € », EN « 1,121.50 € », ES sans séparateur
  // (format de #52, « 1121.50 € »). Aucun prix ne change.
  it("milliers dans les quatre langues : 1 121,50 et 1 105", () => {
    const expected = {
      fr: ["1\u00a0121,50\u00a0€", "1\u00a0105\u00a0€", "16,50\u00a0€"],
      de: ["1.121,50\u00a0€", "1.105\u00a0€", "16,50\u00a0€"],
      en: ["1,121.50\u00a0€", "1,105\u00a0€", "16.50\u00a0€"],
      es: ["1121.50\u00a0€", "1105\u00a0€", "16.50\u00a0€"],
    } as const;
    for (const [locale, [total, premium, saving]] of Object.entries(expected)) {
      const l = locale as keyof typeof expected;
      expect(formatEuroAmount(1121.5, l)).toBe(total);
      expect(formatEuroAmount(1105, l)).toBe(premium);
      expect(formatEuroAmount(16.5, l)).toBe(saving);
      expect(formatEuroAmount(-1121.5, l)).toBe(`\u2212${total}`);
      // Phrase « Réduction de … € appliquée » du code promo : même nombre.
      expect(`${formatEuroPrice(1121.5, l)}\u00a0€`).toBe(total);
    }
  });

  it("Pattes : point des milliers en allemand seulement", () => {
    expect(formatPawCount(1121, "de")).toBe("1.121");
    for (const locale of ["fr", "en", "es"] as const) expect(formatPawCount(1121, locale)).toBe("1121");
  });

  // Badge de remise du tunnel : vrai signe moins comme en français et en
  // allemand, jamais le trait d'union.
  it("anglais et espagnol : badge de remise « −13.50 € »", () => {
    for (const locale of ["en", "es"] as const) {
      expect(`${MINUS_SIGN}${formatEuroAmount(13.5, locale)}`).toBe("\u221213.50\u00a0€");
      expect(formatEuroAmount(-13.5, locale)).toBe("\u221213.50\u00a0€");
    }
    expect(MINUS_SIGN).toBe("\u2212");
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

// Nombre de Pattes : point des milliers en allemand seulement.
describe("nombre de Pattes", () => {
  it("écrit « 1.134 », « 300 » et « 0 » en allemand", () => {
    expect(formatPawCount(1134, "de")).toBe("1.134");
    expect(formatPawCount(300, "de")).toBe("300");
    expect(formatPawCount(0, "de")).toBe("0");
  });

  it("laisse le français, l'anglais et l'espagnol inchangés (« 1134 »)", () => {
    for (const locale of ["fr", "en", "es"] as const) {
      expect(formatPawCount(1134, locale)).toBe("1134");
      expect(formatPawCount(300, locale)).toBe("300");
      expect(formatPawCount(0, locale)).toBe("0");
    }
  });
});
