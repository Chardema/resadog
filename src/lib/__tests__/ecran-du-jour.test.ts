import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }));

vi.mock("@/lib/db/prisma", () => ({ prisma: { booking: { findMany: mocks.findMany } } }));

import { ACTIONABLE_BOOKING_WHERE, isActionableBooking } from "@/lib/admin-actionable-bookings";
import {
  REFUSAL_REASONS,
  TODAY_TEXTS,
  getAcceptAmount,
  getAcceptConfirmationText,
  getCardHoldText,
  getRefusalReason,
  getUrgencyText,
  sortRequestsToAnswer,
} from "@/lib/admin-today";
import { loadAdminToday } from "@/lib/admin-today-server";

const NOW = new Date("2026-12-17T09:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const completePet = (id: string, name: string) => ({
  id,
  name,
  breed: "Labrador",
  imageUrl: null,
  species: "DOG",
  age: 6,
  birthDate: new Date("2020-03-01T12:00:00.000Z"),
  birthDateProofUrl: "https://utfs.io/f/preuve.pdf",
  birthDateVerifiedAt: new Date("2026-11-01T10:00:00.000Z"),
  weight: 28,
  gender: "MALE",
  spayedNeutered: true,
  medicalInfo: "Aucune",
  behaviorNotes: "Calme",
  feedingSchedule: "Matin et soir",
  medications: "Aucun",
  vetInfo: "Clinique du parc",
  emergencyContact: "06 00 00 00 00",
});

// Données fictives : aucune base réelle.
const fakeBooking = (id: string, status: string, stripePaymentId: string | null) => ({
  id,
  status,
  serviceType: "BOARDING",
  startDate: new Date("2026-12-22T00:00:00.000Z"),
  endDate: new Date("2026-12-24T00:00:00.000Z"),
  startTime: "10:00",
  endTime: "18:00",
  specialRequests: null,
  createdAt: new Date(NOW.getTime() - DAY),
  authorizationExpiresAt: null,
  totalPrice: 90,
  priceBeforeDiscounts: 90,
  paymentPlan: "FULL",
  depositAmount: null,
  balanceAmount: null,
  pet: null,
  pets: [completePet(`pet-${id}`, `Animal ${id}`)],
  client: { name: `Client ${id}`, role: "CLIENT", emailVerified: new Date("2026-10-01T10:00:00.000Z") },
  payment: stripePaymentId ? { amount: 90, paymentMethod: "CARD", stripePaymentId } : null,
});

// Lecture minimale du filtre Prisma partagé, pour le comparer à la règle en mémoire.
type Where = Record<string, unknown>;
function matches(row: ReturnType<typeof fakeBooking>, where: Where): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") return (condition as Where[]).some((part) => matches(row, part));
    if (key === "status") {
      if (typeof condition === "string") return row.status === condition;
      const { in: list, not } = condition as { in?: string[]; not?: string };
      if (list) return list.includes(row.status);
      return row.status !== not;
    }
    if (key === "payment") {
      const inner = (condition as { is: { stripePaymentId: { not: null } } }).is;
      return Boolean(row.payment) && (inner.stripePaymentId.not === null ? row.payment?.stripePaymentId != null : true);
    }
    throw new Error(`Champ non lu par le test : ${key}`);
  });
}

const DATASET = [
  fakeBooking("a", "PENDING", "pi_a"),
  fakeBooking("b", "PENDING", null),
  fakeBooking("c", "ACCEPTING", "pi_c"),
  fakeBooking("d", "CANCELLING", "pi_d"),
  fakeBooking("e", "CONFIRMED", "pi_e"),
  fakeBooking("f", "CANCELLED", "pi_f"),
  fakeBooking("g", "EXPIRED", "pi_g"),
  fakeBooking("h", "PENDING", "pi_h"),
];

describe("écran du jour : règle partagée (C1)", () => {
  beforeEach(() => {
    mocks.findMany.mockReset();
    mocks.findMany.mockImplementation(async ({ where }: { where: Where }) =>
      where === ACTIONABLE_BOOKING_WHERE ? DATASET.filter((row) => matches(row, where)) : [],
    );
  });

  it("même nombre de demandes que la vue d'ensemble et la page des réservations", async () => {
    const overview = DATASET.filter((row) => matches(row, ACTIONABLE_BOOKING_WHERE)).length;
    const bookingsPage = DATASET.filter(isActionableBooking).length;
    const today = await loadAdminToday(NOW);

    expect(overview).toBe(4);
    expect(bookingsPage).toBe(overview);
    expect(today.requests).toHaveLength(overview);
    expect(mocks.findMany.mock.calls[0][0].where).toBe(ACTIONABLE_BOOKING_WHERE);
  });

  it("seules les demandes PENDING peuvent recevoir une réponse", async () => {
    const today = await loadAdminToday(NOW);
    const answerable = today.requests.filter((request) => request.canAnswer).map((request) => request.id);
    expect(answerable.sort()).toEqual(["a", "h"]);
    expect(today.requests.find((request) => request.id === "c")?.tag.label).toBe("Validation en cours");
  });

  it("écran vide : rien dans aucun bloc", async () => {
    mocks.findMany.mockResolvedValue([]);
    const today = await loadAdminToday(NOW);
    expect([today.requests, today.moments, today.alerts, today.follow].every((block) => block.length === 0)).toBe(true);
    expect(TODAY_TEXTS.nothingToDo).toBe("Rien à faire aujourd’hui.");
  });

  it("l'écran est servi par la page de l'équipe, sans cache partagé", () => {
    const page = readFileSync("src/app/(admin)/admin/dashboard/page.tsx", "utf8");
    expect(page).toContain('export const dynamic = "force-dynamic"');
    expect(page).toContain('session.user.role !== "ADMIN" && session.user.role !== "SITTER"');
    expect(page).toContain('redirect("/dashboard")');
    expect(page).toContain("<AdminTodayScreen data={today} />");
  });
});

