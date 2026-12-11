import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";
import sitemap from "@/app/sitemap";
import { INTERNATIONAL_DISNEY_PAGES, getInternationalDisneyJsonLd, getInternationalDisneyMetadata } from "@/lib/disney-pages";
import { DISNEY_COMPARISON } from "@/lib/disney-pages/comparison";
import { translateFrenchText } from "@/lib/i18n";
import { getLocalSeoPriceItems } from "@/lib/local-seo-prices";
import { getServiceDisplayPrice } from "@/lib/pricing";
import { ROUTE_LOCALES } from "@/lib/route-locale";
import {
  absoluteUrl,
  DISNEY_PAGE_PATHS,
  getDisneyHreflangAlternates,
  getLocalBusinessJsonLd,
  getLocalServiceJsonLd,
  getWebSiteJsonLd,
  localSeoPages,
} from "@/lib/seo";
import { getLocalSeoMetadata } from "@/app/(site)/(local-seo)/_components/LocalSeoPage";
import { translateSiteChrome, getSiteChromeSources } from "@/lib/site-chrome-i18n";

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), "utf8");
const titleText = (title: unknown) =>
  typeof title === "string" ? title : (title as { absolute?: string } | undefined)?.absolute ?? "";
const page = (slug: string) => {
  const found = localSeoPages.find((candidate) => candidate.slug === slug);
  if (!found) throw new Error(slug);
  return found;
};

const REQUIRED_AREAS = [
  "Bussy-Saint-Georges",
  "Val d'Europe",
  "Serris",
  "Chessy",
  "Montévrain",
  "Torcy",
  "Lagny-sur-Marne",
  "Claye-Souilly",
  "Lognes",
  "Collégien",
  "Ferrières-en-Brie",
  "Jossigny",
  "Magny-le-Hongre",
  "Coupvray",
  "Bailly-Romainvilliers",
];

describe("fusion /visite-chat-domicile-77 → /garde-chat-77", () => {
  it("redirige en 308 (permanent) et retire la page", async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({ source: "/visite-chat-domicile-77", destination: "/garde-chat-77", permanent: true });
    expect(localSeoPages.map((entry) => entry.slug)).not.toContain("visite-chat-domicile-77");
    expect(fs.existsSync(path.join(root, "src/app/(site)/(local-seo)/visite-chat-domicile-77"))).toBe(false);
    expect(sitemap().map((entry) => entry.url)).not.toContain(absoluteUrl("/visite-chat-domicile-77"));
  });
});

