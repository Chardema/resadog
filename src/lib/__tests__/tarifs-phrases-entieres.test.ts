import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatEuroAmount } from "@/lib/booking-locale-format";
import { supportedLocales, type Locale } from "@/lib/i18n-core";
import {
  CAT_24_HOUR_RATE,
  DOG_24_HOUR_RATE,
  DOG_DAY_CARE_RATE,
  EXTRA_DURATION,
  getServiceDisplayPrice,
} from "@/lib/pricing";
import { PREMIUM_SUBSCRIPTION } from "@/lib/subscription-pricing";
import {
  getPricingSentence,
  getPricingSentenceValues,
  type PricingSentenceName,
  type PricingSentenceValues,
} from "@/lib/tarifs-sentences";

// Phrases de prix de /tarifs écrites en entier dans chaque langue
// (« tarifs-phrases-en-morceaux.md ») : page rendue côté serveur avec la
// langue choisie par le LanguageProvider (simulé), puis lecture des cinq
// éléments data-no-translate de ces phrases.
let locale: Locale = "fr";
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale, t: (text: string) => text }),
}));
vi.mock("next/link", async () => {
  const react = await import("react");
  return {
    default: ({ href, children, className }: { href: string; children?: ReactNode; className?: string }) =>
      react.createElement("a", { href, className }, children),
  };
});
vi.mock("next/image", async () => {
  const react = await import("react");
  return { default: ({ alt }: { alt: string }) => react.createElement("img", { alt }) };
});

const NAMES: PricingSentenceName[] = ["dogDayCare", "catDayCare", "catDropIn", "dogWalking", "premium"];
const flat = (text: string) => text.replace(/ /g, " ");
const stripTags = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

async function renderSentences(pageLocale: Locale) {
  locale = pageLocale;
  const { default: PricingPage } = await import("@/app/(site)/tarifs/page");
  const html = renderToStaticMarkup(createElement(PricingPage));
  // Les cinq phrases, dans l'ordre de la page : <p>/<li> data-no-translate
  // (les montants seuls sont des <span data-no-translate>).
  const blocks = [...html.matchAll(/<(p|li)\b[^>]*data-no-translate="true"[^>]*>([\s\S]*?)<\/\1>/g)].map((match) => ({
    html: match[2],
    text: stripTags(match[2]),
  }));
  expect(blocks.map((block) => block.text)).toHaveLength(NAMES.length);
  return { html, sentences: Object.fromEntries(NAMES.map((name, index) => [name, blocks[index]])) as Record<PricingSentenceName, { html: string; text: string }> };
}

const EXPECTED: Record<Locale, Record<PricingSentenceName, string>> = {
  fr: {
    premium: "Premium : 9,99 € par mois, engagement initial de trois mois (29,97 € au total), puis renouvellement mensuel sans engagement ; −10 % jusqu’à 20 € par réservation.",
    catDropIn: "Tarif de départ pour 30 minutes, puis 8 € par tranche supplémentaire de 30 minutes commencée.",
    dogWalking: "Chien : 15 € les 30 premières minutes, puis 7 € par tranche supplémentaire de 30 minutes commencée. Promenade de chat : sur demande.",
    dogDayCare: "Jusqu’à 10 h le même jour : 35 €. De 10 h 01 à 24 h : 45 €. À 24 h 01, une deuxième période commence, soit 90 €.",
    catDayCare: "Jusqu’à 10 h le même jour : 30 €. De 10 h 01 à 24 h : 35 €.",
  },
  en: {
    premium: "Premium: 9.99 € per month, initial commitment of three months (29.97 € in total), then monthly renewal with no commitment; −10% up to 20 € per booking.",
    catDropIn: "Starting price for 30 minutes, then 8 € for each additional 30 minutes started.",
    dogWalking: "Dog: 15 € for the first 30 minutes, then 7 € for each additional 30 minutes started. Cat walks: on request.",
    dogDayCare: "Up to 10 hours on the same day: 35 €. From 10 hours 1 minute to 24 hours: 45 €. At 24 hours 1 minute, a second period starts, for a total of 90 €.",
    catDayCare: "Up to 10 hours on the same day: 30 €. From 10 hours 1 minute to 24 hours: 35 €.",
  },
  es: {
    premium: "Premium: 9,99 € al mes, compromiso inicial de tres meses (29,97 € en total), después renovación mensual sin compromiso; −10 % hasta 20 € por reserva.",
    catDropIn: "Precio inicial para 30 minutos, después 8 € por cada tramo adicional de 30 minutos iniciado.",
    dogWalking: "Perro: 15 € los primeros 30 minutos, después 7 € por cada tramo adicional de 30 minutos iniciado. Paseo de gatos: bajo petición.",
    dogDayCare: "Hasta 10 h el mismo día: 35 €. De 10 h 01 a 24 h: 45 €. A las 24 h 01 comienza un segundo periodo, con un total de 90 €.",
    catDayCare: "Hasta 10 h el mismo día: 30 €. De 10 h 01 a 24 h: 35 €.",
  },
  // Textes du relecteur (6/12), Premium dans sa forme longue.
  de: {
    premium: "Premium: 9,99 € pro Monat, Mindestlaufzeit von drei Monaten (insgesamt 29,97 €), danach monatliche Verlängerung ohne weitere Bindung; Rabatt −10 %, höchstens 20 € pro Buchung.",
    catDropIn: "Startpreis für 30 Minuten, danach 8 € je weitere angefangene 30 Minuten.",
    dogWalking: "Hund: 15 € für die ersten 30 Minuten, danach 7 € je weitere angefangene 30 Minuten. Katze: Spaziergang auf Anfrage.",
    dogDayCare: "Bis 10 Std. am selben Tag: 35 €. Von 10 Std. 01 Min. bis 24 Std.: 45 €. Ab 24 Std. 01 Min. beginnt ein zweiter Zeitraum: insgesamt 90 €.",
    catDayCare: "Bis 10 Std. am selben Tag: 30 €. Von 10 Std. 01 Min. bis 24 Std.: 35 €.",
  },
};

