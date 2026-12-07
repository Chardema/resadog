import type { Metadata } from "next";
import { isOfferLive, OFFERS, type OffersConfig } from "@/lib/offers";
import { GOOGLE_MAPS_PLACE_URL } from "@/lib/google-reviews";
import { DISNEY_PAGE_PATHS } from "@/lib/disney-paths";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { getLocalSeoPriceItems, type LocalSeoPriceKey } from "@/lib/local-seo-prices";
import {
  DOG_24_HOUR_RATE,
  LONG_BOARDING_DISCOUNT_RATE,
  LONG_BOARDING_MIN_PERIODS,
  YOUNG_ANIMAL_SURCHARGE,
} from "@/lib/pricing";
import { OPEN_GRAPH_LOCALES, type RouteLocale } from "@/lib/route-locale";
import { DEFAULT_OG_IMAGE_ALT, LOCAL_BUSINESS_DESCRIPTIONS, ROOT_METADATA_COPY } from "@/lib/seo-i18n";
import { INSTAGRAM_URL } from "@/lib/social-links";

export const SITE_NAME = "La Patte Dorée";
// Date de dernière modification réelle du contenu, par page (sitemap.xml).
const SEO_DEFAULT_LAST_MODIFIED = "2026-10-27";
const SEO_LAST_MODIFIED_BY_PATH: Record<string, string> = {
  "/": "2026-12-01",
  "/tarifs": "2026-12-01",
  "/concept": "2026-12-01",
  "/garde-chien-disneyland-paris": "2026-12-01",
  "/en/dog-boarding-disneyland-paris": "2026-12-01",
  "/es/guarderia-perros-disneyland-paris": "2026-12-01",
  "/de/hundebetreuung-disneyland-paris": "2026-12-01",
  "/nl/hondenopvang-disneyland-parijs": "2026-12-01",
  "/garde-chat-77": "2026-12-01",
  "/garde-chien-77": "2026-12-01",
  "/pension-chien-77": "2026-12-01",
  "/garde-animaux-seine-et-marne": "2026-12-01",
  "/garde-animaux-bussy-saint-georges": "2026-12-01",
  "/garde-animaux-marne-la-vallee": "2026-12-01",
};

export function getSeoLastModified(path: string) {
  return SEO_LAST_MODIFIED_BY_PATH[path] ?? SEO_DEFAULT_LAST_MODIFIED;
}

export const coreKeywords = [
  "garde chien Disneyland Paris",
  "garde chat 77",
  "garde chien 77",
  "garde animaux 77",
  "pension chien 77",
  "visite chat domicile 77",
  "petsitter Disneyland Paris",
  "garde animaux Seine-et-Marne",
  "garde chien Val d'Europe",
  "garde chat Seine-et-Marne",
];

