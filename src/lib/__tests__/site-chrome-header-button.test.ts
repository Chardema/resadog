import { describe, expect, it } from "vitest";
import { translateHeaderButton, translateSiteChrome } from "@/lib/site-chrome-i18n";

describe("bouton principal de l'en-tête", () => {
  it("affiche un mot court quand le client est connecté, pour tenir à côté de la marque", () => {
    expect(translateHeaderButton("Mon espace", "fr")).toBe("Compte");
    expect(translateHeaderButton("Mon espace", "en")).toBe("Account");
    expect(translateHeaderButton("Mon espace", "es")).toBe("Cuenta");
    expect(translateHeaderButton("Mon espace", "nl")).toBe("Account");
    expect(translateHeaderButton("Mon espace", "de")).toBe("Konto");
  });

  it("affiche « Boeken » au visiteur néerlandais, pour tenir à 320 px", () => {
    expect(translateHeaderButton("Réserver", "nl")).toBe("Boeken");
  });

  it("garde « Réserver » et « Admin » du catalogue commun dans les autres langues", () => {
    expect(translateHeaderButton("Réserver", "fr")).toBe("Réserver");
    expect(translateHeaderButton("Réserver", "en")).toBe("Book");
    expect(translateHeaderButton("Réserver", "es")).toBe("Reservar");
    expect(translateHeaderButton("Réserver", "de")).toBe("Buchen");
    expect(translateHeaderButton("Admin", "fr")).toBe("Admin");
  });

  it("laisse les libellés longs au menu et au pied de page", () => {
    expect(translateSiteChrome("Mon espace", "fr")).toBe("Mon espace");
    expect(translateSiteChrome("Mon espace", "en")).toBe("My account");
    expect(translateSiteChrome("Mon espace", "es")).toBe("Mi cuenta");
    expect(translateSiteChrome("Mon espace", "nl")).toBe("Mijn account");
    expect(translateSiteChrome("Mon espace", "de")).toBe("Mein Konto");
    expect(translateSiteChrome("Mon Espace", "de")).toBe("Mein Konto");
    expect(translateSiteChrome("Réserver", "nl")).toBe("Reserveren");
  });
});
