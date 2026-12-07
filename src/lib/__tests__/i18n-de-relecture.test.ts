import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue, deDictionary } from "@/lib/i18n.de";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";
import { withWordBreaks } from "@/lib/word-breaks";
import { formatBookingDateRanges, formatBookingDateSpan, formatDailyDuration, formatTimeRange, pawsLabel } from "@/lib/booking-locale-format";

// Textes du relecteur d'allemand (PR #56), écrits à la main dans i18n.de.ts.
// Chaque clé est le texte français exact du code : sinon la version
// automatique (i18n.de.generated.ts) repasse.

const de = (value: string) => translateFrenchText(value, "de");
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
// Espaces insécables et gluon (U+2060) : comparés comme des espaces normales.
const plain = (value: string) => value.replace(/ /g, " ").replace(/⁠/g, "");

const REVIEWED: Array<{ source: string; file: string; german: string }> = [
  {
    source: "Garde familiale de chiens & chats près de Disneyland Paris,",
    file: "src/components/home/HomePageClient.tsx",
    german: "Familiäre Betreuung für Hunde & Katzen in der Nähe von Disneyland Paris,",
  },
  {
    source: "Garde familiale chien · À 10 min de Disneyland Paris",
    file: "src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx",
    german: "Familiäre Hundebetreuung · 10\u00a0Min. von Disneyland Paris",
  },
  {
    source: "100 % sans box ni cage",
    file: "src/components/home/HomePageClient.tsx",
    german: "100 % ohne Box oder Käfig",
  },
  {
    source: ", garderie de jour, visites à domicile et promenades en Seine-et-Marne (77). Partez l’esprit tranquille avec des photos et nouvelles chaque jour.",
    file: "src/components/home/HomePageClient.tsx",
    german: ", Tagesbetreuung, Hausbesuche und Gassirunden in Seine-et-Marne (77). Gehen Sie beruhigt: Sie erhalten täglich Fotos und Nachrichten.",
  },
];

describe("A et B : titre et texte de l’accueil (relecture d’allemand)", () => {
  it("clés exactes du code, présentes dans le catalogue généré, version relue en priorité", () => {
    for (const { source, file, german } of REVIEWED) {
      expect(readSource(file)).toContain(source);
      expect(Object.hasOwn(generatedDeCatalogue, source)).toBe(true);
      expect(curatedDeCatalogue[source]).toBe(german);
      expect(deDictionary[source]).toBe(german);
      expect(de(source)).toBe(german);
    }
  });

  it("titre de l’image de partage (« … à Bussy-Saint-Georges, sans box ni chenil »)", () => {
    // Le JSX de opengraph-image.tsx tient sur deux lignes : même clé une fois les espaces réunies.
    const source = "Garde familiale de chiens & chats à Bussy-Saint-Georges, sans box ni chenil";
    expect(readSource("src/app/opengraph-image.tsx").replace(/&amp;/g, "&").replace(/\s+/g, " ")).toContain(source);
    expect(Object.hasOwn(generatedDeCatalogue, source)).toBe(true);
    expect(de(source)).toBe("Familiäre Betreuung für Hunde & Katzen in Bussy-Saint-Georges, ohne Box oder Zwinger");
  });

  it("le titre complet garde « wie zu Hause. »", () => {
    expect(de("comme chez vous.")).toBe("wie zu Hause.");
  });

  it("texte d’accueil lu d’un bloc : « Familiäre Übernachtung ohne Zwinger, 100 % ohne Box oder Käfig, … »", () => {
    // Trois nœuds de texte, comme dans HomePageClient (le fragment du milieu en gras).
    const text = [
      "Hébergement familial ",
      "100 % sans box ni cage",
      ", garderie de jour, visites à domicile et promenades en Seine-et-Marne (77). Partez l’esprit tranquille avec des photos et nouvelles chaque jour.",
    ].map(de).join("");
    expect(text).toBe(
      "Familiäre Übernachtung ohne Zwinger, 100 % ohne Box oder Käfig, Tagesbetreuung, Hausbesuche und Gassirunden in Seine-et-Marne (77). Gehen Sie beruhigt: Sie erhalten täglich Fotos und Nachrichten.",
    );
  });

  it("traits d’union conditionnels : sans effet sur le titre relu, toujours posés dans « Familienhundebetreuung »", () => {
    const title = de("Garde familiale de chiens & chats près de Disneyland Paris,");
    expect(withWordBreaks(title)).toBe(title);
    expect(withWordBreaks("Familienhundebetreuung & Katzen")).toBe("Familien­hunde­betreuung & Katzen");
    expect(withWordBreaks("Garde familiale de chiens & chats près de Disneyland Paris,")).toBe(
      "Garde familiale de chiens & chats près de Disneyland Paris,",
    );
  });
});

