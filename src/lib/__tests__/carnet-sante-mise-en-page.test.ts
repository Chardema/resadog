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
