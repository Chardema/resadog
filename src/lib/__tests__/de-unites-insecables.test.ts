import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue, deDictionary } from "@/lib/i18n.de";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";

// Relecteur d'allemand : le nombre et l'unité abrégée (« 24 Std. », « 10 Min. »)
// restent sur la même ligne. Aucune valeur affichée ne les sépare par une
// espace simple : catalogue effectif (deDictionary, catalogue généré compris,
// entrées relues prioritaires), pas seulement le dictionnaire relu.
const SPACE_BEFORE_UNIT = /\d[ \u202f](?:Std|Min)\b/;

describe("allemand : nombre et « Std. » ou « Min. » insécables", () => {
  it("aucune valeur du catalogue effectif n'écrit « <nombre> Std. » ou « <nombre> Min. » avec une espace simple", () => {
    const fautifs = Object.entries(deDictionary)
      .filter(([, valeur]) => SPACE_BEFORE_UNIT.test(valeur))
      .map(([cle]) => cle);
    expect(fautifs).toEqual([]);
  });

  it("« Std. » et « Min. » toujours abrégés avec leur point après un nombre", () => {
    const fautifs = Object.entries(deDictionary)
      .filter(([, valeur]) => /\d[ \u00a0\u202f](?:Std|Min)(?![.\p{L}])/u.test(valeur))
      .map(([cle]) => cle);
    expect(fautifs).toEqual([]);
  });

  // Valeurs du catalogue généré relevées avec une espace simple (12, plus 5
  // « 30 Min » sans point) : doublées à la main, le fichier généré n'est pas
  // touché. La ligne ACACED de la page Disney, réécrite par le relecteur, est à part.
  const GENERATED_KEYS = [
    "€ / 120 min.",
    "€ / 60 min,",
    "€ / 90 min,",
    "€ par tranche de 30 min commencée :",
    "€ pour 60 / 90 / 120 min.",
    "30 min incluses, puis +",
    "Autour de chez vous · 30 min à 2 h",
    "Chez vous · 30 min à 2 h",
    "Visite à domicile chat (2 h)",
    "€ par tranche de 30 min commencée : 22 € / 60 min, 29 € / 90 min, 36 € / 120 min.",
    "De 60 à 120 min : chien",
    "RER A Bussy-Saint-Georges (8 min) · A4 sortie 12 (10 min)",
    "30 min",
    "Dès 15 € / 30 min",
    "1 an / 30 min",
    "16 € / 30 min",
    "15 € / 30 min",
  ];

  it("les valeurs du catalogue généré sont doublées dans le dictionnaire relu, même texte", () => {
    // Seules les espaces et le point de « Std. » ou « Min. » changent.
    const normalise = (valeur: string) => valeur.replace(/\u00a0/g, " ").replace(/(Std|Min)(?!\.)/g, "$1.");
    for (const cle of GENERATED_KEYS) {
      expect(SPACE_BEFORE_UNIT.test(generatedDeCatalogue[cle]) || /\d Min(?!\.)/.test(generatedDeCatalogue[cle]), cle).toBe(true);
      expect(curatedDeCatalogue[cle], cle).toBeDefined();
      expect(normalise(curatedDeCatalogue[cle])).toBe(normalise(generatedDeCatalogue[cle]));
    }
    expect(deDictionary["€ / 120 min."]).toBe("€ / 120\u00a0Min.");
    expect(deDictionary["Chez vous · 30 min à 2 h"]).toBe("Bei Ihnen zu Hause · 30\u00a0Min. bis 2\u00a0Std.");
    expect(deDictionary["De 60 à 120 min : chien"]).toBe("Von 60 bis 120\u00a0Min.: Hund");
  });

  it("ligne ACACED de la page Disney : texte du relecteur, unités insécables", () => {
    const cle = "✓ Attestation de connaissances ACACED · ✓ Bussy-Saint-Georges (RER A 8 min / A4 sortie 12 10 min)";
    expect(SPACE_BEFORE_UNIT.test(generatedDeCatalogue[cle])).toBe(true);
    expect(deDictionary[cle]).toBe("✓ ACACED-Sachkundenachweis · ✓ Bussy-Saint-Georges (RER A: 8\u00a0Min. / A4, Ausfahrt 12: 10\u00a0Min.)");
  });

  it("le dictionnaire relu contient bien des unités insécables", () => {
    const avecInsecable = Object.values(curatedDeCatalogue).filter((valeur) => /\d\u00a0(?:Std|Min)\./.test(valeur));
    expect(avecInsecable.length).toBeGreaterThanOrEqual(93);
  });

  it("rend « 24 Std. » dans des phrases réelles du site", () => {
    expect(translateFrenchText("Prioritaire au moins 24h avant", "de")).toBe("Vorrangig, bis spätestens 24\u00a0Std. vorher");
    expect(translateFrenchText("Demandez un report au moins 24 h avant, sans frais et sous réserve de disponibilité.", "de")).toContain("24\u00a0Std. vorher");
    expect(translateFrenchText("RER A Bussy-Saint-Georges (8 min) · A4 sortie 12 (10 min)", "de")).toBe("RER A Bussy-Saint-Georges (8\u00a0Min.) · A4 Ausfahrt 12 (10\u00a0Min.)");
  });
});
