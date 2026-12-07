import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import {
  hasPlaceName,
  keepPlaceNamesTogether,
  MARNE_LA_VALLEE_H2_SIZE,
  MARNE_LA_VALLEE_TITLE_SIZE,
  PLACE_NAMES,
  withWordBreaks,
} from "@/lib/word-breaks";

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
    expect(keepPlaceNamesTogether(TOGETHER)).toBe(TOGETHER);
    expect(hasPlaceName(TITLE)).toBe(true);
  });

  it("« Marne-la-Vallée » insécable, sans les tailles de titre de Bussy-Saint-Georges", () => {
    expect(keepPlaceNamesTogether("Marne-la-Vallée")).toBe("Marne\u2060-\u2060la\u2060-\u2060Vallée");
    expect(keepPlaceNamesTogether("Lagny-sur-Marne")).toBe("Lagny-sur-Marne");
    expect(PLACE_NAMES).not.toContain("Marne-la-Vallée");
    expect(hasPlaceName("Vos questions sur la garde à Marne-la-Vallée")).toBe(false);
    // Sa page seule : h1 32 px et h2 de 30 px à 28 px sous 640 px, rien au-delà.
    expect(MARNE_LA_VALLEE_TITLE_SIZE).toBe("text-[2rem]");
    expect(MARNE_LA_VALLEE_H2_SIZE).toBe("text-[1.75rem] leading-9 sm:text-3xl");
    const localSeoPage = readFileSync(
      path.join(process.cwd(), "src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx"),
      "utf8",
    );
    expect(localSeoPage).toContain("const isMarneLaVallee = page.slug === MARNE_LA_VALLEE_SLUG;");
    expect(localSeoPage).toMatch(/<h1 className=\{`[^`]*\$\{titleSize\} font-extrabold leading-tight [^`]*sm:text-5xl/);
    for (const heading of ["services", "areas", "faq"]) {
      expect(localSeoPage).toContain(`\${h2Size(page.headings.${heading})}`);
    }
    // Galerie (24 px, sm:text-3xl) inchangée.
    expect(localSeoPage).toContain('<h2 className="text-2xl font-bold text-gray-950 sm:text-3xl">{page.headings.gallery}</h2>');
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