beforeEach(() => {
  locale = "fr";
});

describe("/tarifs : cinq phrases de prix entières dans les quatre langues", () => {
  for (const pageLocale of supportedLocales) {
    it(`${pageLocale} : texte rendu de chaque phrase`, async () => {
      const { sentences } = await renderSentences(pageLocale);
      for (const name of NAMES) expect(flat(sentences[name].text), `${pageLocale} ${name}`).toBe(EXPECTED[pageLocale][name]);
      // « Premium » en gras, au début de la phrase.
      expect(sentences.premium.html.startsWith("<strong>Premium</strong>")).toBe(true);
      // Une seule pièce : aucun montant <Price> au milieu de la phrase.
      for (const name of NAMES) expect(sentences[name].html, `${pageLocale} ${name}`).not.toContain("<span");
    });
  }

  it("le français ne change pas, sauf « −10 % » (vrai signe moins, insécable)", async () => {
    // Texte relevé avant la modification (production, 6/12), typographie
    // française du LanguageProvider comprise.
    const before = {
      premium: "Premium : 9,99 € par mois, engagement initial de trois mois (29,97 € au total), puis renouvellement mensuel sans engagement ; −10 % jusqu’à 20 € par réservation.",
      catDropIn: "Tarif de départ pour 30 minutes, puis 8 € par tranche supplémentaire de 30 minutes commencée.",
      dogWalking: "Chien : 15 € les 30 premières minutes, puis 7 € par tranche supplémentaire de 30 minutes commencée. Promenade de chat : sur demande.",
      dogDayCare: "Jusqu’à 10 h le même jour : 35 €. De 10 h 01 à 24 h : 45 €. À 24 h 01, une deuxième période commence, soit 90 €.",
      catDayCare: "Jusqu’à 10 h le même jour : 30 €. De 10 h 01 à 24 h : 35 €.",
    };
    const { sentences } = await renderSentences("fr");
    for (const name of NAMES) expect(flat(sentences[name].text)).toBe(before[name]);
    expect(sentences.premium.text).toContain("−10 % jusqu’à 20 €");
    expect(sentences.premium.text).not.toMatch(/-\d/);
  });

  it("insécables : avant « € », dans « −10 % », avant « Std. » et « Min. », après « höchstens » et « Ab »", async () => {
    for (const pageLocale of supportedLocales) {
      const { sentences } = await renderSentences(pageLocale);
      for (const name of NAMES) {
        const text = sentences[name].text;
        expect(text, `${pageLocale} ${name}`).not.toMatch(/[  ]€/);
        expect(text, `${pageLocale} ${name}`).toMatch(/\d €/);
      }
    }
    const { sentences } = await renderSentences("de");
    expect(sentences.premium.text).toContain("Rabatt −10 %, höchstens 20 € pro Buchung.");
    expect(sentences.premium.text).toContain("9,99 € pro Monat");
    expect(sentences.premium.text).toContain("(insgesamt 29,97 €)");
    expect(sentences.dogDayCare.text).toContain("Bis 10 Std. am selben Tag");
    expect(sentences.dogDayCare.text).toContain("Von 10 Std. 01 Min. bis 24 Std.:");
    expect(sentences.dogDayCare.text).toContain("Ab 24 Std. 01 Min. beginnt");
    const es = (await renderSentences("es")).sentences;
    expect(es.premium.text).toContain("−10 % hasta");
  });

  it("allemand : plus de « also », « Tranche », « gesamt € », « bis zu » ni « -10 % »", async () => {
    const { sentences } = await renderSentences("de");
    for (const name of NAMES) {
      const text = flat(sentences[name].text);
      expect(text, name).not.toMatch(/\balso\b/i);
      expect(text, name).not.toContain("Tranche");
      expect(text, name).not.toMatch(/gesamt €/);
      expect(text, name).not.toContain("bis zu");
      expect(text, name).not.toMatch(/-\s?10\s?%/);
      expect(text, name).not.toContain("Periode");
      expect(text, name).not.toContain("Katze Spaziergang");
    }
  });

  it("anglais : montants à point décimal, aucun « 9,99 € »", async () => {
    const { sentences } = await renderSentences("en");
    expect(sentences.premium.text).toContain("9.99 €");
    expect(sentences.premium.text).toContain("29.97 € in total");
    for (const name of NAMES) expect(sentences[name].text, name).not.toMatch(/\d,\d{2}/);
  });
});

