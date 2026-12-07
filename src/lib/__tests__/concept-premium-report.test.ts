import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";
import { enDictionary } from "@/lib/i18n.en";
import { generatedEnCatalogue } from "@/lib/i18n.en.generated";
import { esDictionary } from "@/lib/i18n.es";
import { generatedEsCatalogue } from "@/lib/i18n.es.generated";

// Carte Premium de /concept : « Report » est un report de date, jamais un
// rapport (« Bericht », « Report », « Informe » dans les catalogues générés).
describe("carte Premium de /concept", () => {
  const conceptPage = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/concept/page.tsx"), "utf8");

  it("garde les deux libellés français tels quels", () => {
    expect(conceptPage).toContain("<span className={PREMIUM_LABEL}>Report</span><span className={PREMIUM_VALUE}>Prioritaire au moins 24h avant</span>");
  });

  it("traduit « Report » par un report de date dans chaque langue", () => {
    expect(translateFrenchText("Report", "de")).toBe("Verschiebung");
    expect(translateFrenchText("Report", "en")).toBe("Rescheduling");
    expect(translateFrenchText("Report", "es")).toBe("Aplazamiento");
    expect(translateFrenchText("Report", "fr")).toBe("Report");
  });

  it("écrit « Report » à la main, sans dépendre du catalogue généré", () => {
    expect(curatedDeCatalogue.Report).toBe("Verschiebung");
    expect(enDictionary.Report).toBe("Rescheduling");
    expect(esDictionary.Report).toBe("Aplazamiento");
    expect(generatedDeCatalogue.Report).toBe("Bericht");
    expect(generatedEnCatalogue.Report).toBe("Report");
    expect(generatedEsCatalogue.Report).toBe("Informe");
  });

  it("traduit « Prioritaire au moins 24h avant » à la main en allemand seulement", () => {
    expect(curatedDeCatalogue["Prioritaire au moins 24h avant"]).toBe("Vorrangig, bis spätestens 24 Std. vorher");
    expect(translateFrenchText("Prioritaire au moins 24h avant", "de").replace(/ /g, " ")).toBe(
      "Vorrangig, bis spätestens 24 Std. vorher"
    );
    expect(translateFrenchText("Prioritaire au moins 24h avant", "en")).toBe("Priority at least 24 hours before");
    expect(translateFrenchText("Prioritaire au moins 24h avant", "es")).toBe("Prioridad al menos 24 horas antes");
  });

  it("traduit « Incluse » et la remise Premium à la main en allemand", () => {
    expect(conceptPage).toContain("<span className={PREMIUM_LABEL}>Priorité vacances</span><span className={PREMIUM_VALUE}>Incluse</span>");
    expect(conceptPage).toContain(">-10% jusqu’à 20 €</span>");
    expect(curatedDeCatalogue.Incluse).toBe("Inbegriffen");
    expect(generatedDeCatalogue.Incluse).toBe("Im Lieferumfang enthalten");
    expect(translateFrenchText("Incluse", "de")).toBe("Inbegriffen");
    // Relecteur d'allemand : « höchstens 20 € » d'un bloc (insécables après
    // « −10 », après « höchstens » et avant « € »).
    expect(curatedDeCatalogue["-10% jusqu’à 20 €"]).toBe("\u221210\u00a0%, höchstens\u00a020\u00a0€");
    expect(translateFrenchText("-10% jusqu’à 20 €", "de")).toBe("\u221210\u00a0%, höchstens\u00a020\u00a0€");
    expect(translateFrenchText("Incluse", "en")).toBe("Included");
    expect(translateFrenchText("Incluse", "es")).toBe("Incluida");
  });

  it("prix mensuel de la carte Premium : libellé et montant jamais collés (« Monatspreis 9,99 € »)", () => {
    expect(conceptPage).toMatch(/<div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1">\s*<span className="text-orange-100">Prix mensuel<\/span>/);
  });
});

// Carte Premium sous 480 px : libellé au-dessus de la valeur, badge au-dessus du titre.
describe("mise en page de la carte Premium de /concept", () => {
  const conceptPage = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/concept/page.tsx"), "utf8");
  const card = conceptPage.slice(conceptPage.indexOf("rounded-3xl p-8 max-[479px]:p-4"), conceptPage.indexOf("Prix mensuel</span>"));

  it("met chaque libellé de 14 px au-dessus de sa valeur de 16 px en gras sous 480 px", () => {
    expect(conceptPage).toContain('const PREMIUM_ROW = "flex justify-between gap-4 max-[479px]:flex-col max-[479px]:gap-0.5";');
    expect(conceptPage).toContain('const PREMIUM_LABEL = "max-[479px]:text-sm";');
    expect(conceptPage).toContain('const PREMIUM_VALUE = "max-[479px]:font-bold";');
    const rows = card.match(/<div className=\{PREMIUM_ROW\}><span className=\{PREMIUM_LABEL\}>[^<]+<\/span><span className=(?:"font-bold"|\{PREMIUM_VALUE\})>[^<]+<\/span><\/div>/g);
    expect(rows).toHaveLength(4);
  });

  it("place le badge sur sa propre ligne au-dessus du titre sous 480 px, en haut à droite au-delà", () => {
    expect(card).toMatch(
      /<div className="absolute top-4 right-4 max-\[479px\]:static max-\[479px\]:w-fit max-\[479px\]:mb-2 [^"]*">\s*Premium\s*<\/div>\s*<h3 /
    );
  });
});
