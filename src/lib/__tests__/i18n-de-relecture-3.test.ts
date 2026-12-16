import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import { deDictionary } from "@/lib/i18n.de";
import { DOG_24_HOUR_RATE, DOG_DAY_CARE_RATE, getServiceDisplayPrice } from "@/lib/pricing";
import { PRICING_PAGE_DESCRIPTION, PRICING_PAGE_VISIT_FROM } from "@/lib/pricing-page";
import { formatEuroAmount } from "@/lib/booking-locale-format";
import { formatRating, formatRatingOutOfFive } from "@/lib/rating-format";
import { getSiteChromeSources, translateSiteChrome } from "@/lib/site-chrome-i18n";

// Relecture d'allemand du 7/12/2026 (rapport sur la PR #56) : /tarifs,
// /concept, badges de l'accueil, note « 5,0 / 5 », photos de /concept et pied
// de page. Chaque clé est le texte français exact du code. Le titre de
// /tarifs et la ligne « ✓ Attestation… · ✓ Bussy-Saint-Georges… » sont écrits
// par la PR #59, le carnet de santé par la PR #62 : testés là-bas ; la ligne
// ACACED, corrigée à la validation du 7/12/2026, est testée plus bas.

const de = (value: string) => translateFrenchText(value, "de");
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const plain = (value: string) => value.replace(/\u00a0/g, " ");
const NBSP = "\u00a0";

const TARIFS = "src/app/(site)/tarifs/page.tsx";
const CONCEPT = "src/app/(site)/concept/page.tsx";
const HOME = "src/components/home/HomePageClient.tsx";
const REVIEWS = "src/components/home/ReviewsSection.tsx";

// Texte français du code → allemand du rapport (corrections 3 à 10 ; la 1,
// titre de /tarifs, est dans la PR #59).
const REPORT_CORRECTIONS: Array<[file: string, source: string, german: string]> = [
  [CONCEPT, "faciles à suivre.", "leicht nachvollziehbar."],
  [CONCEPT, "Récompenses", "Prämien"],
  [CONCEPT, "Fidélité gratuite", "Kostenloses Treueprogramm"],
  [CONCEPT, "Niveaux", "Stufen"],
  [CONCEPT, "Pattes gagnées", "Gesammelte Treuepunkte"],
  [CONCEPT, "Le programme fidélité reste inclus pour tous les clients.", "Das Treueprogramm gilt weiterhin für alle Kunden."],
  [HOME, "Suivi quotidien", "Täglich auf dem Laufenden"],
  [HOME, "Photos &amp; nouvelles", "Fotos & Nachrichten"],
  [HOME, "Attestation de connaissances ACACED", "ACACED-Sachkundenachweis"],
  [HOME, "Attestation de connaissances ACACED Chien &amp; Chat", "ACACED-Sachkundenachweis Hund & Katze"],
];

const decode = (jsx: string) => jsx.replace(/&amp;/g, "&");

describe("1 : corrections du rapport, clé = texte français du code", () => {
  it.each(REPORT_CORRECTIONS)("%s : « %s »", (file, source, german) => {
    expect(readSource(file)).toContain(source);
    expect(de(decode(source))).toBe(german);
  });

  it("titre de « Gratuit ou Premium » : « Klare Belohnungen, leicht nachvollziehbar. »", () => {
    expect(`${de("Des récompenses claires,")} ${de("faciles à suivre.")}`).toBe("Klare Belohnungen, leicht nachvollziehbar.");
  });

  it("« Pattes gagnées » : « Gesammelte Treuepunkte » sur les deux cartes", () => {
    // Carte Premium : libellé dans <span className={PREMIUM_LABEL}> depuis main.
    expect(readSource(CONCEPT).match(/<span(?: className=\{PREMIUM_LABEL\})?>Pattes gagnées<\/span>/g)).toHaveLength(2);
  });

  it("ACACED : « ACACED-Sachkundenachweis » partout, y compris pages locales et pied de page", () => {
    expect(de("Attestation de connaissances ACACED Chien & Chat n°")).toBe("ACACED-Sachkundenachweis Hund & Katze Nr.");
    expect(de("Diplômée ACACED")).toBe("ACACED-Sachkundenachweis");
    expect(de("Service indépendant de garde d'animaux par une pet-sitter titulaire de l'attestation de connaissances ACACED, non affilié à Disneyland Paris.")).toContain("Tiersitterin mit ACACED-Sachkundenachweis");
    expect(translateSiteChrome("Attestation de connaissances ACACED Chien & Chat n°", "de")).toContain("Sachkundenachweis");
  });
});

