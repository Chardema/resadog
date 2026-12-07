import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";

// Relecteur d'allemand : le nombre et l'unité abrégée (« 24 Std. », « 10 Min. »)
// restent sur la même ligne. Aucune valeur du dictionnaire relu ne les sépare
// par une espace simple.
describe("allemand : nombre et « Std. » ou « Min. » insécables", () => {
  it("aucune valeur relue n'écrit « <nombre> Std. » ou « <nombre> Min. » avec une espace simple", () => {
    const fautifs = Object.entries(curatedDeCatalogue)
      .filter(([, valeur]) => /\d (?:Std|Min)\./.test(valeur))
      .map(([cle]) => cle);
    expect(fautifs).toEqual([]);
  });

  it("le dictionnaire relu contient bien des unités insécables", () => {
    const avecInsecable = Object.values(curatedDeCatalogue).filter((valeur) => /\d (?:Std|Min)\./.test(valeur));
    expect(avecInsecable.length).toBeGreaterThanOrEqual(80);
  });

  it("rend « 24 Std. » dans des phrases réelles du site", () => {
    expect(translateFrenchText("Prioritaire au moins 24h avant", "de")).toBe("Vorrangig, bis spätestens 24 Std. vorher");
    expect(translateFrenchText("Demandez un report au moins 24 h avant, sans frais et sous réserve de disponibilité.", "de")).toContain("24 Std. vorher");
  });
});