// Zones citées sur toutes les pages locales : Bussy-Saint-Georges (lieu
// d'accueil) puis les communes du secteur.
const localServiceAreas = [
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

const coreServiceAreas = ["Disneyland Paris", ...localServiceAreas, "Seine-et-Marne", "77"];

export type LocalSeoPage = {
  slug: string;
  path: string;
  /** H1 de la page. */
  title: string;
  /** Title complet (≤ 60 caractères, suffixe compris), sans le template du layout. */
  metaTitle: string;
  description: string;
  eyebrow: string;
  lead: string;
  intent: string;
  keywords: string[];
  areas: string[];
  proofPoints: string[];
  services: Array<{
    title: string;
    text: string;
    href?: string;
  }>;
  sections: Array<{
    title: string;
    body: string;
    bullets: string[];
  }>;
  faqs: Array<{
    question: string;
    answer: string;
  }>;
  /** Intertitres propres à la page (aucun H2 commun entre les pages). */
  headings: {
    gallery: string;
    services: string;
    areas: string;
    faq: string;
    cta: string;
    related: string;
  };
  /** Tarifs de l'encart, limités aux prestations de la page. */
  priceKeys: LocalSeoPriceKey[];
  serviceType: string;
  relatedSlugs: string[];
  ctaLabel: string;
  disneyDisclaimer?: boolean;
};

export function getSiteUrl() {
  const rawUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXTAUTH_URL ||
    process.env.VERCEL_URL ||
    "https://resadog.vercel.app";
  const withProtocol = rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`;
  return withProtocol.replace(/\/$/, "");
}

export function absoluteUrl(path = "/") {
  if (path.startsWith("http")) return path;
  return `${getSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

function getRouteLocaleFromOpenGraphLocale(openGraphLocale: string): RouteLocale {
  const language = openGraphLocale.slice(0, 2).toLowerCase();
  return (Object.keys(OPEN_GRAPH_LOCALES) as RouteLocale[]).find((locale) => locale === language) ?? "fr";
}

// og:locale:alternate des autres langues déclarées en hreflang (fr, en, es…).
function getAlternateOpenGraphLocales(currentLocale: RouteLocale, alternatesLanguages?: Record<string, string>) {
  if (!alternatesLanguages) return [];
  const languages = new Set(Object.keys(alternatesLanguages).map((hreflang) => hreflang.slice(0, 2).toLowerCase()));
  return (Object.keys(OPEN_GRAPH_LOCALES) as RouteLocale[])
    .filter((locale) => locale !== currentLocale && languages.has(locale))
    .map((locale) => OPEN_GRAPH_LOCALES[locale]);
}

export function buildMetadata({
  title,
  description,
  path,
  keywords = [],
  noIndex = false,
  locale = "fr_FR",
  alternatesLanguages,
  absoluteTitle = false,
}: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  noIndex?: boolean;
  /** Locale Open Graph (fr_FR, en_GB, es_ES, de_DE, nl_NL). */
  locale?: string;
  alternatesLanguages?: Record<string, string>;
  /** Titre complet, sans le suffixe « | La Patte Dorée » du layout. */
  absoluteTitle?: boolean;
}): Metadata {
  const routeLocale = getRouteLocaleFromOpenGraphLocale(locale);
  const alternateLocale = getAlternateOpenGraphLocales(routeLocale, alternatesLanguages);

  return {
    metadataBase: new URL(getSiteUrl()),
    title: absoluteTitle ? { absolute: title } : title,
    description,
    keywords: [...keywords, ...coreKeywords],
    alternates: {
      canonical: path,
      ...(alternatesLanguages ? { languages: alternatesLanguages } : {}),
    },
    openGraph: {
      title,
      description,
      url: path,
      siteName: SITE_NAME,
      locale,
      ...(alternateLocale.length > 0 ? { alternateLocale } : {}),
      type: "website",
      images: [
        {
          url: "/og-image.jpg",
          width: 1200,
          height: 630,
          alt: DEFAULT_OG_IMAGE_ALT[routeLocale],
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.jpg"],
    },
    robots: noIndex
      ? {
          index: false,
          follow: true,
        }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-snippet": -1,
            "max-image-preview": "large",
            "max-video-preview": -1,
          },
        },
  };
}

export const buildPublicMetadata = buildMetadata;

export const localSeoPages: LocalSeoPage[] = [
  {
    slug: "garde-chien-disneyland-paris",
    path: "/garde-chien-disneyland-paris",
    title: "Garde de chien près de Disneyland Paris : l'alternative familiale sans box",
    metaTitle: "Garde Chien Disneyland Paris Sans Box | La Patte Dorée",
    description:
      "Alternative familiale au chenil de Disneyland Paris : garde chien sans box à 10 min des parcs (Bussy-St-Georges). Garderie jour 35 €, pension 24h 45 €, photos.",
    eyebrow: "Garde chien Disneyland Paris · À 10 min des parcs (Bussy-Saint-Georges)",
    lead:
      "Vous visitez Disneyland Paris pour la journée ou séjournez dans un hôtel à Val d'Europe ? Offrez à votre chien de vraies vacances pendant que vous profitez des attractions. Située à Bussy-Saint-Georges (à 2 stations de RER A ou 10 minutes en voiture des parcs), La Patte Dorée accueille votre compagnon dans notre appartement familial de 45 m² (un seul animal par nuit), sans box ni cage, avec promenades incluses et photos envoyées dans la journée.",
    intent:
      "Que vous veniez pour une journée aux parcs ou pour un séjour de plusieurs nuits dans un hôtel Disney, Val d'Europe ou Villages Nature, notre tarification s'adapte à vos horaires réels (le passage de minuit ne déclenche jamais une seconde journée facturée).",
    keywords: [
      "garde chien Disneyland Paris",
      "chenil Disneyland Paris",
      "alternative chenil Disneyland Paris",
      "Animal Care Center Disneyland Paris",
      "laisser son chien à Disneyland Paris",
      "garde chien sans box Disneyland Paris",
      "garderie chien journée Disneyland Paris",
      "pension chien Disneyland Paris",
      "petsitter Disneyland Paris",
      "dog sitter Disneyland Paris",
      "garde chien Bussy-Saint-Georges",
      "garde chien Val d'Europe",
    ],
    areas: ["Disneyland Paris", "Marne-la-Vallée Chessy", ...localServiceAreas, "Villages Nature Paris"],
    proofPoints: [
      "Appartement familial 100 % sans box ni cage · 1 animal par nuit",
      "À 10 min de Disneyland Paris (A4 sortie 12 / RER A Bussy-St-Georges)",
      "Promenades incluses & photos envoyées pendant votre journée au parc",
      "Pet-sitter titulaire de l'attestation de connaissances ACACED · Réservation en ligne sécurisée",
    ],
    services: [
      {
        title: "Garderie de jour : 35 € (jusqu'à 10 h)",
        text: "Idéal pour une journée au parc Disneyland ou Walt Disney Studios. Déposez votre chien le matin avant l'ouverture, profitez des attractions l'esprit léger et récupérez-le après sa journée de jeux, de balades et de repos au calme.",
      },
      {
        title: "Hébergement familial : 45 € les 24 h",
        text: "La formule préférée des visiteurs qui restent pour le spectacle nocturne ou dorment à l'hôtel. Le tarif est calculé par période glissante de 24 h à partir de l'heure de dépôt (ex. : arrivée à 9 h le samedi → départ jusqu'à 9 h le dimanche = 45 €).",
      },
      {
        title: "Séjour multi-jours & week-end Disney",
        text: "Vous logez dans un hôtel de Marne-la-Vallée qui n'accepte pas les animaux ? Votre chien séjourne avec nous comme chez vous (canapé, sorties régulières et suivi quotidien).",
      },
      {
        title: "Visites & promenades autour de Val d'Europe",
        text: "Vous résidez ou louez un hébergement acceptant les animaux à Chessy, Serris, Montévrain ou Bussy-Saint-Georges ? Nous passons sortir, nourrir et câliner votre compagnon à domicile (dès 15 € / 30 min).",
      },
    ],
    sections: [
      {
        title: "Pourquoi choisir une garde familiale plutôt que le chenil de Disneyland Paris ?",
        body:
          "Le chenil officiel du parc (Animal Care Center) dépanne, mais impose des contraintes lourdes : votre chien y est placé en box individuel et le personnel n'est pas autorisé à le promener (vous devez sortir du parc en cours de journée pour venir le balader vous-même). Avec La Patte Dorée, vous n'avez aucun aller-retour à faire en pleine journée : nous nous occupons de tout.",
        bullets: [
          "Zéro cage, zéro box : vie de famille dans notre appartement, avec accès au canapé",
          "Promenades assurées par nos soins : profitez des deux parcs sans devoir ressortir à midi",
          "Idéal si vous voulez rester jusqu'au spectacle pyrotechnique du soir (formule 24 h à 45 €)",
          "Nouvelles et photos envoyées pour rassurer toute la famille dans les files d'attente",
        ],
      },
      {
        title: "Accès ultra-rapide depuis les parcs, la gare TGV/RER de Chessy et l'autoroute A4",
        body:
          "Notre appartement d'accueil est situé à Bussy-Saint-Georges (77600), sur votre trajet direct vers Disneyland Paris. Le dépôt et la reprise se font sur rendez-vous rapide pour ne pas retarder votre entrée aux parcs.",
        bullets: [
          "En voiture : à 10 minutes des parkings Disney et des hôtels via l'A4 (sortie 12 Bussy-Saint-Georges)",
          "En RER A : station Bussy-Saint-Georges, à seulement 2 arrêts (8 minutes) de Marne-la-Vallée Chessy",
          "Proche de tous les hôtels de Val d'Europe, Serris, Chessy, Coupvray, Magny-le-Hongre et Bailly-Romainvilliers",
          "Profil santé, habitudes et ententes vérifiés avant confirmation pour garantir la sécurité de chaque chien",
        ],
      },
    ],
    faqs: [
      {
        question: "Quelle est la différence entre La Patte Dorée et le chenil officiel de Disneyland Paris (Animal Care Center) ?",
        answer:
          "Au chenil officiel de Disneyland Paris, les chiens sont gardés en box individuel et le personnel ne les promène pas : les propriétaires doivent revenir eux-mêmes pendant la journée pour les sortir. Chez La Patte Dorée, votre chien est accueilli dans notre appartement familial à Bussy-Saint-Georges (à 10 min du parc), sans cage ni box. Nous assurons ses promenades, ses repas et ses moments de jeu, et nous vous envoyons des photos pendant que vous profitez des parcs sans interruption.",
      },
      {
        question: "Comment choisir entre la garderie de jour (35 €) et l'hébergement 24 h (45 €) pour une journée à Disney ?",
        answer:
          "Si votre chien reste au plus 10 heures dans la même journée, la garderie de jour à 35 € suffit. Pour rester jusqu'au spectacle nocturne (souvent vers 22 h ou 23 h), choisissez l'hébergement 24 h à 45 € : votre chien passe la nuit au calme et vous le récupérez le lendemain matin, dès 6 h 30 ou à l'horaire convenu lors de la réservation.",
      },
      {
        question: "À quelle distance de Disneyland Paris et des hôtels Disney êtes-vous situés ?",
        answer:
          "Nous sommes situés à Bussy-Saint-Georges (77600), à environ 10 minutes en voiture de Disneyland Paris, de Val d'Europe et des hôtels partenaires (via l'autoroute A4, sortie 12), et à seulement 2 stations de RER A (8 minutes) de la gare de Marne-la-Vallée Chessy.",
      },
      {
        question: "Mon chien sera-t-il enfermé en box ou en cage ?",
        answer:
          "Jamais. L'accueil est 100 % familial : votre chien vit avec nous dans notre appartement de 45 m², seul animal accueilli pour la nuit, et profite du salon et de vraies balades. Pour garantir une ambiance sereine, nous validons au préalable le profil de chaque animal (sociabilité, habitudes, santé). Deux chats habitués aux chiens vivent également avec nous et disposent d'un espace séparé si nécessaire.",
      },
      {
        question: "Quels documents faut-il pour un chien venant de l'étranger ?",
        answer:
          "Apportez son passeport européen pour animal de compagnie (ou son carnet de santé) avec des vaccins à jour, dont une vaccination antirabique valide pour un chien qui voyage depuis l'étranger. Ces informations sont vérifiées avant la confirmation de la garde.",
      },
      {
        question: "Que dois-je apporter le jour de la garde ?",
        answer:
          "Apportez la nourriture habituelle de votre chien (pour éviter tout changement digestif), son collier ou harnais, sa laisse, son carnet de santé à jour et, si vous le souhaitez, son panier ou jouet préféré pour qu'il garde ses repères.",
      },
      {
        question: "La Patte Dorée est-elle affiliée à Disneyland Paris ?",
        answer:
          "Non. La Patte Dorée est un service indépendant de garde d'animaux déclaré en Seine-et-Marne (77), assuré par une pet-sitter titulaire de l'attestation de connaissances ACACED, sans aucune affiliation commerciale avec Disneyland Paris / Euro Disney.",
      },
    ],
    headings: {
      gallery: "Le cadre réel pendant votre journée à Disneyland Paris",
      services: "Quelle garde choisir pendant votre séjour à Disneyland Paris ?",
      areas: "Tout proche des hôtels Disney et de Val d'Europe",
      faq: "Vos questions sur la garde de chien à Disneyland Paris",
      cta: "Profitez de Disneyland Paris l'esprit tranquille",
      related: "Découvrir aussi",
    },
    priceKeys: ["dogDayCare", "dogBoarding", "dogWalk", "dogVisit", "dogHouseSitting"],
    serviceType: "Garde chien près de Disneyland Paris",
    relatedSlugs: ["pension-chien-77", "garde-chien-77", "garde-animaux-seine-et-marne"],
    ctaLabel: "Vérifier les disponibilités & réserver",
    disneyDisclaimer: true,
  },
  {
    slug: "garde-chat-77",
    path: "/garde-chat-77",
    title: "Garde et visite de chat à domicile en Seine-et-Marne (77)",
    metaTitle: "Garde & Visite Chat à Domicile 77 | La Patte Dorée",
    description:
      "Visites de chat à domicile dans le 77 : repas, litière, soins simples et photos, de 30 min à 2 h, 2 chats inclus. Garde chez vous ou hébergement possible.",
    eyebrow: "Garde chat 77 · Visites à domicile",
    lead:
      "Pour un chat, rester dans son environnement est souvent la solution la plus confortable. La Patte Dorée passe chez vous en Seine-et-Marne pour les repas, la litière, les soins simples et la présence, avec des photos à chaque visite.",
    intent:
      "Visites de 30 minutes à 2 heures, garde longue à votre domicile ou hébergement chez nous après validation : la formule suit le caractère de votre chat.",
    keywords: [
      "garde chat 77",
      "visite chat 77",
      "visite chat domicile 77",
      "garde chat Seine-et-Marne",
      "cat sitter 77",
      "garde chat domicile 77",
      "passage chat domicile 77",
    ],
    areas: localServiceAreas,
    proofPoints: [
      "Visites de 30 min à 2 h",
      "2 chats inclus par visite",
      "Repas, eau, litière et soins simples",
      "Photos après chaque passage",
    ],
    services: [
      {
        title: "Visite chat à domicile",
        text: "Passage de 30 minutes à 2 heures pour nourriture, eau, litière, présence et surveillance.",
      },
      {
        title: "Plusieurs chats au même domicile",
        text: "Deux chats sont inclus dans chaque visite ; au-delà, un petit supplément par chat s'applique et la durée reste commune.",
      },
      {
        title: "Garde à votre domicile",
        text: "Présence longue à domicile lorsque votre chat a besoin d'une surveillance plus soutenue.",
      },
      {
        title: "Hébergement chat",
        text: "Accueil possible pour les chats compatibles avec un changement d'environnement, après validation.",
      },
    ],
    sections: [
      {
        title: "Une garde chat sans casser ses habitudes",
        body:
          "La plupart des chats supportent mieux l'absence de leurs humains quand leur territoire reste stable. Les visites permettent de garder les repères tout en assurant les besoins essentiels.",
        bullets: [
          "Nettoyage de la litière et contrôle de l'eau",
          "Respect des horaires de repas et des consignes",
          "Temps calme, jeu ou présence selon le caractère du chat",
        ],
      },
      {
        title: "Un passage utile, pas seulement un bol rempli",
        body:
          "Une bonne visite vérifie aussi le comportement, l'eau, la litière, les accès et les petits signaux qui peuvent indiquer un problème.",
        bullets: [
          "Contrôle visuel de l'état général",
          "Photos et nouvelles après le passage",
          "Adaptation au chat sociable, discret ou craintif",
        ],
      },
    ],
    faqs: [
      {
        question: "Combien de temps dure une visite chat à domicile ?",
        answer:
          "La visite commence à 30 minutes et peut aller jusqu'à 2 heures selon les besoins : repas, litière, présence, jeux ou soins simples.",
      },
      {
        question: "Que comprend une visite chat à domicile ?",
        answer:
          "Elle comprend au minimum repas, eau, litière, contrôle visuel et présence. Des soins simples ou jeux peuvent être ajoutés selon les consignes.",
      },
      {
        question: "Combien de chats sont inclus dans une visite ?",
        answer:
          "Deux chats vivant au même domicile sont inclus dans chaque visite. Au-delà, un supplément par chat s'applique ; il est affiché sur la page des tarifs et avant la validation.",
      },
      {
        question: "Puis-je demander deux visites par jour ?",
        answer:
          "Oui, plusieurs passages peuvent être demandés selon les disponibilités et le besoin du chat.",
      },
      {
        question: "Mon chat est peureux, est-ce un problème ?",
        answer:
          "Non. La visite s'adapte au caractère du chat. Pour un chat craintif, le passage privilégie le calme, la routine et la surveillance discrète.",
      },
      {
        question: "Envoyez-vous des nouvelles pendant la garde ?",
        answer:
          "Oui, des photos et nouvelles peuvent être envoyées pour vous permettre de suivre la prestation sereinement.",
      },
    ],
    headings: {
      gallery: "Un aperçu réel de nos gardes et visites chats dans le 77",
      services: "Visites, garde chez vous ou hébergement : quelle formule pour votre chat ?",
      areas: "Communes desservies pour les visites de chats",
      faq: "Vos questions sur la garde et la visite de chat",
      cta: "Organiser les visites de votre chat dans le 77",
      related: "Autres gardes près de chez vous",
    },
    priceKeys: ["catVisit", "catVisitTwoHours", "additionalCat", "catHouseSitting", "catBoarding"],
    serviceType: "Garde et visite de chat à domicile",
    relatedSlugs: ["garde-animaux-seine-et-marne", "pension-chien-77", "garde-chien-77"],
    ctaLabel: "Réserver une garde chat",
  },
  {
    slug: "pension-chien-77",
    path: "/pension-chien-77",
    title: "Pension chien familiale sans box en Seine-et-Marne (77)",
    metaTitle: "Pension Chien Familiale 77 Sans Box | La Patte Dorée",
    description:
      "Pension chien familiale dans le 77 : un seul animal par nuit dans un appartement de 45 m², sans box ni chenil. 45 € par période de 24 h, -10 % dès 14 périodes.",
    eyebrow: "Pension chien 77 · Hébergement avec nuit",
    lead:
      "La pension chien chez La Patte Dorée se fait dans notre appartement de 45 m² à Bussy-Saint-Georges, avec un seul animal accueilli par nuit : présence, sorties, repos et suivi, sans environnement de chenil.",
    intent:
      "Tarif par période de 24 h à partir de l'heure de dépôt, sans double facturation au passage de minuit, et remise automatique pour les longs séjours.",
    keywords: [
      "pension chien 77",
      "pension canine 77",
      "hébergement chien 77",
      "pension chien Seine-et-Marne",
      "pension chien sans box",
      "pension chien Bussy-Saint-Georges",
      "pension chien Val d'Europe",
    ],
    areas: localServiceAreas,
    proofPoints: [
      "1 seul animal par nuit",
      "Appartement de 45 m², sans box ni chenil",
      "Tarif par période de 24 h glissante",
      "-10 % dès 14 périodes",
    ],
    services: [
      {
        title: "Séjour courte durée",
        text: "Une nuit, un week-end ou quelques jours avec une routine claire.",
      },
      {
        title: "Vacances longues",
        text: "Organisation possible pour les absences prolongées, avec suivi régulier.",
      },
      {
        title: "Vacances scolaires",
        text: "Un seul chien étant accueilli par nuit, réservez tôt pour les périodes de vacances scolaires.",
      },
      {
        title: "Profil complet",
        text: "Habitudes, alimentation, santé et consignes sont renseignées avant la garde.",
      },
    ],
    sections: [
      {
        title: "Une alternative au chenil classique",
        body:
          "Certains chiens vivent mal les box, le bruit ou les grands groupes. L'hébergement familial permet de garder une ambiance plus calme et plus proche du quotidien.",
        bullets: [
          "Un seul animal par nuit, validé selon compatibilité",
          "Rythme individualisé",
          "Nouvelles régulières pendant le séjour",
        ],
      },
      {
        title: "Préparer le séjour avant le départ",
        body:
          "Une bonne pension commence avant l'arrivée : alimentation, traitement, ententes, habitudes de sommeil et comportements importants sont notés dans le dossier.",
        bullets: [
          "Informations de santé centralisées",
          "Consignes lisibles pour chaque animal",
          "Réservation en ligne avec confirmation",
        ],
      },
    ],
    faqs: [
      {
        question: "La pension chien se fait-elle en box ?",
        answer:
          "Non. La Patte Dorée propose un hébergement familial dans notre appartement, avec un seul animal accueilli par nuit.",
      },
      {
        question: "Quel est le tarif de pension chien ?",
        answer: `${DOG_24_HOUR_RATE} € par période de 24 h pour un chien, comptée à partir de l'heure de dépôt. Un supplément de ${YOUNG_ANIMAL_SURCHARGE} € par période s'applique pour un chiot de moins d'un an, et une remise de ${LONG_BOARDING_DISCOUNT_RATE * 100} % à partir de ${LONG_BOARDING_MIN_PERIODS} périodes.`,
      },
      {
        question: "Puis-je réserver pour plusieurs semaines ?",
        answer:
          "Oui, les longues périodes peuvent être étudiées selon les disponibilités et le profil du chien.",
      },
      {
        question: "Recevrai-je des photos ?",
        answer:
          "Oui, des nouvelles et photos peuvent être partagées pendant le séjour pour vous permettre de suivre la garde.",
      },
    ],
    headings: {
      gallery: "Un cadre familial réel pour votre chien dans le 77",
      services: "Du week-end aux grandes vacances : la pension à votre rythme",
      areas: "Pension accessible depuis tout le secteur",
      faq: "Vos questions sur la pension chien",
      cta: "Réserver la pension de votre chien",
      related: "Pour une journée ou pour un chat",
    },
    priceKeys: ["dogBoarding", "longStayDiscount", "puppySurcharge"],
    serviceType: "Pension chien familiale (hébergement avec nuit)",
    relatedSlugs: ["garde-chien-77", "garde-chien-disneyland-paris", "garde-chat-77"],
    ctaLabel: "Réserver une pension chien",
  },
  {
    slug: "garde-chien-77",
    path: "/garde-chien-77",
    title: "Garderie de jour, promenades et garde chien dans le 77",
    metaTitle: "Garderie & Promenade Chien 77 | La Patte Dorée",
    description:
      "Garde chien en journée dans le 77 : garderie jusqu'à 10 h, promenades de 30 min à 2 h, visites et garde chez vous, sans nuitée. Réservation en ligne.",
    eyebrow: "Garde chien 77 · Journée et sorties",
    lead:
      "Besoin de faire garder votre chien pendant une journée de travail, de télétravail chargé ou de sortie ? La Patte Dorée propose la garderie de jour à Bussy-Saint-Georges, des promenades et des passages chez vous, sans nuitée.",
    intent:
      "Garderie jusqu'à 10 h, promenades de 30 minutes à 2 heures ou visites à domicile : choisissez la formule qui respecte le rythme de votre chien.",
    keywords: [
      "garde chien 77",
      "garderie chien 77",
      "promenade chien 77",
      "petsitter chien 77",
      "garde chien Seine-et-Marne",
      "dog walker 77",
    ],
    areas: localServiceAreas,
    proofPoints: [
      "Garderie jusqu'à 10 h",
      "Promenades de 30 min à 2 h",
      "Visites et garde chez vous",
      "Profil animal détaillé",
    ],
    services: [
      {
        title: "Garde de jour",
        text: "Accueil le matin et retour le soir pour les journées de travail ou de sortie.",
      },
      {
        title: "Promenade chien",
        text: "Balade de quartier pour garder un rythme régulier et dépenser votre chien.",
      },
      {
        title: "Passage à domicile",
        text: "Visite ponctuelle pour repas, sortie, surveillance et présence.",
      },
      {
        title: "Garde à votre domicile",
        text: "Présence prolongée chez vous, facturée à la journée selon la durée.",
      },
    ],
    sections: [
      {
        title: "Une journée au calme plutôt qu'une garde impersonnelle",
        body:
          "La garde est organisée pour limiter le stress : présentation des habitudes, profil animal complet, consignes de repas et rythme de sortie.",
        bullets: [
          "Journée dans notre appartement, sans box",
          "Sorties et temps de repos planifiés",
          "Attention particulière aux chiens anxieux, seniors ou jeunes",
        ],
      },
      {
        title: "Garderie ou pension : comment choisir ?",
        body:
          "La garderie couvre jusqu'à 10 heures le même jour. Au-delà, ou dès qu'il y a une nuit, la journée passe au tarif 24 h de la pension.",
        bullets: [
          "Dépôt le matin, reprise le soir",
          "Plus de 10 h le même jour : tarif 24 h",
          "Pour les nuits, consultez la pension chien",
        ],
      },
    ],
    faqs: [
      {
        question: "Quel type de garde chien proposez-vous dans le 77 ?",
        answer:
          "En journée : garderie chez nous jusqu'à 10 h, promenades de 30 minutes à 2 heures, visites et garde à votre domicile. Pour les nuits, consultez la page pension chien.",
      },
      {
        question: "La garde convient-elle à un chiot ?",
        answer:
          "Oui si le profil est compatible. Les chiots demandent plus d'attention et peuvent entraîner un supplément selon la grille tarifaire.",
      },
      {
        question: "Les promenades sont-elles incluses ?",
        answer:
          "Pour l'hébergement familial, les sorties font partie de la routine. Les promenades seules peuvent aussi être réservées comme prestation dédiée.",
      },
      {
        question: "Comment savoir si ma commune est couverte ?",
        answer:
          "Envoyez une demande avec votre adresse ou secteur. La faisabilité est confirmée selon la distance, les dates et les disponibilités.",
      },
    ],
    headings: {
      gallery: "Journées et balades de nos pensionnaires",
      services: "Garderie, promenades et visites : la garde chien en journée",
      areas: "Communes desservies pour la garde en journée",
      faq: "Vos questions sur la garde chien en journée",
      cta: "Réserver une garderie ou une promenade",
      related: "Pour une nuit ou pour un chat",
    },
    priceKeys: ["dogDayCare", "dogWalk", "dogWalkTwoHours", "dogVisit", "dogHouseSitting"],
    serviceType: "Garderie de jour et promenade chien",
    relatedSlugs: ["pension-chien-77", "garde-chien-disneyland-paris", "garde-chat-77"],
    ctaLabel: "Réserver une garde chien 77",
  },
  {
    slug: "garde-animaux-seine-et-marne",
    path: "/garde-animaux-seine-et-marne",
    title: "Garde d'animaux chiens et chats en Seine-et-Marne (77)",
    metaTitle: "Pet-sitter & Garde Animaux 77 | La Patte Dorée",
    description:
      "Garde animaux 77 : chien et chat en Seine-et-Marne, hébergement familial, visites à domicile, garderie et promenades avec réservation en ligne.",
    eyebrow: "Pet-sitter Seine-et-Marne · Chiens et chats",
    lead:
      "La Patte Dorée est l'activité de pet-sitting de Mégane, entreprise individuelle déclarée à Bussy-Saint-Georges, titulaire de l'attestation de connaissances ACACED pour les chiens et les chats. Voici la vue d'ensemble des gardes proposées dans le 77.",
    intent:
      "Une solution claire pour organiser la garde de votre chien ou de votre chat selon son âge, son caractère et vos dates.",
    keywords: [
      "garde animaux 77",
      "garde animaux Seine-et-Marne",
      "petsitter 77",
      "pet-sitter Seine-et-Marne",
      "garde chien chat 77",
      "garde animaux Val d'Europe",
    ],
    areas: coreServiceAreas.filter((area) => area !== "77"),
    proofPoints: [
      "Attestation de connaissances ACACED chien et chat",
      "Entreprise individuelle déclarée",
      "Chien et chat",
      "Tarifs lisibles",
    ],
    services: [
      {
        title: "Pension chien",
        text: "Hébergement avec nuit dans notre appartement, un seul animal par nuit.",
        href: "/pension-chien-77",
      },
      {
        title: "Garderie et promenades",
        text: "Garde de votre chien en journée, sorties de 30 minutes à 2 heures et visites.",
        href: "/garde-chien-77",
      },
      {
        title: "Garde et visites chat",
        text: "Visites à domicile, garde longue chez vous ou hébergement après validation.",
        href: "/garde-chat-77",
      },
      {
        title: "Autour de Disneyland Paris",
        text: "Garderie et hébergement pour les chiens des visiteurs des parcs.",
        href: "/garde-chien-disneyland-paris",
      },
    ],
    sections: [
      {
        title: "Une offre complète pour chien et chat",
        body:
          "Les besoins changent selon l'espèce, l'âge, le tempérament et la durée d'absence. La Patte Dorée permet de choisir le format de garde le plus adapté.",
        bullets: [
          "Hébergement pour les animaux compatibles",
          "Domicile pour préserver les habitudes",
          "Promenade ou visite pour les besoins ponctuels",
        ],
      },
      {
        title: "Un service local et vérifiable",
        body:
          "Les prestations s'appuient sur des informations précises concernant chaque animal avant validation.",
        bullets: [
          "Profil animal détaillé",
          "Validation de la demande avant confirmation",
          "Suivi depuis l'espace client",
        ],
      },
    ],
    faqs: [
      {
        question: "Quels animaux pouvez-vous garder ?",
        answer:
          "Les prestations principales concernent les chiens et les chats. Chaque demande est validée selon le profil, les dates et la prestation choisie.",
      },
      {
        question: "Intervenez-vous dans toute la Seine-et-Marne ?",
        answer:
          "Les demandes sont étudiées selon la commune. Le secteur Val d'Europe et les communes proches sont les plus fréquemment desservis.",
      },
      {
        question: "Comment réserver une garde animaux 77 ?",
        answer:
          "Créez un compte, ajoutez le profil de votre animal, choisissez la prestation et envoyez votre demande de réservation.",
      },
      {
        question: "Pourquoi renseigner autant d'informations sur l'animal ?",
        answer:
          "Ces informations permettent d'adapter la garde : alimentation, santé, habitudes, comportement et points de vigilance.",
      },
    ],
    headings: {
      gallery: "Le cadre réel chez La Patte Dorée en Seine-et-Marne",
      services: "Choisir la garde adaptée à votre animal",
      areas: "Communes desservies en Seine-et-Marne",
      faq: "Vos questions sur la garde d'animaux dans le 77",
      cta: "Besoin d'une garde fiable dans le 77 ?",
      related: "Nos pages spécialisées",
    },
    priceKeys: ["dogBoarding", "catBoarding", "dogDayCare", "catDayCare", "dogVisit", "catVisit", "dogWalk"],
    serviceType: "Garde d'animaux de compagnie (chiens et chats)",
    relatedSlugs: ["pension-chien-77", "garde-chien-77", "garde-chat-77"],
    ctaLabel: "Réserver une garde animaux",
  },
  {
    slug: "garde-animaux-bussy-saint-georges",
    path: "/garde-animaux-bussy-saint-georges",
    title: "Garde de chiens et chats à Bussy-Saint-Georges (77600)",
    metaTitle: "Garde Chien & Chat Bussy-Saint-Georges | La Patte Dorée",
    description:
      "Pet-sitter titulaire de l'ACACED à Bussy-Saint-Georges (77600) : hébergement familial 1 animal/nuit, garderie, visites chat et promenades. Réservation en ligne.",
    eyebrow: "Pet-sitter à Bussy-Saint-Georges · 77600",
    lead:
      "La Patte Dorée accueille vos chiens et chats à Bussy-Saint-Georges même, dans un appartement calme de 45 m² où un seul animal est hébergé par nuit. Habitants de Bussy, vous déposez votre compagnon en quelques minutes avant le travail ou le RER A vers Paris, ou nous passons chez vous pour votre chat.",
    intent:
      "Hébergement, garderie de jour, visites à domicile et promenades dans les rues, espaces verts et bords d'étangs de la ville : la garde de proximité pour les habitants de Bussy-Saint-Georges.",
    keywords: [
      "garde chien Bussy-Saint-Georges",
      "garde chat Bussy-Saint-Georges",
      "pet-sitter Bussy-Saint-Georges",
      "pension chien Bussy-Saint-Georges",
      "visite chat Bussy-Saint-Georges",
      "promenade chien Bussy-Saint-Georges",
    ],
    areas: localServiceAreas,
    proofPoints: [
      "Accueil à Bussy-Saint-Georges (77600)",
      "Appartement de 45 m², 1 animal par nuit",
      "Dépôt dès 6 h 30, avant le travail ou le RER A",
      "Visites chat sans frais de déplacement à Bussy",
    ],
    services: [
      {
        title: "Hébergement à Bussy-Saint-Georges",
        text: "Votre chien ou votre chat dort chez nous, en appartement, sans jardin ni box : un seul animal par nuit et deux chats habitués aux chiens à la maison.",
        href: "/pension-chien-77",
      },
      {
        title: "Garderie avant le travail",
        text: "Déposez votre chien le matin sur le chemin du travail ou de la gare RER A, récupérez-le le soir : jusqu'à 10 h de garde le même jour.",
        href: "/garde-chien-77",
      },
      {
        title: "Visites chat dans tout Bussy",
        text: "Repas, litière, soins simples et photos chez vous, de 30 minutes à 2 heures, deux chats inclus par visite.",
        href: "/garde-chat-77",
      },
      {
        title: "Promenades en ville",
        text: "Sorties de 30 minutes à 2 heures dans les rues, espaces verts et autour des étangs de Bussy-Saint-Georges.",
      },
    ],
    sections: [
      {
        title: "Une garde de proximité pour les habitants de Bussy",
        body:
          "Vivre dans la même ville que votre pet-sitter simplifie tout : un dépôt rapide le matin, une reprise le soir sans traverser le département, et un animal qui garde ses repères dans un environnement qu'il connaît déjà.",
        bullets: [
          "Accueil sur rendez-vous dès 6 h 30, avant votre journée de travail",
          "Gare RER A de Bussy-Saint-Georges toute proche pour les trajets vers Paris",
          "Promenades dans les espaces verts et autour des étangs de la ville",
        ],
      },
      {
        title: "Un appartement calme, sans jardin, pensé pour un seul animal",
        body:
          "L'accueil se fait dans un appartement de 45 m², sans jardin : votre animal sort en promenade plusieurs fois par jour et retrouve un intérieur calme, sans autre pensionnaire pour la nuit.",
        bullets: [
          "Un seul animal accueilli par nuit",
          "Deux chats habitués aux chiens vivent à la maison, avec un espace séparé si nécessaire",
          "Profil santé, habitudes et ententes vérifiés avant la confirmation",
        ],
      },
    ],
    faqs: [
      {
        question: "Où se trouve La Patte Dorée à Bussy-Saint-Georges ?",
        answer:
          "L'accueil se fait à Bussy-Saint-Georges (77600). L'adresse exacte et le créneau de dépôt vous sont communiqués à la confirmation de la réservation.",
      },
      {
        question: "Puis-je déposer mon chien avant de prendre le RER A pour Paris ?",
        answer:
          "Oui. Le dépôt se fait sur rendez-vous dès 6 h 30 : vous indiquez votre horaire lors de la réservation, puis vous rejoignez la gare de Bussy-Saint-Georges.",
      },
      {
        question: "Facturez-vous des frais de déplacement pour une visite de chat à Bussy ?",
        answer:
          "Non, la visite à domicile est facturée au tarif affiché. Seuls des frais exceptionnels (parking payant, par exemple) peuvent s'ajouter, et uniquement après information et accord préalable.",
      },
      {
        question: "Mon chien peut-il se dépenser alors que l'appartement n'a pas de jardin ?",
        answer:
          "Oui : les sorties et promenades rythment la journée, dans les rues, les espaces verts et autour des étangs de la ville. Le reste du temps, votre chien se repose au calme à l'intérieur.",
      },
      {
        question: "Gardez-vous aussi les chats à Bussy-Saint-Georges ?",
        answer:
          "Oui, en visites à domicile (de 30 minutes à 2 heures, deux chats inclus) ou en hébergement après validation du profil de votre chat.",
      },
    ],
    headings: {
      gallery: "Nos pensionnaires à Bussy-Saint-Georges",
      services: "Les gardes proposées aux habitants de Bussy-Saint-Georges",
      areas: "Bussy-Saint-Georges et les communes voisines",
      faq: "Vos questions sur la garde à Bussy-Saint-Georges",
      cta: "Réserver une garde à Bussy-Saint-Georges",
      related: "Nos services en détail",
    },
    priceKeys: ["dogBoarding", "catBoarding", "dogDayCare", "dogVisit", "catVisit", "dogWalk"],
    serviceType: "Garde de chiens et chats à Bussy-Saint-Georges",
    relatedSlugs: ["pension-chien-77", "garde-chien-77", "garde-chat-77"],
    ctaLabel: "Réserver à Bussy-Saint-Georges",
  },
  {
    slug: "garde-animaux-marne-la-vallee",
    path: "/garde-animaux-marne-la-vallee",
    title: "Garde de chiens et chats à Marne-la-Vallée, Val d'Europe et secteur Est 77",
    metaTitle: "Garde Chien & Chat Marne-la-Vallée | La Patte Dorée",
    description:
      "Garde chien et chat à Marne-la-Vallée, Val d'Europe, Serris, Chessy, Torcy, Lagny-sur-Marne et Claye-Souilly : hébergement sans box, visites et promenades.",
    eyebrow: "Marne-la-Vallée · Val d'Europe · Secteur Est 77",
    lead:
      "Vous habitez Torcy, Lognes, Serris, Chessy, Montévrain, Lagny-sur-Marne, Collégien ou Claye-Souilly ? La Patte Dorée accueille votre chien ou votre chat à Bussy-Saint-Georges, au cœur de Marne-la-Vallée, et se déplace chez vous pour les visites et promenades selon la distance.",
    intent:
      "Deux façons de faire garder votre animal dans le secteur : l'accueil chez La Patte Dorée, ouvert à tout Marne-la-Vallée, ou les passages à votre domicile, confirmés selon votre commune.",
    keywords: [
      "garde chien Marne-la-Vallée",
      "garde chat Marne-la-Vallée",
      "garde chien Val d'Europe",
      "garde chien Torcy",
      "garde chien Claye-Souilly",
      "garde chien Lagny-sur-Marne",
      "pet-sitter Serris",
      "garde chat Chessy",
    ],
    areas: localServiceAreas,
    proofPoints: [
      "Accueil à Bussy-Saint-Georges, au centre du secteur",
      "Hébergement sans box, 1 animal par nuit",
      "Visites et promenades selon la distance",
      "Réservation en ligne avec validation",
    ],
    services: [
      {
        title: "Hébergement et garderie chez nous",
        text: "Ouverts à tout le secteur : vous déposez votre animal à Bussy-Saint-Georges pour une journée (jusqu'à 10 h) ou pour une ou plusieurs nuits.",
        href: "/pension-chien-77",
      },
      {
        title: "Visites à votre domicile",
        text: "Pour les chats et les chiens qui restent chez eux : passage confirmé selon votre commune, la durée de trajet et les disponibilités.",
        href: "/garde-chat-77",
      },
      {
        title: "Promenades",
        text: "Sorties de 30 minutes à 2 heures, proposées selon la distance entre votre domicile et Bussy-Saint-Georges.",
        href: "/garde-chien-77",
      },
      {
        title: "Visiteurs de Disneyland Paris",
        text: "Vous logez à Val d'Europe ou à Chessy pour les parcs ? Une page dédiée détaille la garderie et l'hébergement pendant votre visite.",
        href: "/garde-chien-disneyland-paris",
      },
    ],
    sections: [
      {
        title: "Chez La Patte Dorée ou chez vous : ce qui change selon votre commune",
        body:
          "L'hébergement et la garderie se font à Bussy-Saint-Georges : ils sont accessibles depuis toutes les communes du secteur, il suffit de venir déposer votre animal. Les visites et promenades à domicile demandent un trajet : elles sont confirmées commune par commune.",
        bullets: [
          "Hébergement et garderie : toutes les communes du secteur",
          "Visites et promenades : selon la distance et les disponibilités",
          "Frais exceptionnels (parking, péage) uniquement après accord",
        ],
      },
      {
        title: "Un secteur relié par le RER A et l'A4",
        body:
          "Bussy-Saint-Georges est sur la ligne du RER A, comme Torcy, Lognes, Val d'Europe et Marne-la-Vallée Chessy, et proche de l'autoroute A4 : le dépôt et la reprise de votre animal s'intègrent facilement à vos trajets.",
        bullets: [
          "Gares RER A de Torcy, Lognes, Bussy-Saint-Georges, Val d'Europe et Chessy",
          "Accès par l'A4 depuis Marne-la-Vallée et le Val d'Europe",
          "Dépôt et reprise sur rendez-vous, dès 6 h 30",
        ],
      },
    ],
    faqs: [
      {
        question: "Intervenez-vous à Claye-Souilly, Torcy ou Lagny-sur-Marne ?",
        answer:
          "Oui pour l'hébergement et la garderie, qui ont lieu à Bussy-Saint-Georges. Pour une visite ou une promenade à domicile dans ces communes, la demande est confirmée selon la distance et les disponibilités.",
      },
      {
        question: "Je vis à Val d'Europe, Serris ou Chessy : comment se passe la garde ?",
        answer:
          "Vous pouvez déposer votre animal à Bussy-Saint-Georges pour une journée ou un séjour, ou demander des visites à domicile. Ces communes font partie du secteur le plus fréquemment desservi.",
      },
      {
        question: "Y a-t-il des frais de déplacement selon ma commune ?",
        answer:
          "Le prix affiché est celui de la prestation. Seuls des frais exceptionnels, comme un parking payant ou un péage, peuvent être facturés, et uniquement après information et accord préalable.",
      },
      {
        question: "Comment savoir si ma commune est desservie pour les visites ?",
        answer:
          "Envoyez votre demande en ligne avec votre adresse : la faisabilité est confirmée avant toute validation, selon la distance, les dates et les disponibilités.",
      },
    ],
    headings: {
      gallery: "Le cadre réel, au cœur de Marne-la-Vallée",
      services: "Les gardes proposées dans le secteur de Marne-la-Vallée",
      areas: "Communes du secteur Est 77",
      faq: "Vos questions sur la garde à Marne-la-Vallée",
      cta: "Organiser la garde de votre animal dans le secteur",
      related: "Pages détaillées par service",
    },
    priceKeys: ["dogBoarding", "catBoarding", "dogDayCare", "dogVisit", "catVisit", "dogWalk"],
    serviceType: "Garde de chiens et chats à Marne-la-Vallée et Val d'Europe",
    relatedSlugs: ["garde-animaux-bussy-saint-georges", "garde-chien-disneyland-paris", "garde-animaux-seine-et-marne"],
    ctaLabel: "Réserver une garde dans le secteur",
  },
];

export function getLocalSeoPage(slug: string) {
  return localSeoPages.find((page) => page.slug === slug);
}

// Pages Disneyland Paris disponibles dans plusieurs langues : hreflang
// réciproques, x-default sur la version anglaise (visiteurs internationaux).
export { DISNEY_PAGE_PATHS };

// Identique sur les 5 pages Disney et dans sitemap.xml.
export function getDisneyHreflangAlternates(): Record<string, string> {
  return {
    fr: absoluteUrl(DISNEY_PAGE_PATHS.fr),
    "fr-FR": absoluteUrl(DISNEY_PAGE_PATHS.fr),
    en: absoluteUrl(DISNEY_PAGE_PATHS.en),
    "en-GB": absoluteUrl(DISNEY_PAGE_PATHS.en),
    "en-US": absoluteUrl(DISNEY_PAGE_PATHS.en),
    es: absoluteUrl(DISNEY_PAGE_PATHS.es),
    "es-ES": absoluteUrl(DISNEY_PAGE_PATHS.es),
    de: absoluteUrl(DISNEY_PAGE_PATHS.de),
    "de-DE": absoluteUrl(DISNEY_PAGE_PATHS.de),
    "de-CH": absoluteUrl(DISNEY_PAGE_PATHS.de),
    "de-AT": absoluteUrl(DISNEY_PAGE_PATHS.de),
    nl: absoluteUrl(DISNEY_PAGE_PATHS.nl),
    "nl-NL": absoluteUrl(DISNEY_PAGE_PATHS.nl),
    "nl-BE": absoluteUrl(DISNEY_PAGE_PATHS.nl),
    "x-default": absoluteUrl(DISNEY_PAGE_PATHS.en),
  };
}

/** Métadonnées par défaut d'un layout racine (src/app/(site), (en)…). */
export function getRootMetadata(locale: RouteLocale = "fr"): Metadata {
  const copy = ROOT_METADATA_COPY[locale];

  return {
    metadataBase: new URL(getSiteUrl()),
    applicationName: SITE_NAME,
    title: {
      default: copy.title,
      template: "%s | La Patte Dorée",
    },
    description: copy.description,
    ...(locale === "fr" ? { keywords: coreKeywords } : {}),
    // Pas de canonical ici : chaque page le déclare (buildMetadata, page.tsx),
    // sinon la 404 et les pages sans métadonnées hériteraient de « / ».
    openGraph: {
      title: copy.title,
      description: copy.ogDescription,
      url: "/",
      siteName: SITE_NAME,
      locale: OPEN_GRAPH_LOCALES[locale],
      type: "website",
      images: [
        {
          url: "/og-image.jpg",
          width: 1200,
          height: 630,
          alt: DEFAULT_OG_IMAGE_ALT[locale],
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: copy.title,
      description: copy.twitterDescription,
      images: ["/og-image.jpg"],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-snippet": -1,
        "max-image-preview": "large",
        "max-video-preview": -1,
      },
    },
    verification: {
      google: "sDOJLIyeftnYcYjz2Sh_Oa_-NajprtUwAmtlWfiI8Gk",
    },
  };
}

// Adresse publique limitée à la ville : la rue n'est pas affichée sur la fiche
// Google (arbitrage du 01/12/2026). Ne pas réintroduire streetAddress.
const PUBLIC_POSTAL_ADDRESS = {
  "@type": "PostalAddress",
  postalCode: "77600",
  addressLocality: "Bussy-Saint-Georges",
  addressRegion: "Île-de-France",
  addressCountry: "FR",
} as const;

export function getPublicPostalAddress() {
  return { ...PUBLIC_POSTAL_ADDRESS };
}

// Attestation de connaissances pour les animaux de compagnie d'espèces
// domestiques (ACACED), catégories chien et chat.
export function getAcacedCredentialJsonLd() {
  return {
    "@type": "EducationalOccupationalCredential",
    name: "Attestation de connaissances pour les animaux de compagnie d'espèces domestiques (ACACED), catégories chien et chat",
    credentialCategory: "Attestation de connaissances",
    identifier: LEGAL_INFORMATION.acaced.number,
  };
}

export function getLocalBusinessJsonLd(locale: RouteLocale = "fr") {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${getSiteUrl()}/#localbusiness`,
    name: SITE_NAME,
    alternateName: LEGAL_INFORMATION.commercialName,
    url: getSiteUrl(),
    telephone: LEGAL_INFORMATION.phoneE164,
    email: LEGAL_INFORMATION.contactEmail,
    hasMap: GOOGLE_MAPS_PLACE_URL,
    image: absoluteUrl("/og-image.jpg"),
    logo: absoluteUrl("/logo-mark.png"),
    description: LOCAL_BUSINESS_DESCRIPTIONS[locale],
    priceRange: "€€",
    address: getPublicPostalAddress(),
    openingHoursSpecification: [
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: [
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
          "Sunday",
        ],
        opens: "06:30",
        closes: "20:30",
      },
    ],
    areaServed: coreServiceAreas.map((area) => ({
      "@type": "AdministrativeArea",
      name: area,
    })),
    hasCredential: getAcacedCredentialJsonLd(),
    knowsAbout: ["Garde de chien", "Garde de chat", "Pension canine sans box", "Visite chat à domicile", "Promenade canine"],
    sameAs: [
      INSTAGRAM_URL,
      "https://www.allovoisins.com/p/meganemelique-1#avis",
      "https://www.rover.com/members/megane-m-le-paradis-des-animaux/",
      "https://www.google.com/maps/place/?q=place_id:ChIJI-wflSG3oWUR3KMOStac4oo",
    ],
  };
}

// /a-propos : schémas émis uniquement une fois la page publiée (photo et texte
// validés dans src/lib/about-page.ts).
export function getAboutPageJsonLd(photoSrc: string) {
  const aboutUrl = absoluteUrl("/a-propos");
  return [
    {
      "@context": "https://schema.org",
      "@type": "Person",
      "@id": `${aboutUrl}#person`,
      name: LEGAL_INFORMATION.ownerName,
      jobTitle: "Pet-sitter professionnelle",
      url: aboutUrl,
      image: absoluteUrl(photoSrc),
      hasCredential: getAcacedCredentialJsonLd(),
      worksFor: { "@id": `${getSiteUrl()}/#localbusiness` },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Accueil", item: absoluteUrl("/") },
        { "@type": "ListItem", position: 2, name: "À propos de Mégane", item: aboutUrl },
      ],
    },
  ];
}

