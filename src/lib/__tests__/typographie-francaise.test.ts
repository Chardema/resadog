import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyEnglishSpanishTypography, applyFrenchTypography } from "@/lib/i18n-core";
import { translateFrenchText } from "@/lib/i18n";
import { formatBookingAmount, formatEuroAmount, formatPawCount } from "@/lib/booking-locale-format";
import { EXTENDED_DAY_CARE_LABEL, EXTENDED_DAY_CARE_NOTICE, EXTRA_DURATION, HOUSE_SITTING_DURATION_TIERS } from "@/lib/pricing";

// Espaces insécables écrites « ~ » dans les attentes pour les voir.
const visible = (value: string) => applyFrenchTypography(value).replace(/ /g, "~");
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

describe("typographie française à l'affichage", () => {
  it("met une espace insécable avant « € », y compris dans les phrases écrites avec une espace normale", () => {
    expect(visible(EXTENDED_DAY_CARE_NOTICE)).toBe(
      "Au-delà de 10~h le même jour, la journée passe au tarif 24~h~: 45~€ pour un chien, 35~€ pour un chat."
    );
    expect(visible("Chiot de moins d’un an : +5 € par jour.")).toBe("Chiot de moins d’un an~: +5~€ par jour.");
    expect(visible("9,99€")).toBe("9,99~€");
    // « +{montant} € » : React rend « 5 » et « € par jour. » dans deux nœuds texte.
    expect(visible(" € par jour.")).toBe("~€ par jour.");
    expect(visible("€")).toBe("€");
  });

  it("garde les durées d'un seul tenant : « 24 h », « 10 h 01 », « 30 min »", () => {
    expect(visible("De 10 h 01 à 24 h : ")).toBe("De 10~h~01 à 24~h~: ");
    expect(visible("Toute période de 24 h commencée est due : 24 h 01 compte deux périodes.")).toBe(
      "Toute période de 24~h commencée est due~: 24~h~01 compte deux périodes."
    );
    expect(visible(HOUSE_SITTING_DURATION_TIERS[1].label)).toBe("Plus de 6~h et jusqu’à 10~h");
    expect(visible("pour 60 / 90 / 120 min.")).toBe("pour 60 / 90 / 120~min.");
    expect(visible("Prioritaire au moins 24h avant")).toBe("Prioritaire au moins 24~h avant");
    expect(visible("Ouvert de 6h30 à 22h")).toBe("Ouvert de 6~h~30 à 22~h");
    // Nœuds texte autour d'une expression : « {heures} h {minutes} ».
    expect(visible(" h ")).toBe("~h~");
    expect(visible(" min")).toBe("~min");
  });

  it("écrit « −10 % » avec un vrai signe moins et une espace insécable", () => {
    expect(visible("-10% jusqu’à 20 €")).toBe("−10~% jusqu’à 20~€");
    expect(visible("Offre semaine -15 % : détail")).toBe("Offre semaine −15~%~: détail");
    expect(visible("Remise : -9 €")).toBe("Remise~: −9~€");
  });

  it("ne touche pas au reste du texte et peut être appliquée deux fois", () => {
    for (const text of ["Chat sur demande", "Au-delà", "2026-12-06", "10-20 ans", "Bussy-Saint-Georges", "H2O", "120h", "chiens", "h"]) {
      expect(applyFrenchTypography(text)).toBe(text);
    }
    const once = applyFrenchTypography("Premium donne -10% jusqu’à 20 € et 24h avant, de 10 h 01 à 24 h, 30 min.");
    expect(applyFrenchTypography(once)).toBe(once);
  });

  it("est appliquée par le LanguageProvider à toute la page en français", () => {
    const provider = readSource("src/components/providers/LanguageProvider.tsx");
    expect(provider).toContain("const translateText = translate ?? applyFrenchTypography;");
  });
});

describe("ponctuation française", () => {
  it("rend insécable l'espace déjà écrite avant « ? », « ! », « : » et « ; »", () => {
    expect(visible("Prêt à passer Premium ?")).toBe("Prêt à passer Premium~?");
    expect(visible("Merci ! À bientôt ; bonne journée")).toBe("Merci~! À bientôt~; bonne journée");
    expect(visible("Adresse : 12 rue")).toBe("Adresse~: 12 rue");
    // « {question} ? » : React rend « ? » dans un nœud texte qui commence par l'espace.
    expect(visible(" ?")).toBe("~?");
  });

  it("n'ajoute pas d'espace et ne touche ni aux heures, ni aux URL, ni aux ratios", () => {
    for (const text of ["20:00", "Ouvert 8:30-19:00", "https://www.example.com/a?b=1", "16:9", "Prix: 90", "Quoi?", "Super!", "a;b", "(1:2)"]) {
      expect(applyFrenchTypography(text)).toBe(text);
    }
    const once = applyFrenchTypography("Une question ? Écrivez-nous : contact ! Merci ; à bientôt.");
    expect(applyFrenchTypography(once)).toBe(once);
  });
});

describe("anglais et espagnol", () => {
  const visibleEnEs = (value: string) => applyEnglishSpanishTypography(value).replace(/\u00a0/g, "~");

  it("garde les durées et les montants d'un seul tenant, sans espace avant les deux-points", () => {
    expect(visibleEnEs("De 10 h 01 a 24 h : ")).toBe("De 10~h~01 a 24~h: ");
    expect(visibleEnEs("From 10 h 01 to 24 h, 30 min included")).toBe("From 10~h~01 to 24~h, 30~min included");
    expect(visibleEnEs("60 mín.")).toBe("60~mín.");
    expect(visibleEnEs("Total: 90 €, -15 %")).toBe("Total: 90~€, -15~%");
    // Aucune espace ajoutée : l'anglais garde « €10 », « 10% », « 24h » et « 7:30 pm ».
    for (const text of ["a one-time €10 fee", "-15%", "24h before", "7:30 pm", "Is it ready? Yes!"]) {
      expect(applyEnglishSpanishTypography(text)).toBe(text);
    }
  });

  it("est appliquée par le traducteur EN et ES (durée espagnole de l'étape 1)", () => {
    expect(translateFrenchText("De 10 h 01 à 24 h : ", "es")).not.toMatch(/\d h|h \d| :/);
    expect(translateFrenchText("pour 60 / 90 / 120 min.", "en")).toContain("120\u00a0min");
  });
});

