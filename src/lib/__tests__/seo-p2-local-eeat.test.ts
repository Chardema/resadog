import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { metadata as aboutPageMetadata } from "@/app/(site)/a-propos/page";
import { getLocalSeoMetadata } from "@/app/(site)/(local-seo)/_components/LocalSeoPage";
import { isAboutPagePublished, MEGANE_PERSONAL_TEXT, MEGANE_PHOTO } from "@/lib/about-page";
import { LEGAL_INFORMATION } from "@/lib/legal";
import {
  absoluteUrl,
  getAboutPageJsonLd,
  getBreadcrumbJsonLd,
  getFaqJsonLd,
  getLocalServiceJsonLd,
  localSeoPages,
} from "@/lib/seo";

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), "utf8");
const page = (slug: string) => {
  const found = localSeoPages.find((candidate) => candidate.slug === slug);
  if (!found) throw new Error(slug);
  return found;
};
const titleText = (title: unknown) =>
  typeof title === "string" ? title : (title as { absolute?: string } | undefined)?.absolute ?? "";

describe("/garde-animaux-bussy-saint-georges", () => {
  const bussy = page("garde-animaux-bussy-saint-georges");

  it("a le title, la description et le H1 attendus", () => {
    expect(titleText(getLocalSeoMetadata(bussy.slug).title)).toBe("Garde Chien & Chat Bussy-Saint-Georges | La Patte Dorée");
    expect(bussy.title).toBe("Garde de chiens et chats à Bussy-Saint-Georges (77600)");
    expect(bussy.description.length).toBeLessThanOrEqual(160);
    expect(bussy.description).not.toMatch(/diplôm/i);
  });

  it("a une FAQ 100 % locale et rappelle l'appartement sans jardin, 1 animal par nuit", () => {
    expect(bussy.faqs.length).toBeGreaterThanOrEqual(4);
    for (const faq of bussy.faqs) expect(`${faq.question} ${faq.answer}`).toMatch(/Bussy|jardin/);
    const text = JSON.stringify(bussy);
    expect(text).toContain("sans jardin");
    expect(text).toContain("un seul animal");
    expect(text).toContain("RER A");
  });
});

describe("/garde-animaux-marne-la-vallee", () => {
  const mlv = page("garde-animaux-marne-la-vallee");

  it("a le title, la description et le H1 attendus", () => {
    expect(titleText(getLocalSeoMetadata(mlv.slug).title)).toBe("Garde Chien & Chat Marne-la-Vallée | La Patte Dorée");
    expect(mlv.title).toBe("Garde de chiens et chats à Marne-la-Vallée, Val d'Europe et secteur Est 77");
    expect(mlv.description).toBe(
      "Garde chien et chat à Marne-la-Vallée, Val d'Europe, Serris, Chessy, Torcy, Lagny-sur-Marne et Claye-Souilly : hébergement sans box, visites et promenades."
    );
  });

  it("répond aux communes relevées dans Search Console", () => {
    const text = JSON.stringify(mlv);
    for (const town of ["Claye-Souilly", "Torcy", "Val d'Europe", "Serris", "Chessy", "Lagny-sur-Marne", "Montévrain", "Lognes", "Collégien"]) {
      expect(text, town).toContain(town);
    }
  });

  it("distingue l'accueil chez La Patte Dorée des déplacements à domicile", () => {
    const sections = mlv.sections.map((section) => section.title).join(" ");
    expect(sections).toContain("Chez La Patte Dorée ou chez vous");
  });
});

describe("JSON-LD et sitemap des nouvelles pages", () => {
  it("publie Service (Offer précis), FAQPage et BreadcrumbList", () => {
    for (const slug of ["garde-animaux-bussy-saint-georges", "garde-animaux-marne-la-vallee"]) {
      const entry = page(slug);
      const service = getLocalServiceJsonLd(entry);
      expect(service.offers.length).toBeGreaterThan(0);
      expect(service.offers.every((offer) => offer["@type"] === "Offer")).toBe(true);
      expect(getFaqJsonLd(entry).mainEntity).toHaveLength(entry.faqs.length);
      expect(getBreadcrumbJsonLd(entry).itemListElement[1].item).toBe(absoluteUrl(entry.path));
      expect(sitemap().map((item) => item.url)).toContain(absoluteUrl(entry.path));
      expect(fs.existsSync(path.join(root, `src/app/(site)/(local-seo)/${slug}/page.tsx`))).toBe(true);
    }
  });
});

describe("/a-propos : préparation E-E-A-T", () => {
  it("garde les garde-fous : photo et texte non renseignés, page en noindex", () => {
    expect(MEGANE_PHOTO).toBeNull();
    expect(MEGANE_PERSONAL_TEXT).toBeNull();
    expect(isAboutPagePublished()).toBe(false);
    expect(aboutPageMetadata.robots).toMatchObject({ index: false, follow: true });
  });

  it("n'émet Person et BreadcrumbList qu'une fois la page publiée", () => {
    const source = readSource("src/app/(site)/a-propos/page.tsx");
    expect(source).toContain("{content && <JsonLd data={getAboutPageJsonLd(content.photo.src)} />}");
  });

  it("décrit Mégane avec l'attestation ACACED et son lien vers LocalBusiness", () => {
    const [person, breadcrumb] = getAboutPageJsonLd("/images/megane.webp") as unknown as [Record<string, unknown>, Record<string, unknown>];
    expect(person).toMatchObject({
      "@type": "Person",
      name: LEGAL_INFORMATION.ownerName,
      jobTitle: "Pet-sitter professionnelle",
      image: absoluteUrl("/images/megane.webp"),
      hasCredential: { identifier: "2026/f9c3-6ee5" },
    });
    expect((person.worksFor as { "@id": string })["@id"]).toMatch(/#localbusiness$/);
    expect(breadcrumb["@type"]).toBe("BreadcrumbList");
  });
});
