import type { OfferKey } from "@/lib/offers";
import type { RouteLocale } from "@/lib/route-locale";

// Contenu d'une version étrangère de la page Disneyland Paris (EN, ES, DE, NL).
// Rédigé directement dans la langue de la page (pas de traduction client).

export type InternationalDisneyLocale = Exclude<RouteLocale, "fr">;

export type RichText = Array<string | { strong: string }>;

export type DisneyPhotoText = { badge: string; caption: string; alt: string };

export type DisneyPageContent = {
  locale: InternationalDisneyLocale;
  /** Langue du tunnel de réservation ouvert par les boutons (FR/EN/ES/DE seulement). */
  bookingLocale: "en" | "es" | "de";
  metadata: { title: string; description: string; keywords: string[] };
  hero: {
    credentialBadge: string;
    locationBadge: string;
    eyebrow: string;
    title: string;
    lead: RichText;
    primaryCta: string;
    pricingCta: string;
    /** Phrase discrète sous les boutons (DE : langue de réponse ; NL : réservation en anglais). */
    bookingNote?: string;
    frenchVersion: string;
    disclaimer: string;
    photo: DisneyPhotoText;
    photoLocation: string;
  };
  languageVersionsLabel: string;
  sidebar: {
    title: string;
    subtitle: string;
    prices: Array<{ label: string; value: string; note?: string }>;
    clockTitle: string;
    clockText: string;
    ratesLink: string;
  };
  proofPoints: [string, string, string, string];
  gallery: { eyebrow: string; title: string; text: string; photos: [DisneyPhotoText, DisneyPhotoText, DisneyPhotoText] };
  services: { eyebrow: string; title: string; text: string; items: Array<{ title: string; text: string }> };
  comparisonTitle: string;
  sections: Array<{ title: string; body: string; bullets: string[] }>;
  areas: { eyebrow: string; title: string; text: string; list: string[] };
  faq: { title: string; items: Array<{ question: string; answer: string }> };
  /** Questions ajoutées à la FAQ seulement quand l'offre correspondante est active. */
  offerFaqs?: Partial<Record<OfferKey, { question: string; answer: string }>>;
  finalCta: { title: string; text: string; button: string; frenchButton: string };
  jsonLd: {
    serviceName: string;
    serviceDescription: string;
    serviceType: string;
    dayCareOffer: string;
    boardingOffer: string;
    breadcrumbHome: string;
    breadcrumbPage: string;
  };
};