describe("récapitulatif du tunnel en anglais et en espagnol", () => {
  const locales = ["en", "es"] as const;

  it("traduit « Tarif chien » et « Tarif chat », seuls ou avec la tranche de durée", () => {
    const expected = {
      en: { dog: "Dog rate", cat: "Cat rate", tier: "Cat rate · Over 6 and up to 10 hours" },
      es: { dog: "Tarifa perro", cat: "Tarifa gato", tier: "Tarifa gato · Más de 6 y hasta 10~h" },
    };
    for (const locale of locales) {
      expect(translateFrenchText("Tarif chien", locale)).toBe(expected[locale].dog);
      expect(translateFrenchText("Tarif chat", locale)).toBe(expected[locale].cat);
      expect(translateFrenchText(`Tarif chat · ${HOUSE_SITTING_DURATION_TIERS[1].label}`, locale).replace(/\u00a0/g, "~")).toBe(expected[locale].tier);
      expect(translateFrenchText(`Tarif chien · ${EXTENDED_DAY_CARE_LABEL}`, locale)).not.toMatch(/Tarif |journée/);
    }
  });

  it("traduit les autres libellés restés en français ou mal écrits", () => {
    const expected = {
      en: ["Total to pay", "Additional animal", "The code", "With Premium", "Without Premium"],
      es: ["Total a pagar", "Animal adicional", "El código", "Con Premium", "Sin Premium"],
    };
    for (const locale of locales) {
      expect(["Total à payer", "Animal supplémentaire", "Le code", "Avec Premium", "Sans Premium"].map((text) => translateFrenchText(text, locale))).toEqual(expected[locale]);
      for (const summary of [
        `${EXTRA_DURATION.DROP_IN.baseDuration} min au tarif de base, puis +${formatBookingAmount(EXTRA_DURATION.DROP_IN.extraRate, locale)} par tranche de ${EXTRA_DURATION.DROP_IN.increment} min supplémentaire`,
        `${EXTRA_DURATION.DOG_WALKING.baseDuration} min inclus, +${formatBookingAmount(EXTRA_DURATION.DOG_WALKING.extraRate, locale)} par ${EXTRA_DURATION.DOG_WALKING.increment} min supplémentaire`,
      ]) {
        const translated = translateFrenchText(summary, locale);
        expect(translated).not.toMatch(/tarif de base|inclus|supplémentaire/);
        expect(translated).toMatch(/\+\d+\u00a0€/);
      }
    }
  });

  it("écrit les montants comme la barre du total (« 90 € ») et garde la traduction des phrases avec montant", () => {
    for (const locale of locales) {
      expect(formatBookingAmount(90, locale)).toBe("90\u00a0€");
    }
    // Point décimal en anglais, virgule en espagnol (revue Design de c63fdad).
    expect(translateFrenchText(`Avec Premium : ${formatBookingAmount(13.8, "en")} économisés et 26 Pattes.`, "en")).toMatch(/^With Premium: 13\.80\u00a0€ /);
    expect(translateFrenchText(`Avec Premium : ${formatBookingAmount(13.8, "es")} économisés et 26 Pattes.`, "es")).toMatch(/^Con Premium: 13,80\u00a0€ /);
    expect(translateFrenchText(`Avec Premium : ${formatEuroAmount(1121.5, "es")} économisés et ${formatPawCount(2210, "es")} Pattes.`, "es")).toMatch(/^Con Premium: 1121,50\u00a0€ .* 2210 /);
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readSource(file)).join("\n");
    expect(booking).not.toMatch(/formatAmount\([^)]*, true\)/);
  });
});

describe("page Premium", () => {
  const page = readSource("src/app/(site)/concept/page.tsx");

  it("affiche « −10 % » et « 24 h » dans l'offre et la FAQ", () => {
    const offer = page.match(/-10% jusqu’à 20 €/)?.[0];
    const report = page.match(/Prioritaire au moins 24h avant/)?.[0];
    const faq = page.match(/Premium donne [^"]+/)?.[0];
    expect(offer && visible(offer)).toBe("−10~% jusqu’à 20~€");
    expect(report && visible(report)).toBe("Prioritaire au moins 24~h avant");
    expect(faq && visible(faq)).toContain("Premium donne −10~% jusqu’à 20~€ par réservation");
    expect(faq && visible(faq)).toContain("au moins 24~h avant");
  });
});

describe("étape 1 du tunnel", () => {
  it("garde chaque icône avec son prix (« 🐈 55 € » ne se coupe pas)", () => {
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readSource(file)).join("\n");
    expect(booking).toContain('<span className="whitespace-nowrap">🐕 {formatAmount(tier.prices.DOG)}</span>');
    expect(booking).toContain('<span className="whitespace-nowrap">🐈 {formatAmount(tier.prices.CAT)}</span>');
    expect(booking).toMatch(/className="whitespace-nowrap text-orange-700 font-bold">🐕 \{formatAmount\(displayPrice\.dogPrice\)\}/);
    expect(booking).toMatch(/className="whitespace-nowrap text-blue-600 font-bold">\s*🐈 \{displayPrice\.catRequestOnly/);
  });
});
