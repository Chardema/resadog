import { describe, expect, it } from "vitest";
import { BREAK_POINTS, withWordBreaks } from "@/lib/word-breaks";

describe("traits d'union conditionnels des mots longs", () => {
  it("laissent au moins 4 lettres de chaque côté de chaque coupe", () => {
    for (const word of BREAK_POINTS) {
      for (const part of word.split("|")) expect(part.length, word).toBeGreaterThanOrEqual(4);
    }
  });

  it("ne changent que les mots listés, sans rien changer d'autre au texte", () => {
    const text = "Tarife für Hundebetreuung und Katzen in Bussy-Saint-Georges (77)";
    expect(withWordBreaks(text)).toBe("Tarife für Hunde­betreuung und Katzen in Bussy-Saint-Georges (77)");
    expect(withWordBreaks(text).replaceAll("­", "")).toBe(text);
    expect(withWordBreaks("Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)")).toBe(
      "Tarifs de garde de chiens et chats à Bussy-Saint-Georges (77)",
    );
    // Casse respectée : « Hundebetreuung » ne recoupe pas « Familienhundebetreuung ».
    expect(withWordBreaks("Familienhundebetreuung")).toBe("Familien­hunde­betreuung");
  });
});
