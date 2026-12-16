import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, prismaMock } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  prismaMock: {
    availability: { findMany: vi.fn() },
    booking: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

import { GET } from "@/app/api/admin/availability/route";

const get = async (query: string) => {
  const response = await GET(new Request(`http://localhost:3000/api/admin/availability?${query}`));
  return { status: response.status, body: await response.json() };
};

const day = (key: string) => new Date(`${key}T00:00:00.000Z`);

function booking(id: string, serviceType: string, start: string, end: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    serviceType,
    startDate: day(start),
    endDate: day(end),
    startTime: null,
    endTime: null,
    specialRequests: null,
    status: "CONFIRMED",
    client: { name: `Client ${id}` },
    pets: [{ name: `Animal ${id}` }],
    pet: null,
    ...extra,
  };
}

describe("GET /api/admin/availability : mois et année", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "admin_1", role: "ADMIN" } });
    prismaMock.availability.findMany.mockResolvedValue([]);
    prismaMock.booking.findMany.mockResolvedValue([]);
  });

  it.each([
    "month=abc&year=2026",
    "month=13&year=2026",
    "month=0&year=2026",
    "month=12&year=NaN",
    "month=1&year=1999",
    "month=1.5&year=2026",
  ])("renvoie 400 sans lire la base pour %s", async (query) => {
    const { status, body } = await get(query);

    expect(status).toBe(400);
    expect(body).toEqual({ error: "Mois ou année invalide" });
    expect(prismaMock.availability.findMany).not.toHaveBeenCalled();
    expect(prismaMock.booking.findMany).not.toHaveBeenCalled();
  });

  it("garde « Mois et année requis » si un paramètre manque", async () => {
    const { status, body } = await get("month=12");

    expect(status).toBe(400);
    expect(body).toEqual({ error: "Mois et année requis" });
  });

  it("sans service, ne lit pas les réservations et ne marque aucun jour plein", async () => {
    const { status, body } = await get("month=12&year=2026");

    expect(status).toBe(200);
    expect(body).toEqual({ availabilities: [], bookedDates: {}, unavailableDates: [] });
    expect(prismaMock.booking.findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/availability : jours pleins selon la règle partagée", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "admin_1", role: "ADMIN" } });
    prismaMock.availability.findMany.mockResolvedValue([]);
    prismaMock.booking.findMany.mockResolvedValue([]);
  });

  it("capacité 1 par défaut : un jour de garderie réservé est plein", async () => {
    prismaMock.booking.findMany.mockResolvedValue([booking("a", "DAY_CARE", "2026-12-10", "2026-12-10")]);

    const { body } = await get("month=12&year=2026&serviceType=DAY_CARE");

    expect(body.bookedDates["2026-12-10"].count).toBe(1);
    expect(body.unavailableDates).toEqual([{ date: "2026-12-10", reason: "BOOKED" }]);
  });

  it("capacité 2 : une réservation laisse le jour libre, la seconde le remplit", async () => {
    prismaMock.availability.findMany.mockResolvedValue([
      { id: "av1", date: day("2026-12-10"), available: true, maxSlots: 2, notes: null, serviceType: "DAY_CARE" },
    ]);
    prismaMock.booking.findMany.mockResolvedValue([booking("a", "DAY_CARE", "2026-12-10", "2026-12-10")]);

    const one = await get("month=12&year=2026&serviceType=DAY_CARE");
    expect(one.body.bookedDates["2026-12-10"].count).toBe(1);
    expect(one.body.unavailableDates).toEqual([]);

    prismaMock.booking.findMany.mockResolvedValue([
      booking("a", "DAY_CARE", "2026-12-10", "2026-12-10"),
      booking("b", "DAY_CARE", "2026-12-10", "2026-12-10"),
    ]);
    const two = await get("month=12&year=2026&serviceType=DAY_CARE");
    expect(two.body.unavailableDates).toEqual([{ date: "2026-12-10", reason: "BOOKED" }]);
  });

  it("hébergement : les nuits sont pleines, le jour du départ reste libre", async () => {
    prismaMock.booking.findMany.mockResolvedValue([booking("a", "BOARDING", "2026-12-10", "2026-12-12")]);

    const { body } = await get("month=12&year=2026&serviceType=BOARDING");

    expect(body.unavailableDates).toEqual([
      { date: "2026-12-10", reason: "BOOKED" },
      { date: "2026-12-11", reason: "BOOKED" },
    ]);
  });

  it("visites : un passage accepté ne rend pas le jour plein, un blocage oui", async () => {
    prismaMock.availability.findMany.mockResolvedValue([
      { id: "av1", date: day("2026-12-11"), available: false, maxSlots: 1, notes: null, serviceType: "DROP_IN" },
    ]);
    prismaMock.booking.findMany.mockResolvedValue([
      booking("a", "DROP_IN", "2026-12-10", "2026-12-10", { startTime: "10:00", endTime: "10:30" }),
    ]);

    const { body } = await get("month=12&year=2026&serviceType=DROP_IN");

    expect(body.bookedDates["2026-12-10"].count).toBe(1);
    expect(body.unavailableDates).toEqual([{ date: "2026-12-11", reason: "BLOCKED" }]);
  });
});