describe("pages locales : intentions distinctes", () => {
  it("cite Bussy-Saint-Georges et toutes les communes du secteur sur chaque page", () => {
    for (const entry of localSeoPages) {
      for (const area of REQUIRED_AREAS) expect(entry.areas, `${entry.slug} : ${area}`).toContain(area);
    }
  });

  it("a des titles de 60 caractères au plus, des titles et des H1 tous différents", () => {
    const expected: Record<string, [string, string]> = {
      "garde-chien-disneyland-paris": [
        "Garde Chien Disneyland Paris Sans Box | La Patte Dorée",
        "Garde de chien près de Disneyland Paris : l'alternative familiale sans box",
      ],
      "garde-chat-77": ["Garde & Visite Chat à Domicile 77 | La Patte Dorée", "Garde et visite de chat à domicile en Seine-et-Marne (77)"],
      "pension-chien-77": ["Pension Chien Familiale 77 Sans Box | La Patte Dorée", "Pension chien familiale sans box en Seine-et-Marne (77)"],
      "garde-chien-77": ["Garderie & Promenade Chien 77 | La Patte Dorée", "Garderie de jour, promenades et garde chien dans le 77"],
      "garde-animaux-seine-et-marne": ["Pet-sitter & Garde Animaux 77 | La Patte Dorée", "Garde d'animaux chiens et chats en Seine-et-Marne (77)"],
      // Lot P2.
      "garde-animaux-bussy-saint-georges": ["Garde Chien & Chat Bussy-Saint-Georges | La Patte Dorée", "Garde de chiens et chats à Bussy-Saint-Georges (77600)"],
      "garde-animaux-marne-la-vallee": [
        "Garde Chien & Chat Marne-la-Vallée | La Patte Dorée",
        "Garde de chiens et chats à Marne-la-Vallée, Val d'Europe et secteur Est 77",
      ],
    };
    for (const entry of localSeoPages) {
      const title = titleText(getLocalSeoMetadata(entry.slug).title);
      expect([title, entry.title]).toEqual(expected[entry.slug]);
      expect(title.length).toBeLessThanOrEqual(60);
      expect(entry.description.length).toBeLessThanOrEqual(160);
    }
    expect(new Set(localSeoPages.map((entry) => entry.title)).size).toBe(localSeoPages.length);
  });

  it("n'a plus aucun H2 commun entre deux pages locales", () => {
    const headings = localSeoPages.flatMap((entry) => [
      ...Object.values(entry.headings),
      ...entry.sections.map((section) => section.title),
    ]);
    expect(new Set(headings).size).toBe(headings.length);
    const component = readSource("src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx");
    for (const cloned of ["Une garde adaptée à votre compagnon", "Où nous intervenons", "Besoin d'une garde fiable dans le 77 ?"]) {
      expect(component).not.toContain(cloned);
    }
  });

  it("limite l'encart tarifs aux prestations de la page", () => {
    const labels = (slug: string) => getLocalSeoPriceItems(page(slug).priceKeys).map((item) => item.label);
    expect(labels("garde-chat-77").every((label) => /chat/i.test(label))).toBe(true);
    expect(labels("pension-chien-77")).toEqual(["Hébergement chien", "Long séjour (dès 14 périodes)", "Chiot de moins d’un an"]);
    expect(labels("garde-chien-77").some((label) => /Hébergement/.test(label))).toBe(false);
    expect(labels("garde-chien-77").every((label) => /chien/i.test(label))).toBe(true);
  });

  it("traduit en EN et ES tous les nouveaux textes visibles", () => {
    for (const entry of localSeoPages) {
      const fields = [
        ...Object.values(entry.headings),
        ...entry.services.map((service) => service.title),
        ...getLocalSeoPriceItems(entry.priceKeys).map((item) => item.label),
      ];
      for (const field of fields) {
        expect(translateFrenchText(field, "en"), field).not.toBe(field);
        expect(translateFrenchText(field, "es"), field).not.toBe(field);
      }
    }
  });
});

describe("JSON-LD des pages locales", () => {
  it("remplace l'AggregateOffer par des Offer lus dans la grille", () => {
    for (const entry of localSeoPages) {
      const offers = getLocalServiceJsonLd(entry).offers;
      expect(offers.length).toBeGreaterThan(0);
      expect(offers.every((offer) => offer["@type"] === "Offer")).toBe(true);
    }
    const pension = getLocalServiceJsonLd(page("pension-chien-77")).offers;
    expect(pension).toHaveLength(1);
    expect(pension[0].price).toBe(getServiceDisplayPrice("BOARDING").dogPrice.toFixed(2));
    expect(getLocalServiceJsonLd(page("garde-chat-77")).offers.map((offer) => offer.name)).toEqual([
      "Visite à domicile chat",
      "Visite à domicile chat (2 h)",
      "Garde au domicile du client (chat)",
      "Hébergement familial chat",
    ]);
  });

  it("déclare l'attestation ACACED, knowsAbout et aucune plage horaire", () => {
    const business = getLocalBusinessJsonLd();
    expect(business.hasCredential).toMatchObject({ "@type": "EducationalOccupationalCredential", identifier: "2026/f9c3-6ee5" });
    expect(business.knowsAbout).toContain("Pension canine sans box");
    expect(business).not.toHaveProperty("openingHoursSpecification");
    expect(business).not.toHaveProperty("openingHours");
    expect(getWebSiteJsonLd().inLanguage).toEqual(["fr", "en", "es", "de", "nl"]);
  });

  it("précise dans la FAQ Disney que le client choisit ses heures, confirmées à la demande", () => {
    const answers = page("garde-chien-disneyland-paris").faqs.map((faq) => faq.answer).join(" ");
    expect(answers).toContain("vous le récupérez le lendemain. Vous choisissez vos heures de dépôt et de retrait. Nous les confirmons en voyant votre demande.");
    expect(answers).not.toMatch(/6 h 30/);
    expect(answers).toMatch(/antirabique/);
  });
});