export function getWebSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${getSiteUrl()}/#website`,
    url: absoluteUrl("/"),
    name: SITE_NAME,
    alternateName: LEGAL_INFORMATION.commercialName,
    inLanguage: ["fr", "en", "es", "de", "nl"],
    publisher: { "@id": `${getSiteUrl()}/#localbusiness` },
  };
}

// Offer précis pour chaque prestation de la page (prix lus dans pricing.ts).
export function getPageOffersJsonLd(priceKeys: readonly LocalSeoPriceKey[]) {
  return getLocalSeoPriceItems(priceKeys).flatMap(({ offer }) => {
    if (!offer) return [];
    const priceSpecification =
      offer.price !== undefined
        ? { "@type": "UnitPriceSpecification", price: offer.price.toFixed(2), priceCurrency: "EUR", unitText: offer.unitText }
        : {
            "@type": "UnitPriceSpecification",
            minPrice: offer.minPrice?.toFixed(2),
            maxPrice: offer.maxPrice?.toFixed(2),
            priceCurrency: "EUR",
            unitText: offer.unitText,
          };
    return [
      {
        "@type": "Offer",
        name: offer.name,
        ...(offer.price !== undefined ? { price: offer.price.toFixed(2) } : {}),
        priceCurrency: "EUR",
        priceSpecification,
        availability: "https://schema.org/InStock",
        url: absoluteUrl("/booking"),
      },
    ];
  });
}

