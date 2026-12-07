import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";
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
    expect(text).toContain("Biscuit · Samstag, 12. Dezember");
    // Plage sur un seul mois : « 18.–21. Dez. », pourcentage « 12 % ».
    expect(text).toContain("18.–\u206021.\u00a0Dez.");
    expect(text).not.toContain("18. Dez. – 21. Dez.");
    expect(text).toContain("12\u00a0%");
    expect(text).toContain("Ausstehend");
    expect(text).not.toContain("Warteschleife");
    expect(text).toContain("Mit Premium sparen Sie bei Ihrer nächsten Buchung 3,50\u00a0€ und erhalten 63 Treuepunkte.");
    expect(text).toContain("265 Treuepunkte bis zur Prämie: 5\u00a0€ Rabatt.");
    expect(text).toContain("35 Treuepunkte");
    expect(text).toContain("Ihre Buchungen, Ihre Treuepunkte und nützliche Aktionen an einem Ort.");
    expect(text).toContain("0 abgeschlossene Betreuungen.");
    expect(text).toContain("Stufe Bronze");

    const one = await germanText({ data: dashboard({ stats: { completedBookings: 1, totalSpent: 0, nextBookingCount: 0 } }) });
    expect(one).toContain("1 abgeschlossene Betreuung.");
    expect(one).toContain("Beispiel bei 81,00\u00a0€: 8,10\u00a0€ gespart und 145 Treuepunkte.");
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

  // Décision : « Pattes » se dit « Treuepunkte » en allemand, partout
  // (« Pfotenpunkte » était un mot inventé).
  it("« Treuepunkte » partout, plus de « Pfotenpunkte »", () => {
    for (const catalogue of [curatedDeCatalogue, generatedDeCatalogue]) {
      expect(Object.values(catalogue).filter((text) => /Pfote/i.test(text))).toEqual([]);
    }
    expect(translateFrenchText("Pattes", "de")).toBe("Treuepunkte");
    expect(translateFrenchText("Mes Pattes", "de")).toBe("Meine Treuepunkte");
    expect(translateFrenchText("1 euro = 1 Patte", "de")).toBe("1 Euro = 1 Treuepunkt");
    expect(translateFrenchText("Le programme fidélité gratuit permet de gagner 1 Patte par euro dépensé.", "de")).toBe("Mit dem kostenlosen Treueprogramm sammeln Sie 1 Treuepunkt pro ausgegebenem Euro.");
    expect(translateFrenchText("Que deviennent mes Pattes si j’arrête Premium ?", "de")).toBe("Was passiert mit meinen Treuepunkten, wenn ich Premium beende?");
  });

  // Carte « Nächste Buchung » : une garderie d’un seul jour (avec une
  // modification à payer) s’affichait « Biscuit · samedi 12 décembre » sur
  // les captures H5 allemandes. Même date dans chaque langue.
  it("carte « Nächste Buchung » : garderie d’un jour, date dans la langue", async () => {
    const dayCare = dashboard({
      upcomingBookings: [booking(1, {
        serviceType: "DAY_CARE",
        status: "CONFIRMED",
        startDate: "2026-12-12T08:00:00.000Z",
        endDate: "2026-12-12T17:00:00.000Z",
        hoursProposal: { gapCents: 1000, deadlineAt: "2026-12-11T19:00:00.000Z" },
      })],
      stats: { completedBookings: 0, totalSpent: 35, nextBookingCount: 1 },
    });
    const de = await germanText({ data: dayCare, userName: "Camille Martin" });
    expect(de).toContain("Nächste Buchung");
    expect(de).toContain("Biscuit · Samstag, 12. Dezember");
    expect(de).not.toContain("Samstag, 12. Dezember –");
    expect(de).not.toMatch(/samedi|décembre/);

    // Ligne « animal · date » de la carte, telle que rendue (sans traducteur).
    const card = async (locale: Locale) => (await render(locale, { data: dayCare }))
      .replace(/<!-- -->/g, "")
      .match(/<p class="mt-1 text-gray-600">(.*?)<\/p>/)?.[1];
    expect(await card("fr")).toBe("Biscuit · samedi 12 décembre");
    expect(await card("en")).toBe("Biscuit · Saturday 12 December");
    expect(await card("es")).toBe("Biscuit · sábado, 12 de diciembre");
  });

  // L’échappement «   » des entrées doit devenir une espace insécable,
  // jamais s’afficher tel quel.
  it("aucune séquence « \\u00a0 » écrite telle quelle à l’écran", async () => {
    const literal = /\\u[0-9a-f]{4}/i;
    for (const catalogue of [curatedDeCatalogue, generatedDeCatalogue]) {
      expect(Object.values(catalogue).filter((text) => literal.test(text))).toEqual([]);
    }
    for (const variant of variants()) {
      expect(await germanText(variant)).not.toMatch(literal);
    }
    expect(displayedGerman(await renderHistory("de", { bookings: historyBookings() }))).not.toMatch(literal);
  });

  // Relecture du 6/12 (§4) : formes retenues.
  it("« Laufend », « Verschiebungsanfrage », « 24 Std. », « −10 % », « Premium-Abzeichen », « Meldung senden »", () => {
    expect(translateFrenchText("En cours", "de")).toBe("Laufend");
    expect(translateFrenchText("Demande de report Premium", "de")).toBe("Premium-Verschiebungsanfrage");
    expect(translateFrenchText("Envoyer le rapport", "de")).toBe("Meldung senden");
    expect(translateFrenchText("Badge Premium visible dans l'espace client", "de")).toBe("Premium-Abzeichen im Kundenbereich sichtbar");
    expect(translateFrenchText("-10 % jusqu'à 20 € par réservation, sans cumul avec une autre remise", "de"))
      .toBe("10 % Rabatt, höchstens 20 € pro Buchung, nicht mit anderen Rabatten kombinierbar");
    expect(translateFrenchText("Premium donne -10% jusqu’à 20 € par réservation, sans cumul avec une autre remise, les Pattes doublées, la priorité vacances, une demande de report prioritaire au moins 24h avant sous réserve de disponibilité, et le badge Premium.", "de"))
      .toContain("eine vorrangige Verschiebungsanfrage");
    const curated = Object.values(curatedDeCatalogue);
    expect(curated.filter((text) => /Läuft|Premium-Badge|Antrag auf Verschiebung|Bericht senden|24 Stunden vorher|bis zu 24 Stunden/.test(text))).toEqual([]);
    // Remise : vrai signe moins et espace insécable, jamais « -10 % » ni « −10 % bis zu ».
    expect(curated.filter((text) => /(^|[^\w−])-\d+\s?%|−\d+ ?%\s?bis zu/.test(text))).toEqual([]);
  });

  // Relecteur d'allemand (PR #52) : carte Premium de l’accueil, « höchstens
  // 20 € » d’un bloc (insécables avant « % », après « höchstens », avant « € »).
  it("carte Premium : « Mit Premium: −10 % (höchstens 20 €) und doppelte Treuepunkte. »", () => {
    const expected = "Mit Premium: \u221210\u00a0% (höchstens\u00a020\u00a0€) und doppelte Treuepunkte.";
    expect(curatedDeCatalogue["Passez à -10 % jusqu’à 20 € et doublez vos Pattes."]).toBe(expected);
    expect(translateFrenchText("Passez à -10 % jusqu’à 20 € et doublez vos Pattes.", "de")).toBe(expected);
    expect(Object.values(curatedDeCatalogue).filter((text) => /bis zu 20/.test(text))).toEqual([]);
  });

  // Relecteur d'allemand (PR #52) : jamais « bis höchstens » (redondant) ni
  // « bis zu » devant le plafond Premium de 20 €.
  it("plafond Premium : « (höchstens 20 € pro Buchung) » et titre de l’abonnement", () => {
    const active = "Remise de 10 % plafonnée à 20 € par réservation, Pattes doublées et priorité vacances sont actives.";
    const expected = "10\u00a0% Rabatt (höchstens\u00a020\u00a0€ pro Buchung), doppelte Treuepunkte und Vorrang in der Urlaubszeit sind aktiv.";
    expect(curatedDeCatalogue[active]).toBe(expected);
    expect(translateFrenchText(active, "de")).toBe(expected);
    expect(translateFrenchText("-10 % jusqu’à 20 €", "de")).toBe("\u221210\u00a0%, höchstens\u00a020\u00a0€");
    expect(Object.values(curatedDeCatalogue).filter((text) => /bis höchstens|bis zu[\s\u00a0]*20/.test(text))).toEqual([]);
  });

  // Étape 3 de la réservation (revue Design du 6/12, point 1) : le bouton de
  // l’étape est « Weiter & buchen → », aucun « Bezahlen ». L’encadré ne cite
  // donc aucun bouton, dans aucune langue.
  it("étape 3 : l’encadré « Fragen zum Preis? » ne cite aucun bouton", () => {
    const french = "Envoyez le récapitulatif à l'équipe avant de payer. La réservation ne sera pas validée tant que vous ne cliquez pas sur le paiement.";
    expect(translateFrenchText(french, "de")).toBe("Senden Sie uns die Übersicht vor der Zahlung. Die Buchung gilt erst, wenn Sie die Zahlung abschließen.");
    for (const locale of ["de", "en", "es"] as const) {
      expect(translateFrenchText(french, locale)).not.toMatch(/[„“”"«»]|Bezahlen|abgeschickt|Pay\b|Pagar\b/);
    }
    expect(translateFrenchText("Continuer & réserver →", "de")).toBe("Weiter & buchen →");
  });

  it("défauts connus : « Problem melden » et « Tierprofil »", () => {
    expect(translateFrenchText("Signaler un problème", "de")).toBe("Problem melden");
    expect(translateFrenchText("Profil compagnon en attente — mode simulation actif", "de")).toBe("Tierprofil ausstehend – Simulationsmodus aktiv");
  });
});

