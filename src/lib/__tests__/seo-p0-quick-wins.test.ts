import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import nextConfig from "../../../next.config";
import { generateMetadata as generateEnglishDisneyMetadata } from "@/app/(en)/en/dog-boarding-disneyland-paris/page";
import { metadata as pricingMetadata } from "@/app/(site)/tarifs/page";
import { translateFrenchText } from "@/lib/i18n";
import { generatedEnCatalogue } from "@/lib/i18n.en.generated";
import { generatedEsCatalogue } from "@/lib/i18n.es.generated";
import { getFaqPageJsonLd, getPricingOffers, getPricingServiceJsonLd } from "@/lib/pricing-structured-data";
import { getServiceDisplayPrice, HOUSE_SITTING_DURATION_TIERS } from "@/lib/pricing";
import { getInterfaceLocale, getLocaleFromPathname } from "@/lib/route-locale";
import {
  absoluteUrl,
  buildMetadata,
  getDisneyHreflangAlternates,
  getLocalBusinessJsonLd,
  getLocalServiceJsonLd,
  getRootMetadata,
  getWebSiteJsonLd,
  localSeoPages,
} from "@/lib/seo";
import { getSiteChromeSources, translateSiteChrome } from "@/lib/site-chrome-i18n";

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), "utf8");
const titleText = (title: unknown) =>
  typeof title === "string" ? title : (title as { absolute?: string } | undefined)?.absolute ?? "";

describe("détection de la langue par l'URL", () => {
  it("reconnaît les préfixes /en, /es, /de, /nl et retombe sur fr", () => {
    expect(getLocaleFromPathname("/en/dog-boarding-disneyland-paris")).toBe("en");
    expect(getLocaleFromPathname("/es/guarderia-perros-disneyland-paris")).toBe("es");
    expect(getLocaleFromPathname("/de/hundebetreuung-disneyland-paris")).toBe("de");
    expect(getLocaleFromPathname("/nl/hondenopvang-disneyland-parijs")).toBe("nl");
    expect(getLocaleFromPathname("/EN/x")).toBe("en");
    expect(getLocaleFromPathname("/")).toBe("fr");
    expect(getLocaleFromPathname("/tarifs")).toBe("fr");
    expect(getLocaleFromPathname("/english")).toBe("fr");
    expect(getLocaleFromPathname("/en")).toBe("en");
    expect(getLocaleFromPathname(null)).toBe("fr");
  });

  it("réserve en allemand depuis la page DE et en anglais depuis la page NL", () => {
    expect(getInterfaceLocale("de")).toBe("de");
    expect(getInterfaceLocale("nl")).toBe("en");
    expect(getInterfaceLocale("es")).toBe("es");
  });

  it("chaque layout racine porte sa langue sans cookies() ni headers() hors du site français", () => {
    const english = readSource("src/app/(en)/layout.tsx");
    expect(english).toContain('routeLocale="en"');
    expect(english).not.toContain("next/headers");
    expect(readSource("src/app/(admin)/layout.tsx")).not.toContain("next/headers");
    expect(fs.existsSync(path.join(root, "src/app/layout.tsx"))).toBe(false);
    for (const dir of fs.readdirSync(path.join(root, "src/app/(en)"))) {
      if (dir === "layout.tsx") continue;
      expect(getLocaleFromPathname(`/${dir}/`)).toBe("en");
    }
  });
});

describe("/en/dog-boarding-disneyland-paris", () => {
  const metadata = generateEnglishDisneyMetadata();

  it("a un title absolu de 60 caractères au plus", () => {
    const title = titleText(metadata.title);
    expect(title).toBe("Dog Boarding Near Disneyland Paris | La Patte Dorée");
    expect(title.length).toBeLessThanOrEqual(60);
  });

  it("déclare des hreflang réciproques avec x-default vers la version anglaise", () => {
    const alternates = getDisneyHreflangAlternates();
    expect(alternates["x-default"]).toBe(absoluteUrl("/en/dog-boarding-disneyland-paris"));
    expect(metadata.alternates?.languages).toEqual(alternates);
    const frenchPage = localSeoPages.find((page) => page.slug === "garde-chien-disneyland-paris");
    expect(frenchPage).toBeDefined();
  });

  it("a un og:image alt et un og:locale anglais", () => {
    const openGraph = metadata.openGraph as { locale?: string; images?: Array<{ alt?: string }> };
    expect(openGraph.locale).toBe("en_GB");
    expect(openGraph.images?.[0]?.alt).toBe("La Patte Dorée — Cage-free family dog and cat care near Disneyland Paris");
  });

  it("n'expose pas la rue dans son JSON-LD", () => {
    expect(readSource("src/app/(en)/en/dog-boarding-disneyland-paris/page.tsx")).not.toContain("streetAddress");
  });
});

