import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createTranslator } from "@/lib/i18n-core";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { generatedEnCatalogue } from "@/lib/i18n.en.generated";
import { generatedEsCatalogue } from "@/lib/i18n.es.generated";
import { translateFrenchText } from "@/lib/i18n";
import { loadTranslator } from "@/lib/i18n-client";

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), "utf8");

function walk(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(absolute);
    return /\.tsx?$/.test(entry.name) ? [absolute] : [];
  });
}

describe("dictionnaires de traduction chargés à la demande", () => {
  it("aucun composant client n'importe statiquement un dictionnaire", () => {
    const offenders = walk(path.join(root, "src"))
      .filter((file) => !file.includes("__tests__"))
      .filter((file) => /^\s*["']use client["']/.test(fs.readFileSync(file, "utf8")))
      .filter((file) =>
        /from\s+["']@\/lib\/(i18n|i18n\.en|i18n\.es|i18n\.en\.generated|i18n\.es\.generated)["']/.test(
          fs.readFileSync(file, "utf8")
        )
      )
      .map((file) => path.relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("le LanguageProvider charge EN/ES par import dynamique et rien pour le français", () => {
    const provider = readSource("src/components/providers/LanguageProvider.tsx");
    expect(provider).toContain('from "@/lib/i18n-client"');
    expect(provider).toContain('if (locale === "fr") return;');
    const client = readSource("src/lib/i18n-client.ts");
    expect(client).toContain('import("@/lib/i18n.en")');
    expect(client).toContain('import("@/lib/i18n.es")');
    expect(client).not.toMatch(/^import .*i18n\.(en|es)/m);
  });

  it("garde les mêmes textes sources dans les deux langues", () => {
    expect(Object.keys(generatedEsCatalogue).sort()).toEqual(Object.keys(generatedEnCatalogue).sort());
    expect(Object.keys(esDictionary).sort()).toEqual(Object.keys(enDictionary).sort());
  });

  it("traduit à l'identique avec le traducteur chargé dynamiquement", async () => {
    const samples = [
      "Réserver une garde | La Patte Dorée",
      "Connectez-vous pour gérer vos gardes.",
      "Hébergement familial",
      "Page introuvable | La Patte Dorée",
    ];
    const [en, es] = await Promise.all([loadTranslator("en"), loadTranslator("es")]);
    for (const sample of samples) {
      expect(en(sample)).toBe(translateFrenchText(sample, "en"));
      expect(es(sample)).toBe(translateFrenchText(sample, "es"));
      expect(createTranslator(enDictionary)(sample)).toBe(translateFrenchText(sample, "en"));
    }
    expect(translateFrenchText("Hébergement familial", "fr")).toBe("Hébergement familial");
    expect(createTranslator({})("constructor")).toBe("constructor");
  });
});

describe("pages publiques statiques (ISR)", () => {
  it("le layout racine du site français ne lit ni cookies() ni headers()", () => {
    for (const layout of ["src/app/(site)/layout.tsx", "src/app/(en)/layout.tsx", "src/app/_components/SiteShell.tsx"]) {
      expect(readSource(layout)).not.toContain("next/headers");
    }
  });

  it("déclare revalidate = 3600 sur les pages publiques", () => {
    const pages = [
      "src/app/(site)/page.tsx",
      "src/app/(site)/tarifs/page.tsx",
      "src/app/(site)/concept/layout.tsx",
      "src/app/(site)/a-propos/page.tsx",
      "src/app/(en)/en/dog-boarding-disneyland-paris/page.tsx",
      ...fs
        .readdirSync(path.join(root, "src/app/(site)/(local-seo)"))
        .filter((dir) => !dir.startsWith("_"))
        .map((dir) => `src/app/(site)/(local-seo)/${dir}/page.tsx`),
    ];
    for (const page of pages) {
      expect(readSource(page), page).toContain("export const revalidate = 3600;");
    }
  });
});
