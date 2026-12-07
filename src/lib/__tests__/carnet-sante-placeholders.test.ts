import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import { curatedDeCatalogue, deDictionary } from "@/lib/i18n.de";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { COMMON_VACCINES_DOG } from "@/lib/pet-health-record";

// Carnet de santé, validation Design de la PR #62 (8ba5cde) et relecture
// d'allemand : numéro de puce, texte d'aide de l'assurance, bouton
// « Sauvegarder ✓ », placeholders du formulaire d'un vaccin, de l'onglet
// médical et de la fiche d'un animal. Mesures dans le navigateur (puce sur une
// ligne, scrollWidth des champs à 320 px, contrastes normal et survol) :
// npm run check:carnet-sante-width.

const healthFile = "src/app/(site)/pets/[id]/health/page.tsx";
const profileFile = "src/components/pets/PetProfileForm.tsx";
const health = readFileSync(healthFile, "utf8");
const script = readFileSync("scripts/check-carnet-sante-width.mjs", "utf8");
const t = (value: string, locale: Locale) => translateFrenchText(value, locale);
const locales = ["fr", "de", "en", "es"] as const;
const nbsp = " ";

// Placeholders d'un fichier : attributs placeholder="…" et propriétés placeholder: "…".
function placeholders(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  (function visit(node: ts.Node) {
    if (ts.isJsxAttribute(node) && node.name.getText(sourceFile) === "placeholder" && node.initializer && ts.isStringLiteral(node.initializer)) {
      found.push(node.initializer.text);
    }
    if (ts.isPropertyAssignment(node) && node.name.getText(sourceFile) === "placeholder" && ts.isStringLiteral(node.initializer)) {
      found.push(node.initializer.text);
    }
    ts.forEachChild(node, visit);
  })(sourceFile);
  return found;
}

// Clé française exacte → fichier où elle est écrite → texte dans chaque langue.
const texts: Array<[string, string, Record<Locale, string>]> = [
  // a
  ["Ex : Rage, CHPPIL…", healthFile, {
    fr: "Ex : Rage, CHPPIL…",
    de: `z.${nbsp}B. Tollwut, SHPPiL${nbsp}…`,
    en: "e.g. Rabies, DHPPiL…",
    es: "Ej.: Rabia, DHPPiL…",
  }],
  // b
  ["Opérations, maladies passées...", healthFile, {
    fr: "Opérations, maladies passées...",
    de: `Operationen, Vorerkrankungen${nbsp}…`,
    en: "Surgeries, past illnesses…",
    es: "Cirugías, enfermedades previas…",
  }],
  // c, Design 2
  ["Assureur, n° de contrat…", healthFile, {
    fr: "Assureur, n° de contrat…",
    de: `Versicherer, Vertragsnr.${nbsp}…`,
    en: "Insurer, policy number…",
    es: "Aseguradora, n.º de póliza…",
  }],
  // d
  ["Réaction, remarques...", healthFile, {
    fr: "Réaction, remarques...",
    de: `Reaktion, Anmerkungen${nbsp}…`,
    en: "Reaction, notes…",
    es: "Reacción, observaciones…",
  }],
  // e
  ["Dr. ...", healthFile, { fr: "Dr. ...", de: `Dr.${nbsp}…`, en: `Dr.${nbsp}…`, es: `Dr.${nbsp}…` }],
  // f
  ["Ex : Rex, Luna...", profileFile, {
    fr: "Ex : Rex, Luna...",
    de: `z.${nbsp}B. Rex, Luna${nbsp}…`,
    en: "e.g. Rex, Luna…",
    es: "Ej.: Rex, Luna…",
  }],
  ["Ex : 12.5", profileFile, { fr: "Ex : 12.5", de: `z.${nbsp}B. 12,5`, en: "e.g. 12.5", es: "Ej.: 12,5" }],
];

describe("placeholders du relecteur (a à f) dans les 4 langues", () => {
  it.each(texts)("« %s » (%s)", (source, file, byLocale) => {
    expect(placeholders(file)).toContain(source);
    for (const locale of locales) expect(t(source, locale)).toBe(byLocale[locale]);
  });

  it("DE : entrées écrites à la main dans i18n.de.ts ; EN et ES aussi", () => {
    for (const [source] of texts) {
      expect(Object.hasOwn(curatedDeCatalogue, source)).toBe(true);
      expect(curatedDeCatalogue[source]).toBe(deDictionary[source]);
      expect(Object.hasOwn(enDictionary, source)).toBe(true);
      expect(Object.hasOwn(esDictionary, source)).toBe(true);
    }
  });

  it("DE : « z. B. » avec insécable entre « z. » et « B. », insécable avant chaque « … »", () => {
    for (const [source] of texts) {
      const value = t(source, "de");
      expect(value).not.toMatch(/[^ ]…/);
      expect(value).not.toContain("z. B.");
      if (value.startsWith("z.")) expect(value.startsWith(`z.${nbsp}B. `)).toBe(true);
    }
  });

  it("EN et ES : « … » au lieu de « ... »", () => {
    for (const [source] of texts) {
      for (const locale of ["en", "es"] as const) expect(t(source, locale)).not.toContain("...");
    }
  });

  it("« CHPPIL » : nom de la liste des vaccins courants", () => {
    expect(COMMON_VACCINES_DOG).toContain("CHPPIL (Maladie de Carré)");
    expect(health).toContain('placeholder="Ex : Rage, CHPPIL…"');
  });

  it("assurance : anciennes clés sorties du code et des catalogues", () => {
    expect(health).not.toContain("Nom de l'assurance");
    for (const dictionary of [deDictionary, enDictionary, esDictionary]) {
      expect(Object.hasOwn(dictionary, "Nom de l'assurance, n° de contrat...")).toBe(false);
      expect(Object.hasOwn(dictionary, "Ex: Rage, CHPL...")).toBe(false);
    }
  });

  it("texte d'aide de l'assurance assez court pour un champ de 320 px (27 signes au plus)", () => {
    for (const locale of locales) expect(t("Assureur, n° de contrat…", locale).length).toBeLessThanOrEqual(27);
  });
});

