import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyFrenchTypography } from "@/lib/i18n-core";
import { EXTENDED_DAY_CARE_NOTICE, HOUSE_SITTING_DURATION_TIERS } from "@/lib/pricing";

// Espaces insécables écrites « ~ » dans les attentes pour les voir.
const visible = (value: string) => applyFrenchTypography(value).replace(/ /g, "~");
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

describe("typographie française à l'affichage", () => {
  it("met une espace insécable avant « € », y compris dans les phrases écrites avec une espace normale", () => {
    expect(visible(EXTENDED_DAY_CARE_NOTICE)).toBe(
      "Au-delà de 10~h le même jour, la journée passe au tarif 24~h : 45~€ pour un chien, 35~€ pour un chat."
    );
    expect(visible("Chiot de moins d’un an : +5 € par jour.")).toBe("Chiot de moins d’un an : +5~€ par jour.");
    expect(visible("9,99€")).toBe("9,99~€");
    // « +{montant} € » : React rend « 5 » et « € par jour. » dans deux nœuds texte.
    expect(visible(" € par jour.")).toBe("~€ par jour.");
    expect(visible("€")).toBe("€");
  });

  it("garde les durées d'un seul tenant : « 24 h », « 10 h 01 », « 30 min »", () => {
    expect(visible("De 10 h 01 à 24 h : ")).toBe("De 10~h~01 à 24~h : ");
    expect(visible("Toute période de 24 h commencée est due : 24 h 01 compte deux périodes.")).toBe(
      "Toute période de 24~h commencée est due : 24~h~01 compte deux périodes."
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
    expect(visible("Offre semaine -15 % : détail")).toBe("Offre semaine −15~% : détail");
    expect(visible("Remise : -9 €")).toBe("Remise : −9~€");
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
    const booking = readSource("src/app/(site)/booking/page.tsx");
    expect(booking).toContain('<span className="whitespace-nowrap">🐕 {formatAmount(tier.prices.DOG, true)}</span>');
    expect(booking).toContain('<span className="whitespace-nowrap">🐈 {formatAmount(tier.prices.CAT, true)}</span>');
    expect(booking).toMatch(/className="whitespace-nowrap text-orange-700 font-bold">🐕 \{formatAmount\(displayPrice\.dogPrice\)\}/);
    expect(booking).toMatch(/className="whitespace-nowrap text-blue-600 font-bold">\s*🐈 \{displayPrice\.catRequestOnly/);
  });
});
