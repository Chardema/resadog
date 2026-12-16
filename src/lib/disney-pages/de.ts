import type { DisneyPageContent } from "@/lib/disney-pages/types";

export const germanDisneyPage: DisneyPageContent = {
  locale: "de",
  // Tunnel de réservation en allemand (dictionnaire src/lib/i18n.de.ts).
  bookingLocale: "de",
  metadata: {
    // Version courte de la spec (la version longue faisait 63 caractères).
    title: "Hundebetreuung Disneyland Paris | La Patte Dorée",
    description:
      "Familiäre Alternative zur Disneyland Paris Hundepension: Tagesbetreuung (35 €) & 24h-Übernachtung ohne Zwinger (45 €), 10 Min. vom Park. Gassi & Fotos inkl.",
    keywords: [
      "Hundebetreuung Disneyland Paris",
      "Hundepension Disneyland Paris",
      "Alternative Animal Care Center Disneyland Paris",
      "Hundetagesstätte Disneyland Paris",
      "Hund mit nach Disneyland Paris",
      "Hundesitter Disneyland Paris",
    ],
  },
  hero: {
    credentialBadge: "Französischer Sachkundenachweis ACACED",
    locationBadge: "Bussy-Saint-Georges · RER A (8 Min.) · A4 Ausfahrt 12 (10 Min.)",
    eyebrow: "Hundebetreuung & Übernachtung · 10 Min. von Disneyland Paris",
    title: "Familiäre Hundebetreuung & Übernachtung ohne Zwinger nahe Disneyland Paris",
    lead: [
      "Sie besuchen Disneyland Paris für einen Tag oder wohnen in einem Hotel in der Nähe? Während Sie die Parks genießen, verbringt Ihr Hund eine entspannte Zeit in einem echten Familienzuhause. Wir sind in ",
      { strong: "Bussy-Saint-Georges" },
      ", nur ",
      { strong: "2 Stationen mit der RER A (8 Minuten)" },
      " oder ",
      { strong: "10 Autominuten" },
      " von Disneyland Paris entfernt: ",
      { strong: "La Patte Dorée" },
      " bietet familiäre Betreuung ohne Zwinger, echte Gassirunden und Fotos über den ganzen Tag.",
    ],
    primaryCta: "Verfügbarkeit prüfen & buchen",
    pricingCta: "Alle Preise ansehen",
    bookingNote: "Die Online-Buchung erfolgt auf Deutsch und ist in 2 Minuten erledigt. Mégane antwortet auf Französisch oder Englisch.",
    frenchVersion: "Voir cette page en français",
    disclaimer:
      "Unabhängiger Betreuungsservice einer Inhaberin des französischen Sachkundenachweises ACACED. Nicht mit Disneyland Paris verbunden.",
    photo: {
      badge: "Echtes Familienzuhause · Kein Zwinger",
      caption: "Ruhige Pause im Wohnzimmer einer Familie, 10 Min. von Disneyland Paris",
      alt: "Cavalier King Charles Spaniel schläft entspannt in einem Sessel bei La Patte Dorée nahe Disneyland Paris",
    },
    photoLocation: "Bussy-Saint-Georges (77600)",
  },
  languageVersionsLabel: "Diese Seite in anderen Sprachen",
  sidebar: {
    title: "La Patte Dorée",
    subtitle: "Familiäre Hundebetreuung · 10 Min. von den Parks",
    prices: [
      { label: "Tagesbetreuung (bis 10 Std.)", value: "35 €", note: "Ideal für einen Tag im Park" },
      { label: "24-Std.-Familienbetreuung (mit Übernachtung)", value: "45 € / 24 Std.", note: "Ideal für das Abendfeuerwerk oder eine Hotelnacht" },
      { label: "Welpenzuschlag (unter 1 Jahr)", value: "+5 € / Tag bzw. 24 Std." },
      { label: "Rabatt für lange Aufenthalte (ab 14 Zeiträumen)", value: "-10 % automatisch" },
      { label: "Gassirunde / Hausbesuch 30 Min.", value: "15 – 16 €" },
    ],
    clockTitle: "Faire 24-Stunden-Abrechnung:",
    clockText:
      "Bei Übernachtung beginnt der 24-Stunden-Zeitraum mit der Abgabe: Mitternacht löst nie einen zusätzlichen Tag aus. Der Endpreis wird vor Ihrer Bestätigung online berechnet.",
    ratesLink: "Alle Preise & Bedingungen",
  },
  proofPoints: [
    "Familienwohnung zu 100 % ohne Zwinger · Nur 1 Gasttier pro Nacht",
    "2 Stationen mit der RER A (8 Min.) oder 10 Autominuten von Disneyland Paris",
    "Gassirunden inklusive & Fotos aufs Handy",
    "Inhaberin des Sachkundenachweises ACACED · Sichere Buchung über Stripe",
  ],
  gallery: {
    eyebrow: "Echte Fotos · Familienzuhause ohne Zwinger",
    title: "Hier wohnt Ihr Hund, während Sie Disneyland Paris besuchen",
    text: "Echte Fotos unserer Gäste in Bussy-Saint-Georges: Gassirunden im Freien und ruhige Pausen drinnen, ohne Zwinger.",
    photos: [
      {
        badge: "Gassi im Freien",
        caption: "Golden Retriever beim Spaziergang in der Sonne",
        alt: "Golden Retriever beim Spaziergang in der Sonne mit La Patte Dorée nahe Disneyland Paris",
      },
      {
        badge: "Tägliche Runden",
        caption: "Echte Spaziergänge in der Natur, im Aufenthalt inbegriffen",
        alt: "Täglicher Spaziergang in der Natur mit einem bei La Patte Dorée betreuten Hund nahe Disneyland Paris",
      },
      {
        badge: "Zuhause ohne Zwinger",
        caption: "Ruhige Pause drinnen, nie in einer Box oder einem Zwinger",
        alt: "Hund ruht entspannt in einem Familienzuhause ohne Zwinger bei La Patte Dorée",
      },
    ],
  },
  services: {
    eyebrow: "Flexible Angebote",
    title: "Die familiäre Alternative zur Hundepension von Disneyland Paris",
    text: "Ob Sie Disneyland Park und Walt Disney Studios an einem Tag besuchen oder eine Woche in einem Hotel in Val d'Europe oder einem Disney-Hotel ohne Haustiere verbringen: Wir richten uns nach Ihrem Zeitplan, damit Sie mittags nicht zurückfahren müssen.",
    items: [
      {
        title: "Tagesbetreuung: 35 € (bis 10 Std.)",
        text: "Bringen Sie Ihren Hund morgens vor Parköffnung zu uns und holen Sie ihn abends wieder ab (insgesamt bis zu 10 Stunden). Mit Gassirunden, Spielen, Ruhepausen im Haus und Fotos.",
      },
      {
        title: "24-Std.-Familienbetreuung: 45 € (10 bis 24 Std., Nacht inklusive)",
        text: "Sie bleiben zum Abendfeuerwerk oder übernachten im Hotel? Für 45 € pro 24-Stunden-Zeitraum genießt Ihr Hund einen ganzen Betreuungstag und eine ruhige Nacht bei uns.",
      },
      {
        title: "Mehrtägige Urlaubsbetreuung",
        text: "Sie reisen aus Deutschland, Österreich oder der Schweiz an? Ihr Hund verbringt Ihren gesamten Disney-Urlaub in familiärer Umgebung. Fütterung und gewohnte Abläufe werden genau eingehalten.",
      },
      {
        title: "Besuche & Gassirunden in Ihrer Ferienwohnung",
        text: "Sie wohnen in einer haustierfreundlichen Ferienwohnung in Chessy, Serris, Val d'Europe oder Bussy-Saint-Georges? Wir kommen vorbei, gehen mit Ihrem Hund Gassi, füttern und kuscheln ihn, während Sie in den Parks sind.",
      },
    ],
  },
  comparisonTitle: "Offizielle Hundepension von Disneyland Paris oder La Patte Dorée",
  sections: [
    {
      title: "Warum Familienbetreuung statt der Hundepension im Park?",
      body: "Viele Besucher erfahren erst vor Ort, dass das Animal Care Center von Disneyland Paris eine klassische Hundepension ist: Die Hunde bleiben in Einzelboxen, und das Personal geht nicht mit ihnen Gassi. Die Besitzer müssen den Park tagsüber verlassen, um selbst mit ihrem Hund rauszugehen. Bei La Patte Dorée bleibt Ihr Hund in einem ruhigen Zuhause ohne Zwinger, und wir übernehmen alle Gassirunden.",
      bullets: [
        "Kein Zwinger, keine Box: Ihr Hund entspannt auf dem Sofa unserer Wohnung und geht richtig spazieren",
        "Gassirunden inklusive: Sie bleiben den ganzen Tag in den Parks, ohne mittags hinauszumüssen",
        "Für das Abendfeuerwerk: Mit der 24-Std.-Betreuung (45 €) holen Sie Ihren Hund am nächsten Morgen ab",
        "Fotos und Nachrichten über den Tag, damit die ganze Familie entspannt bleibt",
      ],
    },
    {
      title: "Einfache Anfahrt mit dem Auto (A4) oder der RER A",
      body: "Wir wohnen in Bussy-Saint-Georges (77600), direkt auf dem Weg nach Disneyland Paris. Abgabe und Abholung erfolgen nach kurzer Terminabsprache, damit Sie pünktlich zur Parköffnung kommen.",
      bullets: [
        "Mit dem Auto: 10 Minuten von den Parkplätzen von Disneyland Paris und den Hotels über die Autobahn A4 (Ausfahrt 12, Bussy-Saint-Georges)",
        "Mit dem Zug (RER A): Der Bahnhof Bussy-Saint-Georges liegt nur 2 Stationen (8 Minuten) von Marne-la-Vallée Chessy, dem Bahnhof von Disneyland Paris, entfernt",
        "Praktisch für Gäste in Val d'Europe, Serris, Chessy, Magny-le-Hongre, Coupvray, Bailly-Romainvilliers und Villages Nature Paris",
        "Das Profil jedes Hundes (Gesundheit, Impfungen, Wesen) wird vor der Bestätigung geprüft",
      ],
    },
  ],
  areas: {
    eyebrow: "Einzugsgebiet",
    title: "Nah an allen Disney- und Val-d'Europe-Hotels",
    text: "Von Bussy-Saint-Georges (77600) aus betreuen wir Hunde von Gästen, die im gesamten Gebiet Marne-la-Vallée / Disneyland Paris wohnen.",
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
    title: "Häufige Fragen",
    items: [
      {
        question: "Was unterscheidet La Patte Dorée von der offiziellen Hundepension von Disneyland Paris (Animal Care Center)?",
        answer:
          "In der offiziellen Hundepension bleiben die Hunde in Einzelboxen, und das Personal geht nicht mit ihnen Gassi: Die Besitzer müssen den Park tagsüber verlassen. Bei La Patte Dorée bleibt Ihr Hund in unserer Familienwohnung in Bussy-Saint-Georges, 10 Minuten entfernt, ohne Zwinger, mit Gassirunden und Fotos, während Sie die Parks genießen.",
      },
      {
        question: "Tagesbetreuung (35 €) oder 24-Std.-Betreuung (45 €) für einen ganzen Parktag?",
        answer:
          "Die Tagesbetreuung deckt bis zu 10 Stunden am selben Tag ab. Wenn Sie bis zum Abendfeuerwerk bleiben (oft gegen 22 oder 23 Uhr), wählen Sie die 24-Std.-Betreuung: Ihr Hund verbringt eine ruhige Nacht bei uns, und Sie holen ihn am nächsten Tag ab. Sie wählen Ihre Abgabe- und Abholzeiten. Wir bestätigen sie, sobald wir Ihre Anfrage gesehen haben.",
      },
      {
        question: "Wie weit ist es bis Disneyland Paris und wie komme ich zu Ihnen?",
        answer:
          "Wir sind in Bussy-Saint-Georges (77600), etwa 10 Autominuten von Disneyland Paris und den Hotels von Disney und Val d'Europe über die A4 (Ausfahrt 12). Mit öffentlichen Verkehrsmitteln sind es nur 2 Stationen (8 Minuten) mit der RER A ab dem Bahnhof Marne-la-Vallée Chessy direkt an den Parks.",
      },
      {
        question: "Welche Dokumente braucht mein Hund bei der Einreise aus dem Ausland?",
        answer:
          "Bringen Sie den EU-Heimtierausweis Ihres Hundes mit aktuellen Impfungen mit, einschließlich einer gültigen Tollwutimpfung. Wir prüfen diese Angaben vor der Bestätigung der Buchung.",
      },
      {
        question: "Kommt mein Hund in einen Zwinger oder eine Box?",
        answer:
          "Nie. Die Betreuung ist zu 100 % familiär: Ihr Hund lebt bei uns in unserer 45 m² großen Wohnung, ist das einzige Gasttier der Nacht und geht regelmäßig spazieren. Bei uns leben außerdem zwei an Hunde gewöhnte Katzen, die bei Bedarf einen eigenen Bereich haben.",
      },
      {
        question: "Kann ich meinen Hund früh am Morgen vor Parköffnung bringen?",
        answer:
          "Ja. Bei der Online-Buchung wählen Sie die genauen Abgabe- und Abholzeiten, sodass Sie Ihren Hund vor dem Parkbesuch abgeben können. Wir bestätigen sie, sobald wir Ihre Anfrage gesehen haben.",
      },
      {
        question: "Gehört La Patte Dorée zu Disneyland Paris?",
        answer:
          "Nein. La Patte Dorée ist ein unabhängiger Betreuungsservice für Haustiere in Seine-et-Marne (77), geführt von einer Inhaberin des französischen Sachkundenachweises ACACED, und nicht mit Disneyland Paris verbunden.",
      },
    ],
  },
  finalCta: {
    title: "Bereit für einen entspannten Tag in Disneyland Paris?",
    text: "Wählen Sie online Ihre Termine und Uhrzeiten, legen Sie das Profil Ihres Hundes an und buchen Sie den Aufenthalt ohne Zwinger in wenigen Minuten.",
    button: "Verfügbarkeit prüfen & buchen",
    frenchButton: "🇫🇷 Version française",
  },
  jsonLd: {
    serviceName: "Familiäre Hundebetreuung ohne Zwinger nahe Disneyland Paris",
    serviceDescription:
      "Tagesbetreuung (35 €, bis 10 Std.) und 24-Std.-Familienbetreuung ohne Zwinger (45 €) für Hunde in Bussy-Saint-Georges, 10 Minuten von Disneyland Paris. Gassirunden und Fotos inklusive.",
    serviceType: "Hundebetreuung mit Übernachtung nahe Disneyland Paris",
    dayCareOffer: "Tagesbetreuung für Hunde (bis 10 Stunden)",
    boardingOffer: "24-Stunden-Familienbetreuung für Hunde ohne Zwinger",
    breadcrumbHome: "Startseite",
    breadcrumbPage: "Hundebetreuung nahe Disneyland Paris",
  },
};
