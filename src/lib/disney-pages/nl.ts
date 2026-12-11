import type { DisneyPageContent } from "@/lib/disney-pages/types";

export const dutchDisneyPage: DisneyPageContent = {
  locale: "nl",
  // Le tunnel de réservation n'existe qu'en FR/EN/ES : réservation en anglais.
  bookingLocale: "en",
  metadata: {
    title: "Hondenopvang Disneyland Parijs | La Patte Dorée",
    description:
      "Huiselijk alternatief voor de kennel bij Disneyland Parijs: dagopvang (€35) & 24u-verblijf zonder kooien (€45) op 10 min rijden. Uitlaten & foto's inbegrepen.",
    keywords: [
      "hondenopvang Disneyland Parijs",
      "hondenpension Disneyland Parijs",
      "alternatief kennel Disneyland Parijs",
      "hond meenemen naar Disneyland Parijs",
      "dagopvang hond Disneyland Parijs",
      "hondenoppas Disneyland Parijs",
    ],
  },
  hero: {
    credentialBadge: "Frans kennisattest ACACED",
    locationBadge: "Bussy-Saint-Georges · RER A (8 min) · A4 afrit 12 (10 min)",
    eyebrow: "Hondenopvang & hondenpension · 10 min van Disneyland Parijs",
    title: "Huiselijke hondenopvang bij Disneyland Parijs, 100% zonder kennels",
    lead: [
      "Gaat u een dag naar Disneyland Parijs of logeert u in een hotel in de buurt? Terwijl u van de parken geniet, logeert uw hond ontspannen in een echt gezinshuis. We zitten in ",
      { strong: "Bussy-Saint-Georges" },
      ", op maar ",
      { strong: "2 haltes met de RER A (8 minuten)" },
      " of ",
      { strong: "10 minuten rijden" },
      " van Disneyland Parijs: ",
      { strong: "La Patte Dorée" },
      " biedt huiselijke opvang zonder kooien, echte wandelingen en foto's gedurende de dag.",
    ],
    primaryCta: "Beschikbaarheid bekijken & reserveren",
    pricingCta: "Alle prijzen bekijken",
    bookingNote: "Online reserveren verloopt in het Engels of Frans (binnen 2 minuten geregeld).",
    frenchVersion: "Voir cette page en français",
    disclaimer:
      "Onafhankelijke dierenoppas, gerund door een houder van het Franse kennisattest ACACED. Niet verbonden aan Disneyland Parijs.",
    photo: {
      badge: "Echt gezinshuis · Geen kooien",
      caption: "Rustig uitrusten in een echte woonkamer, 10 min van Disneyland Parijs",
      alt: "Cavalier King Charles-spaniël slaapt rustig in een fauteuil bij La Patte Dorée vlak bij Disneyland Parijs",
    },
    photoLocation: "Bussy-Saint-Georges (77600)",
  },
  languageVersionsLabel: "Deze pagina in andere talen",
  sidebar: {
    title: "La Patte Dorée",
    subtitle: "Huiselijke hondenopvang · 10 min van de parken",
    prices: [
      { label: "Dagopvang (tot 10 uur)", value: "€35", note: "Ideaal voor een dag in het park" },
      { label: "Gezinsopvang 24 uur (met overnachting)", value: "€45 / 24 uur", note: "Ideaal voor het avondvuurwerk of een hotelnacht" },
      { label: "Toeslag pup (jonger dan 1 jaar)", value: "+€5 / dag of 24 uur" },
      { label: "Korting lang verblijf (vanaf 14 periodes)", value: "-10% automatisch" },
      { label: "Uitlaatronde / huisbezoek 30 min", value: "€15 – €16" },
    ],
    clockTitle: "Eerlijke 24-uursberekening:",
    clockText:
      "Bij overnachting begint de periode van 24 uur op het moment dat u uw hond brengt: middernacht telt nooit als een extra dag. De eindprijs wordt online berekend voordat u bevestigt.",
    ratesLink: "Alle prijzen & voorwaarden",
  },
  proofPoints: [
    "Gezinsappartement 100% zonder kooien · Maar 1 logé per nacht",
    "2 haltes met de RER A (8 min) of 10 min rijden van Disneyland Parijs",
    "Wandelingen inbegrepen & foto's op uw telefoon",
    "Houder van het kennisattest ACACED · Veilig reserveren via Stripe",
  ],
  gallery: {
    eyebrow: "Echte foto's · Gezinshuis zonder kooien",
    title: "Hier logeert uw hond terwijl u Disneyland Parijs bezoekt",
    text: "Echte foto's van onze logés in Bussy-Saint-Georges: wandelingen buiten en rustig uitrusten binnen, zonder kooien.",
    photos: [
      {
        badge: "Wandelen buiten",
        caption: "Golden retriever op wandel in de zon",
        alt: "Golden retriever op wandel in de zon met La Patte Dorée vlak bij Disneyland Parijs",
      },
      {
        badge: "Dagelijkse wandelingen",
        caption: "Echte wandelingen in de natuur, inbegrepen in het verblijf",
        alt: "Dagelijkse wandeling in de natuur met een logeerhond van La Patte Dorée vlak bij Disneyland Parijs",
      },
      {
        badge: "Huis zonder kooien",
        caption: "Rustig binnen uitrusten, nooit in een box of kooi",
        alt: "Hond rust rustig binnen in een gezinshuis zonder kooien bij La Patte Dorée",
      },
    ],
  },
  services: {
    eyebrow: "Flexibele formules",
    title: "Het huiselijke alternatief voor de kennel van Disneyland Parijs",
    text: "Of u nu één dag Disneyland Park en Walt Disney Studios bezoekt of een week logeert in een hotel in Val d'Europe of een Disney-hotel waar huisdieren niet welkom zijn: wij passen ons aan uw planning aan, zodat u halverwege de dag niet terug hoeft.",
    items: [
      {
        title: "Dagopvang: €35 (tot 10 uur)",
        text: "Breng uw hond 's ochtends vóór de opening en haal hem 's avonds weer op (in totaal tot 10 uur). Met wandelingen, spelen, rust in huis en foto's.",
      },
      {
        title: "Gezinsopvang 24 uur: €45 (10 tot 24 uur, overnachting inbegrepen)",
        text: "Blijft u voor het avondvuurwerk of slaapt u in een hotel? Voor €45 per periode van 24 uur krijgt uw hond een volledige dag zorg en een rustige nacht bij ons.",
      },
      {
        title: "Meerdaags vakantieverblijf",
        text: "Komt u uit Nederland of België? Uw hond logeert uw hele Disney-vakantie in een huiselijke omgeving, met zijn vaste ritme en voedingsschema.",
      },
      {
        title: "Bezoeken & uitlaten in uw verblijf",
        text: "Logeert u in een huisdiervriendelijk appartement in Chessy, Serris, Val d'Europe of Bussy-Saint-Georges? Wij komen langs om uw hond uit te laten, te voeren en te knuffelen terwijl u in de parken bent.",
      },
    ],
  },
  comparisonTitle: "Officiële kennel van Disneyland Parijs of La Patte Dorée",
  sections: [
    {
      title: "Waarom huiselijke opvang in plaats van de kennel van het park?",
      body: "Veel bezoekers ontdekken pas ter plekke dat het Animal Care Center van Disneyland Parijs een klassieke kennel is: honden zitten in individuele boxen en het personeel laat ze niet uit, dus eigenaars moeten overdag het park uit om hun hond zelf uit te laten. Bij La Patte Dorée logeert uw hond in een rustig huis zonder kooien en nemen wij alle wandelingen voor onze rekening.",
      bullets: [
        "Geen kooien, geen boxen: uw hond ligt op de bank in ons appartement en maakt echte wandelingen",
        "Uitlaten inbegrepen: blijf de hele dag in de parken zonder 's middags naar buiten te hoeven",
        "Voor het avondvuurwerk: met de opvang van 24 uur (€45) haalt u uw hond de volgende ochtend op",
        "Foto's en berichtjes gedurende de dag, zodat het hele gezin zorgeloos kan genieten",
      ],
    },
    {
      title: "Makkelijk bereikbaar met de auto (A4) of de RER A",
      body: "We wonen in Bussy-Saint-Georges (77600), op de route naar Disneyland Parijs. Brengen en ophalen gebeurt op afspraak, zodat u op tijd bent voor de opening van de parken.",
      bullets: [
        "Met de auto: 10 minuten van de parkeerplaatsen van Disneyland Parijs en de hotels via de snelweg A4 (afrit 12, Bussy-Saint-Georges)",
        "Met de trein (RER A): station Bussy-Saint-Georges ligt op maar 2 haltes (8 minuten) van Marne-la-Vallée Chessy, het station van Disneyland Parijs",
        "Handig als u logeert in Val d'Europe, Serris, Chessy, Magny-le-Hongre, Coupvray, Bailly-Romainvilliers of Villages Nature Paris",
        "Het profiel van elke hond (gezondheid, vaccinaties, karakter) wordt vóór de bevestiging gecontroleerd",
      ],
    },
  ],
  areas: {
    eyebrow: "Werkgebied",
    title: "Dichtbij alle Disney- en Val d'Europe-hotels",
    text: "Vanuit Bussy-Saint-Georges (77600) vangen we honden op van gasten die in de hele regio Marne-la-Vallée / Disneyland Parijs logeren.",
    list: [
      "Disneyland Paris",
      "Bussy-Saint-Georges",
      "Marne-la-Vallée Chessy",
      "Val d'Europe",
      "Serris",
      "Montévrain",
      "Magny-le-Hongre",
      "Coupvray",
      "Bailly-Romainvilliers",
      "Villages Nature Paris",
    ],
  },
  faq: {
    title: "Veelgestelde vragen",
    items: [
      {
        question: "Wat is het verschil tussen La Patte Dorée en de officiële kennel van Disneyland Parijs (Animal Care Center)?",
        answer:
          "In de officiële kennel zitten honden in individuele boxen en laat het personeel ze niet uit: eigenaars moeten overdag het park uit. Bij La Patte Dorée logeert uw hond in ons gezinsappartement in Bussy-Saint-Georges, op 10 minuten, zonder kooien, met wandelingen en foto's terwijl u van de parken geniet.",
      },
      {
        question: "Dagopvang (€35) of opvang van 24 uur (€45) voor een volledige parkdag?",
        answer:
          "De dagopvang dekt tot 10 uur op dezelfde dag. Blijft u tot het avondvuurwerk (vaak rond 22 of 23 uur), kies dan de opvang van 24 uur: uw hond slaapt rustig bij ons en u haalt hem de volgende dag op. U kiest zelf het tijdstip van brengen en ophalen. Wij bevestigen dit zodra we uw aanvraag zien.",
      },
      {
        question: "Hoe ver is het naar Disneyland Parijs en hoe komt u bij ons?",
        answer:
          "We zitten in Bussy-Saint-Georges (77600), op ongeveer 10 minuten rijden van Disneyland Parijs en de hotels van Disney en Val d'Europe via de A4 (afrit 12). Met het openbaar vervoer is het maar 2 haltes (8 minuten) met de RER A vanaf station Marne-la-Vallée Chessy, vlak bij de ingang van de parken.",
      },
      {
        question: "Welke documenten heeft mijn hond nodig als hij uit het buitenland komt?",
        answer:
          "Neem het Europees dierenpaspoort van uw hond mee met actuele vaccinaties, waaronder een geldige rabiësvaccinatie. We controleren deze gegevens voordat we de reservering bevestigen.",
      },
      {
        question: "Zit mijn hond in een kooi of een box?",
        answer:
          "Nooit. De opvang is 100% huiselijk: uw hond woont bij ons in ons appartement van 45 m², is de enige logé van de nacht en gaat regelmatig wandelen. Bij ons wonen ook twee katten die gewend zijn aan honden en die indien nodig een eigen ruimte hebben.",
      },
      {
        question: "Kan ik mijn hond vroeg brengen, vóór de parken opengaan?",
        answer:
          "Ja. Bij het online reserveren kiest u het exacte tijdstip van brengen en ophalen, zodat u uw hond kunt afzetten voordat u naar het park gaat. Wij bevestigen deze tijden zodra we uw aanvraag zien.",
      },
      {
        question: "Is La Patte Dorée verbonden aan Disneyland Parijs?",
        answer:
          "Nee. La Patte Dorée is een onafhankelijke dierenoppas in Seine-et-Marne (77), gerund door een houder van het Franse kennisattest ACACED, zonder enige band met Disneyland Parijs.",
      },
    ],
  },
  finalCta: {
    title: "Klaar om zorgeloos van Disneyland Parijs te genieten?",
    text: "Kies online uw data en tijden, maak het profiel van uw hond aan en reserveer zijn verblijf zonder kooien in een paar minuten (reserveren in het Engels).",
    button: "Beschikbaarheid bekijken & reserveren",
    frenchButton: "🇫🇷 Version française",
  },
  jsonLd: {
    serviceName: "Huiselijke hondenopvang zonder kooien bij Disneyland Parijs",
    serviceDescription:
      "Dagopvang (€35, tot 10 uur) en gezinsopvang van 24 uur zonder kooien (€45) voor honden in Bussy-Saint-Georges, op 10 minuten van Disneyland Parijs. Wandelingen en foto's inbegrepen.",
    serviceType: "Hondenopvang en hondenpension bij Disneyland Parijs",
    dayCareOffer: "Dagopvang voor honden (tot 10 uur)",
    boardingOffer: "Gezinsopvang voor honden zonder kooien (24 uur)",
    breadcrumbHome: "Home",
    breadcrumbPage: "Hondenopvang bij Disneyland Parijs",
  },
};
