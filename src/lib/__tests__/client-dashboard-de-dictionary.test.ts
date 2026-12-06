import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { translateFrenchText } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-core";
import type { DashboardBooking, DashboardData } from "@/components/dashboard/ClientDashboardView";

// Accueil de l’espace client en allemand : chaque texte que le
// LanguageProvider traduit (nœud de texte hors data-no-translate, attributs
// lus) doit avoir son entrée écrite à la main dans src/lib/i18n.de.ts. Sinon
// le catalogue généré par machine prend le relais (« In der Warteschleife »,
// « Zukunft ») ou le texte reste en français.
const language = vi.hoisted(() => ({ locale: "de" as Locale }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: language.locale }),
}));

const decode = (value: string) => value
  .replace(/&#x27;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// Même lecture que hours-proposal-de-dictionary.test.ts : renderToString garde
// les séparateurs « <!-- --> » entre nœuds de texte voisins, comme le DOM.
function translatableTexts(html: string): string[] {
  const attributes = [...html.matchAll(/\s(?:placeholder|aria-label|title|alt)="([^"]*)"/g)].map((match) => match[1]);
  const texts = html
    .replace(/<span data-no-translate="true"[^>]*>(?:[^<]|<!-- -->)*<\/span>/g, "<>")
    .split(/<[^>]*>/);
  return [...attributes, ...texts].map((text) => decode(text).trim()).filter((text) => /\p{L}/u.test(text));
}

const STATUSES = ["PENDING", "ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "EXPIRED"];
const SERVICES = ["BOARDING", "HOUSE_SITTING", "DAY_CARE", "DROP_IN", "DOG_WALKING"];
const TIERS = ["Bronze", "Argent", "Or", "Diamant"];
const REWARDS = ["5 euros de réduction", "15 euros de réduction", "24 euros de réduction"];

const booking = (index: number, overrides: Partial<DashboardBooking> = {}): DashboardBooking => ({
  id: `b${index}`,
  startDate: "2026-12-12T00:00:00.000Z",
  endDate: "2026-12-12T00:00:00.000Z",
  serviceType: SERVICES[index % SERVICES.length],
  status: STATUSES[index % STATUSES.length],
  pets: [{ name: "Biscuit", imageUrl: null }],
  totalPrice: 35,
  ...overrides,
});

const dashboard = (overrides: Partial<DashboardData> = {}): DashboardData => ({
  upcomingBookings: [],
  loyalty: { paws: 35, tier: { name: "Bronze" }, nextReward: { label: REWARDS[0] }, pawsToNextReward: 265, nextRewardProgress: 12 },
  subscription: null,
  currentPeriodEnd: null,
  cancellationEffectiveAt: null,
  cancelAtPeriodEnd: false,
  stats: { completedBookings: 0, totalSpent: 0, nextBookingCount: 0 },
  ...overrides,
});

// Tous les états de l’accueil : vide, chaque statut et service, plusieurs
// jours, sans animal, solde dû, écart de garderie, Premium actif, résilié ou
// inactif, chaque niveau et récompense, 0, 1 et 2 prestations terminées.
function variants(): Array<{ data: DashboardData | null; userName?: string | null; success?: boolean }> {
  const rows = STATUSES.map((_, index) => booking(index));
  return [
    { data: null, userName: null },
    { data: dashboard(), userName: "Camille Martin" },
    { data: dashboard({ upcomingBookings: rows, stats: { completedBookings: 1, totalSpent: 35, nextBookingCount: rows.length } }), userName: "Camille Martin", success: true },
    ...SERVICES.map((serviceType, index) => ({
      data: dashboard({ upcomingBookings: [booking(index, { serviceType, endDate: "2026-12-15T00:00:00.000Z" })], stats: { completedBookings: 2, totalSpent: 120, nextBookingCount: 1 } }),
    })),
    { data: dashboard({ upcomingBookings: [booking(0, { pets: [], pet: null, balance: { state: "PAYABLE" } })] }) },
    { data: dashboard({ upcomingBookings: [booking(3, { pets: [{ name: "Biscuit", imageUrl: "/images/biscuit.jpg" }], hoursProposal: { gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z" } })] }) },
    { data: dashboard({ subscription: { status: "ACTIVE" }, cancelAtPeriodEnd: true, currentPeriodEnd: "2027-01-12T00:00:00.000Z" }) },
    { data: dashboard({ subscription: { status: "CANCELED" } }) },
    ...TIERS.flatMap((name, index) => [
      { data: dashboard({ loyalty: { paws: 500 * index, tier: { name }, nextReward: REWARDS[index] ? { label: REWARDS[index] } : null, pawsToNextReward: 100, nextRewardProgress: 50 } }) },
    ]),
  ];
}

async function render(locale: Locale, variant: ReturnType<typeof variants>[number]) {
  language.locale = locale;
  const { ClientDashboardView } = await import("@/components/dashboard/ClientDashboardView");
  return renderToString(createElement(ClientDashboardView, {
    data: variant.data,
    userName: variant.userName,
    showSubscriptionSuccess: Boolean(variant.success),
    onCloseSubscriptionSuccess: () => {},
  }));
}

async function dashboardTexts(): Promise<Set<string>> {
  const { DashboardLoading } = await import("@/components/dashboard/ClientDashboardView");
  const texts = new Set(translatableTexts(renderToString(createElement(DashboardLoading))));
  for (const variant of variants()) {
    translatableTexts(await render("de", variant)).forEach((text) => texts.add(text));
  }
  return texts;
}

// Texte affiché après traduction, sans balises.
async function germanText(variant: ReturnType<typeof variants>[number]) {
  const html = await render("de", variant);
  return html
    .split(/(<span data-no-translate="true"[^>]*>(?:[^<]|<!-- -->)*<\/span>)/)
    .map((part) => part.startsWith("<span data-no-translate")
      ? part.replace(/<[^>]*>/g, "")
      : part.split(/<[^>]*>/).map((text) => translateFrenchText(decode(text), "de")).join(""))
    .join("");
}

const missing = (texts: Set<string>) => [...texts].filter((text) => !Object.hasOwn(curatedDeCatalogue, text));

describe("accueil de l’espace client : textes allemands écrits à la main", () => {
  it("tous les états de l’accueil", async () => {
    const texts = await dashboardTexts();
    expect(texts.size).toBeGreaterThan(60);
    expect(texts).toContain("En attente");
    expect(missing(texts)).toEqual([]);
  });

  it("date dans la langue, statut, phrases à nombres et pluriel", async () => {
    const next = dashboard({
      upcomingBookings: [booking(3), booking(0, { startDate: "2026-12-18T00:00:00.000Z", endDate: "2026-12-21T00:00:00.000Z" })],
      stats: { completedBookings: 0, totalSpent: 35, nextBookingCount: 2 },
    });
    const text = await germanText({ data: next, userName: "Camille Martin" });
    expect(text).toContain("Biscuit · Samstag, 12. Dezember");
    expect(text).toContain("18. Dez. – 21. Dez.");
    expect(text).toContain("Ausstehend");
    expect(text).not.toContain("Warteschleife");
    expect(text).toContain("Mit Premium sparen Sie bei Ihrer nächsten Buchung 3,50\u00a0€ und erhalten 63 Pfotenpunkte.");
    expect(text).toContain("265 Pfotenpunkte bis zur Prämie: 5\u00a0€ Rabatt.");
    expect(text).toContain("0 abgeschlossene Betreuungen.");
    expect(text).toContain("Stufe Bronze");

    const one = await germanText({ data: dashboard({ stats: { completedBookings: 1, totalSpent: 0, nextBookingCount: 0 } }) });
    expect(one).toContain("1 abgeschlossene Betreuung.");
    expect(one).toContain("Beispiel bei 81,00\u00a0€: 8,10\u00a0€ gespart und 145 Pfotenpunkte.");
    const two = await germanText({ data: dashboard({ stats: { completedBookings: 2, totalSpent: 0, nextBookingCount: 0 } }) });
    expect(two).toContain("2 abgeschlossene Betreuungen.");
  });

  it("le français ne change pas", async () => {
    const html = (await render("fr", { data: dashboard({ upcomingBookings: [booking(3)], stats: { completedBookings: 0, totalSpent: 35, nextBookingCount: 1 } }), userName: "Camille Martin" }))
      .replace(/<!-- -->/g, "").replace(/[\u00a0\u202f]/g, " ");
    expect(html).not.toContain("data-no-translate");
    expect(html).toContain("Biscuit · samedi 12 décembre");
    expect(html).toContain("Sur votre prochaine réservation, Premium économiserait 3,50 € et rapporterait 63 Pattes.");
    expect(html).toContain("265 Pattes avant 5 euros de réduction.");
    expect(html).toContain("0 prestation terminée.");
    expect(html).toContain("Niveau Bronze");
  });

  it("défauts connus : « Problem melden » et « Tierprofil »", () => {
    expect(translateFrenchText("Signaler un problème", "de")).toBe("Problem melden");
    expect(translateFrenchText("Profil compagnon en attente — mode simulation actif", "de")).toBe("Tierprofil ausstehend – Simulationsmodus aktiv");
  });
});
