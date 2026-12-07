import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";

// Carnet de santé (src/app/(site)/pets/[id]/health/page.tsx) dans les 4 langues :
// valeurs vides, textes traduits, valeurs écrites dans la langue de la page.

const page = readFileSync("src/app/(site)/pets/[id]/health/page.tsx", "utf8");
const t = (value: string, locale: Locale) => translateFrenchText(value, locale);

describe("tuiles Poids et Âge vides", () => {
  it("« Non renseigné » dans les 4 langues, plus de « — »", () => {
    expect(t("Non renseigné", "fr")).toBe("Non renseigné");
    expect(t("Non renseigné", "de")).toBe("Nicht angegeben");
    expect(t("Non renseigné", "en")).toBe("Not specified");
    expect(t("Non renseigné", "es")).toBe("No especificado");
    expect(page).not.toMatch(/: "—"/);
  });

  it("valeur vide en 14 px, graisse 500, #4B5563, 2 lignes au plus ; zone de valeur de 40 px dans toutes les tuiles", () => {
    expect(page).toContain('<p className="text-sm font-medium leading-tight text-[#4B5563] line-clamp-2">Non renseigné</p>');
    expect(page).toContain('<div className="min-h-10 flex items-center justify-center">');
    expect(page).toContain('<p className="text-2xl font-extrabold">{stat.value}</p>');
  });
});

describe("puce électronique vide", () => {
  it("police à chasse fixe seulement pour un vrai numéro (aperçu et onglet médical)", () => {
    expect(page).toContain('${pet.microchipNumber ? "font-mono" : ""}');
    expect(page).toContain('${field.mono && medicalForm[field.key] ? "font-mono" : ""}');
    expect(page).not.toContain('"font-mono font-bold text-gray-900"');
    expect(page).not.toContain('${field.mono ? "font-mono" : ""} ${!medicalForm');
  });
});
