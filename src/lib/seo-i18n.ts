import type { RouteLocale } from "@/lib/route-locale";

// Textes SEO localisés (métadonnées par défaut, alt Open Graph, description
// JSON-LD). Hors du périmètre de npm run check:translations : ce ne sont pas
// des textes français à traduire côté client, mais déjà leurs versions par langue.

export const DEFAULT_OG_IMAGE_ALT: Record<RouteLocale, string> = {
  fr: "La Patte Dorée — Garde familiale de chiens et chats près de Disneyland Paris",
  en: "La Patte Dorée — Cage-free family dog and cat care near Disneyland Paris",
  es: "La Patte Dorée — Cuidado familiar de perros y gatos sin jaulas cerca de Disneyland Paris",
  de: "La Patte Dorée — Familiäre Hunde- und Katzenbetreuung ohne Zwinger nahe Disneyland Paris",
  nl: "La Patte Dorée — Huiselijke honden- en kattenopvang zonder kooien bij Disneyland Parijs",
};

export const ROOT_METADATA_COPY: Record<RouteLocale, { title: string; description: string; ogDescription: string; twitterDescription: string }> = {
  fr: {
    title: "La Patte Dorée | Pet-sitter près de Disneyland Paris",
    description:
      "La Patte Dorée garde vos chiens et chats près de Disneyland Paris, Val d'Europe et en Seine-et-Marne 77 : hébergement familial, visites, promenades et garderie.",
    ogDescription:
      "Un accueil familial et attentionné pour vos compagnons près de Disneyland Paris : hébergement sans box, visites à domicile et promenades.",
    twitterDescription:
      "Hébergement familial, visites et promenades près de Disneyland Paris, avec réservation en ligne.",
  },
  en: {
    title: "La Patte Dorée | Dog Boarding Near Disneyland Paris",
    description:
      "Cage-free family dog and cat boarding, daycare, home visits and walks in Bussy-Saint-Georges, 10 minutes from Disneyland Paris.",
    ogDescription:
      "Cage-free family dog and cat care near Disneyland Paris: overnight boarding, daycare, home visits and walks.",
    twitterDescription:
      "Cage-free family boarding, daycare and walks near Disneyland Paris, with online booking.",
  },
  es: {
    title: "La Patte Dorée | Cuidado de perros cerca de Disneyland Paris",
    description:
      "Alojamiento familiar sin jaulas, guardería de día, visitas a domicilio y paseos para perros y gatos en Bussy-Saint-Georges, a 10 minutos de Disneyland Paris.",
    ogDescription:
      "Cuidado familiar de perros y gatos sin jaulas cerca de Disneyland Paris: alojamiento, guardería de día, visitas y paseos.",
    twitterDescription:
      "Alojamiento familiar sin jaulas, guardería y paseos cerca de Disneyland Paris, con reserva en línea.",
  },
  de: {
    title: "La Patte Dorée | Hundebetreuung nahe Disneyland Paris",
    description:
      "Familiäre Hunde- und Katzenbetreuung ohne Zwinger in Bussy-Saint-Georges, 10 Minuten von Disneyland Paris: Übernachtung, Tagesbetreuung, Hausbesuche und Gassirunden.",
    ogDescription:
      "Familiäre Hunde- und Katzenbetreuung ohne Zwinger nahe Disneyland Paris: Übernachtung, Tagesbetreuung, Hausbesuche und Gassirunden.",
    twitterDescription:
      "Familiäre Betreuung ohne Zwinger, Tagesbetreuung und Gassirunden nahe Disneyland Paris, online buchbar.",
  },
  nl: {
    title: "La Patte Dorée | Hondenopvang bij Disneyland Parijs",
    description:
      "Huiselijke honden- en kattenopvang zonder kooien in Bussy-Saint-Georges, op 10 minuten van Disneyland Parijs: logeeropvang, dagopvang, huisbezoeken en uitlaatrondes.",
    ogDescription:
      "Huiselijke honden- en kattenopvang zonder kooien bij Disneyland Parijs: logeeropvang, dagopvang, huisbezoeken en uitlaatrondes.",
    twitterDescription:
      "Huiselijke opvang zonder kooien, dagopvang en uitlaatrondes bij Disneyland Parijs, online te reserveren.",
  },
};

export const LOCAL_BUSINESS_DESCRIPTIONS: Record<RouteLocale, string> = {
  fr: "Service de garde d'animaux pour chiens et chats près de Disneyland Paris, Bussy-Saint-Georges, Val d'Europe et en Seine-et-Marne.",
  en: "Cage-free family dog & cat boarding, daycare, home visits and walks in Bussy-Saint-Georges, 10 minutes from Disneyland Paris (Seine-et-Marne, France).",
  es: "Alojamiento familiar sin jaulas, guardería de día, visitas a domicilio y paseos para perros y gatos en Bussy-Saint-Georges, a 10 minutos de Disneyland Paris (Seine-et-Marne, Francia).",
  de: "Familiäre Hunde- und Katzenbetreuung ohne Zwinger, Tagesbetreuung, Hausbesuche und Gassirunden in Bussy-Saint-Georges, 10 Minuten von Disneyland Paris (Seine-et-Marne, Frankreich).",
  nl: "Huiselijke honden- en kattenopvang zonder kooien, dagopvang, huisbezoeken en uitlaatrondes in Bussy-Saint-Georges, op 10 minuten van Disneyland Parijs (Seine-et-Marne, Frankrijk).",
};