describe("validation du 7/12/2026 (#64 et #66) : ACACED, même terme partout", () => {
  it("ligne de la page Disney « ✓ Attestation… · ✓ Bussy-Saint-Georges… » (texte du relecteur, unités insécables)", () => {
    const source = "✓ Attestation de connaissances ACACED · ✓ Bussy-Saint-Georges (RER A 8 min / A4 sortie 12 10 min)";
    expect(readSource("src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx")).toContain(source);
    expect(de(source)).toBe(`✓ ACACED-Sachkundenachweis · ✓ Bussy-Saint-Georges (RER A: 8${NBSP}Min. / A4, Ausfahrt 12: 10${NBSP}Min.)`);
  });

  it("nom de l'attestation (données structurées)", () => {
    const source = "Attestation de connaissances pour les animaux de compagnie d'espèces domestiques (ACACED), catégories chien et chat";
    expect(readSource("src/lib/seo.ts")).toContain(`name: ${JSON.stringify(source)},`);
    expect(de(source)).toBe("Sachkundenachweis für Heimtiere (ACACED), Kategorien Hund und Katze");
  });

  it("plus de « Kenntniszertifikat » ni de « Kenntnisnachweis » pour l'ACACED", () => {
    const offenders = Object.keys(deDictionary)
      .filter((source) => source.includes("ACACED"))
      .filter((source) => /Kenntniszertifikat|Kenntnisnachweis/.test(de(source)));
    expect(offenders).toEqual([]);
  });
});

describe("2 : méta-description de /tarifs, montants lus dans la grille", () => {
  it("gabarit français : montants des constantes, aucun montant écrit à la main", () => {
    const dropIn = getServiceDisplayPrice("DROP_IN");
    expect(PRICING_PAGE_VISIT_FROM).toBe(Math.min(dropIn.dogPrice, dropIn.catPrice));
    expect(PRICING_PAGE_DESCRIPTION).toBe(
      `Tarifs clairs de garde chien et chat à Bussy-Saint-Georges (77), près de Disneyland Paris : hébergement 24 h (${DOG_24_HOUR_RATE} €), garderie (${DOG_DAY_CARE_RATE} €), visites (dès ${PRICING_PAGE_VISIT_FROM} €).`,
    );
    const page = readSource(TARIFS);
    expect(page).toContain("description: PRICING_PAGE_DESCRIPTION,");
    expect(page).not.toContain("hébergement 24 h (45 €)");
    expect(readSource("src/lib/i18n.de.ts")).toContain("[PRICING_PAGE_DESCRIPTION]: `Klare Tarife");
  });

  it("allemand : texte du rapport, mêmes montants", () => {
    expect(plain(de(PRICING_PAGE_DESCRIPTION))).toBe(
      `Klare Tarife für die Hunde- und Katzenbetreuung in Bussy-Saint-Georges (77), in der Nähe von Disneyland Paris: Übernachtung (24 Std.: ${DOG_24_HOUR_RATE} €), Tagesbetreuung (${DOG_DAY_CARE_RATE} €), Besuche (ab ${PRICING_PAGE_VISIT_FROM} €).`,
    );
    // Grille actuelle : le texte exact du rapport.
    expect(plain(de(PRICING_PAGE_DESCRIPTION))).toBe(
      "Klare Tarife für die Hunde- und Katzenbetreuung in Bussy-Saint-Georges (77), in der Nähe von Disneyland Paris: Übernachtung (24 Std.: 45 €), Tagesbetreuung (35 €), Besuche (ab 15 €).",
    );
    // « 24 Std. » insécable, comme le veut la PR #59 pour toute valeur allemande.
    expect(de(PRICING_PAGE_DESCRIPTION)).toContain("(24\u00a0Std.:");
  });

  it("l'entrée relue prime sur l'ancienne ligne alphabétique (même clé, laissée en place)", () => {
    const source = readSource("src/lib/i18n.de.ts");
    expect(source.indexOf("[PRICING_PAGE_DESCRIPTION]:")).toBeGreaterThan(source.indexOf(`  ${JSON.stringify(PRICING_PAGE_DESCRIPTION)}:`));
    expect(source.indexOf(`  ${JSON.stringify(PRICING_PAGE_DESCRIPTION)}:`)).toBeGreaterThan(0);
  });
});

describe("11 : carte gratuite de /concept, « 0 € » dans toutes les langues", () => {
  it("formatEuroAmount, plus de « 0 euro » écrit dans la page", () => {
    const page = readSource(CONCEPT);
    expect(page).toContain("<span>Prix</span><span data-no-translate>{formatEuroAmount(0, locale)}</span>");
    expect(page).not.toMatch(/>0 euros?</);
    for (const locale of ["fr", "en", "es", "de"] as const) expect(formatEuroAmount(0, locale)).toBe(`0${NBSP}€`);
  });
});

