import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockSweep, mockScan, mockTransaction, mockFindMany } = vi.hoisted(() => ({
  mockSweep: vi.fn(),
  mockScan: vi.fn(),
  mockTransaction: vi.fn(),
  mockFindMany: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: mockTransaction,
    latePickupFee: { findMany: async () => [] },
    booking: { findMany: mockFindMany, updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/authorization-expiry", () => ({ scanBookingAuthorizations: mockScan }));
vi.mock("@/lib/day-care-hours-gap", () => ({ sweepHoursProposals: mockSweep }));
vi.mock("@/lib/google-review-requests", () => ({
  getBookingCompletionDate: vi.fn(),
  sendGoogleReviewForBookings: vi.fn(),
}));
vi.mock("@/lib/booking-completion", () => ({ groupNearbyBookings: () => [] }));

import { GET as runCleanup } from "@/app/api/cron/cleanup-bookings/route";

function cronRequest() {
  return new NextRequest("http://localhost/api/cron/cleanup-bookings", {
    headers: { authorization: "Bearer secret-de-test" },
  });
}

describe("tâche quotidienne cleanup-bookings et modifications d’horaires", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "secret-de-test");
    mockTransaction.mockResolvedValue(0);
    mockFindMany.mockResolvedValue([]);
    mockScan.mockResolvedValue(null);
    mockSweep.mockResolvedValue({ expired: 1, cancelled: 0, reminded: 0, errors: [] });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("constate l’expiration des écarts non payés, sans relance, même si personne n’ouvre de page", async () => {
    const response = await runCleanup(cronRequest());

    expect(response.status).toBe(200);
    expect(mockSweep).toHaveBeenCalledTimes(1);
    expect(mockSweep).toHaveBeenCalledWith(expect.objectContaining({ remind: false, now: expect.any(Date) }));
    const body = await response.json();
    expect(body.hoursProposals).toEqual({ expired: 1, cancelled: 0, reminded: 0, errors: [] });
  });

  it("ne lance rien sans le secret de la tâche", async () => {
    const response = await runCleanup(new NextRequest("http://localhost/api/cron/cleanup-bookings"));

    expect(response.status).toBe(401);
    expect(mockSweep).not.toHaveBeenCalled();
  });
});
