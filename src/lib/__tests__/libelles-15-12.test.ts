import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import { HOUSE_SITTING_DURATION_TIERS, getServiceDisplayPrice } from "@/lib/pricing";
import { formatGoogleRatingLabel, formatGoogleReviewsLine, GOOGLE_REVIEW_COUNT } from "@/lib/rating-format";

// Lot de libellés du 15/12/2026 : prix de la garde à domicile (T6), ligne des
// avis Google (T7) et corrections de traduction. Textes décidés par Christopher,
// relus par Traduction (lot-libelles-15-12-traductions.md).

// Le traducteur pose une espace insécable avant « € » : on compare avec des espaces simples.
const tr = (value: string, locale: Locale) => translateFrenchText(value, locale).replace(/ /g, " ");
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

describe("T6 : prix de la garde à domicile", () => {
  it("traduit les deux segments en EN, ES, DE", () => {
    expect(tr("Dès 40 € / jour (chat)", "en")).toBe("From 40 € / day (cat)");
    expect(tr("45 € (chien)", "en")).toBe("45 € (dog)");
    expect(tr("Dès 40 € / jour (chat)", "es")).toBe("Desde 40 € / día (gato)");
    expect(tr("45 € (chien)", "es")).toBe("45 € (perro)");
    expect(tr("Dès 40 € / jour (chat)", "de")).toBe("Ab 40 € / Tag (Katze)");
    expect(tr("45 € (chien)", "de")).toBe("45 € (Hund)");
  });

  it("garde les montants du texte alignés sur pricing.ts (tarif jusqu'à 6 h)", () => {
    const { catPrice, dogPrice } = getServiceDisplayPrice("HOUSE_SITTING");
    expect(catPrice).toBe(40);
    expect(dogPrice).toBe(45);
    expect(HOUSE_SITTING_DURATION_TIERS[0].prices).toEqual({ DOG: dogPrice, CAT: catPrice });
    const home = readSource("src/components/home/HomePageClient.tsx");
    expect(home).toContain(`Dès ${catPrice} € / jour (chat)`);
    expect(home).toContain(`${dogPrice} € (chien)`);
    expect(home).not.toMatch(/Dès 40 € \/ jour\s*</);
  });
});

describe("T7 : ligne des avis Google", () => {
  it("produit la ligne sous la note dans les quatre langues", () => {
    expect(GOOGLE_REVIEW_COUNT).toBe(30);
    expect(formatGoogleReviewsLine("fr")).toBe("sur Google · 30 avis");
    expect(formatGoogleReviewsLine("en")).toBe("on Google · 30 reviews");
    expect(formatGoogleReviewsLine("es")).toBe("en Google · 30 opiniones");
    expect(formatGoogleReviewsLine("de")).toBe("auf Google · 30 Bewertungen");
  });

  it("produit l'étiquette du lecteur d'écran dans les quatre langues", () => {
    expect(formatGoogleRatingLabel(5, "fr")).toBe("5,0 sur 5 sur Google, 30 avis");
    expect(formatGoogleRatingLabel(5, "en")).toBe("5.0 out of 5 on Google, 30 reviews");
    expect(formatGoogleRatingLabel(5, "es")).toBe("5,0 sobre 5 en Google, 30 opiniones");
    expect(formatGoogleRatingLabel(5, "de")).toBe("5,0 von 5 auf Google, 30 Bewertungen");
  });

  it("n'a plus d'étiquette « Google Maps » au-dessus de la note ni de « avis vérifiés »", () => {
    const reviews = readSource("src/components/home/ReviewsSection.tsx");
    expect(reviews).not.toContain("avis vérifiés");
    expect(reviews).not.toContain("verifiedReviewCount");
    expect(reviews).not.toContain('data-no-translate className="text-sm font-semibold text-gray-700">Google Maps');
  });
});

