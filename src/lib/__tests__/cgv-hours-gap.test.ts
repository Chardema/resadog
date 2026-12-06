import fs from "node:fs";
import path from "node:path";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { supportedLocales } from "@/lib/i18n-core";
import { CGV_HOURS_GAP_CLAUSE } from "@/lib/legal-hours-gap";

// Rendu hors Next.js : un lien simple suffit pour lire le texte de la page.
vi.mock("next/link", async () => {
  const react = await import("react");
  return {
    default: ({ href, children, className }: { href: string; children?: ReactNode; className?: string }) =>
      react.createElement("a", { href, className }, children),
  };
});

const readSource = (relativePath: string) => fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
const flat = (text: string) => text.replace(/\u00a0/g, " ");

describe("CGV : écart à payer d’une garderie (prix qui monte)", () => {
  it("une clause dans chaque langue du site", () => {
    expect(Object.keys(CGV_HOURS_GAP_CLAUSE).sort()).toEqual([...supportedLocales].sort());
  });

  it("français de la source (garderie-ecart-prix-ux.md, « Phrase pour les CGV »)", () => {
    const { label, text } = CGV_HOURS_GAP_CLAUSE.fr;
    expect(label).toBe("Modification d’horaires d’une garderie :");
    expect(flat(text)).toBe("Si les nouveaux horaires font monter le prix, l’écart se paie uniquement sur le site, depuis votre espace client, au plus tard la veille de la garde à 20 h. Tant que l’écart n’est pas payé, vos horaires d’origine restent valables ; passé ce délai, la modification est annulée.");
  });

  it("allemand de la relecture, jusqu’à « entfällt die Änderung »", () => {
    expect(flat(CGV_HOURS_GAP_CLAUSE.de.text)).toBe("Wenn die neuen Zeiten den Preis erhöhen, wird die Differenz ausschließlich auf der Website in Ihrem Kundenbereich bezahlt, spätestens am Vortag der Betreuung um 20 Uhr. Solange die Differenz nicht bezahlt ist, gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung.");
  });

  it("anglais et espagnol : site seulement, veille à 20 h, horaires d’origine, modification annulée", () => {
    expect(flat(CGV_HOURS_GAP_CLAUSE.en.text)).toBe("If the new times increase the price, the difference can only be paid on the website, from your account, no later than 8 pm on the day before the day care. Until the difference is paid, your original times stay valid; after that deadline, the change is cancelled.");
    expect(CGV_HOURS_GAP_CLAUSE.es.text).toBe("Si el nuevo horario aumenta el precio, la diferencia se paga únicamente en el sitio web, desde su área de cliente, a más tardar a las 20:00 del día anterior a la guardería. Mientras no se pague la diferencia, se mantiene su horario original; pasado ese plazo, el cambio se cancela.");
  });

  it("pas encore la partie remboursement (prix qui baisse, garde raccourcie)", () => {
    for (const locale of supportedLocales) {
      expect(CGV_HOURS_GAP_CLAUSE[locale].text, locale).not.toMatch(/rembours|refund|reembols|erstatt|48/i);
    }
  });

  it("page des CGV : clause française dans l’article 3 bis, version du visiteur dessous, relecture juridique signalée", () => {
    const page = readSource("src/app/(site)/legal/cgv/page.tsx");
    const article = page.slice(page.indexOf('<section id="horaires-retards">'), page.indexOf("4. Responsabilités"));
    expect(article).toContain("<strong>{CGV_HOURS_GAP_CLAUSE.fr.label}</strong> {CGV_HOURS_GAP_CLAUSE.fr.text}");
    expect(article).toContain("<HoursGapClauseTranslation />");
    expect(article).toMatch(/À faire relire par un juriste avant fusion/);
    expect(readSource("src/lib/legal-hours-gap.ts")).toContain("À FAIRE RELIRE PAR UN JURISTE AVANT FUSION");
    const component = readSource("src/components/legal/HoursGapClauseTranslation.tsx");
    expect(component).toContain("lang={locale}");
    expect(component).toContain('if (locale === "fr") return null;');
  });

  it("rendu : clause française pour tous, et la version du visiteur dessous (allemand, anglais, espagnol)", async () => {
    const { LanguageProvider } = await import("@/components/providers/LanguageProvider");
    const { default: CGVPage } = await import("@/app/(site)/legal/cgv/page");
    const render = (locale: (typeof supportedLocales)[number]) =>
      flat(renderToStaticMarkup(createElement(LanguageProvider, { initialLocale: locale } as ComponentProps<typeof LanguageProvider>, createElement(CGVPage))));
    const french = render("fr");
    expect(french).toContain("<strong>Modification d’horaires d’une garderie :</strong> Si les nouveaux horaires font monter le prix");
    for (const locale of ["en", "es", "de"] as const) {
      expect(french, locale).not.toContain(flat(CGV_HOURS_GAP_CLAUSE[locale].text));
      const html = render(locale);
      const clause = `<p data-no-translate="true" lang="${locale}"`;
      expect(html, locale).toContain(flat(CGV_HOURS_GAP_CLAUSE.fr.text));
      expect(html, locale).toContain(clause);
      expect(html.indexOf(flat(CGV_HOURS_GAP_CLAUSE.fr.text)), locale).toBeLessThan(html.indexOf(clause));
      expect(html, locale).toContain(`<strong>${CGV_HOURS_GAP_CLAUSE[locale].label}</strong> ${flat(CGV_HOURS_GAP_CLAUSE[locale].text)}`);
    }
  });
});
