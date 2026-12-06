import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { translateFrenchText } from "@/lib/i18n";
import type { HoursProposalViewState } from "@/components/booking/HoursProposalView";

// Bandeau de l’accueil (H5) et fiche de la modification (H1) en allemand :
// chaque texte que le LanguageProvider traduit (nœud de texte hors
// data-no-translate, attributs lus) doit avoir son entrée écrite à la main
// dans src/lib/i18n.de.ts. Sinon le catalogue généré par machine prend le
// relais (« Fahrpläne », « Bezahlte Lücke »).
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: "de" }),
}));

const STATES: HoursProposalViewState[] = ["AWAITING", "JUST_PAID", "PAID", "REFUSED", "EXPIRED", "CANCELLED"];
const BOOKING_STATUSES = ["CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
const ERROR_CODES = ["PAID", "CLOSED", "IN_PROGRESS", "BUSY", "TOO_LATE", "NOT_PAYABLE", "NOT_FOUND", "STRIPE"];

const decode = (value: string) => value
  .replace(/&#x27;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// Textes vus par le traducteur du site. renderToString garde les séparateurs
// « <!-- --> » entre nœuds de texte voisins, comme dans le DOM.
function translatableTexts(html: string): string[] {
  const attributes = [...html.matchAll(/\s(?:placeholder|aria-label|title|alt)="([^"]*)"/g)].map((match) => match[1]);
  const texts = html
    .replace(/<span data-no-translate="true"[^>]*>(?:[^<]|<!-- -->)*<\/span>/g, "<>")
    .split(/<[^>]*>/);
  return [...attributes, ...texts].map((text) => decode(text).trim()).filter((text) => /\p{L}/u.test(text));
}

async function viewTexts(): Promise<Set<string>> {
  const { HoursProposalView } = await import("@/components/booking/HoursProposalView");
  const base = {
    petNames: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
    before: { startTime: "09:30", endTime: "19:30", totalCents: 3500 },
    after: { startTime: "09:30", endTime: "23:30", totalCents: 4500 },
    gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z", note: "Vous restez jusqu'à la fermeture du parc.",
    receiptEmail: "camille@exemple.fr", actionBase: "/x", phoneE164: "+33764461270",
  };
  const texts = new Set<string>();
  for (const state of STATES) {
    for (const bookingStatus of BOOKING_STATUSES) {
      for (const cancelledBySitter of [true, false]) {
        for (const errorCode of [null, ...ERROR_CODES]) {
          const html = renderToString(createElement(HoursProposalView, {
            ...base, state, bookingStatus, cancelledBySitter, originalValid: true, errorCode,
          }));
          translatableTexts(html).forEach((text) => texts.add(text));
        }
      }
    }
  }
  return texts;
}

async function bannerTexts(): Promise<Set<string>> {
  const { HoursProposalBanner } = await import("@/components/booking/HoursProposalBanner");
  const biscuit = { bookingId: "b1", petNames: "Biscuit", startDate: "2026-12-12", gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z" };
  const roma = { bookingId: "b2", petNames: "Roma", startDate: "2026-12-20", gapCents: 800, deadlineAt: "2026-12-19T19:00:00.000Z" };
  const texts = new Set<string>();
  for (const items of [[biscuit], [biscuit, roma]]) {
    translatableTexts(renderToString(createElement(HoursProposalBanner, { items }))).forEach((text) => texts.add(text));
  }
  return texts;
}

const missing = (texts: Set<string>) => [...texts].filter((text) => !Object.hasOwn(curatedDeCatalogue, text));

describe("garderie, écart à payer : textes allemands écrits à la main", () => {
  it("fiche de la modification (H1) : tous les états, statuts et erreurs", async () => {
    const texts = await viewTexts();
    expect(texts.size).toBeGreaterThan(40);
    expect(missing(texts)).toEqual([]);
  });

  it("bandeau de l’accueil (H5) : une et deux modifications", async () => {
    const texts = await bannerTexts();
    expect(texts).toContain("modifications à payer");
    expect(missing(texts)).toEqual([]);
  });

  it("libellés relus par Design", async () => {
    expect(translateFrenchText("Modification à payer", "de")).toBe("Änderung: Zahlung offen");
    expect(translateFrenchText(" modifications à payer", "de")).toBe(" Änderungen: Zahlung offen");
    const { HoursProposalView } = await import("@/components/booking/HoursProposalView");
    const html = renderToStaticMarkup(createElement(HoursProposalView, {
      state: "AWAITING", bookingStatus: "CONFIRMED", petNames: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
      before: { startTime: "09:30", endTime: "19:30", totalCents: 3500 }, after: { startTime: "09:30", endTime: "23:30", totalCents: 4500 },
      gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z", note: null, cancelledBySitter: false, originalValid: true,
      receiptEmail: null, errorCode: null, actionBase: "/x", phoneE164: "+33764461270",
    })).replace(/<!-- -->/g, "");
    // La virgule fait partie du fragment en gras : « bleiben gültig, solange ».
    expect(html).toContain("<strong>Vos horaires d’origine restent valables,</strong>");
    expect(translateFrenchText("Vos horaires d’origine restent valables", "de")).toBe("Ihre ursprünglichen Zeiten bleiben gültig");
  });
});
