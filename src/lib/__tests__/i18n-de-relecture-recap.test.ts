import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue, deDictionary } from "@/lib/i18n.de";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { countUnit } from "@/lib/count-units";
import { formatBookingAmount, formatBookingDateRanges, formatBookingDateSpan, formatLongBookingDate, formatShortBookingDate, MULTIPLICATION_SIGN } from "@/lib/booking-locale-format";
import { formatServicePeriod } from "@/lib/booking-email-details";

// Ajouts du relecteur d'allemand (PR #56) sur le récapitulatif du tunnel :
// jour sans zéro, « 25 Tage à 24 Std. × 45 € » (signe « × » de la PR #52),
// « Verbindungsfehler ».

const de = (value: string) => translateFrenchText(value, "de");
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const plain = (value: string) => value.replace(/ /g, " ").replace(/⁠/g, "");

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });

describe("1 : pas de zéro devant un jour d’un seul chiffre", () => {
  it("« Termine: 10. Jan. – 3. Feb. » au lieu de « 03. Feb. »", () => {
    expect(`${de("Dates concernées :")} ${plain(formatBookingDateRanges(["2027-01-10", "2027-02-03"], "de"))}`).toBe("Termine: 10. Jan., 3. Feb.");
    expect(plain(formatBookingDateSpan(["2027-01-10", "2027-02-03"], "de"))).toBe("10. Jan. – 3. Feb. 2027");
  });

  it("français, anglais, espagnol : « 3 févr. », « 3 Feb », « 3 feb »", () => {
    expect(formatBookingDateSpan(["2027-01-10", "2027-02-03"], "fr")).toBe("10\u00a0janv. au 3\u00a0févr.");
    expect(formatBookingDateSpan(["2027-01-10", "2027-02-03"], "en")).toBe("10\u00a0Jan to 3\u00a0Feb");
    expect(formatBookingDateSpan(["2027-01-10", "2027-02-03"], "es")).toBe("10\u00a0ene al 3\u00a0feb");
    expect(formatBookingDateRanges(["2027-02-03", "2027-02-04", "2027-02-09"], "fr")).toBe("3\u00a0févr. au 4\u00a0févr., 9\u00a0févr.");
    expect(formatLongBookingDate(new Date("2027-02-03T12:00:00"), "fr")).toBe("mercredi 3 février");
  });

  it("factures, e-mails et Checkout : « du 4 janvier 2027 à 18:00 au 7 janvier 2027 »", () => {
    const stay = { startDate: new Date("2027-01-04T00:00:00Z"), endDate: new Date("2027-01-07T00:00:00Z"), startTime: "18:00", endTime: "10:30" };
    expect(formatServicePeriod(stay)).toBe("du 4 janvier 2027 à 18:00 au 7 janvier 2027 à 10:30 (heure de Paris)");
  });

  it("aucun jour à deux chiffres suivi d’un mois en lettres dans le code de l’application", () => {
    // Les dates entièrement chiffrées (« 13/01 », « 05/12/2026 ») et les clés
    // AAAA-MM-JJ gardent leurs deux chiffres.
    const offenders = sourceFiles("src").filter((file) =>
      /day:\s*["']2-digit["'][^}]*month:\s*["'](short|long)["']|month:\s*["'](short|long)["'][^}]*day:\s*["']2-digit["']/.test(readSource(file)),
    );
    expect(offenders).toEqual([]);
  });

  it("dates indisponibles du tunnel : jour sans zéro", () => {
    // formatShortBookingDate (PR #52) suit la règle : « 3 févr. », « 1er mars ».
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const page = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readSource(file)).join("\n");
    expect(page).toContain("availabilityStatus.unavailableDates.map((date) => formatShortBookingDate(date, localeCode))");
    expect(formatShortBookingDate("2027-02-03", "fr-FR")).toBe("3\u00a0févr.");
    expect(formatShortBookingDate("2027-03-01", "fr-FR")).toBe("1er\u00a0mars");
  });
});

describe("2 : « 25 Tage à 24 Std. × 45 € » dans le détail du prix", () => {
  const shown = (count: number, locale: "fr" | "en" | "es" | "de") =>
    `${count} ${translateFrenchText(countUnit("périodes de 24 h", count), locale)}${MULTIPLICATION_SIGN}${formatBookingAmount(45, locale)}`;

  it("singulier et pluriel, écrits à la main", () => {
    expect(curatedDeCatalogue["période de 24 h"]).toBe("Tag à 24\u00a0Std.");
    expect(curatedDeCatalogue["périodes de 24 h"]).toBe("Tage à 24\u00a0Std.");
    expect(shown(1, "de")).toBe("1 Tag à 24\u00a0Std.\u00a0×\u00a045\u00a0€");
    expect(shown(25, "de")).toBe("25 Tage à 24\u00a0Std.\u00a0×\u00a045\u00a0€");
  });

  it("clés françaises exactes du code", () => {
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    expect(["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readSource(file)).join("\n")).toContain('breakdown = "périodes de 24 h";');
    expect(countUnit("périodes de 24 h", 1)).toBe("période de 24 h");
  });

  it("les autres langues ne changent pas", () => {
    expect(shown(1, "fr")).toBe("1 période de 24 h\u00a0×\u00a045\u00a0€");
    expect(shown(25, "fr")).toBe("25 périodes de 24 h\u00a0×\u00a045\u00a0€");
    expect(shown(25, "en")).toBe("25 24-hour periods\u00a0×\u00a045\u00a0€");
    expect(shown(25, "es")).toBe("25 periodos de 24\u00a0h\u00a0×\u00a045\u00a0€");
    expect(enDictionary["périodes de 24 h"]).toBe("24-hour periods");
    expect(esDictionary["périodes de 24 h"]).toBe("periodos de 24 h");
  });
});

describe("3 : « Erreur de connexion » → « Verbindungsfehler »", () => {
  const CHANGED: Record<string, string> = {
    "Erreur connexion": "Verbindungsfehler",
    "Erreur de connexion": "Verbindungsfehler",
    "Erreur de connexion.": "Verbindungsfehler.",
    "Erreur de connexion. Réessayez dans quelques instants.": "Verbindungsfehler. Bitte versuchen Sie es gleich noch einmal.",
  };

  it("les quatre clés, version écrite à la main en priorité", () => {
    for (const [source, german] of Object.entries(CHANGED)) {
      expect(curatedDeCatalogue[source]).toBe(german);
      expect(deDictionary[source]).toBe(german);
      expect(de(source)).toBe(german);
    }
    const leftovers = Object.keys(CHANGED).filter((source) => /Anmeldefehler/.test(deDictionary[source]));
    expect(leftovers).toEqual([]);
  });

  it("« Erreur de connexion à votre compte… » et « Connexion impossible… » ne changent pas", () => {
    expect(de("Erreur de connexion à votre compte La Patte Dorée.")).toBe("Fehler bei der Anmeldung in Ihrem Konto bei La Patte Dorée.");
    expect(de("Connexion impossible.")).toBe("Anmeldung nicht möglich.");
    expect(de("Connexion impossible pour le moment. Réessayez dans quelques instants ou écrivez-nous.")).toBe(
      "Die Anmeldung ist im Moment nicht möglich. Versuchen Sie es gleich noch einmal oder schreiben Sie uns.",
    );
  });

  it("les autres langues ne changent pas", () => {
    expect(translateFrenchText("Erreur de connexion", "en")).toBe(enDictionary["Erreur de connexion"]);
    expect(translateFrenchText("Erreur de connexion", "fr")).toBe("Erreur de connexion");
  });
});
