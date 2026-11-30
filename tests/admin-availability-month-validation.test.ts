import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, prismaMock } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  prismaMock: {
    availability: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    booking: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

import { GET } from "@/app/api/admin/availability/route";

const get = (query: string) =>
  GET(new Request(`http://localhost:3000/api/admin/availability?${query}`));

const expectNoPrismaCall = () => {
  expect(prismaMock.availability.findMany).not.toHaveBeenCalled();
  expect(prismaMock.availability.findUnique).not.toHaveBeenCalled();
  expect(prismaMock.availability.create).not.toHaveBeenCalled();
  expect(prismaMock.availability.update).not.toHaveBeenCalled();
  expect(prismaMock.availability.upsert).not.toHaveBeenCalled();
  expect(prismaMock.availability.delete).not.toHaveBeenCalled();
  expect(prismaMock.booking.findMany).not.toHaveBeenCalled();
  expect(prismaMock.$transaction).not.toHaveBeenCalled();
};

describe("GET /api/admin/availability - validation du mois et de l'année", () => {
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
  ])("renvoie 400 sans appeler Prisma pour %s", async (query) => {
    const response = await get(query);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Mois ou année invalide" });
    expectNoPrismaCall();
  });

  it("conserve l'erreur « Mois et année requis » si un paramètre manque", async () => {
    const response = await get("month=12");

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Mois et année requis" });
    expectNoPrismaCall();
  });

  it("renvoie 200 pour un mois valide sans serviceType", async () => {
    const response = await get("month=12&year=2026");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ availabilities: [], bookedDates: {} });
    expect(prismaMock.availability.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.booking.findMany).not.toHaveBeenCalled();
  });

  it("renvoie 200 pour un mois valide avec serviceType=BOARDING", async () => {
    const response = await get("month=12&year=2026&serviceType=BOARDING");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ availabilities: [], bookedDates: {} });
    expect(prismaMock.availability.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.booking.findMany).toHaveBeenCalledTimes(1);
  });
});
