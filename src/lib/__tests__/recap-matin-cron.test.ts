import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// La tâche quotidienne existante lance le récapitulatif ; son échec ne casse
// pas le nettoyage (C12, C14). Tout est simulé : aucune base, aucun e-mail.
const { mockSendRecap } = vi.hoisted(() => ({ mockSendRecap: vi.fn() }));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: vi.fn().mockResolvedValue(0),
    latePickupFee: { findMany: async () => [] },
    booking: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/booking-completion", () => ({ groupNearbyBookings: () => [] }));
vi.mock("@/lib/google-review-requests", () => ({ getBookingCompletionDate: vi.fn(), sendGoogleReviewForBookings: vi.fn() }));
vi.mock("@/lib/authorization-expiry", () => ({ scanBookingAuthorizations: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/day-care-hours-gap", () => ({ sweepHoursProposals: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/rate-limit", () => ({ purgeExpiredRateLimitBuckets: vi.fn().mockResolvedValue(2) }));
vi.mock("@/lib/admin-morning-recap-server", () => ({ sendMorningRecap: mockSendRecap }));

import { GET } from "@/app/api/cron/cleanup-bookings/route";

const call = () =>
  GET(new NextRequest("http://localhost/api/cron/cleanup-bookings", { headers: { authorization: "Bearer secret-test" } }));

describe("tâche quotidienne et récapitulatif du matin", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "secret-test");
    mockSendRecap.mockReset();
  });

  it("lance le récapitulatif et en donne le statut", async () => {
    mockSendRecap.mockResolvedValue({ status: "sent", key: "recap-matin-2026-12-18" });
    const response = await call();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(mockSendRecap).toHaveBeenCalledTimes(1);
    expect(body.morningRecap).toEqual({ status: "sent", key: "recap-matin-2026-12-18" });
  });

  it("échec du récapitulatif : le nettoyage reste en succès", async () => {
    mockSendRecap.mockResolvedValue({ status: "failed", key: "recap-matin-2026-12-18" });
    const response = await call();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.purgedRateLimits).toBe(2);
  });

  it("sans secret valide : refusé, aucun récapitulatif", async () => {
    const response = await GET(new NextRequest("http://localhost/api/cron/cleanup-bookings"));
    expect(response.status).toBe(401);
    expect(mockSendRecap).not.toHaveBeenCalled();
  });
});