describe("pages Disneyland Paris en 5 langues", () => {
  it("déclare les mêmes hreflang réciproques sur les 5 pages, x-default en anglais", () => {
    const alternates = getDisneyHreflangAlternates();
    expect(Object.keys(alternates)).toEqual([
      "fr", "fr-FR", "en", "en-GB", "en-US", "es", "es-ES", "de", "de-DE", "de-CH", "de-AT", "nl", "nl-NL", "nl-BE", "x-default",
    ]);
    expect(alternates["x-default"]).toBe(absoluteUrl(DISNEY_PAGE_PATHS.en));
    for (const locale of ["en", "es", "de", "nl"] as const) {
      expect(getInternationalDisneyMetadata(locale).alternates?.languages).toEqual(alternates);
    }
    expect(getLocalSeoMetadata("garde-chien-disneyland-paris").alternates?.languages).toEqual(alternates);
    const entries = sitemap().filter((entry) => Object.values(DISNEY_PAGE_PATHS).some((p) => entry.url === absoluteUrl(p)));
    expect(entries).toHaveLength(5);
    for (const entry of entries) expect(entry.alternates?.languages).toEqual(alternates);
    for (const locale of ["es", "de", "nl"] as const) {
      const entry = entries.find((candidate) => candidate.url === absoluteUrl(DISNEY_PAGE_PATHS[locale]));
      expect(entry).toMatchObject({ priority: 0.95, changeFrequency: "weekly" });
    }
  });

  it("a une racine de layout par langue et des titles ≤ 60 caractères", () => {
    for (const locale of ["es", "de", "nl"] as const) {
      expect(readSource(`src/app/(${locale})/layout.tsx`)).toContain(`<SiteShell routeLocale="${locale}">`);
      const pagePath = `src/app/(${locale})${DISNEY_PAGE_PATHS[locale]}/page.tsx`;
      expect(readSource(pagePath)).toContain(`<DisneyLandingPage locale="${locale}" />`);
    }
    const titles = {
      en: "Dog Boarding Near Disneyland Paris | La Patte Dorée",
      es: "Guardería de perros Disneyland Paris | La Patte Dorée",
      de: "Hundebetreuung Disneyland Paris | La Patte Dorée",
      nl: "Hondenopvang Disneyland Parijs | La Patte Dorée",
    } as const;
    for (const [locale, title] of Object.entries(titles) as Array<[keyof typeof titles, string]>) {
      expect(titleText(getInternationalDisneyMetadata(locale).title)).toBe(title);
      expect(title.length).toBeLessThanOrEqual(60);
      expect(INTERNATIONAL_DISNEY_PAGES[locale].metadata.description.length).toBeLessThanOrEqual(160);
    }
  });

  it("couvre passeport européen, rage, horaires et accès dans 6 à 7 questions natives", () => {
    const rabies = { en: /rabies/i, es: /antirrábica/, de: /Tollwut/, nl: /rabiës/ } as const;
    for (const locale of ["es", "de", "nl"] as const) {
      const content = INTERNATIONAL_DISNEY_PAGES[locale];
      expect(content.faq.items.length).toBeGreaterThanOrEqual(6);
      expect(content.faq.items.length).toBeLessThanOrEqual(7);
      const text = content.faq.items.map((item) => `${item.question} ${item.answer}`).join(" ");
      expect(text).toMatch(rabies[locale]);
      expect(text).toMatch(/A4/);
      expect(text).toMatch(/RER A/);
      // Horaires : le client choisit, l'équipe confirme ; aucune plage annoncée.
      expect(text).not.toMatch(/6[:.]30/);
      expect(text).toMatch({ es: /Se las confirmamos en cuanto veamos su solicitud/, de: /Wir bestätigen sie, sobald wir Ihre Anfrage gesehen haben/, nl: /zodra we uw aanvraag zien/ }[locale]);
    }
  });

  it("ouvre la réservation en espagnol (ES), en allemand (DE) ou en anglais (NL) avec une phrase d'explication", () => {
    expect(INTERNATIONAL_DISNEY_PAGES.es.bookingLocale).toBe("es");
    expect(INTERNATIONAL_DISNEY_PAGES.de.bookingLocale).toBe("de");
    expect(INTERNATIONAL_DISNEY_PAGES.nl.bookingLocale).toBe("en");
    expect(INTERNATIONAL_DISNEY_PAGES.de.hero.bookingNote).toBe(
      "Die Online-Buchung erfolgt auf Deutsch und ist in 2 Minuten erledigt. Mégane antwortet auf Französisch oder Englisch."
    );
    expect(INTERNATIONAL_DISNEY_PAGES.de.finalCta.text).not.toMatch(/Englisch/);
    expect(INTERNATIONAL_DISNEY_PAGES.nl.hero.bookingNote).toBe(
      "Online reserveren verloopt in het Engels of Frans (binnen 2 minuten geregeld)."
    );
  });

  it("affiche le tableau comparatif dans les 5 langues", () => {
    for (const locale of ROUTE_LOCALES) {
      expect(DISNEY_COMPARISON[locale].rows).toHaveLength(7);
      expect(DISNEY_COMPARISON[locale].headers).toHaveLength(3);
    }
    expect(readSource("src/components/disney/DisneyLandingPage.tsx")).toContain("<DisneyComparisonTable");
    expect(readSource("src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx")).toContain('<DisneyComparisonTable locale="fr"');
  });

  it("produit Service, FAQPage et BreadcrumbList dans la langue de la page, sans rue", () => {
    for (const locale of ["en", "es", "de", "nl"] as const) {
      const [serviceJsonLd, faq, breadcrumb] = getInternationalDisneyJsonLd(locale);
      const service = serviceJsonLd as {
        "@type": string;
        inLanguage: string;
        provider: { address: Record<string, string> };
        offers: Array<{ price: string }>;
      };
      expect(service["@type"]).toBe("Service");
      expect(service.inLanguage).toBe(locale);
      expect("streetAddress" in service.provider.address).toBe(false);
      expect(service.offers.map((offer) => offer.price)).toEqual(["35.00", "45.00"]);
      expect(faq["@type"]).toBe("FAQPage");
      expect(breadcrumb["@type"]).toBe("BreadcrumbList");
    }
  });

  it("traduit l'en-tête et le pied de page en allemand et en néerlandais", () => {
    for (const source of getSiteChromeSources()) {
      for (const locale of ["de", "nl"] as const) {
        expect(translateSiteChrome(source, locale)).toBeTruthy();
      }
    }
    expect(translateSiteChrome("Réserver", "de")).toBe("Buchen");
    expect(translateSiteChrome("Réserver", "nl")).toBe("Reserveren");
  });
});

describe("photos renommées (appartement sans jardin)", () => {
  it("n'utilise plus de nom de fichier évoquant un jardin", () => {
    expect(fs.existsSync(path.join(root, "public/images/galerie/chat-soleil-herbe.webp"))).toBe(true);
    expect(fs.existsSync(path.join(root, "public/images/galerie/promenade-golden-soleil.webp"))).toBe(true);
    expect(fs.existsSync(path.join(root, "public/images/galerie/jardin-golden.webp"))).toBe(false);
    expect(fs.existsSync(path.join(root, "public/images/galerie/chat-soleil-jardin.webp"))).toBe(false);
  });
});