describe("/tarifs : chaque montant et chaque durée viennent des constantes", () => {
  it("valeurs lues dans les constantes de prix", () => {
    const values = getPricingSentenceValues();
    expect(values).toMatchObject({
      premiumMonthlyPrice: PREMIUM_SUBSCRIPTION.monthlyPrice,
      premiumCommitmentMonths: PREMIUM_SUBSCRIPTION.minimumCommitmentMonths,
      premiumCommitmentTotal: PREMIUM_SUBSCRIPTION.minimumCommitmentTotal,
      premiumDiscountPercent: PREMIUM_SUBSCRIPTION.discountRate * 100,
      premiumMaximumDiscount: PREMIUM_SUBSCRIPTION.maximumDiscountPerBooking,
      dropInExtraRate: EXTRA_DURATION.DROP_IN.extraRate,
      dropInIncrementMinutes: EXTRA_DURATION.DROP_IN.increment,
      walkingDogPrice: getServiceDisplayPrice("DOG_WALKING").dogPrice,
      walkingExtraRate: EXTRA_DURATION.DOG_WALKING.extraRate,
      walkingIncrementMinutes: EXTRA_DURATION.DOG_WALKING.increment,
      dogDayCarePrice: DOG_DAY_CARE_RATE,
      dog24HourPrice: DOG_24_HOUR_RATE,
      catDayCarePrice: getServiceDisplayPrice("DAY_CARE").catPrice,
      cat24HourPrice: CAT_24_HOUR_RATE,
    });
  });

  it("montants rendus = constantes passées par formatEuroAmount, dans chaque langue", async () => {
    for (const pageLocale of supportedLocales) {
      const { sentences } = await renderSentences(pageLocale);
      const euro = (amount: number) => formatEuroAmount(amount, pageLocale);
      const amounts = (text: string) => text.match(/[\d.,]+ €/g);
      expect(amounts(sentences.premium.text)).toEqual([
        euro(PREMIUM_SUBSCRIPTION.monthlyPrice),
        euro(PREMIUM_SUBSCRIPTION.minimumCommitmentTotal),
        euro(PREMIUM_SUBSCRIPTION.maximumDiscountPerBooking),
      ]);
      expect(amounts(sentences.catDropIn.text)).toEqual([euro(EXTRA_DURATION.DROP_IN.extraRate)]);
      expect(amounts(sentences.dogWalking.text)).toEqual([
        euro(getServiceDisplayPrice("DOG_WALKING").dogPrice),
        euro(EXTRA_DURATION.DOG_WALKING.extraRate),
      ]);
      expect(amounts(sentences.dogDayCare.text)).toEqual([euro(DOG_DAY_CARE_RATE), euro(DOG_24_HOUR_RATE), euro(DOG_24_HOUR_RATE * 2)]);
      expect(amounts(sentences.catDayCare.text)).toEqual([euro(getServiceDisplayPrice("DAY_CARE").catPrice), euro(CAT_24_HOUR_RATE)]);
    }
  });

  it("une autre grille change chaque montant et chaque durée affichés", () => {
    const changed: PricingSentenceValues = {
      premiumMonthlyPrice: 12.5,
      premiumCommitmentMonths: 6,
      premiumCommitmentTotal: 75,
      premiumDiscountPercent: 15,
      premiumMaximumDiscount: 25,
      dropInBaseMinutes: 45,
      dropInExtraRate: 9.5,
      dropInIncrementMinutes: 15,
      walkingDogPrice: 17,
      walkingBaseMinutes: 40,
      walkingExtraRate: 6,
      walkingIncrementMinutes: 20,
      dayCareMaxMinutes: 11 * 60,
      carePeriodMinutes: 24 * 60,
      dogDayCarePrice: 38,
      dog24HourPrice: 48,
      catDayCarePrice: 31,
      cat24HourPrice: 36,
    };
    const text = (name: PricingSentenceName, pageLocale: Locale) => flat(getPricingSentence(name, pageLocale, changed).text);
    expect(text("premium", "fr")).toBe(" : 12,50 € par mois, engagement initial de six mois (75 € au total), puis renouvellement mensuel sans engagement ; −15 % jusqu’à 25 € par réservation.");
    expect(text("premium", "en")).toBe(": 12.50 € per month, initial commitment of six months (75 € in total), then monthly renewal with no commitment; −15% up to 25 € per booking.");
    expect(text("premium", "es")).toBe(": 12,50 € al mes, compromiso inicial de seis meses (75 € en total), después renovación mensual sin compromiso; −15 % hasta 25 € por reserva.");
    expect(text("premium", "de")).toBe(": 12,50 € pro Monat, Mindestlaufzeit von sechs Monaten (insgesamt 75 €), danach monatliche Verlängerung ohne weitere Bindung; Rabatt −15 %, höchstens 25 € pro Buchung.");
    expect(text("catDropIn", "de")).toBe("Startpreis für 45 Minuten, danach 9,50 € je weitere angefangene 15 Minuten.");
    expect(text("catDropIn", "en")).toBe("Starting price for 45 minutes, then 9.50 € for each additional 15 minutes started.");
    expect(text("dogWalking", "fr")).toBe("Chien : 17 € les 40 premières minutes, puis 6 € par tranche supplémentaire de 20 minutes commencée. Promenade de chat : sur demande.");
    expect(text("dogWalking", "es")).toBe("Perro: 17 € los primeros 40 minutos, después 6 € por cada tramo adicional de 20 minutos iniciado. Paseo de gatos: bajo petición.");
    expect(text("dogDayCare", "de")).toBe("Bis 11 Std. am selben Tag: 38 €. Von 11 Std. 01 Min. bis 24 Std.: 48 €. Ab 24 Std. 01 Min. beginnt ein zweiter Zeitraum: insgesamt 96 €.");
    expect(text("dogDayCare", "en")).toBe("Up to 11 hours on the same day: 38 €. From 11 hours 1 minute to 24 hours: 48 €. At 24 hours 1 minute, a second period starts, for a total of 96 €.");
    expect(text("catDayCare", "fr")).toBe("Jusqu’à 11 h le même jour : 31 €. De 11 h 01 à 24 h : 36 €.");
    expect(text("catDayCare", "es")).toBe("Hasta 11 h el mismo día: 31 €. De 11 h 01 a 24 h: 36 €.");
  });
});

