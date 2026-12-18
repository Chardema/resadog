import type { RouteLocale } from "@/lib/route-locale";

// Tableau comparatif des pages Disneyland Paris (FR, EN, ES, DE, NL). Les
// informations sur le chenil officiel sont indicatives : la note sous le
// tableau le précise dans chaque langue.

type ComparisonTable = {
  caption: string;
  headers: [string, string, string];
  rows: Array<[string, string, string]>;
  note: string;
};

export const DISNEY_COMPARISON: Record<RouteLocale, ComparisonTable> = {
  fr: {
    caption: "Chenil officiel de Disneyland Paris ou garde familiale La Patte Dorée : le comparatif",
    headers: ["Critère", "Chenil officiel Disney (Animal Care Center)", "La Patte Dorée (à 10 min · Bussy-Saint-Georges)"],
    rows: [
      ["Environnement", "Box / cage individuelle", "Appartement familial de 45 m², 0 box, 0 cage"],
      ["Nombre d'animaux la nuit", "Chenil collectif (nombreux box)", "1 seul animal accueilli par nuit"],
      ["Promenades", "Non assurées (vous devez sortir du parc)", "Incluses : profitez du parc sans ressortir"],
      ["Réservation à l'avance", "Impossible (premier arrivé, premier servi)", "En ligne et confirmée avant votre départ"],
      ["Tarif journée / 24 h", "~25 € la journée + ~25 € la nuit (~50 €)", "35 € la garderie (≤ 10 h) · 45 € l'hébergement 24 h"],
      ["Photos et nouvelles", "Non", "Photos et nouvelles envoyées pendant la garde"],
      ["Accès", "Parking visiteurs Disney", "10 min en voiture (A4 sortie 12) · 2 arrêts de RER A (8 min)"],
    ],
    note: "Service indépendant, non affilié à Disneyland Paris. Tarifs du chenil officiel donnés à titre indicatif et susceptibles d'évoluer. Carnet de santé ou passeport européen et vaccins à jour obligatoires.",
  },
  en: {
    caption: "Official Disneyland Paris kennel or La Patte Dorée family care: the comparison",
    headers: ["Criteria", "Official Disney kennel (Animal Care Center)", "La Patte Dorée (10 mins away · Bussy-Saint-Georges)"],
    rows: [
      ["Setting", "Individual kennel run / cage", "45 m² family apartment, no kennel runs, no cages"],
      ["Dogs overnight", "Shared kennel (many runs)", "Only 1 pet boarded per night"],
      ["Walks", "Not provided (you have to leave the park)", "Included: enjoy the park without leaving"],
      ["Advance booking", "Not possible (first come, first served)", "Online and confirmed before you travel"],
      ["Day / 24h price", "~25 € per day + ~25 € per night (~50 €)", "35 € day care (≤ 10 h) · 45 € 24-hour boarding"],
      ["Photos & updates", "No", "Photos and updates sent during the stay"],
      ["Access", "Disney visitor car park", "10-min drive (A4 exit 12) · 2 RER A stops (8 min)"],
    ],
    note: "Independent service, not affiliated with Disneyland Paris. Official kennel prices are indicative and may change. Health record or EU pet passport and up-to-date vaccinations required.",
  },
  es: {
    caption: "Perrera oficial de Disneyland Paris o cuidado familiar La Patte Dorée: la comparación",
    headers: ["Criterio", "Perrera oficial de Disney (Animal Care Center)", "La Patte Dorée (a 10 min · Bussy-Saint-Georges)"],
    rows: [
      ["Entorno", "Box o jaula individual", "Apartamento familiar de 45 m², sin boxes ni jaulas"],
      ["Animales por noche", "Perrera colectiva (muchos boxes)", "Solo 1 mascota alojada por noche"],
      ["Paseos", "No incluidos (tiene que salir del parque)", "Incluidos: disfrute del parque sin salir"],
      ["Reserva anticipada", "Imposible (por orden de llegada)", "En línea y confirmada antes de su viaje"],
      ["Precio día / 24 h", "~25 € el día + ~25 € la noche (~50 €)", "35 € la guardería (≤ 10 h) · 45 € el alojamiento 24 h"],
      ["Fotos y noticias", "No", "Fotos y noticias durante la estancia"],
      ["Acceso", "Aparcamiento de visitantes de Disney", "10 min en coche (A4 salida 12) · 2 paradas de RER A (8 min)"],
    ],
    note: "Servicio independiente, sin afiliación con Disneyland Paris. Precios de la perrera oficial orientativos y sujetos a cambios. Cartilla sanitaria o pasaporte europeo y vacunas al día obligatorios.",
  },
  de: {
    caption: "Offizielle Hundepension von Disneyland Paris oder Familienbetreuung bei La Patte Dorée: der Vergleich",
    headers: ["Kriterium", "Offizielle Disney-Hundepension (Animal Care Center)", "La Patte Dorée (10 Min. entfernt · Bussy-Saint-Georges)"],
    rows: [
      ["Umgebung", "Einzelbox / Zwinger", "45 m² große Familienwohnung, keine Box, kein Zwinger"],
      ["Tiere pro Nacht", "Gemeinschaftszwinger (viele Boxen)", "Nur 1 Gasttier pro Nacht"],
      ["Gassirunden", "Nicht inbegriffen (Sie müssen den Park verlassen)", "Inklusive: Sie bleiben den ganzen Tag im Park"],
      ["Vorab buchen", "Nicht möglich (wer zuerst kommt …)", "Online gebucht und bestätigt, bevor Sie abreisen"],
      ["Preis Tag / 24 Std.", "ca. 25 € pro Tag + ca. 25 € pro Nacht (ca. 50 €)", "35 € Tagesbetreuung (≤ 10 Std.) · 45 € Übernachtung bei der Tiersitterin (24 Std.)"],
      ["Fotos & Neuigkeiten", "Nein", "Fotos und Neuigkeiten während des Aufenthalts"],
      ["Anfahrt", "Besucherparkplatz von Disney", "10 Min. mit dem Auto (A4, Ausfahrt 12) · 2 Stationen mit der RER A (8 Min.)"],
    ],
    note: "Unabhängiger Service, nicht mit Disneyland Paris verbunden. Preise der offiziellen Hundepension ohne Gewähr und änderbar. EU-Heimtierausweis bzw. Impfpass und aktuelle Impfungen erforderlich.",
  },
  nl: {
    caption: "Officiële kennel van Disneyland Parijs of huiselijke opvang bij La Patte Dorée: de vergelijking",
    headers: ["Criterium", "Officiële Disney-kennel (Animal Care Center)", "La Patte Dorée (op 10 min · Bussy-Saint-Georges)"],
    rows: [
      ["Omgeving", "Individuele box / kooi", "Gezinsappartement van 45 m², geen boxen, geen kooien"],
      ["Dieren per nacht", "Gedeelde kennel (veel boxen)", "Maar 1 logé per nacht"],
      ["Uitlaten", "Niet inbegrepen (u moet het park uit)", "Inbegrepen: u blijft de hele dag in het park"],
      ["Vooraf reserveren", "Niet mogelijk (wie het eerst komt …)", "Online en bevestigd vóór uw vertrek"],
      ["Prijs dag / 24 uur", "ca. €25 per dag + ca. €25 per nacht (ca. €50)", "€35 dagopvang (≤ 10 uur) · €45 opvang 24 uur"],
      ["Foto's & berichtjes", "Nee", "Foto's en berichtjes tijdens het verblijf"],
      ["Bereikbaarheid", "Bezoekersparkeerplaats van Disney", "10 min met de auto (A4, afrit 12) · 2 haltes met de RER A (8 min)"],
    ],
    note: "Onafhankelijke dienst, niet verbonden aan Disneyland Parijs. Prijzen van de officiële kennel zijn indicatief en kunnen wijzigen. Europees dierenpaspoort of gezondheidsboekje en actuele vaccinaties verplicht.",
  },
};

// Le tableau de la page française (/garde-chien-disneyland-paris) est traduit
// dans le navigateur par le LanguageProvider : ces paires FR → langue, tirées
// du tableau ci-dessus, alimentent les dictionnaires EN, ES et DE.
export function disneyComparisonDictionary(locale: "en" | "es" | "de"): Record<string, string> {
  const fr = DISNEY_COMPARISON.fr;
  const target = DISNEY_COMPARISON[locale];
  const entries: Record<string, string> = { [fr.caption]: target.caption, [fr.note]: target.note };
  fr.headers.forEach((header, index) => {
    entries[header] = target.headers[index];
  });
  fr.rows.forEach((row, rowIndex) => {
    row.forEach((cell, cellIndex) => {
      entries[cell] = target.rows[rowIndex][cellIndex];
    });
  });
  return entries;
}
