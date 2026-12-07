import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue, deDictionary } from "@/lib/i18n.de";
import { getPricingSentence } from "@/lib/tarifs-sentences";
import { BREAK_POINTS, withWordBreaks } from "@/lib/word-breaks";

// Catalogue allemand hors carnet de santé : « gardes » (relecteur), anciennes
// clés de fragment supprimées, « Ab 24 Std. 01 Min. » d'un seul tenant.

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === "__tests__" ? [] : sources(file);
    return /\.(tsx?)$/.test(name) && !/i18n\.(de|en|es)(\.generated)?\.ts$/.test(name) ? [file] : [];
  });
}
const code = sources("src")
  .map((file) => readFileSync(file, "utf8"))
  .join("\n")
  .replace(/&apos;/g, "'")
  .replace(/[\u00a0\s]+/g, " ");

const gardes: Array<[string, string]> = [
  ["Autres gardes près de chez vous", "Weitere Betreuungsangebote in Ihrer Nähe"],
  ["Connectez-vous pour gérer vos gardes.", "Melden Sie sich an, um Ihre Betreuungen zu verwalten."],
  ["Les gardes proposées dans le secteur de Marne-la-Vallée", "Betreuungsangebote im Raum Marne-la-Vallée"],
  ["Un aperçu réel de nos gardes et visites chats dans le 77", "Ein echter Einblick in unsere Katzenbetreuung und Katzenbesuche im Département 77"],
];

describe("« gardes » en allemand (relecteur)", () => {
  it.each(gardes)("« %s »", (source, expected) => {
    expect(code).toContain(source);
    expect(curatedDeCatalogue[source]).toBe(expected);
    expect(translateFrenchText(source, "de")).toBe(expected);
    expect(translateFrenchText(source, "de")).not.toMatch(/Wache/);
  });
});

// Clés dont le texte français n'existe plus dans le code (src, hors dictionnaires
// et tests) : supprimées de i18n.de.ts et i18n.de.generated.ts.
const removedFragments = [
  "% sur la première réservation, pour les",
  ", des Pattes doublées et une priorité pendant les vacances.",
  ", immatriculé au RNE sous le SIREN",
  "-10 % Bienvenue",
  "-10 % et Pattes doublées sur vos réservations.",
  "-10 % sur toutes les réservations",
  "-10% immédiat",
  "-10% plafonné",
  "-10% sur chaque réservation",
  "annulation gratuite au moins 24 h avant le début ; à moins de 24 h, 50 % du montant est retenu.",
  "avis publiés sur Google Maps",
  "chaque animal est facturé au tarif complet de son espèce et du service choisi. Le supplément de durée d’une visite ou promenade partagée n’est compté qu’une fois.",
  "conditions d'utilisation de Google Maps Platform",
  "est une activité proposée par le nom commercial déclaré",
  "et demande l'activation immédiate de Premium.",
  "garde de jour jusqu'à 10 h",
  "garde de jour jusqu’à 10 h",
  "h par journée. Chiot de moins d’un an : +",
  "la totalité de la prestation est due.",
  "le prestataire de base de données",
  "l’annulation est gratuite au moins 24h avant le début de la prestation. À moins de 24h, 50% du montant total est retenu.",
  "l’annulation est gratuite jusqu’à 24h avant le début de la prestation.",
  "minutes · chat sur demande",
  "même quand vous êtes loin.",
  "ne sera pas consommé : une autre remise est plus avantageuse.",
  "nuit sélectionnée",
  "nuits sélectionnées",
  "par mois, engagement minimum d’un mois, renouvellement mensuel et -10 % sur les réservations.",
  "plus de Pattes.",
  "premiers nouveaux clients, sous réserve des places encore disponibles.",
  "périodes de 24h commencées.",
  "réservations supprimées,",
  "visite chat Seine-et-Marne",
  "· Avis vérifiés",
  "· cumulable avec Premium.",
  "· entreprise individuelle",
  "· non cumulable, la remise la plus avantageuse est retenue.",
  "· sous réserve des offres encore disponibles. Non cumulable : la remise la plus avantageuse est retenue.",
  "€ (non déduit du total)",
  "€ / nuit",
  "€ TTC par mois.",
  "€ au-delà de 6h et jusqu’à 10h, puis",
  "€ et vos Pattes sont doublées.",
  "€ jusqu’à 6h,",
  "€ les 30 premières minutes, puis 7€ par tranche supplémentaire de 30 minutes commencée. Promenade de chat sur demande.",
  "€ par jour de garderie ou période de 24h commencée en hébergement. Ce supplément ne s’applique pas aux chats ni aux autres services.",
  "€ par jour. Au-delà de 10 h, choisissez l’hébergement.",
  "€ par tranche de 30 min commencée : 22 € / 60 min, 29 € / 90 min, 36 € / 120 min.",
  "€ par visite.",
  "€ prélevé automatiquement le",
  "€ économisés et",
  "€. De 60 à 120 minutes : chien",
  "← Retour à l'accueil",
  "⚠️ Paiement échoué",
  "✅ Disponible",
  "📋 Voir les disponibilités pour :",
];

describe("anciennes clés de fragment allemandes", () => {
  it.each(removedFragments)("« %s » : absente du code et du catalogue", (source) => {
    expect(code).not.toContain(source.replace(/\u00a0/g, " "));
    expect(Object.hasOwn(deDictionary, source)).toBe(false);
  });
});

describe("« Ab 24 Std. 01 Min. » d'un seul tenant", () => {
  it("espaces insécables, mots inchangés (phrase de /tarifs, tarifs-sentences.ts depuis #60)", () => {
    const value = getPricingSentence("dogDayCare", "de").text;
    expect(value).toContain(" Ab\u00a024\u00a0Std.\u00a001\u00a0Min. beginnt ein zweiter Zeitraum: insgesamt");
    expect(code).toContain("Ab ${secondPeriodStart} beginnt ein zweiter Zeitraum");
  });
});

describe("« Betreuungsangebote » dans un titre de 30 px à 320 px", () => {
  it("point de coupe « Betreuungs|angebote », titre des services passé par BreakableText", () => {
    expect(BREAK_POINTS).toContain("Betreuungs|angebote");
    expect(withWordBreaks(translateFrenchText("Les gardes proposées dans le secteur de Marne-la-Vallée", "de"))).toBe(
      "Betreuungs­angebote im Raum Marne\u2060-\u2060la\u2060-\u2060Vallée",
    );
    const localSeoPage = readFileSync("src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx", "utf8");
    expect(localSeoPage).toMatch(
      /\$\{h2Size\(page\.headings\.services\)\} font-bold text-gray-950 hyphens-manual`\}>\s*<BreakableText>\{page\.headings\.services\}<\/BreakableText>/,
    );
  });
});