export function getLocalServiceJsonLd(page: LocalSeoPage) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": `${absoluteUrl(page.path)}#service`,
    name: page.title,
    description: page.description,
    url: absoluteUrl(page.path),
    image: absoluteUrl("/og-image.jpg"),
    provider: {
      "@id": `${getSiteUrl()}/#localbusiness`,
      "@type": "LocalBusiness",
      name: SITE_NAME,
      image: absoluteUrl("/og-image.jpg"),
      telephone: LEGAL_INFORMATION.phoneE164,
      address: getPublicPostalAddress(),
    },
    serviceType: page.serviceType,
    areaServed: page.areas.map((area) => ({
      "@type": "Place",
      name: area,
    })),
    offers: getPageOffersJsonLd(page.priceKeys),
  };
}

// Offre semaine (offre 1) : question ajoutée aux pages qui proposent
// l'hébergement, seulement quand l'offre est active.
export const WEEKDAY_OFFER_FAQ = {
  question: "Proposez-vous une offre en semaine pour l’hébergement ?",
  answer: "Oui. Une période de 24 h qui commence du lundi au jeudi coûte 38,25 € au lieu de 45 € pour un chien (chat : 29,75 €, chiot : 42,50 €). L’offre ne s’applique pas pendant les vacances scolaires de la zone C ni les jours fériés. Elle ne se cumule pas avec une autre remise : la plus avantageuse est retenue.",
};
const WEEKDAY_OFFER_FAQ_SLUGS = [
  "garde-chien-disneyland-paris",
  "garde-chat-77",
  "garde-chien-77",
  "pension-chien-77",
  "garde-animaux-seine-et-marne",
];

