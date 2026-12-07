import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue, deDictionary } from "@/lib/i18n.de";
import { formatShortDateWithYear } from "@/lib/booking-locale-format";

// Carnet de santé (src/app/(site)/pets/[id]/health/page.tsx) en allemand :
// textes du relecteur, « Impfung » / « Impfungen » et jamais « Impfstoff »,
// dates dans la langue de la page.

const page = readFileSync("src/app/(site)/pets/[id]/health/page.tsx", "utf8");
const de = (value: string) => translateFrenchText(value, "de");

const relecture: Array<[string, string]> = [
  ["Vue d'ensemble", "Übersicht"],
  ["Vaccins", "Impfungen"],
  ["Identification", "Angaben zum Tier"],
  ["Allergies & Traitements", "Allergien und Behandlungen"],
  ["Derniers vaccins", "Letzte Impfungen"],
  ["Vétérinaire traitant", "Behandelnder Tierarzt"],
  ["Stérilisé", "Kastriert"],
  ["Oui ✓", "Ja ✓"],
  ["Non", "Nein"],
  ["Vaccins expirés", "Abgelaufene Impfungen"],
  ["Carnet de vaccination", "Impfpass"],
  ["Nouveau vaccin", "Neue Impfung"],
  ["Vaccins courants :", "Häufige Impfungen:"],
  ["Date de rappel", "Nächste Auffrischung"],
  ["Aucun vaccin enregistré", "Keine Impfungen eingetragen"],
  ["Puce électronique", "Mikrochip"],
  ["Infos médicales", "Medizinische Angaben"],
  ["Informations médicales", "Medizinische Angaben"],
  [
    "Non renseigné. Ajoutez les coordonnées du vétérinaire dans la fiche de l'animal.",
    "Nicht angegeben. Bitte tragen Sie die Kontaktdaten Ihres Tierarztes im Tierprofil ein.",
  ],
  ["Non renseigné", "Nicht angegeben"],
  ["Rappels à faire dans moins de 30 jours", "Auffrischungen in den nächsten 30 Tagen fällig"],
  ["Enregistrement...", "Wird gespeichert\u00a0…"],
  ["Sauvegarde...", "Wird gespeichert\u00a0…"],
  ["N° de puce électronique", "Mikrochip-Nummer"],
];

describe("carnet de santé : textes allemands du relecteur", () => {
  it.each(relecture)("« %s » → « %s »", (source, expected) => {
    expect(curatedDeCatalogue[source]).toBe(expected);
    expect(de(source)).toBe(expected);
  });

  it("chaque clé est un texte exact de la page", () => {
    for (const [source] of relecture) expect(page).toContain(source);
  });

  it("« Nein » sans capitales forcées : pas de classe uppercase sur les tuiles", () => {
    expect(page).not.toMatch(/uppercase/);
    expect(de("Non")).not.toBe("NEIN");
  });

  it("phrase de la liste vide : « Tragen Sie die Impfungen von Mimi ein, … »", () => {
    expect(`${de("Ajoutez les vaccins de ")}Mimi${de(" pour suivre les rappels")}`).toBe(
      "Tragen Sie die Impfungen von Mimi ein, um die Auffrischungen im Blick zu behalten",
    );
  });
});

describe("carnet de santé : plus de « Anmelden », « Impfstoff », « NEIN », « Medizinische Informationen »", () => {
  it("« Identification » ne devient jamais « Anmelden »", () => {
    expect(de("Identification")).not.toContain("Anmelden");
  });

  it("aucune valeur allemande ne contient « Impfstoff »", () => {
    const offenders = Object.entries(deDictionary).filter(([, value]) => /impfstoff/i.test(value));
    expect(offenders).toEqual([]);
  });

  it("aucun texte de la page ne donne « NEIN » ni « Medizinische Informationen »", () => {
    const texts = [...relecture.map(([source]) => source), "Infos médicales", "Informations médicales"];
    for (const text of texts) {
      expect(de(text)).not.toContain("NEIN");
      expect(de(text)).not.toContain("Medizinische Informationen");
    }
  });
});

describe("carnet de santé : dates dans la langue de la page", () => {
  const lastVetVisit = "2026-02-03T00:00:00.000Z";

  it("« Dernière visite véto » dans les 4 langues, d'un seul tenant", () => {
    expect(formatShortDateWithYear(lastVetVisit, "fr")).toBe("3 févr. 2026");
    expect(formatShortDateWithYear(lastVetVisit, "en")).toBe("3 Feb 2026");
    expect(formatShortDateWithYear(lastVetVisit, "es")).toBe("3 feb 2026");
    expect(formatShortDateWithYear(lastVetVisit, "de")).toBe("3. Feb. 2026");
  });

  it("valeur de l'onglet médical (AAAA-MM-JJ) et premier du mois", () => {
    expect(formatShortDateWithYear("2026-02-03", "de")).toBe("3. Feb. 2026");
    expect(formatShortDateWithYear("2026-03-01", "fr")).toBe("1er mars 2026");
  });

  it("la date n'est pas traduite à nouveau par le dictionnaire", () => {
    for (const locale of ["en", "es", "de"] as const) {
      const date = formatShortDateWithYear(lastVetVisit, locale);
      expect(translateFrenchText(date, locale)).toBe(date);
    }
  });

  it("la page ne force plus le français pour les dates", () => {
    expect(page).not.toContain('toLocaleDateString("fr-FR")');
    expect(page).toContain("formatShortDateWithYear(pet.lastVetVisit, locale)");
    // Dernière visite, derniers vaccins, onglet médical ; la ligne d'un vaccin
    // passe par formatVaccineDates (src/lib/pet-health-record.ts).
    expect(page.match(/formatShortDateWithYear\(/g)).toHaveLength(3);
    expect(page).toContain("formatVaccineDates(v.dateGiven, v.expiryDate, locale)");
  });
});
