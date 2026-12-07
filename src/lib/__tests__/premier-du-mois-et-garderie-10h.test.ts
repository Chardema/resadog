import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { deDictionary } from "@/lib/i18n.de";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { dateLabel } from "@/lib/booking-attendance";
import { formatServicePeriod } from "@/lib/booking-email-details";
import {
  formatBookingAmount,
  formatBookingDateRanges,
  formatBookingDateSpan,
  formatEuroAmount,
  formatLetterDate,
  formatLongBookingDate,
  formatStayMoment,
} from "@/lib/booking-locale-format";
import { EXTENDED_DAY_CARE_LABEL } from "@/lib/pricing";

const plain = (value: string) => value.replace(/ /g, " ").replace(/⁠/g, "");

describe("« 1er » pour le premier du mois, en français seulement", () => {
  it("1er janvier, 1er février un samedi", () => {
    expect(formatBookingDateSpan(["2027-01-01"], "fr")).toBe("1er\u00a0janv.");
    expect(formatLongBookingDate(new Date("2025-02-01T12:00:00"), "fr")).toBe("samedi 1er février");
    expect(formatStayMoment("2025-02-01", "18:00", "fr")).toBe("samedi 1er février à\u00a018\u00a0h");
    expect(dateLabel("2027-01-01")).toBe("1er janvier 2027");
  });

  it("plages 1er–3 mars et 30 nov.–1er déc.", () => {
    expect(formatBookingDateRanges(["2027-03-01", "2027-03-02", "2027-03-03"], "fr")).toBe("1er\u00a0mars au 3\u00a0mars");
    expect(formatBookingDateSpan(["2026-11-30", "2026-12-01"], "fr")).toBe("30\u00a0nov. au 1er\u00a0déc.");
    expect(formatServicePeriod({ startDate: new Date("2027-03-01T00:00:00Z"), endDate: new Date("2027-03-03T00:00:00Z"), startTime: "18:00", endTime: "10:00" }))
      .toBe("du 1er mars 2027 à 18:00 au 3 mars 2027 à 10:00 (heure de Paris)");
  });

  it("10 et 11 janvier inchangés, dates en chiffres inchangées", () => {
    expect(formatBookingDateSpan(["2027-01-10", "2027-01-11"], "fr")).toBe("10\u00a0janv. au 11\u00a0janv.");
    expect(formatBookingDateSpan(["2027-01-02"], "fr")).toBe("2\u00a0janv.");
    expect(formatLetterDate(new Date("2027-03-01T12:00:00"), "fr-FR", { day: "2-digit", month: "2-digit" })).toBe("01/03");
    expect(formatServicePeriod({ startDate: new Date("2027-03-01T00:00:00Z"), endDate: new Date("2027-03-01T00:00:00Z"), startTime: null, endTime: null }, "short"))
      .toBe("le 01/03/2027");
  });

  it("allemand, anglais, espagnol inchangés", () => {
    expect(plain(formatBookingDateSpan(["2027-01-01"], "de"))).toBe("1. Jan. 2027");
    expect(formatBookingDateSpan(["2027-01-01"], "en")).toBe("1\u00a0Jan");
    expect(formatBookingDateSpan(["2027-01-01"], "es")).toBe("1\u00a0ene");
    expect(plain(formatLongBookingDate(new Date("2025-02-01T12:00:00"), "de"))).toBe("Samstag, 1. Februar");
    expect(formatLongBookingDate(new Date("2025-02-01T12:00:00"), "en")).toBe("Saturday 1 February");
  });

  it("montants, heures et années non touchés", () => {
    expect(formatBookingAmount(1, "fr")).toBe("1\u00a0€");
    expect(formatEuroAmount(1, "fr")).toBe("1 €");
    expect(dateLabel("2021-01-11")).toBe("11 janvier 2021");
    expect(formatServicePeriod({ startDate: new Date("2031-01-01T00:00:00Z"), endDate: new Date("2031-01-01T00:00:00Z"), startTime: "10:01", endTime: "11:10" }))
      .toBe("le 1er janvier 2031 de 10:01 à 11:10 (heure de Paris)");
  });
});

describe("allemand : garderie de plus de 10 h au tarif 24 h", () => {
  const de = (value: string) => translateFrenchText(value, "de");

  it("clé « journée de plus de 10 h, tarif 24 h » écrite à la main, insécables", () => {
    expect(EXTENDED_DAY_CARE_LABEL).toBe("journée de plus de 10 h, tarif 24 h");
    expect(deDictionary[EXTENDED_DAY_CARE_LABEL]).toBe("Tag mit mehr als 10 Std., 24‑Std.‑Tarif");
  });

  it("même ligne pour le chien, le chat et l’animal supplémentaire", () => {
    expect(de(`Tarif chien · ${EXTENDED_DAY_CARE_LABEL}`)).toBe("Preis Hund · Tag mit mehr als 10 Std., 24‑Std.‑Tarif");
    expect(de(`Tarif chat · ${EXTENDED_DAY_CARE_LABEL}`)).toBe("Preis Katze · Tag mit mehr als 10 Std., 24‑Std.‑Tarif");
    expect(de(`Animal supplémentaire · ${EXTENDED_DAY_CARE_LABEL}`)).toBe("Zusätzliches Tier · Tag mit mehr als 10 Std., 24‑Std.‑Tarif");
  });

  it("« Plus de 10 h le même jour : tarif 24 h »", () => {
    expect(de("Plus de 10 h le même jour : tarif 24 h")).toBe("Mehr als 10 Std. am selben Tag: 24‑Std.‑Tarif");
  });

  it("autres langues inchangées", () => {
    expect(esDictionary[EXTENDED_DAY_CARE_LABEL] ?? translateFrenchText(EXTENDED_DAY_CARE_LABEL, "es")).toBe("jornada de más de 10 h, tarifa de 24 h");
    expect(translateFrenchText("Plus de 10 h le même jour : tarif 24 h", "es")).toBe("Más de 10\u00a0h el mismo día: tarifa de 24\u00a0h");
    expect(enDictionary[EXTENDED_DAY_CARE_LABEL] ?? translateFrenchText(EXTENDED_DAY_CARE_LABEL, "en")).not.toMatch(/‑| /);
  });
});