describe("JSON-LD LocalBusiness / Service", () => {
  it("retire streetAddress et garde ville, code postal, région et pays", () => {
    for (const locale of ["fr", "en"] as const) {
      const jsonLd = getLocalBusinessJsonLd(locale);
      expect(jsonLd.address).toEqual({
        "@type": "PostalAddress",
        postalCode: "77600",
        addressLocality: "Bussy-Saint-Georges",
        addressRegion: "Île-de-France",
        addressCountry: "FR",
      });
      expect(jsonLd.areaServed.length).toBeGreaterThan(0);
    }
    for (const page of localSeoPages) {
      expect("streetAddress" in getLocalServiceJsonLd(page).provider.address).toBe(false);
    }
    expect(readSource("src/lib/seo.ts")).not.toMatch(/streetAddress:/);
  });

  it("localise la description en anglais", () => {
    expect(getLocalBusinessJsonLd("en").description).toBe(
      "Cage-free family dog & cat boarding, daycare, home visits and walks in Bussy-Saint-Georges, 10 minutes from Disneyland Paris (Seine-et-Marne, France)."
    );
    expect(getLocalBusinessJsonLd().description).toContain("Service de garde d'animaux");
  });

  it("déclare le WebSite de l'accueil", () => {
    const website = getWebSiteJsonLd();
    expect(website["@id"]).toBe(`${absoluteUrl("/").replace(/\/$/, "")}/#website`);
    expect(website.alternateName).toBe("MM Services");
    expect(website.url).toBe(absoluteUrl("/"));
  });
});

describe("buildMetadata", () => {
  it("localise le alt Open Graph selon la locale", () => {
    const fr = buildMetadata({ title: "t", description: "d", path: "/x" });
    const en = buildMetadata({ title: "t", description: "d", path: "/x", locale: "en_GB" });
    expect((fr.openGraph as { images: Array<{ alt: string }> }).images[0].alt).toContain("Garde familiale");
    expect((en.openGraph as { images: Array<{ alt: string }> }).images[0].alt).toContain("Cage-free");
  });

  it("garde le template du layout sauf titre absolu", () => {
    expect(buildMetadata({ title: "t", description: "d", path: "/x" }).title).toBe("t");
    expect(buildMetadata({ title: "t", description: "d", path: "/x", absoluteTitle: true }).title).toEqual({ absolute: "t" });
  });

  it("donne des métadonnées racine anglaises au layout /en", () => {
    const metadata = getRootMetadata("en");
    expect((metadata.openGraph as { locale: string }).locale).toBe("en_GB");
  });
});

describe("/tarifs", () => {
  it("a un title ≤ 60 caractères et une description ≤ 160", () => {
    const title = titleText(pricingMetadata.title);
    expect(title).toBe("Tarifs garde chien & chat 77 · Disney | La Patte Dorée");
    expect(title.length).toBeLessThanOrEqual(60);
    expect((pricingMetadata.description ?? "").length).toBeLessThanOrEqual(160);
  });

  it("affiche le H1 optimisé, 4 questions et les liens vers les pages locales", () => {
    const source = readSource("src/app/(site)/tarifs/page.tsx");
    expect(source).toContain("Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)");
    expect(source).not.toContain(">\n                Tous les prix, avant de réserver\n              </h1>");
    for (const href of ["/garde-chien-disneyland-paris", "/pension-chien-77", "/garde-chat-77"]) {
      expect(source).toContain(`href: "${href}"`);
    }
  });

  it("lit chaque prix de l'OfferCatalog dans la grille tarifaire", () => {
    const offers = getPricingOffers();
    expect(offers.map((offer) => offer.price)).toEqual([
      getServiceDisplayPrice("BOARDING").dogPrice,
      getServiceDisplayPrice("BOARDING").catPrice,
      getServiceDisplayPrice("DAY_CARE").dogPrice,
      getServiceDisplayPrice("DAY_CARE").catPrice,
      getServiceDisplayPrice("DROP_IN").dogPrice,
      getServiceDisplayPrice("DROP_IN").catPrice,
      getServiceDisplayPrice("DOG_WALKING").dogPrice,
    ]);
    // Grille inchangée : 45/35 hébergement, 35/30 garderie, 16/15 visite, 15 promenade.
    expect(offers.map((offer) => offer.price)).toEqual([45, 35, 35, 30, 16, 15, 15]);
    const catalogue = getPricingServiceJsonLd().hasOfferCatalog;
    expect(catalogue["@type"]).toBe("OfferCatalog");
    const aggregate = catalogue.itemListElement.at(-1) as { lowPrice: string; highPrice: string };
    expect(aggregate.lowPrice).toBe(Math.min(...HOUSE_SITTING_DURATION_TIERS.map((tier) => tier.prices.CAT)).toFixed(2));
    expect(aggregate.highPrice).toBe("80.00");
  });

  it("construit un FAQPage valide", () => {
    const faq = getFaqPageJsonLd([{ question: "Q ?", answer: "R." }]);
    expect(faq.mainEntity[0]).toEqual({ "@type": "Question", name: "Q ?", acceptedAnswer: { "@type": "Answer", text: "R." } });
  });
});