describe("C : Pattes de fidélité au singulier en allemand", () => {
  // Nombre et libellé sont deux nœuds de texte : le traducteur ne voit que le libellé.
  const shown = (count: number, locale: "fr" | "en" | "es" | "de", label?: string) =>
    `${count} ${translateFrenchText(pawsLabel(count, locale, label), locale)}`;

  it("« 1 Treuepunkt », « 0 / 2 Treuepunkte »", () => {
    expect(shown(1, "de")).toBe("1 Treuepunkt");
    expect(shown(0, "de")).toBe("0 Treuepunkte");
    expect(shown(2, "de")).toBe("2 Treuepunkte");
    expect(shown(1, "de", "Pattes sur cette réservation")).toBe("1 Treuepunkt für diese Buchung");
    expect(shown(45, "de", "Pattes sur cette réservation")).toBe("45 Treuepunkte für diese Buchung");
    expect(shown(1, "de", "Pattes avant")).toBe("1 Treuepunkt bis zur Prämie:");
    expect(shown(12, "de", "Pattes avant")).toBe("12 Treuepunkte bis zur Prämie:");
  });

  it("français, anglais et espagnol inchangés", () => {
    for (const locale of ["fr", "en", "es"] as const) {
      expect(pawsLabel(1, locale)).toBe("Pattes");
      expect(pawsLabel(1, locale, "Pattes sur cette réservation")).toBe("Pattes sur cette réservation");
    }
  });

  it("« Patte » ne remplace jamais « La Patte Dorée » dans un texte allemand", () => {
    expect(de("Bienvenue chez La Patte Dorée")).not.toContain("Treuepunkt");
    expect(de("La Patte Dorée")).toBe("La Patte Dorée");
  });

  it("« Tage: » ne change pas", () => {
    expect(de("Journées :")).toBe("Tage:");
  });
});

describe("D : jamais « Haft », « Sorgerecht » ni « Obhut » pour « garde »", () => {
  it("catalogue allemand effectif (généré + écrit à la main, après priorité)", () => {
    const wrong = Object.entries(deDictionary).filter(([, german]) => /\bHaft\b|Sorgerecht|Obhut/.test(german));
    expect(wrong).toEqual([]);
  });

  it("« Photos et nouvelles pendant la garde » et le pied de page", () => {
    expect(de("Photos et nouvelles pendant la garde")).toBe("Fotos und Nachrichten während der Betreuung");
    expect(
      de("Garde familiale de chiens et chats à Bussy-Saint-Georges, visites et promenades près de Disneyland Paris. Des photos et des nouvelles pendant la garde."),
    ).toContain("Fotos und Nachrichten während der Betreuung.");
  });
});

describe("E : récapitulatif en allemand", () => {
  it("« Tage: 2 · 12.–13. Dez. 2026 »", () => {
    expect(`${de("Journées :")} 2 · ${plain(formatBookingDateSpan(["2026-12-12", "2026-12-13"], "de"))}`).toBe("Tage: 2 · 12.–13. Dez. 2026");
  });

  it("« 08:00–13:00 Uhr · 5 Std. »", () => {
    expect(plain(`${formatTimeRange("08:00", "13:00", "de")} · ${formatDailyDuration(300, "de")}`)).toBe("08:00–13:00 Uhr · 5 Std.");
    expect(formatDailyDuration(330, "de")).toBe("5\u00a0Std. 30\u00a0Min.");
    for (const locale of ["fr", "en", "es"] as const) {
      expect(`${formatTimeRange("08:00", "13:00", locale)} · ${formatDailyDuration(300, locale)}`).toBe("08:00–13:00 · 5 h");
    }
  });

  it("« Termine: 12.–13. Dez. »", () => {
    expect(`${de("Dates concernées :")} ${plain(formatBookingDateRanges(["2026-12-12", "2026-12-13"], "de"))}`).toBe("Termine: 12.–13. Dez.");
  });

  it("dates concernées dans les quatre langues, jours consécutifs regroupés", () => {
    const keys = ["2026-12-13", "2026-12-12", "2026-12-20", "2026-12-12"];
    expect(formatBookingDateRanges(keys, "fr")).toBe("12\u00a0déc. au 13\u00a0déc., 20\u00a0déc.");
    expect(formatBookingDateRanges(keys, "en")).toBe("12\u00a0Dec to 13\u00a0Dec, 20\u00a0Dec");
    expect(formatBookingDateRanges(keys, "es")).toBe("12\u00a0dic al 13\u00a0dic, 20\u00a0dic");
    expect(plain(formatBookingDateRanges(keys, "de"))).toBe("12.–13. Dez., 20. Dez.");
    expect(plain(formatBookingDateRanges(["2026-12-31", "2027-01-01"], "de"))).toBe("31. Dez. – 1. Jan.");
    expect(formatBookingDateRanges(["2026-12-31", "2027-01-01"], "fr")).toBe("31\u00a0déc. au 1er\u00a0janv.");
    expect(formatBookingDateRanges([], "de")).toBe("");
    expect(formatBookingDateRanges(undefined, "fr")).toBe("");
  });
});