describe("/tarifs : <Price> dans le format de la langue de la page", () => {
  it("9,99 € en français, en allemand et en espagnol, 9.99 € en anglais ; entiers sans décimales", async () => {
    const { Price } = await import("@/app/(site)/tarifs/Price");
    const render = (pageLocale: Locale, amount: number) => {
      locale = pageLocale;
      return renderToStaticMarkup(createElement(Price, { amount }));
    };
    expect(render("fr", 9.99)).toBe("<span data-no-translate=\"true\">9,99 €</span>");
    expect(render("de", 9.99)).toBe("<span data-no-translate=\"true\">9,99 €</span>");
    expect(render("es", 9.99)).toBe("<span data-no-translate=\"true\">9,99 €</span>");
    expect(render("en", 9.99)).toBe("<span data-no-translate=\"true\">9.99 €</span>");
    for (const pageLocale of supportedLocales) expect(render(pageLocale, 35), pageLocale).toBe("<span data-no-translate=\"true\">35 €</span>");
  });

  it("cartes de durée des visites : « Chien » puis le montant de la langue", async () => {
    const { html } = await renderSentences("en");
    const dog30 = getServiceDisplayPrice("DROP_IN").dogPrice;
    expect(html).toContain(`Chien <span data-no-translate="true">${formatEuroAmount(dog30, "en")}</span>`);
  });
});
