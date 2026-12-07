import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { hasPlaceName, keepPlaceNamesTogether, withWordBreaks } from "@/lib/word-breaks";

const TITLE = "Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)";
// Mot-joint (U+2060) de part et d'autre de chaque trait d'union : aucune
// coupure possible, trait d'union de Geist (U+2011 absent de la police).
const TOGETHER = "Bussy⁠-⁠Saint⁠-⁠Georges";

describe("« Bussy-Saint-Georges » jamais coupé à ses traits d'union", () => {
  it.each(["fr", "en", "es", "de"] as const)("titre de /tarifs en %s (BreakableText)", (locale) => {
    const title = withWordBreaks(locale === "fr" ? TITLE : translateFrenchText(TITLE, locale));
    expect(title).toContain(`${TOGETHER} (77)`);
    expect(title).not.toMatch(/Bussy-|-Saint-|‑/);
  });

  it("autres formes du nom, texte sans nom inchangé", () => {
    expect(keepPlaceNamesTogether("RER A Bussy-St-Georges (8 min)")).toBe("RER A Bussy⁠-⁠St⁠-⁠Georges (8 min)");
    expect(keepPlaceNamesTogether("Marne-la-Vallée")).toBe("Marne-la-Vallée");
    expect(keepPlaceNamesTogether(TOGETHER)).toBe(TOGETHER);
    expect(hasPlaceName(TITLE)).toBe(true);
  });

  it("titre de /tarifs à taille fluide, texte visible seulement dans le traducteur du DOM", () => {
    const tarifs = readFileSync(path.join(process.cwd(), "src/app/(site)/tarifs/page.tsx"), "utf8");
    expect(tarifs).toMatch(/<h1 className=\{`[^`]*\$\{PLACE_NAME_TITLE_SIZE\}/);
    const provider = readFileSync(path.join(process.cwd(), "src/components/providers/LanguageProvider.tsx"), "utf8");
    expect(provider).toContain("keepPlaceNamesTogether(translateText(snapshot.source))");
    // Attributs et titre de l'onglet : translateText seul.
    expect(provider).toContain("const rendered = translateText(snapshot.source);\n        snapshot.rendered = rendered;\n        snapshots[name]");
  });
});
