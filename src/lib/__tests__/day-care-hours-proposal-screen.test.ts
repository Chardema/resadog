import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n-core";
import type { HoursProposalViewState } from "@/components/booking/HoursProposalView";

// Fiche client de la modification proposée (maquette H1, états A à E), rendue
// côté serveur avec des données d'exemple.
let locale: Locale = "fr";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale }),
}));

async function render(state: HoursProposalViewState, overrides: Record<string, unknown> = {}) {
  const { HoursProposalView } = await import("@/components/booking/HoursProposalView");
  return renderToStaticMarkup(createElement(HoursProposalView, {
    state,
    bookingStatus: "CONFIRMED",
    petNames: "Biscuit",
    startDate: "2026-12-12",
    endDate: "2026-12-12",
    before: { startTime: "09:30", endTime: "19:30", totalCents: 3500 },
    after: { startTime: "09:30", endTime: "23:30", totalCents: 4500 },
    gapCents: 1000,
    deadlineAt: "2026-12-11T19:00:00.000Z",
    note: "Vous restez jusqu'à la fermeture du parc.",
    cancelledBySitter: true,
    originalValid: true,
    receiptEmail: "camille@exemple.fr",
    errorCode: null,
    actionBase: "/api/bookings/booking-1/hours-proposal",
    phoneE164: "+33764461270",
    ...overrides,
  })).replace(/[  ]/g, " ").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
}

