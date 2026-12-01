import type { Metadata } from "next";
import { germanDisneyPage } from "@/lib/disney-pages/de";
import { englishDisneyPage } from "@/lib/disney-pages/en";
import { spanishDisneyPage } from "@/lib/disney-pages/es";
import { dutchDisneyPage } from "@/lib/disney-pages/nl";
import type { DisneyPageContent, InternationalDisneyLocale } from "@/lib/disney-pages/types";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { getDayCarePrice, getBoardingPrice } from "@/lib/disney-pages/prices";
import { OPEN_GRAPH_LOCALES, type RouteLocale } from "@/lib/route-locale";
import {
  absoluteUrl,
  buildMetadata,
  DISNEY_PAGE_PATHS,
  getDisneyHreflangAlternates,
  getPublicPostalAddress,
  getSiteUrl,
  SITE_NAME,
} from "@/lib/seo";

export const INTERNATIONAL_DISNEY_PAGES: Record<InternationalDisneyLocale, DisneyPageContent> = {
  en: englishDisneyPage,
  es: spanishDisneyPage,
  de: germanDisneyPage,
  nl: dutchDisneyPage,
};

// Sélecteur de version linguistique affiché en haut des 5 pages Disney.
export const DISNEY_LANGUAGE_VERSIONS: Array<{ locale: RouteLocale; flag: string; short: string; name: string }> = [
  { locale: "fr", flag: "🇫🇷", short: "FR", name: "Français" },
  { locale: "en", flag: "🇬🇧", short: "EN", name: "English" },
  { locale: "es", flag: "🇪🇸", short: "ES", name: "Español" },
  { locale: "de", flag: "🇩🇪", short: "DE", name: "Deutsch" },
  { locale: "nl", flag: "🇳🇱", short: "NL", name: "Nederlands" },
];

export const DISNEY_HERO_PHOTO_SRC = "/images/hero-famille.webp";
export const DISNEY_GALLERY_PHOTO_SRCS = [
  "/images/galerie/promenade-golden-soleil.webp",
  "/images/galerie/balade-golden-creme.webp",
  "/images/galerie/interieur-chien-noir.webp",
] as const;

const AREA_SERVED_LIMIT = 9;

export function getInternationalDisneyMetadata(locale: InternationalDisneyLocale): Metadata {
  const content = INTERNATIONAL_DISNEY_PAGES[locale];
  return buildMetadata({
    title: content.metadata.title,
    absoluteTitle: true,
    description: content.metadata.description,
    path: DISNEY_PAGE_PATHS[locale],
    keywords: content.metadata.keywords,
    locale: OPEN_GRAPH_LOCALES[locale],
    alternatesLanguages: getDisneyHreflangAlternates(),
  });
}

export function getInternationalDisneyJsonLd(locale: InternationalDisneyLocale) {
  const content = INTERNATIONAL_DISNEY_PAGES[locale];
  const siteUrl = getSiteUrl();
  const pageUrl = absoluteUrl(DISNEY_PAGE_PATHS[locale]);

  return [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      "@id": `${pageUrl}#service`,
      name: content.jsonLd.serviceName,
      description: content.jsonLd.serviceDescription,
      url: pageUrl,
      image: absoluteUrl("/og-image.jpg"),
      inLanguage: locale,
      provider: {
        "@id": `${siteUrl}/#localbusiness`,
        "@type": "LocalBusiness",
        name: SITE_NAME,
        image: absoluteUrl("/og-image.jpg"),
        telephone: LEGAL_INFORMATION.phoneE164,
        address: getPublicPostalAddress(),
      },
      serviceType: content.jsonLd.serviceType,
      areaServed: content.areas.list.slice(0, AREA_SERVED_LIMIT).map((name) => ({ "@type": "Place", name })),
      offers: [
        {
          "@type": "Offer",
          name: content.jsonLd.dayCareOffer,
          price: getDayCarePrice().toFixed(2),
          priceCurrency: "EUR",
          availability: "https://schema.org/InStock",
          url: absoluteUrl("/booking"),
        },
        {
          "@type": "Offer",
          name: content.jsonLd.boardingOffer,
          price: getBoardingPrice().toFixed(2),
          priceCurrency: "EUR",
          availability: "https://schema.org/InStock",
          url: absoluteUrl("/booking"),
        },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: locale,
      mainEntity: content.faq.items.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: content.jsonLd.breadcrumbHome, item: absoluteUrl("/") },
        { "@type": "ListItem", position: 2, name: content.jsonLd.breadcrumbPage, item: pageUrl },
      ],
    },
  ];
}
