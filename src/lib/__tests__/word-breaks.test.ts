import { describe, expect, it } from "vitest";
import { BREAK_POINTS, withWordBreaks } from "@/lib/word-breaks";

describe("traits d'union conditionnels des mots longs", () => {
  it("laissent au moins 4 lettres de chaque côté de chaque coupe", () => {
    for (const word of BREAK_POINTS) {
      for (const part of word.split("|")) expect(part.length, word).toBeGreaterThanOrEqual(4);
    }
  });

  it("ne changent que les mots listés, sans rien changer d'autre au texte", () => {
    // Le nom de lieu reçoit aussi ses mots-joints (U+2060, keepPlaceNamesTogether).
    const text = "Tarife für Hundebetreuung und Katzen in Bussy-Saint-Georges (77)";
    const bussy = "Bussy\u2060-\u2060Saint\u2060-\u2060Georges";
    expect(withWordBreaks(text)).toBe(`Tarife für Hunde\u00adbetreuung und Katzen in ${bussy} (77)`);
    expect(withWordBreaks(text).replace(/[\u00ad\u2060]/g, "")).toBe(text);
    expect(withWordBreaks("Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)")).toBe(
      `Tarifs de garde de chiens et chats à ${bussy} (77)`,
    );
    // « Hunde- und Katzenbetreuung » (titres des pages locales) : coupe
    // « Katzen- / betreuung » au lieu de « Katzenbetreuu- / ng » à 320 px.
    expect(withWordBreaks("Hunde- und Katzenbetreuung in Marne-la-Vallée")).toBe("Hunde- und Katzen\u00adbetreuung in Marne-la-Vallée");
    // Casse respectée : « Hundebetreuung » ne recoupe pas « Familienhundebetreuung ».
    expect(withWordBreaks("Familienhundebetreuung")).toBe("Familien­hunde­betreuung");
  });
});
