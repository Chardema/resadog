import { describe, expect, it } from "vitest";
import { formatDailyDuration } from "@/lib/booking-locale-format";
import { deDictionary, untranslatedDeSources } from "@/lib/i18n.de";

// Anciens textes allemands remplacés par le relecteur (PR #59) : aucun ne
// doit revenir dans le catalogue effectif (catalogue généré compris), ni un
// nombre suivi de « h » à la française (« 64 h », « 10 h pro Tag »).
const technical = new Set<string>(untranslatedDeSources);
const shown = Object.entries(deDictionary).filter(([cle]) => !technical.has(cle));

const FORBIDDEN: Array<[string, RegExp]> = [
  ["Hundebetreuung und Katzen", /Hundebetreuung und Katze/],
  ["Wachen angeboten", /Wachen angeboten/],
  ["berechnete 24-Stunden", /(?<!\p{L})berechneter? 24-\u2060?Stunden/u],
  ["Periode", /Periode/],
  ["vollständig gestartet", /vollständig gestartet/],
  ["erhalten Sie vor der Bestätigung eine Prüfung", /erhalten Sie vor der Bestätigung eine Prüfung/],
  ["Buchen Sie jetzt", /Buchen Sie jetzt/],
  // « 64 h », « 10h », ou fragment « h pro Tag » collé à un nombre affiché avant.
  ["nombre suivi de « h »", /(?:\d[ \u00a0\u202f]?|^)h(?![\p{L}\p{N}])/u],
];

describe("anciens textes allemands refusés", () => {
  it.each(FORBIDDEN)("%s", (_, pattern) => {
    expect(shown.filter(([, valeur]) => pattern.test(valeur)).map(([cle]) => cle)).toEqual([]);
  });

  it("le formateur de durée n'écrit jamais « h » en allemand", () => {
    for (const minutes of [30, 60, 90, 600, 64 * 60, 64 * 60 + 15]) {
      expect(formatDailyDuration(minutes, "de")).not.toMatch(/\dh|\d[ \u00a0]h(?!\p{L})/u);
    }
  });

  it("le contrôle repère bien les anciens textes", () => {
    const [, hours] = FORBIDDEN[FORBIDDEN.length - 1];
    for (const old of ["64 h · Die letzte", "10 h pro Tag", "h pro Tag. Welpe", "24h"]) expect(old).toMatch(hours);
    for (const ok of ["64\u00a0Std.", "18:00\u00a0Uhr", "Hausbesuch"]) expect(ok).not.toMatch(hours);
    expect("abgerechnete 24-Stunden-Zeiträume").not.toMatch(FORBIDDEN[2][1]);
    expect("berechnete 24-Stunden-Zeiträume").toMatch(FORBIDDEN[2][1]);
  });
});
