import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { BREAK_POINTS, withWordBreaks } from "@/lib/word-breaks";

// Haut du carnet de santé (/pets/[id]/health) de 320 à 390 px : titre et
// onglets dans l'écran, en allemand surtout. Mesures : captures-sante.
const page = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/pets/[id]/health/page.tsx"), "utf8");

describe("titre « Gesundheitsakte » (DE)", () => {
  it("point de coupe « Gesundheits|akte », posé sur le texte traduit", () => {
    expect(BREAK_POINTS).toContain("Gesundheits|akte");
    expect(translateFrenchText("Carnet de santé", "de")).toBe("Gesundheitsakte");
    expect(withWordBreaks(translateFrenchText("Carnet de santé", "de"))).toBe("Gesundheits\u00adakte");
  });

  it("le titre passe par BreakableText, coupé seulement aux points de coupe", () => {
    expect(page).toMatch(/<h1 className="[^"]*hyphens-manual[^"]*">\s*<BreakableText>Carnet de santé<\/BreakableText>\s*<\/h1>/);
  });

  it("avatar de 64 px sous 400 px, 80 px au-dessus ; colonne du titre rétrécissable", () => {
    expect(page).toContain("relative w-16 h-16 min-[400px]:w-20 min-[400px]:h-20 rounded-full");
    expect(page).toContain('<div className="min-w-0">\n            <h1');
  });
});

describe("onglets du carnet de santé", () => {
  const bar = page.match(/\{\/\* Tabs[\s\S]*?<div className="([^"]+)">/)?.[1] ?? "";
  const button = page.match(/onClick=\{\(\) => setActiveTab\(tab\.key\)\}\s*className=\{`([^$`]+)/)?.[1] ?? "";

  it("sous 640 px : grille de 3 colonnes égales, rangée de pilules d'origine au-dessus", () => {
    const classes = bar.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["grid", "grid-cols-3", "sm:flex", "sm:w-fit", "sm:rounded-full", "sm:gap-2"]));
    expect(classes).not.toContain("w-fit");
  });

  it("onglet rétrécissable (min-w-0), 13 px, au moins 44 px de haut, rendu d'origine au-dessus de 640 px", () => {
    const classes = button.split(/\s+/);
    expect(classes).toEqual(
      expect.arrayContaining(["min-w-0", "max-sm:min-h-11", "max-sm:text-[13px]", "hyphens-manual", "px-5", "py-2.5", "rounded-full", "text-sm", "font-bold"]),
    );
    // Pas de coupure au milieu d'un mot sans tiret.
    expect(button).not.toContain("overflow-wrap");
    expect(button).not.toContain("break-all");
    expect(page).toContain("<BreakableText>{tab.label}</BreakableText>");
  });

  it("libellés longs coupés aux points de word-breaks.ts (DE, ES)", () => {
    expect(withWordBreaks(translateFrenchText("Infos médicales", "de"))).toBe("Medizi\u00adnische Angaben");
    expect(withWordBreaks(translateFrenchText("Infos médicales", "es"))).toBe("Infor\u00admación médica");
  });
});

describe("contrôle de largeur du carnet de santé (navigateur)", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
  const script = fs.readFileSync(path.join(process.cwd(), "scripts/check-carnet-sante-width.mjs"), "utf8");

  it("npm run check:carnet-sante-width : 4 langues, 320 à 390 px, 3 onglets, chat rempli et chien vide", () => {
    expect(pkg.scripts["check:carnet-sante-width"]).toBe("node scripts/check-carnet-sante-width.mjs");
    expect(script).toContain('["de", "fr", "en", "es"]');
    expect(script).toContain("[320, 360, 375, 390]");
    expect(script).toContain('["apercu", "vaccins", "medical"]');
    expect(script).toContain('import { scanPage } from "./check-public-width.mjs"');
  });

  it("base locale seulement, rien hors de localhost, ni /api/bookings ni /api/stripe", () => {
    expect(script).toContain('host !== "localhost" && host !== "127.0.0.1"');
    expect(script).toContain("/^\\/api\\/(bookings|stripe)(\\/|$)/");
  });
});
