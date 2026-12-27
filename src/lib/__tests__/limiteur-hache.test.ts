import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  deleteMany: vi.fn(),
  transaction: vi.fn(),
  findMany: vi.fn(),
  sweep: vi.fn(),
  scan: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    $transaction: mocks.transaction,
    rateLimitBucket: { deleteMany: mocks.deleteMany },
    latePickupFee: { findMany: async () => [] },
    booking: { findMany: mocks.findMany, updateMany: vi.fn() },
  },
}));
vi.mock("@/lib/authorization-expiry", () => ({ scanBookingAuthorizations: mocks.scan }));
vi.mock("@/lib/day-care-hours-gap", () => ({ sweepHoursProposals: mocks.sweep }));
vi.mock("@/lib/google-review-requests", () => ({
  getBookingCompletionDate: vi.fn(),
  sendGoogleReviewForBookings: vi.fn(),
}));
vi.mock("@/lib/booking-completion", () => ({ groupNearbyBookings: () => [] }));

import { GET as runCleanup } from "@/app/api/cron/cleanup-bookings/route";
import {
  distributedRateLimit,
  hashRateLimitKey,
  purgeExpiredRateLimitBuckets,
} from "@/lib/rate-limit";

const OPTIONS = { maxRequests: 5, windowSeconds: 60 };

/** Valeurs passées à la requête SQL : le 1er paramètre est la clé écrite. */
function writtenKey(callIndex = 0): string {
  return mocks.queryRaw.mock.calls[callIndex][1] as string;
}

describe("limiteur : clé hachée", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AUTH_SECRET", "secret-de-test-limiteur");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    mocks.queryRaw.mockResolvedValue([{ count: 1, resetAt: new Date(Date.now() + 60_000) }]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("n'écrit en base ni l'adresse IP ni l'e-mail", async () => {
    await distributedRateLimit("forgot-password:203.0.113.7:marie@example.com", OPTIONS);

    const key = writtenKey();
    expect(key).toMatch(/^rate-limit:forgot-password:[0-9a-f]{64}$/);
    expect(key).not.toContain("203.0.113.7");
    expect(key).not.toContain("marie");
    expect(key).not.toContain("example.com");
  });

  it("garde le nom de la limite lisible en préfixe", () => {
    expect(hashRateLimitKey("login-ip:203.0.113.7")).toMatch(/^login-ip:[0-9a-f]{64}$/);
  });

  it("même entrée, même clé", async () => {
    await distributedRateLimit("login-ip:203.0.113.7", OPTIONS);
    await distributedRateLimit("login-ip:203.0.113.7", OPTIONS);
    expect(writtenKey(0)).toBe(writtenKey(1));
  });

  it("deux entrées différentes, deux clés différentes", async () => {
    await distributedRateLimit("login-ip:203.0.113.7", OPTIONS);
    await distributedRateLimit("login-ip:203.0.113.8", OPTIONS);
    expect(writtenKey(0)).not.toBe(writtenKey(1));
  });

  it("dépend du secret serveur", () => {
    const avant = hashRateLimitKey("login-ip:203.0.113.7");
    vi.stubEnv("AUTH_SECRET", "un-autre-secret");
    expect(hashRateLimitKey("login-ip:203.0.113.7")).not.toBe(avant);
  });

  it("utilise NEXTAUTH_SECRET quand AUTH_SECRET est absent", () => {
    const avant = hashRateLimitKey("coupon:u1");
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "secret-de-test-limiteur");
    expect(hashRateLimitKey("coupon:u1")).toBe(avant);
  });

  it("sans aucun secret : pas d'erreur, clé toujours hachée et stable dans l'instance", async () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await distributedRateLimit("login-ip:203.0.113.7", OPTIONS);
    await distributedRateLimit("login-ip:203.0.113.7", OPTIONS);

    expect(result.success).toBe(true);
    expect(writtenKey(0)).toMatch(/^rate-limit:login-ip:[0-9a-f]{64}$/);
    expect(writtenKey(0)).toBe(writtenKey(1));
    erreur.mockRestore();
  });

  it("le repli en mémoire utilise aussi la clé hachée et limite bien", async () => {
    mocks.queryRaw.mockRejectedValue(new Error("base indisponible"));
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});

    const resultats = [];
    for (let i = 0; i < 3; i += 1) {
      resultats.push(await distributedRateLimit("repli-test:203.0.113.9", { maxRequests: 2, windowSeconds: 60 }));
    }

    expect(resultats.map((r) => r.success)).toEqual([true, true, false]);
    // Le repli ne touche pas la base ; la clé ne fuit pas dans les journaux d'erreur.
    expect(JSON.stringify(erreur.mock.calls)).not.toContain("203.0.113.9");
    erreur.mockRestore();
  });
});

describe("purge des compteurs du limiteur", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deleteMany.mockResolvedValue({ count: 4 });
  });

  it("ne supprime que les lignes finies depuis plus de 24 h", async () => {
    const now = new Date("2026-12-15T04:00:00.000Z");

    const count = await purgeExpiredRateLimitBuckets(now);

    expect(count).toBe(4);
    expect(mocks.deleteMany).toHaveBeenCalledTimes(1);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { resetAt: { lt: new Date("2026-12-14T04:00:00.000Z") } },
    });
  });
});

describe("tâche quotidienne : purge du limiteur", () => {
  function cronRequest() {
    return new NextRequest("http://localhost/api/cron/cleanup-bookings", {
      headers: { authorization: "Bearer secret-de-test" },
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "secret-de-test");
    mocks.transaction.mockResolvedValue(0);
    mocks.findMany.mockResolvedValue([]);
    mocks.scan.mockResolvedValue(null);
    mocks.sweep.mockResolvedValue({ expired: 0, cancelled: 0, reminded: 0, errors: [] });
    mocks.deleteMany.mockResolvedValue({ count: 2 });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("purge les compteurs expirés et le dit dans la réponse", async () => {
    const response = await runCleanup(cronRequest());

    expect(response.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledTimes(1);
    expect((await response.json()).purgedRateLimits).toBe(2);
  });

  it("si la purge échoue, le reste de la tâche continue", async () => {
    mocks.deleteMany.mockRejectedValue(new Error("purge impossible"));
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await runCleanup(cronRequest());

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.purgedRateLimits).toBe(0);
    expect(mocks.sweep).toHaveBeenCalledTimes(1);
    erreur.mockRestore();
  });
});
