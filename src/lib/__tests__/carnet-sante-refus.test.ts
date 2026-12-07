import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import { formatPetWeight, formatVaccineDates, translateVaccineName, COMMON_VACCINES_CAT, COMMON_VACCINES_DOG } from "@/lib/pet-health-record";
import { formatPetAge } from "@/lib/pets";

// Carnet de santé : ce qui ne doit plus jamais s'afficher, dans aucune langue.
// Textes de la page (nœuds JSX, chaînes et gabarits du fichier), passés par le
// traducteur, plus les valeurs écrites directement dans la langue de la page.

const file = "src/app/(site)/pets/[id]/health/page.tsx";
const source = readFileSync(file, "utf8");
const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const pageTexts = new Set<string>();
(function visit(node: ts.Node) {
  const add = (value: string) => {
    const text = value.replace(/&apos;/g, "'").replace(/\s+/g, " ").trim();
    if (/\p{L}{2}/u.test(text)) pageTexts.add(text);
  };
  if (ts.isJsxText(node)) add(node.text);
  if (ts.isStringLiteralLike(node) && !ts.isImportDeclaration(node.parent)) add(node.text);
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) add(node.text);
  ts.forEachChild(node, visit);
})(sourceFile);

const locales = ["fr", "de", "en", "es"] as const;
const rendered = (locale: Locale) => {
  const texts = [...pageTexts].map((text) => translateFrenchText(text, locale));
  for (const age of [null, 1, 4, 7 / 12, 4.25]) texts.push(formatPetAge(age, locale));
  texts.push(formatPetWeight(6.2, locale));
  texts.push(formatVaccineDates("2026-03-10", "2027-03-10", locale), formatVaccineDates("2026-03-10", null, locale));
  for (const name of [...COMMON_VACCINES_DOG, ...COMMON_VACCINES_CAT, "Felocell 4"]) texts.push(translateVaccineName(name, locale));
  return texts;
};

describe("carnet de santé : textes refusés dans les 4 langues", () => {
  it("la page a bien des textes à contrôler", () => {
    expect(pageTexts.size).toBeGreaterThan(60);
    expect(pageTexts).toContain("Rappels à faire dans moins de 30 jours");
  });

  it.each(locales)("%s : ni « Mach es », « Do it », « Hazlo », ni « Dr. Dr », ni « kilos », ni tiret long", (locale) => {
    for (const text of rendered(locale)) {
      expect(text).not.toMatch(/Mach es|Do it|Hazlo|Dr\. Dr|kilos|—/);
    }
    expect(source).not.toContain("—");
  });

  it.each(["de", "en", "es"] as const)("%s : jamais « 4 ans » ni « mois » hors du français", (locale) => {
    for (const age of [1, 4, 7 / 12, 4.25]) expect(formatPetAge(age, locale)).not.toMatch(/\bans?\b|\bmois\b/);
  });

  it("« Identification » ne devient ni « Login » ni « Iniciar sesión »", () => {
    for (const locale of locales) {
      const value = translateFrenchText("🏷️ Identification", locale);
      expect(value).not.toMatch(/Login|Iniciar sesión|Anmelden/);
    }
  });

  it("« Wachen » absent des 4 textes « gardes » du relecteur", () => {
    for (const key of [
      "Autres gardes près de chez vous",
      "Connectez-vous pour gérer vos gardes.",
      "Les gardes proposées dans le secteur de Marne-la-Vallée",
      "Un aperçu réel de nos gardes et visites chats dans le 77",
    ]) {
      expect(translateFrenchText(key, "de")).not.toMatch(/Wache/);
    }
  });
});
