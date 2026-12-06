import { describe, expect, it } from "vitest";
import { translateHeaderButton, translateSiteChrome } from "@/lib/site-chrome-i18n";

describe("bouton principal de l'en-tête", () => {
  it("affiche « Konto » en allemand pour tenir à côté de la marque", () => {
    expect(translateHeaderButton("Mon espace", "de")).toBe("Konto");
    expect(translateHeaderButton("Réserver", "de")).toBe("Buchen");
  });

  it("laisse « Mein Konto » au menu et au pied de page", () => {
    expect(translateSiteChrome("Mon espace", "de")).toBe("Mein Konto");
    expect(translateSiteChrome("Mon Espace", "de")).toBe("Mein Konto");
  });

  it("ne change pas les autres langues", () => {
    expect(translateHeaderButton("Mon espace", "fr")).toBe("Mon espace");
    expect(translateHeaderButton("Mon espace", "en")).toBe("My account");
    expect(translateHeaderButton("Mon espace", "es")).toBe("Mi cuenta");
    expect(translateHeaderButton("Mon espace", "nl")).toBe("Mijn account");
  });
});