// Forfait garderie (offre 3) : question ajoutée aux pages qui proposent la
// garderie, seulement quand l'offre est active.
export const DAY_PACK_OFFER_FAQ = {
  question: "Proposez-vous un forfait pour plusieurs jours de garderie ?",
  answer: "Oui : 5 jours de garderie consécutifs coûtent 150 € pour un chien au lieu de 175 € (chiot : 175 € au lieu de 200 €). Les 5 jours sont réservés en une seule fois, aux mêmes horaires, 10 h maximum par jour. Les jours en plus restent au tarif habituel. La réservation s’annule en entier, aux conditions habituelles : un jour seul ne peut être ni annulé ni reporté. Ce forfait ne se cumule pas avec une autre offre.",
};
const DAY_PACK_OFFER_FAQ_SLUGS = [
  "garde-chien-disneyland-paris",
  "garde-chien-77",
  "garde-animaux-seine-et-marne",
];

// Offre 1re réservation (offre 2) : question ajoutée aux pages qui proposent
// l'hébergement, seulement quand l'offre est active.
export const FIRST_BOOKING_OFFER_FAQ = {
  question: "Y a-t-il une remise sur la première réservation ?",
  answer: "Oui : -10 % sur votre première réservation d’hébergement faite en ligne. Il faut un compte avec une adresse e-mail vérifiée et aucune réservation antérieure, y compris sur un autre compte avec le même e-mail ou le même téléphone. Nous le vérifions après connexion. La remise porte sur le prix avant remises et ne se cumule avec aucune autre : vous gardez la plus intéressante.",
};

export function getPageFaqs(page: LocalSeoPage, now = new Date(), config: OffersConfig = OFFERS) {
  const extra = [
    ...(isOfferLive("WEEKDAY", now, config) && WEEKDAY_OFFER_FAQ_SLUGS.includes(page.slug) ? [WEEKDAY_OFFER_FAQ] : []),
    ...(isOfferLive("FIRST_BOOKING", now, config) && WEEKDAY_OFFER_FAQ_SLUGS.includes(page.slug) ? [FIRST_BOOKING_OFFER_FAQ] : []),
    ...(isOfferLive("DAY_PACK", now, config) && DAY_PACK_OFFER_FAQ_SLUGS.includes(page.slug) ? [DAY_PACK_OFFER_FAQ] : []),
  ];
  return extra.length > 0 ? [...page.faqs, ...extra] : page.faqs;
}

export function getFaqJsonLd(page: LocalSeoPage) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: getPageFaqs(page).map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };
}

export function getBreadcrumbJsonLd(page: LocalSeoPage) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Accueil",
        item: getSiteUrl(),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: page.title,
        item: absoluteUrl(page.path),
      },
    ],
  };
}
