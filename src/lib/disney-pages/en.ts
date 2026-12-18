import type { DisneyPageContent } from "@/lib/disney-pages/types";

// Version anglaise (contenu repris de l'ancienne page, inchangé sauf la
// précision sur les retours après le spectacle nocturne).
export const englishDisneyPage: DisneyPageContent = {
  locale: "en",
  bookingLocale: "en",
  metadata: {
    // 51 caractères : la version précédente (73) était tronquée dans Google.
    title: "Dog Boarding Near Disneyland Paris | La Patte Dorée",
    description:
      "Looking for a cage-free alternative to the Disneyland Paris kennel? Family dog daycare (35 €/10h) & 24h boarding (45 €) 10 mins from the parks. Walks included.",
    keywords: [
      "dog boarding Disneyland Paris",
      "Disneyland Paris kennel alternative",
      "dog daycare near Disneyland Paris",
      "Disneyland Paris pet care center alternative",
      "Disneyland Paris Animal Care Center alternative",
      "dog sitter Disneyland Paris",
      "overnight dog boarding near Disneyland Paris",
    ],
  },
  hero: {
    credentialBadge: "ACACED Certificate of Knowledge",
    locationBadge: "Bussy-Saint-Georges · RER A (8 mins) · A4 Exit 12 (10 mins)",
    eyebrow: "Dog Boarding & Daycare · 10 mins from Disneyland Paris",
    title: "Cage-Free Dog Boarding & Daycare Near Disneyland Paris",
    lead: [
      "Visiting Disneyland Paris for the day or staying at a nearby hotel? Treat your dog to a cosy, stress-free stay in a real family home while you enjoy the parks. Located in ",
      { strong: "Bussy-Saint-Georges" },
      ", just ",
      { strong: "2 RER A train stops (8 minutes)" },
      " or a ",
      { strong: "10-minute drive" },
      " from Disneyland Paris, ",
      { strong: "La Patte Dorée" },
      " offers cage-free family care, real walks, and photo updates throughout the day.",
    ],
    primaryCta: "Check Availability & Book Online",
    pricingCta: "View Full Pricing",
    frenchVersion: "Voir cette page en français",
    disclaimer:
      "Independent pet care service run by a holder of the ACACED certificate of knowledge. Not affiliated with Disneyland Paris.",
    photo: {
      badge: "Real family home · Zero cages",
      caption: "Peaceful rest in a real family living room, 10 mins from Disneyland Paris",
      alt: "Cavalier King Charles Spaniel sleeping peacefully in an armchair at La Patte Dorée near Disneyland Paris",
    },
    photoLocation: "Bussy-Saint-Georges (77600)",
  },
  languageVersionsLabel: "This page in other languages",
  sidebar: {
    title: "La Patte Dorée",
    subtitle: "Family Dog Care · 10 mins from the Parks",
    prices: [
      { label: "Dog Day Care (up to 10 hrs)", value: "35 €", note: "Ideal for a daytime park visit" },
      { label: "24-Hour Family Boarding (overnight)", value: "45 € / 24h", note: "Ideal for late fireworks or hotel stays" },
      { label: "Puppy Surcharge (< 1 year old)", value: "+5 € / day or 24h" },
      { label: "Long Stay Discount (from 14 periods)", value: "-10% automatic" },
      { label: "30-Min Dog Walk / Drop-In Visit", value: "15 € – 16 €" },
    ],
    clockTitle: "Fair 24-hour clock:",
    clockText:
      "For overnight boarding, your 24-hour period starts at drop-off time: crossing midnight never triggers an extra day's charge. Final price is calculated online before you confirm.",
    ratesLink: "View full rates & terms",
  },
  proofPoints: [
    "100% Cage-Free Family Apartment · One Pet per Night",
    "2 RER A Stops (8 mins) or 10-Min Drive from Disneyland Paris",
    "Daily Walks Included & Photo Updates Sent to Your Phone",
    "Pet Sitter Holding the ACACED Certificate of Knowledge & Secure Stripe Booking",
  ],
  gallery: {
    eyebrow: "Real Photos · 100% Cage-Free Family Home",
    title: "See Where Your Dog Stays While You Visit Disneyland Paris",
    text: "Authentic photos of our guests in Bussy-Saint-Georges: real outdoor walks and peaceful indoor rest without cages.",
    photos: [
      {
        badge: "Outdoor walks",
        caption: "Golden Retriever on a sunny walk",
        alt: "Golden Retriever on a sunny walk with La Patte Dorée near Disneyland Paris",
      },
      {
        badge: "Daily walks",
        caption: "Real outdoor nature walks included in your dog's stay",
        alt: "Daily outdoor nature walk with a dog boarded at La Patte Dorée near Disneyland Paris",
      },
      {
        badge: "Cage-free home",
        caption: "Calm indoor rest at home, never in a kennel run or cage",
        alt: "Dog resting calmly indoors in a cage-free family home at La Patte Dorée",
      },
    ],
  },
  services: {
    eyebrow: "Flexible Care Options",
    title: "The Warm Alternative to the Disneyland Paris Kennel",
    text: "Whether you are visiting Disneyland Park and Walt Disney Studios for a single day or spending a week at a Val d'Europe or Disney hotel where pets aren't allowed, we match your schedule so you never have to rush back mid-day.",
    items: [
      {
        title: "Dog Day Care: 35 € (Up to 10 Hours)",
        text: "Drop your dog off in the morning before rope drop and pick them up in the evening (up to 10 hours total). Includes walks, playtime, rest inside our home, and photo updates.",
      },
      {
        title: "24-Hour Family Boarding: 45 € (10h to 24h, Overnight Included)",
        text: "Staying for the night-time fireworks show or sleeping at a nearby hotel? For 45 € per rolling 24-hour period, your dog enjoys a full day of care plus a peaceful night indoors with us, or a late pick-up without stress.",
      },
      {
        title: "Multi-Day Holiday Boarding",
        text: "Travelling from the UK, Ireland, Belgium, the Netherlands, or across Europe? Leave your dog in a loving home environment for your entire Disney holiday, with daily routines and feeding instructions strictly followed.",
      },
      {
        title: "Hotel & Rental Drop-In Visits / Walks",
        text: "Staying in a pet-friendly Airbnb or aparthotel in Chessy, Serris, Val d'Europe, or Bussy-Saint-Georges? We can visit your accommodation for walks, feeding, and cuddles while you're at the parks.",
      },
    ],
  },
  comparisonTitle: "Official Disneyland Paris kennel vs La Patte Dorée",
  sections: [
    {
      title: "Why Pet Owners Choose La Patte Dorée Over the Official Park Kennel",
      body: "Many international visitors don't realise until they arrive that the official Disneyland Paris Animal Care Center is a traditional kennel: dogs are kept in individual cages, and cast members do not walk the dogs (owners are expected to leave the parks during the day to walk their pet themselves). At La Patte Dorée, your dog stays in a calm, cage-free home and we handle every walk for you.",
      bullets: [
        "No cages, no concrete runs: your dog relaxes on the sofa in our apartment and enjoys real walks",
        "Walks are included: stay inside the parks all day without having to leave at lunchtime",
        "Stay for the evening fireworks: our 45 € / 24h boarding lets you enjoy the night show or pick up the next morning",
        "Regular photo and message updates so your whole family can enjoy the rides worry-free",
      ],
    },
    {
      title: "Easy Drop-Off by Car (A4 Motorway) or RER A Train",
      body: "Our home is located in Bussy-Saint-Georges (77600), right on the main route to Disneyland Paris. Drop-off and pick-up are arranged by appointment to make your park morning smooth and fast.",
      bullets: [
        "By Car: 10 minutes from the Disneyland Paris car parks and Disney hotels via the A4 motorway (Exit 12, Bussy-Saint-Georges)",
        "By Train (RER A): Bussy-Saint-Georges station is just 2 stops (8 minutes) from Marne-la-Vallée Chessy (Disneyland Paris train station)",
        "Convenient for guests staying in Val d'Europe, Serris, Chessy, Magny-le-Hongre, Coupvray, Bailly-Romainvilliers, and Villages Nature Paris",
        "Every dog's profile (health, vaccination record, temperament) is reviewed before confirmation for everyone's safety",
      ],
    },
  ],
  areas: {
    eyebrow: "Areas Served",
    title: "Convenient for All Disney & Val d'Europe Hotels",
    text: "Located in Bussy-Saint-Georges (77600), we welcome dogs from visitors staying across the entire Marne-la-Vallée / Disneyland Paris resort area.",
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
    title: "Frequently Asked Questions",
    items: [
      {
        question: "How is La Patte Dorée different from the Disneyland Paris Animal Care Center (kennel)?",
        answer:
          "At the official Disneyland Paris Animal Care Center, dogs stay in individual kennel cages and staff do not walk them: owners must leave the parks during the day to walk their dogs themselves. At La Patte Dorée, your dog stays in our family apartment in Bussy-Saint-Georges (10 minutes away) with zero cages, real walks included, and photo updates sent to you while you enjoy the parks.",
      },
      {
        question: "Should I book Day Care (35 €) or 24-Hour Boarding (45 €) for a full park day?",
        answer:
          "Day Care (35 €) covers up to 10 hours on the same day. A full day at Disneyland Paris, from morning opening to the night-time fireworks show (often around 10 or 11pm), usually lasts longer, so most park visitors choose our 24-Hour Family Boarding (45 €): your dog spends a quiet night with us and you pick them up the next day. You choose your drop-off and pick-up times. We confirm them once we have reviewed your request.",
      },
      {
        question: "How far are you from Disneyland Paris and how do I get there?",
        answer:
          "We are located in Bussy-Saint-Georges (77600), just a 10-minute drive from Disneyland Paris and the Disney/Val d'Europe hotels via the A4 motorway (Exit 12). By public transport, we are just 2 stops (8 minutes) on the RER A train from Marne-la-Vallée Chessy station (right at the park gates).",
      },
      {
        question: "Will my dog be kept in a cage or crate?",
        answer:
          "Never. We provide 100% cage-free family boarding. Your dog lives indoors with us as part of the family, in our 45 m² apartment where they are the only overnight guest, with regular walks. Two dog-friendly cats also live with us and have their own separate space whenever needed.",
      },
      {
        question: "Can I drop my dog off early before the parks open?",
        answer:
          "Yes! When you book online, you select your exact arrival and departure times so you can drop your dog off before heading to the park entrance.",
      },
      {
        question: "What do I need to bring for my dog's stay?",
        answer:
          "Please bring your dog's usual food (to avoid upset stomachs), leash, collar or harness, up-to-date vaccination/health record (or EU Pet Passport / Animal Health Certificate for UK & international travellers), and a familiar blanket or toy if you like.",
      },
      {
        question: "Is La Patte Dorée affiliated with Disneyland Paris?",
        answer:
          "No. La Patte Dorée is an independent pet sitting and boarding service located in Seine-et-Marne (77), run by a holder of the ACACED certificate of knowledge, with no affiliation with Disneyland Paris.",
      },
    ],
  },
  offerFaqs: {
    // Weekday offer (offer 1): listed only while the offer is live.
    WEEKDAY: {
      question: "Is there a weekday boarding offer?",
      answer:
        "Yes. A 24-hour period starting Monday to Thursday costs 38.25 € instead of 45 € for a dog (cat: 29.75 €, puppy: 42.50 €). The offer does not apply during Paris-area (zone C) school holidays or on public holidays. It cannot be combined with another discount: the better one is applied.",
    },
    // First online booking (offer 2): listed only while the offer is live.
    FIRST_BOOKING: {
      question: "Is there a discount on the first booking?",
      answer:
        "Yes: 10% off your first boarding booking made online. You need an account with a verified email address and no previous booking, including on another account with the same email or phone number. We check this once you sign in. The discount applies to the price before discounts and cannot be combined with any other: you keep the best one.",
    },
    // Day-care pack (offer 3): listed only while the offer is live.
    DAY_PACK: {
      question: "Is there a multi-day dog day care package?",
      answer:
        "Yes: 5 consecutive days of day care cost 150 € for a dog instead of 175 € (puppy: 175 € instead of 200 €). The 5 days are booked in one go, with the same hours, up to 10 hours a day. Extra days are charged at the usual rate. The booking is cancelled as a whole, under the usual terms: a single day cannot be cancelled or moved. This package cannot be combined with another offer.",
    },
  },
  finalCta: {
    title: "Ready to enjoy Disneyland Paris worry-free?",
    text: "Select your dates and times online, create your dog's profile, and book your cage-free stay in minutes.",
    button: "Check Availability & Book",
    frenchButton: "🇫🇷 Version française",
  },
  jsonLd: {
    serviceName: "Cage-Free Dog Boarding & Daycare Near Disneyland Paris",
    serviceDescription:
      "Cage-free family dog daycare (35 € up to 10h) and 24-hour dog boarding (45 €) in Bussy-Saint-Georges, 10 minutes from Disneyland Paris. Walks and photo updates included.",
    serviceType: "Dog Boarding and Daycare near Disneyland Paris",
    dayCareOffer: "Dog Day Care (up to 10 hours)",
    boardingOffer: "24-Hour Cage-Free Family Dog Boarding",
    breadcrumbHome: "Home",
    breadcrumbPage: "Dog Boarding & Daycare Near Disneyland Paris",
  },
};