// Historique des réservations (/history) : mêmes règles que l’accueil.
type HistoryViewProps = Parameters<typeof import("@/components/dashboard/BookingHistoryView").BookingHistoryView>[0];
type HistoryVariant = Partial<HistoryViewProps>;

const HISTORY_NOW = new Date("2026-12-06T12:00:00.000Z");
const DISCOUNT_LABELS = ["Remise long séjour -10 %", "Offre semaine -15 %", "Offre 1re réservation -10 %", "Forfait garderie 5 jours", "Avantage Premium -10 %", "Code promo NOEL10"];
const CANCEL_ERRORS = [
  "Annulation impossible",
  "Non connecté",
  "Confirmation requise",
  "Confirmation invalide",
  "Réservation introuvable",
  "Pour annuler une réservation directe, contactez Mégane au 07 64 46 12 70.",
  "Cette réservation ne peut plus être annulée en ligne",
  "La prestation a déjà commencé",
  "La réservation vient d’être modifiée. Rechargez la page.",
  "Autorisation Stripe introuvable, contactez le support",
  "Paiement encaissé sans identifiant Stripe : remboursement manuel requis.",
  "Un paiement du solde est en cours de traitement. Revenez dans quelques minutes.",
  "Impossible d’annuler la réservation",
];

const historyBooking = (index: number, overrides: Partial<HistoryViewProps["bookings"][number]> = {}): HistoryViewProps["bookings"][number] => ({
  id: `history-booking-${index}`,
  startDate: "2026-12-12T12:00:00.000Z",
  endDate: "2026-12-15T12:00:00.000Z",
  status: STATUSES[index % STATUSES.length],
  serviceType: SERVICES[index % SERVICES.length],
  pets: [{ name: "Biscuit" }],
  totalPrice: 81,
  createdAt: "2026-12-01T12:00:00.000Z",
  ...overrides,
});

