import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { deDictionary } from "@/lib/i18n.de";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";

// « compagnon » (l'animal du client) se traduit par « Begleiter ».
// « Begleitperson » désigne un accompagnateur humain : contresens refusé dans
// toute traduction allemande (catalogue généré compris, même masqué par une
// entrée relue, et textes allemands écrits directement dans le code).
const FORBIDDEN = /Begleitperson/;

const sourcesWith = (catalogue: Record<string, string>) =>
  Object.entries(catalogue).filter(([, valeur]) => FORBIDDEN.test(valeur)).map(([cle]) => cle);

function walk(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : walk(absolute);
    return /\.(tsx?|json)$/.test(entry.name) ? [absolute] : [];
  });
}

describe("« compagnon » traduit par « Begleiter », jamais « Begleitperson »", () => {
  it("catalogue allemand effectif", () => {
    expect(sourcesWith(deDictionary)).toEqual([]);
  });

  it("catalogue allemand généré", () => {
    expect(sourcesWith(generatedDeCatalogue)).toEqual([]);
  });

  it("textes allemands du code (src/)", () => {
    const files = walk(path.join(process.cwd(), "src"))
      .filter((file) => FORBIDDEN.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(process.cwd(), file));
    expect(files).toEqual([]);
  });

  // Deux de ces entrées sont masquées par une traduction relue (i18n.de.ts) :
  // on lit donc le catalogue généré.
  it.each([
    ["Sélectionnez au moins 1 compagnon pour simuler votre tarif et vérifier les disponibilités.", "mindestens einen Begleiter aus"],
    ["Tous les détails pratiques et organisationnels pour le séjour de votre compagnon vous seront communiqués", "Aufenthalt Ihres Begleiters"],
    ["Enregistrez ou complétez la fiche de votre compagnon pour confirmer ces dates", "die Akte Ihres Begleiters aus"],
    [
      "Vos dates et votre tarif estimé restent sauvegardés. Dès que la fiche de votre compagnon est complète et validée, vous pourrez finaliser la réservation.",
      "die Akte Ihres Begleiters vollständig",
    ],
  ])("%s", (source, attendu) => {
    expect(generatedDeCatalogue[source]).toContain(attendu);
  });
});
