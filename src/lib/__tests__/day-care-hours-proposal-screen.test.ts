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
    error: null,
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
    expect(html.indexOf("Vos horaires d'origine restent valables")).toBeLessThan(html.indexOf("Payer l'écart de"));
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
    expect(html).toContain("Horaires d'origine<span data-no-translate=\"true\"> : 9 h 30 à 19 h 30 · 35 €");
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
    expect(expired).toContain("C'était jusqu'au <span data-no-translate=\"true\">vendredi 11 décembre, 20 h</span>");
    expect(expired).toContain("Appeler Mégane pour changer");
    const cancelled = await render("CANCELLED");
    expect(cancelled).toContain("Mégane a annulé la modification");
    expect(cancelled).toContain("Rien n'est à payer.");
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
});