// Chaque statut avec chaque service, passages, adresse, solde prélevé ou à
// régler, chaque remise et la dernière minute, sans animal, réservation passée.
function historyBookings() {
  return [
    ...STATUSES.flatMap((status, index) => SERVICES.map((serviceType, offset) => historyBooking(index * SERVICES.length + offset, { status, serviceType }))),
    historyBooking(100, { status: "CONFIRMED", serviceType: "DROP_IN", pets: [], serviceDetails: { serviceAddress: "12 rue des Lilas, 77700 Serris", visitSlots: [{ date: "2026-12-12T12:00:00.000Z", startTime: "10:00", duration: 30 }] } }),
    historyBooking(101, { status: "PENDING", serviceType: "DOG_WALKING", serviceDetails: { visitSlots: [{ date: "2026-12-12T12:00:00.000Z", startTime: "10:00", duration: 60 }, { date: "2026-12-13T12:00:00.000Z", startTime: "10:00", duration: 60 }] } }),
    historyBooking(102, { status: "CONFIRMED", paymentPlan: "DEPOSIT_BALANCE", balance: { amountDue: 81, dueAt: "2026-12-12T12:00:00.000Z", state: "SCHEDULED" } }),
    historyBooking(103, { status: "CONFIRMED", paymentPlan: "DEPOSIT_BALANCE", balance: { amountDue: 81, dueAt: "2026-12-05T12:00:00.000Z", state: "PAYABLE" } }),
    ...DISCOUNT_LABELS.map((discountLabel, index) => historyBooking(110 + index, {
      totalPrice: 81.5,
      pricingSummary: { priceBeforeDiscounts: 90, discountLabel, couponCode: discountLabel.match(/^Code promo (\S+)$/)?.[1] ?? null, discountAmount: 9, lastMinuteFee: index === 0 ? 0.5 : 0 },
    })),
    historyBooking(120, { status: "COMPLETED", startDate: "2026-11-02T12:00:00.000Z", endDate: "2026-11-02T12:00:00.000Z" }),
    historyBooking(121, { status: "CONFIRMED", serviceType: "DAY_CARE", startDate: "2026-12-28T12:00:00.000Z", endDate: "2027-01-02T12:00:00.000Z" }),
    historyBooking(122, { status: "CONFIRMED", serviceType: "DOG_WALKING", startDate: "2026-11-30T12:00:00.000Z", endDate: "2026-12-02T12:00:00.000Z" }),
  ];
}