describe("fiche client : modification proposée (H1)", () => {
  it("A. en attente : avant, maintenant, écart, règle écrite avant les deux boutons", async () => {
    locale = "fr";
    const html = await render("AWAITING");
    expect(html).toContain("Garderie de <span data-no-translate=\"true\">Biscuit</span>");
    expect(html).toContain("samedi 12 décembre");
    expect(html).toContain("9 h 30 à 19 h 30 · 35 €");
    expect(html).toContain("9 h 30 à 23 h 30 · 45 €");
    expect(html).toContain("Écart à payer");
    expect(html).toContain("À payer avant le <span data-no-translate=\"true\">vendredi 11 décembre, 20 h</span>");
    expect(html.indexOf("Vos horaires d’origine restent valables")).toBeLessThan(html.indexOf("Payer l’écart de"));
    expect(html).toContain('action="/api/bookings/booking-1/hours-proposal/checkout"');
    expect(html).toContain('action="/api/bookings/booking-1/hours-proposal/refuse"');
    expect(html).toContain("Refuser la modification");
    expect(html).toContain("Mot de Mégane</strong>");
    expect(html).not.toContain("(en français)");
  });

  it("B. payée : nouveaux horaires, reçu envoyé, horaires d'origine dans l'historique, pas de paiement", async () => {
    const html = await render("PAID");
    expect(html).toContain("Modification payée.");
    expect(html).toContain("Un reçu est parti à <span data-no-translate=\"true\">camille@exemple.fr</span>");
    expect(html).toContain("Historique");
    expect(html).toContain("Horaires d’origine<span data-no-translate=\"true\"> : 9 h 30 à 19 h 30 · 35 €");
    expect(html).not.toContain("/checkout");
  });

  it("C. refusée : horaires d'origine, appel de Mégane, rien en rouge", async () => {
    const html = await render("REFUSED");
    expect(html).toContain("Vous avez refusé la modification.");
    expect(html).toContain("Vous restez plus longtemps que prévu ? Appelez Mégane avant.");
    expect(html).toContain('href="tel:+33764461270"');
    expect(html).not.toMatch(/bg-red|text-red/);
  });

  it("D. expirée et E. annulée par Mégane : rien à payer, horaires d'origine rappelés", async () => {
    const expired = await render("EXPIRED");
    expect(expired).toContain("Le délai pour payer est passé");
    expect(expired).toContain("C’était jusqu’au <span data-no-translate=\"true\">vendredi 11 décembre, 20 h</span>");
    expect(expired).toContain("Appeler Mégane pour changer");
    const cancelled = await render("CANCELLED");
    expect(cancelled).toContain("Mégane a annulé la modification");
    expect(cancelled).toContain("Rien n’est à payer.");
    expect(cancelled).toContain("9 h 30 à 19 h 30 · 35 €");
  });

  it("annulée par le site (réservation annulée) : pas de « Mégane a annulé », pas d'horaires d'origine", async () => {
    const html = await render("CANCELLED", { cancelledBySitter: false, originalValid: false, bookingStatus: "CANCELLED" });
    expect(html).toContain("La modification est annulée");
    expect(html).not.toContain("restent valables");
  });

  it("en allemand : dates, heures et montants dans la langue du site, mot de Mégane signalé en français", async () => {
    locale = "de";
    const html = await render("AWAITING");
    expect(html).toContain("Samstag, 12. Dezember");
    expect(html).toContain("09:30–23:30 Uhr · 45 €");
    expect(html).toContain("„Vous restez jusqu'à la fermeture du parc.“");
    expect(html).toContain("Freitag, 11. Dezember, 20:00 Uhr");
    expect(html).toContain("Mot de Mégane (en français)");
    locale = "fr";
  });

  it("textes fixes avec apostrophes typographiques ; seul le mot de Mégane garde les siennes", async () => {
    locale = "fr";
    for (const state of ["AWAITING", "PAID", "REFUSED", "EXPIRED", "CANCELLED"] as const) {
      const html = (await render(state)).replace(/<[^>]+>/g, " ").replaceAll("Vous restez jusqu'à la fermeture du parc.", "");
      expect(html, state).not.toMatch(/[A-Za-zÀ-ÿ]'[A-Za-zÀ-ÿ]/);
    }
  });

  it("horaire d’un bloc dans chaque langue (« 9 h 30 à 19 h 30 », « 9:30 am to 7:30 pm », « 09:30–19:30 Uhr »)", async () => {
    const raw = async (value: Locale) => {
      locale = value;
      const { HoursProposalView } = await import("@/components/booking/HoursProposalView");
      return renderToStaticMarkup(createElement(HoursProposalView, {
        state: "AWAITING", bookingStatus: "CONFIRMED", petNames: "Biscuit", startDate: "2026-12-12", endDate: "2026-12-12",
        before: { startTime: "09:30", endTime: "19:30", totalCents: 3500 }, after: { startTime: "09:30", endTime: "23:30", totalCents: 4500 },
        gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z", note: null, cancelledBySitter: false, originalValid: true,
        receiptEmail: null, errorCode: null, actionBase: "/x", phoneE164: "+33764461270",
      }));
    };
    expect(await raw("fr")).toContain("9\u00a0h\u00a030\u00a0à\u00a019\u00a0h\u00a030");
    expect(await raw("en")).toContain("9:30\u00a0am\u00a0to\u00a07:30\u00a0pm");
    expect(await raw("de")).toContain("09:30–19:30\u00a0Uhr");
    // Allemand : insécable après le jour (« 12. Dezember ») et avant « Uhr » ;
    // le français garde ses espaces habituelles.
    const de = (await raw("de")).replace(/<!-- -->/g, "");
    expect(de).toContain("Samstag, 12.\u00a0Dezember");
    expect(de).toContain("Freitag, 11.\u00a0Dezember, 20:00\u00a0Uhr");
    expect(de).not.toMatch(/\d\. [A-ZÄÖÜ]|\d Uhr/);
    expect(await raw("fr")).toContain("samedi 12 décembre");
    locale = "fr";
  });
});

describe("accueil client : bandeau de la modification à payer (H5)", () => {
  async function banner(items: { bookingId: string; petNames: string; startDate: string; gapCents: number; deadlineAt: string }[]) {
    const { HoursProposalBanner } = await import("@/components/booking/HoursProposalBanner");
    return renderToStaticMarkup(createElement(HoursProposalBanner, { items }))
      .replace(/[\u00a0\u202f]/g, " ").replace(/<!-- -->/g, "");
  }
  const biscuit = { bookingId: "booking-1", petNames: "Biscuit", startDate: "2026-12-12", gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z" };
  const roma = { bookingId: "booking-2", petNames: "Roma", startDate: "2026-12-20", gapCents: 800, deadlineAt: "2026-12-19T19:00:00.000Z" };
  const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

  it("une modification : pastille, garde, écart, date limite écrite et un seul bouton vers la fiche", async () => {
    locale = "fr";
    const html = await banner([biscuit]);
    expect(text(html)).toContain("Modification à payer");
    expect(text(html)).toContain("Biscuit · garderie du sam. 12 déc.");
    expect(text(html)).toContain("Écart à payer10 €");
    expect(text(html)).toContain("À payer avant le vendredi 11 décembre, 20 h.");
    expect([...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])).toEqual(["/dashboard/bookings/booking-1/hours"]);
    expect(text(html)).toContain("Voir la modification");
    // Pas de paiement ni de fermeture sur l’accueil.
    expect(html).not.toMatch(/checkout|Payer|Fermer|aria-label="Fermer/);
  });

  it("deux modifications : un seul bandeau, une ligne par garde, la plus urgente en premier", async () => {
    locale = "fr";
    const html = await banner([roma, biscuit]);
    expect(html.match(/<section/g)).toHaveLength(1);
    expect(text(html)).toContain("2 modifications à payer");
    expect(text(html)).toContain("Biscuit · sam. 12 déc.10 € avant ven. 11 déc., 20 h");
    expect(text(html)).toContain("Roma · dim. 20 déc.8 € avant sam. 19 déc., 20 h");
    expect(text(html).indexOf("Biscuit")).toBeLessThan(text(html).indexOf("Roma"));
    expect([...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])).toEqual([
      "/dashboard/bookings/booking-1/hours",
      "/dashboard/bookings/booking-2/hours",
    ]);
  });

  it("aucune modification : aucun bandeau", async () => {
    expect(await banner([])).toBe("");
  });

  it("en allemand : dates et heures de la langue (« 20:00 Uhr »)", async () => {
    locale = "de";
    const html = await banner([biscuit]);
    expect(text(html)).toContain("Freitag, 11. Dezember, 20:00 Uhr");
    expect(text(html)).toContain("10 €");
    locale = "fr";
  });

  it("en allemand, deux modifications : « 10 € zahlbar bis », dates insécables", async () => {
    const { HoursProposalBanner } = await import("@/components/booking/HoursProposalBanner");
    const { translateFrenchText } = await import("@/lib/i18n");
    locale = "de";
    const raw = renderToStaticMarkup(createElement(HoursProposalBanner, { items: [biscuit, roma] })).replace(/<!-- -->/g, "");
    expect(text(raw.replace(/[\u00a0\u202f]/g, " "))).toContain("Biscuit · Sa., 12. Dez.10 € zahlbar bis Fr., 11. Dez., 20:00 Uhr");
    expect(raw).toContain("Sa., 12.\u00a0Dez.");
    expect(raw).toContain("Fr., 11.\u00a0Dez., 20:00\u00a0Uhr");
    expect(raw).not.toMatch(/\d\. [A-ZÄÖÜ]|\d Uhr/);
    // Plus de clé courte « avant → bis » dans le dictionnaire écrit à la main.
    expect(translateFrenchText("avant", "de")).not.toBe("bis");
    locale = "fr";
    expect(text(await banner([biscuit, roma]))).toContain("10 € avant ven. 11 déc., 20 h");
  });
});