describe("T2 : fin de réservation de la carte", () => {
  it("date connue", () => {
    const text = getCardHoldText({ createdAt: NOW, authorizationExpiresAt: new Date("2026-12-20T15:30:00.000Z") });
    expect(text).toBe("Carte réservée jusqu’au 20 décembre à 16:30");
  });

  it("date inconnue", () => {
    const text = getCardHoldText({ createdAt: new Date("2026-12-15T10:00:00.000Z"), authorizationExpiresAt: null });
    expect(text).toBe("Demande du 15 décembre. Carte réservée environ 7 jours.");
  });
});

describe("T4 : urgence", () => {
  it("date connue : moins de 48 h", () => {
    expect(getUrgencyText({ createdAt: NOW, authorizationExpiresAt: new Date(NOW.getTime() + 47 * HOUR) }, NOW)).toBe(
      "Il reste moins de 48 h pour répondre.",
    );
    expect(getUrgencyText({ createdAt: NOW, authorizationExpiresAt: new Date(NOW.getTime() + 49 * HOUR) }, NOW)).toBeNull();
  });

  it("date inconnue : demande de plus de 5 jours", () => {
    expect(getUrgencyText({ createdAt: new Date(NOW.getTime() - 6 * DAY), authorizationExpiresAt: null }, NOW)).toBe(
      "Demande de plus de 5 jours. Répondez vite.",
    );
    expect(getUrgencyText({ createdAt: new Date(NOW.getTime() - 4 * DAY), authorizationExpiresAt: null }, NOW)).toBeNull();
  });

  it("tri : urgentes d'abord, puis fin de carte la plus proche", () => {
    const requests = [
      { id: "recente", createdAt: new Date(NOW.getTime() - DAY), authorizationExpiresAt: null },
      { id: "carte-loin", createdAt: NOW, authorizationExpiresAt: new Date(NOW.getTime() + 5 * DAY) },
      { id: "ancienne", createdAt: new Date(NOW.getTime() - 6 * DAY), authorizationExpiresAt: null },
      { id: "carte-proche", createdAt: NOW, authorizationExpiresAt: new Date(NOW.getTime() + 10 * HOUR) },
    ];
    expect(sortRequestsToAnswer(requests, NOW).map((request) => request.id)).toEqual([
      "carte-proche",
      "ancienne",
      "carte-loin",
      "recente",
    ]);
  });
});

describe("T5 : confirmation d'acceptation", () => {
  const base = {
    clientName: "Julie",
    petNames: "Rex",
    startDate: new Date("2026-12-22T00:00:00.000Z"),
    endDate: new Date("2026-12-24T00:00:00.000Z"),
  };

  it("paiement en une fois : montant réservé sur la carte", () => {
    const amount = getAcceptAmount({ paymentPlan: "FULL", totalPrice: 90, depositAmount: null, balanceAmount: null, payment: { amount: 84.5 } });
    expect(getAcceptConfirmationText({ ...base, amount })).toBe(
      "Accepter la demande de Julie pour Rex, du 22 décembre au 24 décembre ? 84,50 € sont débités maintenant.",
    );
  });

  it("paiement en deux fois : acompte maintenant, solde 7 jours avant", () => {
    const amount = getAcceptAmount({ paymentPlan: "DEPOSIT_BALANCE", totalPrice: 300, depositAmount: 90, balanceAmount: 210, payment: { amount: 90 } });
    expect(getAcceptConfirmationText({ ...base, amount })).toBe(
      "Accepter la demande de Julie pour Rex, du 22 décembre au 24 décembre ? 90,00 € sont débités maintenant. Le solde de 210,00 € sera prélevé 7 jours avant le début.",
    );
  });

  it("garde d'un seul jour", () => {
    const amount = getAcceptAmount({ paymentPlan: "FULL", totalPrice: 30, depositAmount: null, balanceAmount: null, payment: null });
    expect(getAcceptConfirmationText({ ...base, endDate: base.startDate, amount })).toBe(
      "Accepter la demande de Julie pour Rex, le 22 décembre ? 30,00 € sont débités maintenant.",
    );
  });
});

describe("T9 : motif de refus", () => {
  it("motif de la liste envoyé tel quel", () => {
    expect(getRefusalReason("Dates indisponibles", "")).toBe("Dates indisponibles");
  });

  it("« Autre » exige un texte libre", () => {
    expect(getRefusalReason("Autre", "   ")).toBeNull();
    expect(getRefusalReason("Autre", "  Travaux à la maison ")).toBe("Travaux à la maison");
  });

  it("motif inconnu refusé", () => {
    expect(getRefusalReason("Inventé", "")).toBeNull();
    expect(REFUSAL_REASONS).toHaveLength(4);
  });
});
