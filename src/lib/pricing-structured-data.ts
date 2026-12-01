import { getServiceDisplayPrice, HOUSE_SITTING_DURATION_TIERS } from "@/lib/pricing";
import { absoluteUrl, getSiteUrl, SITE_NAME } from "@/lib/seo";

// Données structurées de /tarifs. Chaque prix est lu dans src/lib/pricing.ts
// (la grille utilisée par le calculateur de réservation) : aucun montant n'est
// recopié ici.

export const PRICING_PAGE_PATH = "/tarifs";

type PricedOffer = {
  name: string;
  price: number;
  unitText: string;
};

function toOffer({ name, price, unitText }: PricedOffer) {
  return {
    "@type": "Offer",
    name,
    price: price.toFixed(2),
    priceCurrency: "EUR",
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: price.toFixed(2),
      priceCurrency: "EUR",
      unitText,
    },
    availability: "https://schema.org/InStock",
    url: absoluteUrl("/booking"),
  };
}

export function getPricingOffers(): PricedOffer[] {
  const boarding = getServiceDisplayPrice("BOARDING");
  const dayCare = getServiceDisplayPrice("DAY_CARE");
  const dropIn = getServiceDisplayPrice("DROP_IN");
  const walking = getServiceDisplayPrice("DOG_WALKING");
  const visitMinutes = dropIn.durationMinutes || 30;
  const walkMinutes = walking.durationMinutes || 30;

  return [
    { name: "Hébergement familial chien", price: boarding.dogPrice, unitText: "période de 24 h" },
    { name: "Hébergement familial chat", price: boarding.catPrice, unitText: "période de 24 h" },
    { name: "Garderie de jour chien", price: dayCare.dogPrice, unitText: "jour, jusqu'à 10 h" },
    { name: "Garderie de jour chat", price: dayCare.catPrice, unitText: "jour, jusqu'à 10 h" },
    { name: "Visite à domicile chien", price: dropIn.dogPrice, unitText: `${visitMinutes} min` },
    { name: "Visite à domicile chat", price: dropIn.catPrice, unitText: `${visitMinutes} min` },
    { name: "Promenade chien", price: walking.dogPrice, unitText: `${walkMinutes} min` },
  ];
}

export function getHouseSittingPriceRange() {
  const prices = HOUSE_SITTING_DURATION_TIERS.flatMap((tier) => [tier.prices.DOG, tier.prices.CAT]);
  return { lowPrice: Math.min(...prices), highPrice: Math.max(...prices) };
}

export function getPricingServiceJsonLd() {
  const houseSitting = getHouseSittingPriceRange();

  return {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": `${absoluteUrl(PRICING_PAGE_PATH)}#service`,
    name: "Garde de chiens et chats à Bussy-Saint-Georges (77)",
    serviceType: "Garde d'animaux de compagnie",
    url: absoluteUrl(PRICING_PAGE_PATH),
    provider: { "@id": `${getSiteUrl()}/#localbusiness`, "@type": "LocalBusiness", name: SITE_NAME },
    areaServed: { "@type": "AdministrativeArea", name: "Seine-et-Marne (77)" },
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: "Tarifs de garde d'animaux",
      itemListElement: [
        ...getPricingOffers().map(toOffer),
        {
          "@type": "AggregateOffer",
          name: "Garde au domicile du client",
          lowPrice: houseSitting.lowPrice.toFixed(2),
          highPrice: houseSitting.highPrice.toFixed(2),
          priceCurrency: "EUR",
          availability: "https://schema.org/InStock",
          url: absoluteUrl("/booking"),
        },
      ],
    },
  };
}

export function getPricingBreadcrumbJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Accueil", item: absoluteUrl("/") },
      { "@type": "ListItem", position: 2, name: "Tarifs de garde d'animaux", item: absoluteUrl(PRICING_PAGE_PATH) },
    ],
  };
}

export function getFaqPageJsonLd(faqs: ReadonlyArray<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: { "@type": "Answer", text: faq.answer },
    })),
  };
}
