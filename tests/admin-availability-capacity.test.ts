import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, prismaMock } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  prismaMock: {
    availability: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    booking: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

import { GET, POST } from "@/app/api/admin/availability/route";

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

describe("GET /api/admin/availability : notes du jour réservées à l'équipe", () => {
  const withNotes = [
    { id: "av1", date: day("2026-12-10"), available: true, maxSlots: 2, notes: "Arrivée vers 9 h", serviceType: "DAY_CARE" },
    { id: "av2", date: day("2026-12-11"), available: false, maxSlots: 1, notes: "Fermé le 11", serviceType: "DAY_CARE" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.availability.findMany.mockResolvedValue(withNotes);
    prismaMock.booking.findMany.mockResolvedValue([]);
  });

  it.each(["ADMIN", "SITTER"])("%s connecté : les notes sont renvoyées", async (role) => {
    mockAuth.mockResolvedValue({ user: { id: "equipe_1", role } });

    const { status, body } = await get("month=12&year=2026&serviceType=DAY_CARE");

    expect(status).toBe(200);
    expect(body.availabilities.map((a: { notes: string | null }) => a.notes)).toEqual([
      "Arrivée vers 9 h",
      "Fermé le 11",
    ]);
  });

  it.each([
    ["sans connexion", null],
    ["client connecté", { user: { id: "client_1", role: "CLIENT" } }],
  ])("%s : aucune note, le reste de la réponse est inchangé", async (_label, session) => {
    mockAuth.mockResolvedValue(session);

    const { status, body } = await get("month=12&year=2026&serviceType=DAY_CARE");

    expect(status).toBe(200);
    expect(JSON.stringify(body)).not.toContain("Arrivée vers 9 h");
    expect(JSON.stringify(body)).not.toContain("Fermé le 11");
    expect(body.availabilities).toEqual([
      { id: "av1", date: "2026-12-10T00:00:00.000Z", available: true, maxSlots: 2, notes: null, serviceType: "DAY_CARE" },
      { id: "av2", date: "2026-12-11T00:00:00.000Z", available: false, maxSlots: 1, notes: null, serviceType: "DAY_CARE" },
    ]);
    expect(body.unavailableDates).toEqual([{ date: "2026-12-11", reason: expect.any(String) }]);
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

  it("garderie : les jours d'hébergement sont pleins, sans apparaître dans les gardes du jour", async () => {
    prismaMock.booking.findMany.mockResolvedValue([booking("a", "BOARDING", "2026-12-10", "2026-12-11")]);

    const { body } = await get("month=12&year=2026&serviceType=DAY_CARE");

    // L'hébergement compte même terminé, la garderie seulement si elle occupe une place.
    expect(prismaMock.booking.findMany.mock.calls[0][0].where.OR).toEqual([
      { status: { in: ["ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"] }, serviceType: { in: ["DAY_CARE", "BOARDING"] } },
      { status: { in: ["COMPLETED"] }, serviceType: { in: ["BOARDING"] } },
    ]);
    expect(body.bookedDates).toEqual({});
    expect(body.unavailableDates).toEqual([
      { date: "2026-12-10", reason: "OTHER_SERVICE" },
      { date: "2026-12-11", reason: "OTHER_SERVICE" },
    ]);
  });

  it("hors équipe : le jour est pris, sans dire par quel service", async () => {
    mockAuth.mockResolvedValue(null);
    prismaMock.booking.findMany.mockResolvedValue([booking("a", "BOARDING", "2026-12-10", "2026-12-10")]);

    const { body } = await get("month=12&year=2026&serviceType=DAY_CARE");

    expect(body.unavailableDates).toEqual([{ date: "2026-12-10", reason: "BOOKED" }]);
    expect(JSON.stringify(body)).not.toMatch(/OTHER_SERVICE|Client a/);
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

describe("POST /api/admin/availability : la capacité du jour est gardée", () => {
  const post = (body: Record<string, unknown>) =>
    POST(new Request("http://localhost:3000/api/admin/availability", {
      method: "POST",
      body: JSON.stringify({ date: "2026-12-10T12:00:00.000Z", serviceType: "DAY_CARE", ...body }),
    }));
  const existing = (available: boolean, maxSlots: number) => ({
    id: "av1", date: day("2026-12-10"), serviceType: "DAY_CARE", available, maxSlots, notes: null,
  });
  const savedMaxSlots = () => prismaMock.availability.update.mock.calls[0][0].data.maxSlots;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "admin_1", role: "ADMIN" } });
    prismaMock.availability.update.mockResolvedValue({});
    prismaMock.availability.create.mockResolvedValue({});
  });

  it("bloquer un jour à capacité 2 garde la capacité 2", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(true, 2));
    expect((await post({ available: false })).status).toBe(200);
    expect(savedMaxSlots()).toBe(2);
  });

  it("rouvrir un jour à capacité 2 garde la capacité 2", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(false, 2));
    await post({ available: true });
    expect(savedMaxSlots()).toBe(2);
  });

  it("rouvrir un jour bloqué par une capacité 0 (vacances) le remet à 1", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(false, 0));
    await post({ available: true });
    expect(savedMaxSlots()).toBe(1);
  });

  it("une capacité envoyée reste prioritaire", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(true, 2));
    await post({ available: true, maxSlots: 3 });
    expect(savedMaxSlots()).toBe(3);
  });

  it("un nouveau jour sans capacité envoyée part à 1", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(null);
    await post({ available: false });
    expect(prismaMock.availability.create.mock.calls[0][0].data.maxSlots).toBe(1);
  });
});