describe("note « 5,0 / 5 » : une seule écriture, espaces insécables", () => {
  it("« 5,0 / 5 » en français, espagnol et allemand, « 5.0 / 5 » en anglais", () => {
    for (const locale of ["fr", "es", "de"] as const) expect(formatRatingOutOfFive(5, locale)).toBe(`5,0${NBSP}/${NBSP}5`);
    expect(formatRatingOutOfFive(5, "en")).toBe(`5.0${NBSP}/${NBSP}5`);
    expect(formatRating(4.8, "de")).toBe("4,8");
  });

  it("badge du haut, carte « Note » et carte Google Maps passent par le même format", () => {
    const home = readSource(HOME);
    expect(home).not.toContain("5,0/5");
    expect(home).not.toContain("Note 5,0 / 5");
    expect(home).toContain('<span data-no-translate>{formatRatingOutOfFive(5, locale)}{"\\u00a0"}·{"\\u00a0"}</span>Avis vérifiés');
    expect(home).toContain("Note <span data-no-translate>{formatRatingOutOfFive(5, locale)}</span>");
    expect(readSource(REVIEWS)).toContain("{formatRating(googleRating.rating, locale)}<span className=\"text-base font-normal text-gray-500\">{RATING_SCALE_SUFFIX}</span>");
    expect(de("Note")).toBe("Bewertung");
    expect(translateFrenchText("Note", "en")).toBe("Rated");
    expect(translateFrenchText("Note", "es")).toBe("Nota");
  });
});

describe("photos de /concept : badges, légendes et textes alternatifs traduits", () => {
  const page = readSource(CONCEPT);
  const photoStrings = (field: string) => [...page.matchAll(new RegExp(`${field}: "([^"]+)"`, "g"))].map((match) => match[1]);
  const badges = photoStrings("badge");
  const alts = photoStrings("alt");
  const captions = photoStrings("caption");

  it("trois photos lues dans la page", () => {
    expect(badges).toEqual(["Cadre familial · Zéro box", "Cohabitation sereine", "Repos sans cage"]);
    expect(alts).toHaveLength(3);
    expect(captions).toHaveLength(3);
  });

  it.each(["en", "es", "de"] as const)("%s : aucun texte des photos ne reste en français", (locale: Locale) => {
    for (const source of [...badges, ...alts, ...captions]) expect(translateFrenchText(source, locale)).not.toBe(source);
  });

  it("badges allemands", () => {
    expect(badges.map(de)).toEqual(["Familiäres Umfeld · Ohne Box", "Friedliches Miteinander", "Ruhe ohne Käfig"]);
    expect(alts.map(de)).toEqual([
      "Cavalier King Charles schläft friedlich in einem Sessel bei La Patte Dorée in Bussy-Saint-Georges",
      "Hund und Katze leben friedlich zusammen im Wohnzimmer bei La Patte Dorée",
      "Hund ruht sich in unserer Wohnung aus, ohne Box",
    ]);
  });

  it("badges anglais et espagnols", () => {
    expect(badges.map((badge) => translateFrenchText(badge, "en"))).toEqual(["Family setting · Zero cages", "Peaceful living together", "Cage-free rest"]);
    expect(badges.map((badge) => translateFrenchText(badge, "es"))).toEqual(["Entorno familiar · Cero jaulas", "Convivencia tranquila", "Descanso sin jaulas"]);
  });
});

describe("pied de page allemand : plus de « (FR) »", () => {
  it("« Preise & Bedingungen » et « Treueprogramm »", () => {
    expect(translateSiteChrome("Tarifs & Conditions", "de")).toBe("Preise & Bedingungen");
    expect(translateSiteChrome("Programme Fidélité", "de")).toBe("Treueprogramm");
  });

  it("aucun libellé allemand ne porte « (FR) » ; le néerlandais ne change pas", () => {
    for (const source of getSiteChromeSources()) expect(translateSiteChrome(source, "de")).not.toContain("(FR)");
    expect(translateSiteChrome("Tarifs & Conditions", "nl")).toBe("Prijzen & voorwaarden (FR)");
    expect(translateSiteChrome("Programme Fidélité", "nl")).toBe("Klantenprogramma (FR)");
  });
});

describe("anciens textes allemands refusés", () => {
  const OLD_GERMAN = [
    "Hundebetreuung und Katzen",
    "leicht zu befolgen",
    "Auszeichnungen",
    "Kostenlose Treue",
    "Ebenen",
    "Treuepunkte verdient",
    "bleibt für alle Kunden inklusive",
    "Tägliche Überwachung",
    "Wissenszertifikat",
    "0 Euro",
  ];
  const sources = [
    ...REPORT_CORRECTIONS.map(([, source]) => decode(source)),
    PRICING_PAGE_DESCRIPTION,
    "Des récompenses claires,",
    "Photos & nouvelles",
    "Attestation de connaissances ACACED Chien & Chat n°",
    formatEuroAmount(0, "de"),
  ];

  it.each(OLD_GERMAN)("« %s » n'apparaît plus", (old) => {
    for (const source of sources) expect(de(source)).not.toContain(old);
  });

  it("aucun texte du dictionnaire allemand ne dit plus « Wissenszertifikat »", () => {
    const offenders = Object.keys(deDictionary).filter((source) => de(source).includes("Wissenszertifikat"));
    expect(offenders).toEqual([]);
  });

  it("« (FR) » absent du pied de page allemand", () => {
    expect(getSiteChromeSources().map((source) => translateSiteChrome(source, "de")).join("\n")).not.toContain("(FR)");
  });
});
