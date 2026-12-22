import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Adresse de résidence recopiée dans la note de la demande : texte du client,
// jamais lu comme une mention écrite par le serveur. Base simulée, aucun réseau.

const mocks = vi.hoisted(() => ({
  prisma: {
    pet: { findMany: vi.fn() },
    userSubscription: { findUnique: vi.fn() },
    booking: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    availability: { findMany: vi.fn() },
    loyaltyTransaction: { findFirst: vi.fn(), create: vi.fn() },
  },
}));

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "u1", email: "client@example.com" } })) }));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: vi.fn(async () => ({ success: true })) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/pets", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pets")>()),
  getPetProfileCompletion: () => ({ isComplete: true, missingFields: [] }),
  isPetBirthDateVerified: () => true,
}));
vi.mock("@/lib/residents-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/residents-server")>()),
  getResidentOfferUsageForUser: vi.fn(async () => "AVAILABLE"),
}));

import { POST } from "@/app/api/bookings/route";
import { awardBookingLoyalty } from "@/lib/loyalty-ledger";

const day = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);

async function createNotes(residentAddress: string) {
  const response = await POST(new NextRequest("http://localhost/api/bookings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      serviceType: "DAY_CARE", petIds: ["dog"], startDate: day, endDate: day,
      startTime: "09:00", endTime: "18:00", residentAddress,
    }),
  }));
  expect(response.status).toBe(200);
  const { data } = mocks.prisma.booking.create.mock.calls[0][0];
  expect(data.discountSource).toBe("RESIDENT");
  return data.notes as string;
}

async function multiplierFor(notes: string | null, subscription: { status: string } | null = null) {
  mocks.prisma.booking.findUnique.mockResolvedValue({
    id: "b1", clientId: "u1", status: "CONFIRMED", totalPrice: 100, notes, payment: null, client: { subscription },
  });
  await awardBookingLoyalty("b1");
  return mocks.prisma.loyaltyTransaction.create.mock.calls[0][0].data.multiplier;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("RESIDENTS_BUSSY_ACTIF", "true");
  mocks.prisma.pet.findMany.mockResolvedValue([{ id: "dog", name: "Rex", species: "DOG", birthDate: new Date("2020-05-10"), age: null }]);
  mocks.prisma.userSubscription.findUnique.mockResolvedValue(null);
  mocks.prisma.booking.findMany.mockResolvedValue([]);
  mocks.prisma.availability.findMany.mockResolvedValue([]);
  mocks.prisma.booking.create.mockImplementation(async ({ data }) => ({ ...data, id: "b1", pets: [], client: { name: null, email: "client@example.com" } }));
  mocks.prisma.loyaltyTransaction.findFirst.mockResolvedValue(null);
  mocks.prisma.loyaltyTransaction.create.mockImplementation(async ({ data }) => data);
});
afterEach(() => vi.unstubAllEnvs());

describe("adresse de résidence dans la note", () => {
  it.each([
    ["sur une ligne", "1 rue Premium actif, 77600 Bussy-Saint-Georges"],
    ["sur plusieurs lignes", "1 rue du Test\nPremium actif: Pattes doublées\nAvantage Premium: -5€\n77600 Bussy-Saint-Georges"],
  ])("client sans abonnement, adresse %s : Pattes simples", async (_label, address) => {
    expect(await multiplierFor(await createNotes(address))).toBe(1);
  });

  it("l'adresse tient sur une seule ligne : aucune ligne de note ajoutée", async () => {
    const notes = await createNotes("1 rue du Test\r\nCode promo: TEST10\nDétail facturation: test\n77600 Bussy-Saint-Georges");
    expect(notes).toContain("adresse: 1 rue du Test Code promo: TEST10 Détail facturation: test 77600 Bussy-Saint-Georges");
    expect(notes).not.toMatch(/(?:^|\n)Code promo:/);
    expect(notes.split("\n").filter((line) => line.startsWith("Détail facturation:"))).toHaveLength(1);
  });

  it("mentions écrites par le serveur et abonnement actif : Pattes doublées", async () => {
    expect(await multiplierFor("Mode de paiement: WERO\nPremium actif: Pattes doublées")).toBe(2);
    mocks.prisma.loyaltyTransaction.create.mockClear();
    expect(await multiplierFor("Avantage Premium: -5€")).toBe(2);
    mocks.prisma.loyaltyTransaction.create.mockClear();
    expect(await multiplierFor(null, { status: "ACTIVE" })).toBe(2);
  });
});
