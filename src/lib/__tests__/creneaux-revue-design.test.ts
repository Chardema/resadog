import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { extraNightPrice, EXTRA_NIGHT_TEXTS } from "@/lib/extra-night-texts";
import { ISOLATED_NIGHT_TEXTS } from "@/lib/nuit-isolee-texts";
import { getReferralText, REFERRAL_TEXTS, referralPrice } from "@/lib/parrainage-texts";

// Revue Design des créneaux libres : boutons orange-800 (contraste ≥ 4,5:1),
// bouton explicite au prix modifié, montant toujours positif dans le
// récapitulatif de la nuit ajoutée, détail des crédits expirés.

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: "fr" }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const NOW = new Date("2027-03-01T10:00:00.000Z");
const DOG = { id: "pet-dog", species: "DOG" as const, age: 5 };

describe("nuit isolée : prix modifié", () => {
  it("bouton « Confirmer le nouveau prix » orange-800, sans envoi du formulaire", async () => {
    const { IsolatedNightSummary } = await import("@/components/nuit-isolee/IsolatedNightSummary");
    const html = renderToStaticMarkup(createElement(IsolatedNightSummary, {
      locale: "fr", species: "DOG", baseAmount: 45, discountAmount: 0, lastMinuteFee: 0,
      changed: { previousTotal: 38.25, newTotal: 45 }, onConfirm: () => {},
    }));
    expect(html).toMatch(/<button type="button"[^>]*bg-orange-800[^>]*text-white[^>]*>Confirmer le nouveau prix<\/button>/);
  });

  it("libellé à l'infinitif dans les quatre langues", () => {
    expect(ISOLATED_NIGHT_TEXTS.fr.changedAction).toBe("Confirmer le nouveau prix");
    expect(ISOLATED_NIGHT_TEXTS.en.changedAction).toBe("Confirm the new price");
    expect(ISOLATED_NIGHT_TEXTS.es.changedAction).toBe("Confirmar el nuevo precio");
    expect(ISOLATED_NIGHT_TEXTS.de.changedAction).toBe("Neuen Preis bestätigen");
  });

  it("le tunnel lève la vérification du total au clic", () => {
    expect(read("src/app/(site)/booking/page.tsx")).toMatch(/changed=\{\{[^}]+\}\}\s*onConfirm=\{\(\) => setReviewTotalPending\(false\)\}/);
  });
});

describe("nuit supplémentaire : récapitulatif sans montant négatif", () => {
  const render = async (endDate: string, pageTotal: number) => {
    const { ExtraNightOption } = await import("@/components/booking/ExtraNightOption");
    return renderToStaticMarkup(createElement(ExtraNightOption, {
      pet: DOG, base: { startDate: "2027-04-10", endDate }, startTime: "10:00", endTime: "10:00",
      isPremium: false, requestedAt: NOW, selectedSide: "AFTER", canOffer: true, pageTotal,
      onAdd: () => {}, onRemove: () => {},
    }));
  };

  it("total en hausse : complément à régler, montant positif", async () => {
    const html = await render("2027-04-12", 126);
    expect(html).toContain(`<dt class="text-gray-700">Complément à régler</dt><dd class="ml-auto text-right font-bold text-gray-950">${extraNightPrice(3600, "fr")}</dd>`);
  });

  it("total en baisse (N5) : économie de 18 €, sans signe moins", async () => {
    const html = await render("2027-04-23", 567);
    expect(html).toContain(`<dt class="text-gray-700">Économie sur le total initial</dt><dd class="ml-auto text-right font-bold text-gray-950">${extraNightPrice(1800, "fr")}</dd>`);
    expect(html).not.toMatch(/Différence|[−-]\s*18/);
  });

  it("clé « difference » retirée des quatre langues", () => {
    for (const texts of Object.values(EXTRA_NIGHT_TEXTS)) {
      expect(texts).not.toHaveProperty("difference");
      expect(texts.savings).toBeTruthy();
    }
  });
});

describe("parrainage", () => {
  const view = async (rows: unknown[]) => {
    const { ReferralView } = await import("@/components/parrainage/ReferralView");
    return renderToStaticMarkup(createElement(ReferralView, { code: "CLAIRE-AB12", sharedCode: "", offer: null, rows } as never));
  };

  it("« Copier mon lien de parrainage » en orange-800, texte blanc", async () => {
    const html = await view([]);
    expect(html).toMatch(/<button[^>]*bg-orange-800[^>]*text-white[^>]*>.*Copier mon lien de parrainage<\/button>/);
    expect(html).not.toMatch(/bg-orange-[67]00/);
  });

  it("crédit expiré : montant et échéance", async () => {
    const html = await view([{
      id: "r-1", status: "EXPIRED",
      credit: { code: "PARRAIN-AAAAAA", amount: 10, issuedAt: "2027-01-10T10:00:00.000Z", expiresAt: "2027-04-10T10:00:00.000Z" },
    }]);
    expect(html).toContain("Crédit expiré");
    expect(html).toContain(getReferralText("fr", "expiredCreditNote", { montant: referralPrice(10, "fr"), expiration: "10 avril 2027" }));
    expect(html).not.toContain("PARRAIN-AAAAAA");
  });

  it("avantage du proche échu sans crédit : montant, aucune date du proche", async () => {
    const html = await view([{ id: "r-2", status: "EXPIRED", credit: null }]);
    expect(html).toContain(getReferralText("fr", "expiredNoCreditNote", { montant: referralPrice(10, "fr") }));
    expect(html.slice(html.indexOf("<li"), html.indexOf("</li>"))).not.toMatch(/\d{4}/);
  });

  it("textes de détail dans les quatre langues", () => {
    for (const texts of Object.values(REFERRAL_TEXTS)) {
      expect(texts.expiredCreditNote).toContain("{montant}");
      expect(texts.expiredCreditNote).toContain("{expiration}");
      expect(texts.expiredNoCreditNote).toContain("{montant}");
    }
  });
});

describe("résidents", () => {
  it("« Vérifier mon éligibilité » en orange-800", async () => {
    const { ResidentOffer } = await import("@/components/residents/ResidentOffer");
    const html = renderToStaticMarkup(createElement(ResidentOffer, {
      locale: "fr", state: "TO_CHECK", selected: false, address: "1 rue fictive, 77600 Bussy-Saint-Georges",
      onAddressChange: () => {}, onCheck: () => {}, onEdit: () => {}, onDecline: () => {},
      baseAmount: 40, discountAmount: 4, usualTotal: 40,
    }));
    expect(html).toMatch(/<button type="button"[^>]*bg-orange-800[^>]*>Vérifier mon éligibilité<\/button>/);
    expect(html).not.toContain("bg-emerald-700");
  });
});