describe("Corrections de traduction du lot", () => {
  const cases: Array<[string, Record<"en" | "es" | "de", string>]> = [
    [
      "Remboursement intégral (ou libération de l'empreinte bancaire).",
      {
        en: "Full refund (or release of the bank authorisation).",
        es: "Reembolso completo (o liberación de la autorización bancaria).",
        de: "Volle Erstattung (oder Freigabe der Zahlungsautorisierung).",
      },
    ],
    [
      "remboursement intégral ou libération de l’autorisation bancaire.",
      {
        en: "full refund or release of the bank authorisation.",
        es: "reembolso completo o liberación de la autorización bancaria.",
        de: "volle Rückerstattung oder Freigabe der Bankautorisierung.",
      },
    ],
    [
      "Historique des transactions et empreinte bancaire (gérés de manière sécurisée par Stripe, nous ne stockons pas vos numéros de carte complets).",
      {
        en: "Transaction history and bank authorisation (managed securely by Stripe; we do not store your full card numbers).",
        es: "Historial de transacciones y autorización bancaria (gestionados de forma segura por Stripe; no almacenamos los números completos de su tarjeta).",
        de: "Zahlungsverlauf und Zahlungsautorisierung (sicher von Stripe verwaltet; wir speichern keine vollständigen Kartennummern).",
      },
    ],
    [
      "5. Durées de conservation",
      { en: "5. Retention periods", es: "5. Plazos de conservación", de: "5. Aufbewahrungsfristen" },
    ],
    ["7. Vos droits", { en: "7. Your rights", es: "7. Sus derechos", de: "7. Ihre Rechte" }],
    ["5. Vos Droits", { en: "5. Your Rights", es: "5. Sus derechos", de: "5. Ihre Rechte" }],
    [
      "8. Données personnelles et services tiers",
      {
        en: "8. Personal data and third-party services",
        es: "8. Datos personales y servicios de terceros",
        de: "8. Personenbezogene Daten und Drittdienste",
      },
    ],
  ];

  for (const [key, expected] of cases) {
    for (const locale of ["en", "es", "de"] as const) {
      it(`${locale} : ${key.slice(0, 50)}`, () => {
        expect(tr(key, locale)).toBe(expected[locale]);
      });
    }
  }

  it("CGV art. 2 : l'autorisation bancaire n'est plus « requise » ni « prise » (EN, ES)", () => {
    const key =
      "est soumise à validation, notamment selon les disponibilités, le lieu de la prestation, le profil de l’animal et sa compatibilité avec les conditions d’accueil. Une autorisation bancaire est prise au moment de la réservation via Stripe. Le débit est effectué uniquement après confirmation de la disponibilité, en principe sous 48 heures.";
    expect(tr(key, "en")).toContain("A bank authorisation is made at the time of booking via Stripe.");
    expect(tr(key, "en")).not.toContain("authorization");
    expect(tr(key, "es")).toContain("En el momento de la reserva se realiza una autorización bancaria a través de Stripe.");
    expect(tr(key, "es")).not.toContain("Se requiere");
  });

  it("variante « Toute réservation effectuée… » : EN et ES corrigés", () => {
    const key =
      "Toute réservation effectuée sur La Patte Dorée est soumise à validation. Une empreinte bancaire est prise au moment de la réservation via notre partenaire Stripe. Le débit est effectué uniquement après confirmation de la disponibilité par nos soins (sous 48h).";
    expect(tr(key, "en")).toBe(
      "Any reservation made on La Patte Dorée is subject to validation. A bank authorisation is made at the time of booking via our partner Stripe. The debit is only made after we have confirmed availability (within 48 hours).",
    );
    expect(tr(key, "es")).toBe(
      "Cualquier reserva realizada en La Patte Dorée está sujeta a validación. En el momento de la reserva se realiza una autorización bancaria a través de nuestro socio Stripe. El cargo solo se realiza una vez que hayamos confirmado la disponibilidad (en un plazo de 48 horas).",
    );
  });
});
