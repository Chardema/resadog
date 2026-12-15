import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatDailyDuration } from "@/lib/booking-locale-format";
import { translateFrenchText } from "@/lib/i18n";
import { deDictionary } from "@/lib/i18n.de";
import { withWordBreaks } from "@/lib/word-breaks";

const de = (value: string) => translateFrenchText(value, "de");
const source = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
const seo = source("src/lib/seo.ts");
const localPage = source("src/app/(site)/(local-seo)/_components/LocalSeoPage.tsx");
const tarifs = source("src/app/(site)/tarifs/page.tsx");
const booking = source("src/app/(site)/booking/page.tsx") + source("src/components/booking/DateSelector.tsx");
// Mot-joint (U+2060) de part et d'autre de chaque trait d'union.
const TOGETHER = "Bussy\u2060-\u2060Saint\u2060-\u2060Georges";

// Textes du relecteur d'allemand (PR #59) : clé = texte français exact du
// code, sans mot-joint (ajouté après la traduction).
describe("relecteur d'allemand, PR #59", () => {
  it("a. h1 de la page locale et de /tarifs, nom de lieu d'un seul tenant", () => {
    expect(seo).toContain('title: "Garde de chiens et chats à Bussy-Saint-Georges (77600)",');
    expect(tarifs).toContain("<BreakableText>Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)</BreakableText>");
    expect(de("Garde de chiens et chats à Bussy-Saint-Georges (77600)")).toBe("Hunde- und Katzenbetreuung in Bussy-Saint-Georges (77600)");
    expect(de("Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)")).toBe("Tarife für die Betreuung von Hunden und Katzen in Bussy-Saint-Georges (77)");
    // BreakableText : traduction, puis mots-joints.
    expect(withWordBreaks(de("Garde de chiens et chats à Bussy-Saint-Georges (77600)"))).toBe(`Hunde- und Katzenbetreuung in ${TOGETHER} (77600)`);
    expect(withWordBreaks(de("Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)"))).toBe(`Tarife für die Betreuung von Hunden und Katzen in ${TOGETHER} (77)`);
    expect(Object.keys(deDictionary).filter((cle) => cle.includes("\u2060"))).toEqual([]);
    // Pages Marne-la-Vallée (nom insécable, sans les tailles de titre de
    // Bussy-Saint-Georges) : forme de /tarifs, aucun mot composé trop long pour 320 px.
    expect(de("Garde de chiens et chats à Marne-la-Vallée, Val d'Europe et secteur Est 77")).toBe("Betreuung von Hunden und Katzen in Marne-la-Vallée, Val d'Europe und Ostsektor 77");
  });

  it("b. h2 des services de la page locale", () => {
    expect(seo).toContain('services: "Les gardes proposées aux habitants de Bussy-Saint-Georges",');
    // Taille selon le nom de lieu (h2Size), texte passé par BreakableText (#62).
    expect(localPage).toContain("hasPlaceName(heading) ? PLACE_NAME_H2_SIZE");
    expect(localPage).toMatch(/\$\{h2Size\(page\.headings\.services\)\}[^`]*`\}>\s*<BreakableText>\{page\.headings\.services\}<\/BreakableText>\s*<\/h2>/);
    expect(de("Les gardes proposées aux habitants de Bussy-Saint-Georges")).toBe("Betreuungsangebote für die Einwohner von Bussy-Saint-Georges");
  });

  it("c. étape 2 : « abgerechnete 24-Stunden-Zeiträume », « Der letzte Zeitraum… »", () => {
    expect(booking).toContain('t(stayPeriods > 1 ? "périodes de 24 h facturées" : "période de 24 h facturée")');
    expect(booking).toContain('t("La dernière période est entamée et facturée en entier.")');
    // Mot-joint après « 24- » : jamais « 24- / Stunden ».
    expect(`3 ${de("périodes de 24 h facturées")}`).toBe("3 abgerechnete 24-\u2060Stunden-Zeiträume");
    expect(`1 ${de("période de 24 h facturée")}`).toBe("1 abgerechneter 24-\u2060Stunden-Zeitraum");
    expect(de("La dernière période est entamée et facturée en entier.")).toBe("Der letzte Zeitraum ist angebrochen und wird vollständig berechnet.");
    expect(de("-10 % dès 14 périodes")).toBe("−10\u00a0% ab 14 Zeiträumen");
    expect(de("Long séjour (dès 14 périodes)")).toMatch(/14 Zeiträumen\)$/);
    expect(Object.values(deDictionary).filter((valeur) => /Periode/.test(valeur))).toEqual([]);
  });

  it("d. durées en « Std. » : « 64 Std. · … », « 10 Std. pro Tag · Über 6 bis 10 Std. »", () => {
    expect(booking).not.toContain("formatElapsedDuration");
    expect(booking).toContain("{formatDailyDuration(stayDurationMinutes, locale)} · {hasPartialPeriod");
    expect(booking).toContain('{formatDailyDuration(dailyDurationMinutes, locale)} {t("par jour")} · {t(durationTier.label)}');
    expect(`${formatDailyDuration(64 * 60, "de")} · ${de("La dernière période est entamée et facturée en entier.")}`).toBe("64\u00a0Std. · Der letzte Zeitraum ist angebrochen und wird vollständig berechnet.");
    expect(`${formatDailyDuration(600, "de")} ${de("par jour")} · ${de("Plus de 6 h et jusqu’à 10 h")}`).toBe("10\u00a0Std. pro Tag · Über 6 bis 10\u00a0Std.");
    // Les autres langues gardent « h ».
    expect(formatDailyDuration(64 * 60, "fr")).toBe("64 h");
    expect(formatDailyDuration(64 * 60 + 30, "en")).toBe("64 h 30");
  });

  it("e. encadré « Réserver une garde à Bussy-Saint-Georges »", () => {
    expect(seo).toContain('cta: "Réserver une garde à Bussy-Saint-Georges",');
    expect(localPage).toContain("Ajoutez votre animal, indiquez les dates et recevez une validation avant confirmation.");
    expect(localPage).toMatch(/>\s*Réserver maintenant\s*</);
    expect(de("Ajoutez votre animal, indiquez les dates et recevez une validation avant confirmation.")).toBe("Legen Sie Ihr Tier an, geben Sie die Termine an: Ihre Anfrage wird vor der Bestätigung geprüft.");
    expect(de("Réserver maintenant")).toBe("Jetzt buchen");
  });
});