describe("POST /api/admin/availability : les notes du jour sont gardées", () => {
  const post = (body: Record<string, unknown>) =>
    POST(new Request("http://localhost:3000/api/admin/availability", {
      method: "POST",
      body: JSON.stringify({ date: "2026-12-10T12:00:00.000Z", serviceType: "DAY_CARE", ...body }),
    }));
  const existing = (available: boolean, maxSlots: number, notes: string | null) => ({
    id: "av1", date: day("2026-12-10"), serviceType: "DAY_CARE", available, maxSlots, notes,
  });
  const savedNotes = () => prismaMock.availability.update.mock.calls[0][0].data.notes;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "admin_1", role: "ADMIN" } });
    prismaMock.availability.update.mockResolvedValue({});
    prismaMock.availability.create.mockResolvedValue({});
  });

  it("bloquer un jour garde sa note", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(true, 2, "Arrivée de Filou vers 9 h"));
    expect((await post({ available: false })).status).toBe(200);
    expect(savedNotes()).toBe("Arrivée de Filou vers 9 h");
  });

  it("débloquer un jour garde sa note", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(false, 2, "Arrivée de Filou vers 9 h"));
    await post({ available: true });
    expect(savedNotes()).toBe("Arrivée de Filou vers 9 h");
  });

  it("bloquer puis débloquer un jour garde sa note", async () => {
    prismaMock.availability.findUnique.mockResolvedValueOnce(existing(true, 1, "Note"));
    await post({ available: false });
    const blocked = prismaMock.availability.update.mock.calls[0][0].data;
    prismaMock.availability.findUnique.mockResolvedValueOnce(existing(blocked.available, blocked.maxSlots, blocked.notes));
    await post({ available: true });
    expect(prismaMock.availability.update.mock.calls[1][0].data.notes).toBe("Note");
  });

  it("une note envoyée reste prioritaire", async () => {
    prismaMock.availability.findUnique.mockResolvedValue(existing(true, 1, "Ancienne"));
    await post({ available: false, notes: "Nouvelle" });
    expect(savedNotes()).toBe("Nouvelle");
  });

  it("rouvrir un jour de vacances rend la note d'avant les vacances", async () => {
    const vacation = `[VACATION]${JSON.stringify({ label: "Noël", previous: { available: true, maxSlots: 2, notes: "Note d'avant" } })}`;
    prismaMock.availability.findUnique.mockResolvedValue(existing(false, 0, vacation));
    await post({ available: true });
    expect(savedNotes()).toBe("Note d'avant");
  });

  it("rouvrir un jour de vacances créé sans état d'avant le laisse sans note", async () => {
    const vacation = `[VACATION]${JSON.stringify({ label: "Noël", previous: null })}`;
    prismaMock.availability.findUnique.mockResolvedValue(existing(false, 0, vacation));
    await post({ available: true });
    expect(savedNotes()).toBeNull();
  });
});