describe("textes refusés dans les placeholders, dans les 4 langues", () => {
  const all = [...placeholders(healthFile), ...placeholders(profileFile)];

  it("les deux fichiers ont bien des placeholders", () => {
    expect(all.length).toBeGreaterThan(15);
  });

  it.each(locales)("%s : ni « Wut », ni « Bsp.: », ni « CHPL », ni « Dr.... »", (locale) => {
    for (const source of all) {
      const value = t(source, locale);
      expect(value).not.toMatch(/\bWut\b/);
      expect(value).not.toMatch(/Bsp\.:/);
      expect(value).not.toMatch(/\bCHPL\b/);
      expect(value).not.toMatch(/Dr\.{2,}/);
    }
  });

  it("aucune clé de catalogue ne contient plus « CHPL »", () => {
    for (const dictionary of [deDictionary, enDictionary, esDictionary]) {
      expect(Object.keys(dictionary).filter((key) => /\bCHPL\b/.test(key))).toEqual([]);
    }
  });
});

describe("numéro de puce jamais coupé (Design 1)", () => {
  const row = health.match(/<div className="([^"]+)">\s*<span className="text-gray-500">Puce électronique<\/span>\s*<span className=\{`([^`]+)`\}/);

  it("ligne en flex-wrap : le numéro passe entier sous le libellé quand il ne tient pas", () => {
    expect(row?.[1]).toBe("flex flex-wrap justify-between gap-x-3");
    expect(row?.[2]).toContain("ml-auto min-w-0 max-w-full text-right");
    expect(row?.[2]).toContain('"font-mono break-words"');
  });

  it("plus de break-all dans la page", () => {
    expect(health).not.toContain("break-all");
  });

  it("le contrôle navigateur refuse un numéro sur plus d'une ligne", () => {
    expect(script).toContain('numéro de puce coupé sur ${layout.chip.lines} lignes');
    expect(script).toContain('".space-y-3.text-sm > .flex-wrap"');
  });
});

describe("texte d'aide entier à 320 px (Design 2)", () => {
  it("le contrôle navigateur mesure scrollWidth contre clientWidth de chaque champ rempli de son texte d'aide", () => {
    expect(script).toContain("field.value = placeholder;");
    expect(script).toContain("if (field.scrollWidth > field.clientWidth)");
    expect(script).toContain("texte d'aide coupé");
    expect(script).toContain("/pets/${options.petId}/edit");
  });
});

describe("bouton « Sauvegarder ✓ » en vert foncé (Design 3)", () => {
  // Couleurs du thème Tailwind (oklch) converties en sRGB.
  const theme = readFileSync("node_modules/tailwindcss/theme.css", "utf8");
  const oklch = (name: string) => {
    const match = theme.match(new RegExp(`--color-${name}: oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)\\)`));
    if (!match) throw new Error(name);
    const [l, c, h] = [Number(match[1]) / 100, Number(match[2]), (Number(match[3]) * Math.PI) / 180];
    const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
    const lms = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
    const rgb = [
      4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
      -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
      -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2],
    ].map((v) => Math.min(1, Math.max(0, v)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const onWhite = (name: string) => 1.05 / (oklch(name) + 0.05);

  it("bg-green-700, survol bg-green-800 ; plus de bg-green-600", () => {
    expect(health).toContain('? "bg-green-700 text-white hover:bg-green-800"');
    expect(health).not.toContain("bg-green-600");
  });

  it("texte blanc : green-600 sous 4,5:1 (avant), green-700 et green-800 au-dessus", () => {
    expect(onWhite("green-600")).toBeLessThan(4.5);
    expect(onWhite("green-700")).toBeGreaterThanOrEqual(4.5);
    expect(onWhite("green-800")).toBeGreaterThanOrEqual(4.5);
  });

  it("le contrôle navigateur mesure chaque bouton à fond plein, normal et survolé", () => {
    expect(script).toContain('what: "bouton (survol)"');
    expect(script).toContain("isMobile: mobile");
    expect(script).toContain("survol non obtenu");
  });
});
