import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";

const page = readFileSync(path.join(process.cwd(), "src/app/(site)/tarifs/page.tsx"), "utf8");
const premiumBlock = page.slice(page.indexOf("Fond orange-700 vers amber-700"), page.indexOf("Découvrir Premium"));

describe("/tarifs : titres des encadrés en allemand (relecteur, #60)", () => {
  it("écrit « Preisregel für Hunde » et « Preisregel für Katzen » à la main", () => {
    expect(curatedDeCatalogue["Règle chien à retenir"]).toBe("Preisregel für Hunde");
    expect(curatedDeCatalogue["Règle chat à retenir"]).toBe("Preisregel für Katzen");
    expect(translateFrenchText("Règle chien à retenir", "de")).toBe("Preisregel für Hunde");
    expect(translateFrenchText("Règle chat à retenir", "de")).toBe("Preisregel für Katzen");
  });

  it("n'affiche plus les anciennes traductions automatiques", () => {
    expect(translateFrenchText("Règle chien à retenir", "de")).not.toContain("merken");
    expect(translateFrenchText("Règle chat à retenir", "de")).not.toContain("Katze Regel");
  });
});

describe("/tarifs : bloc Premium lisible (contraste, comme la carte de /concept #57)", () => {
  it("passe au fond orange-700 vers amber-700 avec un texte blanc plein", () => {
    expect(page).toContain('<article className="rounded-2xl bg-gradient-to-br from-orange-700 to-amber-700 p-7 text-white sm:p-8">');
    expect(page).not.toContain("from-orange-500 to-amber-600");
    expect(premiumBlock).toContain('<ul className="mt-5 space-y-3 text-sm leading-6 text-white">');
    expect(premiumBlock).not.toMatch(/text-orange-(?:50|100)\b/);
  });
});