function historyVariants(): HistoryVariant[] {
  const bookings = historyBookings();
  const deposit = bookings.find((booking) => booking.paymentPlan === "DEPOSIT_BALANCE")!;
  return [
    ...["all", "active", "past", "CANCELLED"].map((filter) => ({ bookings, filter })),
    { bookings: [], filter: "all" },
    { bookings, bookingToCancel: bookings[0] },
    { bookings, bookingToCancel: deposit, cancelConfirmed: true, cancelLoading: true },
    ...CANCEL_ERRORS.map((cancelError) => ({ bookings, bookingToCancel: bookings[0], cancelError })),
  ];
}

async function renderHistory(locale: Locale, variant: HistoryVariant) {
  language.locale = locale;
  const { BookingHistoryView } = await import("@/components/dashboard/BookingHistoryView");
  return renderToString(createElement(BookingHistoryView, {
    bookings: [],
    filter: "all",
    onFilterChange: () => {},
    now: HISTORY_NOW,
    bookingToCancel: null,
    cancelConfirmed: false,
    cancelLoading: false,
    cancelError: "",
    onAskCancel: () => {},
    onCancelConfirmedChange: () => {},
    onConfirmCancel: () => {},
    onCloseCancel: () => {},
    ...variant,
  }));
}

// Espaces insécables lus comme des espaces.
const displayedGerman = (html: string) => html
  .split(/(<span data-no-translate="true"[^>]*>(?:[^<]|<!-- -->)*<\/span>)/)
  .map((part) => part.startsWith("<span data-no-translate")
    ? part.replace(/<[^>]*>/g, "")
    : part.split(/<[^>]*>/).map((text) => translateFrenchText(decode(text), "de")).join(""))
  .join("")
  .replace(/ /g, " ");