describe("crawl, en-têtes et région", () => {
  it("ne bloque plus /auth/ dans robots.txt et n'a plus de directive Host", () => {
    const rules = robots().rules as { disallow: string[] };
    expect(rules.disallow).not.toContain("/auth/");
    expect(rules.disallow).toEqual(["/api/", "/admin/", "/dashboard", "/history", "/pets", "/profile", "/avis/"]);
    expect(robots().host).toBeUndefined();
  });

  it("pose X-Robots-Tag noindex, nofollow sur /auth et /booking et un Referrer-Policy standard", async () => {
    const headers = await nextConfig.headers!();
    const valueFor = (source: string, key: string) =>
      headers.find((entry) => entry.source === source)?.headers.find((header) => header.key === key)?.value;
    expect(valueFor("/auth/:path*", "X-Robots-Tag")).toBe("noindex, nofollow");
    expect(valueFor("/booking/:path*", "X-Robots-Tag")).toBe("noindex, nofollow");
    expect(valueFor("/:path*", "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("exécute les fonctions Vercel à Paris (cdg1)", () => {
    expect(JSON.parse(readSource("vercel.json")).regions).toEqual(["cdg1"]);
  });

  it("n'envoie plus les pages locales vers /auth/signup", () => {
    expect(readSource("src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx")).not.toContain('"/auth/signup"');
  });
});

describe("traductions", () => {
  it("ne traduit plus « garde » par guard / guardia", () => {
    const forbidden = /\b(guard|guards|guardian|guardians|guardia|guardias)\b/i;
    const offenders = [...Object.entries(generatedEnCatalogue), ...Object.entries(generatedEsCatalogue)]
      .filter(([, value]) => forbidden.test(value))
      .map(([source]) => source);
    expect(offenders).toEqual([]);
    expect(readSource("src/lib/i18n.en.ts")).not.toMatch(forbidden);
    expect(readSource("src/lib/i18n.es.ts")).not.toMatch(forbidden);
  });

  it("corrige les contresens relevés dans GA4", () => {
    expect(translateFrenchText("Réserver une garde | La Patte Dorée", "en")).toBe("Book pet care | La Patte Dorée");
    expect(translateFrenchText("Réserver une garde", "es")).toBe("Reservar cuidado");
    expect(translateFrenchText("Connectez-vous pour gérer vos gardes.", "en")).toBe("Sign in to manage your bookings.");
    expect(translateFrenchText("Envoyez-vous des nouvelles pendant la garde ?", "es")).toBe("¿Envían noticias durante la estancia?");
  });

  it("traduit entièrement les questions de /tarifs (aucun mot français restant)", () => {
    const source = readSource("src/app/(site)/tarifs/page.tsx");
    expect(source).toContain("PRICING_FAQS");
    const sample =
      "Si votre chien reste au plus 10 h le même jour, la garderie de jour suffit (35 €). Si vous restez pour le spectacle nocturne ou au-delà de 10 h, la journée passe au tarif 24 h (45 €), qui permet aussi de reprendre votre chien le lendemain matin.";
    expect(translateFrenchText(sample, "en")).toBe(
      "If your dog stays no more than 10 hours on the same day, day care is enough (35\u00a0€). If you stay for the night-time show or longer than 10 hours, the day switches to the 24-hour rate (45\u00a0€), which also lets you collect your dog the next morning."
    );
  });

  it("traduit chaque libellé de l'en-tête et du pied de page", () => {
    const used = [
      ...readSource("src/components/layout/AppNav.tsx").matchAll(/ct\("([^"]+)"\)/g),
      ...readSource("src/components/layout/Footer.tsx").matchAll(/ct\("([^"]+)"\)/g),
    ].map((match) => match[1].replace(/\\'/g, "'"));
    const labels = [...readSource("src/components/layout/AppNav.tsx").matchAll(/label: "([^"]+)"/g)].map((match) => match[1]);
    const sources = new Set(getSiteChromeSources());
    for (const text of [...used, ...labels]) {
      expect(sources.has(text), text).toBe(true);
    }
    expect(translateSiteChrome("Réserver", "en")).toBe("Book");
    expect(translateSiteChrome("Réserver", "fr")).toBe("Réserver");
    expect(translateSiteChrome("Garde chien Disneyland Paris", "en")).not.toMatch(/guard/i);
  });
});