describe("historique des réservations : textes allemands écrits à la main", () => {
  it("tous les états de l’historique : statuts, services, filtres, actions, annulation", async () => {
    const texts = new Set<string>();
    for (const variant of historyVariants()) {
      translatableTexts(await renderHistory("de", variant)).forEach((text) => texts.add(text));
    }
    expect(texts.size).toBeGreaterThan(50);
    for (const text of ["Toutes", "Terminées", "Annulées", "Terminée", "Annulée", "Pension", "Visite", "Demander un report", "Annuler la réservation", "← Retour au dashboard", "Garder"]) {
      expect(texts).toContain(text);
    }
    expect(missing(texts)).toEqual([]);
  });

  it("filtres, statuts, services, dates, montants et actions en allemand", async () => {
    const html = await renderHistory("de", { bookings: historyBookings() });
    // Montants et dates insécables : « 81 € », « 12. Dez. 2026 ».
    expect(html).toContain(">81\u00a0€<");
    expect(html).toContain("12.\u00a0Dez.\u00a02026");
    const all = displayedGerman(html);
    expect(all).toContain("← Zurück zum Kundenbereich");
    expect(all).toContain("Alle");
    expect(all).toContain("Abgeschlossen");
    expect(all).toContain("Storniert");
    // Plages : un seul mois « 12.–15. Dez. 2026 », sinon deux dates.
    expect(all).toContain("Übernachtung bei der Tiersitterin — 12.–\u206015. Dez. 2026");
    expect(all).toContain("Hausbesuch — 12.–\u206015. Dez. 2026");
    expect(all).toContain("— 30. Nov. – 2. Dez. 2026");
    expect(all).toContain("81 €");
    expect(all).toContain("81,50 €");
    expect(all).toContain("Verschiebung anfragen");
    expect(all).toContain("Stornieren");
    expect(all).toContain("1 Besuch · nächster: 12. Dez. 2026 um 10:00 (30 Min.)");
    expect(all).toContain("2 Besuche · nächster: 12. Dez. 2026 um 10:00 (60 Min.)");
    expect(all).toContain("Restzahlung von 81,00 € wird automatisch abgebucht am 12. Dez. 2026");
    expect(all).toContain("Preis vor Rabatt: 90,00 €");
    expect(all).toContain("Rabatt für lange Aufenthalte −10 %: −9,00 €");
    expect(all).toContain("Gutscheincode NOEL10: −9,00 €");
    expect(all).toContain("Last-Minute-Zuschlag: +0,50 €");
    expect(all).toContain("Wochentagsangebot −15 %");
    expect(all).toContain("Angebot für die erste Buchung −10 %: −9,00 €");
    expect(all).toContain("Tier");
    expect(all).toContain("Tagesbetreuung — 28. Dez. 2026 – 2. Jan. 2027");
    expect(all).toContain("Übernachtung bei der Tiersitterin — 2. Nov. 2026");
    for (const wrong of ["Vollendet", "Abgesagt", "Beantragen Sie", "Dashboard", "Pension", "Toutes", "Bei ", "81€", "Halten", "Abbrechen", "Gleichgewicht", "/2026", "1. Buchungsangebot", "-9,00", "Pfoten"]) {
      expect(all).not.toContain(wrong);
    }

    const dialog = displayedGerman(await renderHistory("de", { bookings: [], bookingToCancel: historyBooking(1), cancelLoading: true }));
    expect(dialog).toContain("Diese Buchung stornieren?");
    expect(dialog).toContain("Stattdessen Verschiebung anfragen");
    expect(dialog).toContain("Wird storniert …");
    expect(dialog).toContain("Buchung behalten");
  });

  // Revue Design du 6/12, point 2 : libellés courts, hauteur libre et texte
  // qui défile, boutons toujours visibles (375 × 667).
  it("fenêtre d’annulation : libellés courts, texte défilant, boutons à hauteur libre", async () => {
    const html = await renderHistory("de", { bookings: [], bookingToCancel: historyBooking(1, { paymentPlan: "DEPOSIT_BALANCE" }) });
    const buttons = [...html.matchAll(/<button[^>]*>((?:[^<]|<!-- -->)*)<\/button>/g)].map((match) => translateFrenchText(decode(match[1]), "de"));
    expect(buttons.slice(-2)).toEqual(["Stornieren", "Buchung behalten"]);
    expect(Object.values(curatedDeCatalogue)).not.toContain("Stornierung bestätigen");
    expect(html).toContain("min-h-0 overflow-y-auto overscroll-contain");
    // Revue du 6/12 (nouvelle vérification), remarque 1 : au plus 90 % de la
    // hauteur visible, mesuré à 375 × 553, 375 × 667 et 390 × 844.
    expect(html).toContain("flex max-h-[90dvh] w-full max-w-lg flex-col");
    expect(html).not.toContain("max-h-full");
    // Boutons l’un sous l’autre sur téléphone, côte à côte à partir de « sm ».
    expect(html).toContain("flex shrink-0 flex-col gap-3 px-6 pb-6 pt-4 sm:flex-row");
    expect(html).not.toMatch(/<button[^>]*class="h-11 /);
    expect(html).toMatch(/<button[^>]*class="min-h-11 /);
  });

  // Revue Design du 6/12 (375 × 553), point 1 : la case à cocher était dans la
  // zone qui défile, invisible alors que le bouton rouge restait désactivé.
  it("fenêtre d’annulation : case à cocher hors de la zone qui défile, dégradé en bas du texte", async () => {
    for (const plan of [{ paymentPlan: "DEPOSIT_BALANCE" as const }, {}]) {
      const html = await renderHistory("de", { bookings: [], bookingToCancel: historyBooking(1, plan), cancelError: "Fehler" });
      const scrollStart = html.indexOf("min-h-0 overflow-y-auto overscroll-contain");
      const fixedStart = html.indexOf("shrink-0 border-t border-gray-100 px-6 pt-4");
      const checkbox = html.indexOf("type=\"checkbox\"");
      const buttons = html.indexOf("flex shrink-0 flex-col gap-3");
      expect(scrollStart).toBeGreaterThan(-1);
      // Zone qui défile, puis zone fixe (case et erreur), puis boutons.
      expect(fixedStart).toBeGreaterThan(scrollStart);
      expect(checkbox).toBeGreaterThan(fixedStart);
      expect(html.indexOf("Fehler")).toBeGreaterThan(fixedStart);
      expect(buttons).toBeGreaterThan(checkbox);
      const scrollArea = html.slice(scrollStart, fixedStart);
      expect(scrollArea).not.toContain("checkbox");
      expect(scrollArea).toContain("Demander un report à la place");
      // Dégradé collé en bas de la zone qui défile, dernier élément de cette zone.
      expect(html).toContain("<div aria-hidden=\"true\" class=\"pointer-events-none sticky bottom-0 h-6 bg-gradient-to-t from-white to-white/0\"></div></div><div class=\"shrink-0 border-t");
    }
    expect(translateFrenchText("Je confirme l’annulation de cette réservation.", "de")).toBe("Ich bestätige die Stornierung dieser Buchung.");
  });

  // Même revue, point 2 : libellé blanc sur rose pâle (opacité 40 %) peu
  // lisible. Désactivé : rouge 800 sur rouge 100 (Tailwind 4), 6,85:1 mesuré
  // dans Chromium, au-delà de 4,5:1 (WCAG AA, texte).
  it("fenêtre d’annulation : bouton désactivé lisible, contraste AA", async () => {
    const html = await renderHistory("de", { bookings: [], bookingToCancel: historyBooking(1) });
    const button = html.match(/<button type="button" disabled="" class="([^"]*)"/);
    expect(button?.[1]).toContain("disabled:bg-red-100 disabled:text-red-800");
    expect(button?.[1]).not.toContain("opacity");
    // Couleurs Tailwind 4 converties en sRGB par Chromium.
    const luminance = ([r, g, b]: number[]) => {
      const [lr, lg, lb] = [r, g, b].map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const ratio = (front: number[], back: number[]) => {
      const [light, dark] = [luminance(front), luminance(back)].sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    };
    const red800 = [159, 7, 18];
    const red100 = [255, 226, 226];
    expect(ratio(red800, red100)).toBeGreaterThanOrEqual(4.5);
    // Avant : blanc sur rouge 600 à 40 % d’opacité sur fond blanc.
    const before = [245, 153, 157];
    expect(ratio([255, 255, 255], before)).toBeLessThan(4.5);
  });

  it("le français ne change pas", async () => {
    const html = (await renderHistory("fr", { bookings: historyBookings(), now: HISTORY_NOW }))
      .replace(/<!-- -->/g, "").replace(/[\u00a0\u202f]/g, " ");
    expect(html).not.toContain("data-no-translate");
    expect(html).toContain("← Retour au dashboard");
    expect(html).toContain(">Toutes<");
    expect(html).toContain(">Terminées<");
    expect(html).toContain("Pension —  12/12/2026 au 15/12/2026");
    // Montants typographiés : « 81 € », « 81,50 € », « −9,00 € ».
    expect(html).toContain(">81 €<");
    expect(html).toContain(">81,50 €<");
    expect(html).not.toMatch(/\d€/);
    expect(html).toContain("1 passage · prochain : 12/12/2026 à 10:00 (30 min)");
    expect(html).toContain("2 passages · prochain : 12/12/2026 à 10:00 (60 min)");
    expect(html).toContain("Solde de 81,00 € prélevé automatiquement le 12/12/2026");
    expect(html).toContain("Remise long séjour -10 % : −9,00 €");
    expect(html).toContain("Prix avant remise : 90,00 €");
    expect(html).toContain("Dernière minute : +0,50 €");
    expect(html).toContain(">Annuler<");
    expect(html).not.toContain("Annuler la réservation");
  });

  // Revue Design : apostrophe typographique (’) dans les textes français de la
  // fenêtre d’annulation et de l’historique, messages d’erreur de l’API compris.
  it("français : pas d’apostrophe droite dans l’historique ni dans la fenêtre d’annulation", async () => {
    const texts = new Set<string>();
    for (const variant of historyVariants()) {
      translatableTexts(await renderHistory("fr", variant)).forEach((text) => texts.add(text));
    }
    expect(texts).toContain("Je confirme l’annulation de cette réservation.");
    expect(texts).toContain("Confirmer l’annulation");
    expect([...texts].filter((text) => text.includes("'"))).toEqual([]);
    const { readFileSync } = await import("node:fs");
    const route = readFileSync("src/app/api/bookings/[bookingId]/cancel/route.ts", "utf8");
    const apiErrors = [...route.matchAll(/error: "([^"]*)"/g)].map((match) => match[1]);
    expect(apiErrors).toContain("Impossible d’annuler la réservation");
    expect(apiErrors.filter((text) => text.includes("'"))).toEqual([]);
  });
});

// Décision de La Patte Dorée et du relecteur d’allemand : l’état ACCEPTING
// (« Validation en cours ») se dit « Bestätigung läuft », ni « Wird geprüft »
// ni « Wird bestätigt », à l’accueil comme dans l’historique.
describe("statut « Validation en cours » : « Bestätigung läuft »", () => {
  const EXPLANATION = "Mégane a accepté votre demande. Le paiement est en cours de confirmation.";

  it("accueil, historique et dictionnaires", async () => {
    expect(translateFrenchText("Validation en cours", "de")).toBe("Bestätigung läuft");
    const home = await germanText({ data: dashboard({ upcomingBookings: [booking(1, { status: "ACCEPTING" })], stats: { completedBookings: 0, totalSpent: 0, nextBookingCount: 1 } }) });
    const history = displayedGerman(await renderHistory("de", { bookings: [historyBooking(1, { status: "ACCEPTING" })] }));
    for (const text of [home, history]) {
      expect(text).toContain("Bestätigung läuft");
      // Casse respectée : la ligne explicative dit « Die Zahlung wird bestätigt. »
      expect(text).not.toMatch(/Wird geprüft|Wird bestätigt/);
    }
    for (const catalogue of [curatedDeCatalogue, generatedDeCatalogue]) {
      expect(Object.values(catalogue).filter((text) => /^Wird (bestätigt|geprüft)$/.test(text))).toEqual([]);
    }
  });

  it("trois états lisibles côté client : demande envoyée, paiement en cours, confirmée", async () => {
    const home = (status: string) => germanText({ data: dashboard({ upcomingBookings: [booking(1, { status })], stats: { completedBookings: 0, totalSpent: 0, nextBookingCount: 1 } }) });
    const history = async (status: string) => displayedGerman(await renderHistory("de", { bookings: [historyBooking(1, { status })] }));
    expect(await home("PENDING")).toContain("Anfrage gesendet");
    expect(await history("PENDING")).toContain("Ausstehend");
    expect(await home("ACCEPTING")).toContain("Bestätigung läuft");
    expect(await history("ACCEPTING")).toContain("Bestätigung läuft");
    expect(await home("CONFIRMED")).toContain("Bestätigt");
    expect(await history("CONFIRMED")).toContain("Bestätigt");
  });

  it("historique : ligne explicative sous la pastille, pour cet état seulement", async () => {
    const accepting = await renderHistory("fr", { bookings: [historyBooking(1, { status: "ACCEPTING" })] });
    expect(accepting).toContain(EXPLANATION);
    for (const status of STATUSES.filter((status) => status !== "ACCEPTING")) {
      expect(await renderHistory("fr", { bookings: [historyBooking(1, { status })] })).not.toContain(EXPLANATION);
    }
    expect(displayedGerman(await renderHistory("de", { bookings: [historyBooking(1, { status: "ACCEPTING" })] })))
      .toContain("Mégane hat Ihre Anfrage angenommen. Die Zahlung wird bestätigt.");
    expect(translateFrenchText(EXPLANATION, "en")).toBe("Mégane has accepted your request. Your payment is being confirmed.");
    expect(translateFrenchText(EXPLANATION, "es")).toBe("Mégane ha aceptado su solicitud. Se está confirmando el pago.");
  });
});
