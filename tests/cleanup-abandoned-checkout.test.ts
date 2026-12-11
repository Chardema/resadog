import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nettoyage des demandes abandonnées (filet de sécurité du webhook
// d'expiration) : une demande dont la session Checkout est connue n'est
// supprimée qu'après relecture de la session chez Stripe. Le webhook
// checkout.session.completed manquant ne doit jamais faire disparaître une
// demande payée par empreinte.
//
// Stripe et Prisma sont simulés : la base est un petit magasin en mémoire qui
// applique les filtres utilisés par la tâche (relation payment comprise).

type Row = Record<string, unknown> & { id: string };

const { db, sessions, prismaMock, stripeMock } = vi.hoisted(() => {
  const db = { bookings: new Map<string, Row>(), payments: new Map<string, Row>() };
  const sessions = new Map<string, Record<string, unknown>>();

  const paymentOf = (bookingId: string) =>
    [...db.payments.values()].find((row) => row.bookingId === bookingId) ?? null;

  const matchValue = (actual: unknown, expected: unknown): boolean => {
    if (expected === undefined) return true;
    if (expected === null) return actual == null;
    if (expected instanceof Date) return actual instanceof Date && actual.getTime() === expected.getTime();
    if (typeof expected === "object") {
      const ops = expected as Record<string, unknown>;
      if ("in" in ops && !(ops.in as unknown[]).includes(actual)) return false;
      if ("not" in ops && matchValue(actual, ops.not)) return false;
      if ("lt" in ops && !((actual as Date).getTime() < (ops.lt as Date).getTime())) return false;
      if ("lte" in ops && !((actual as Date).getTime() <= (ops.lte as Date).getTime())) return false;
      return true;
    }
    return actual === expected;
  };
  const matches = (row: Row, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, expected]) => {
      if (key === "OR") return (expected as Record<string, unknown>[]).some((branch) => matches(row, branch));
      if (key === "payment") {
        const relation = (expected as { is: Record<string, unknown> | null }).is;
        const payment = paymentOf(row.id);
        return relation === null ? payment === null : payment !== null && matches(payment, relation);
      }
      return matchValue(row[key], expected);
    });
  const deleteMany = (rows: Map<string, Row>) =>
    vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
      let count = 0;
      for (const [id, row] of rows) {
        if (!matches(row, where)) continue;
        rows.delete(id);
        count += 1;
      }
      return { count };
    });

  const prismaMock = {
    booking: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        [...db.bookings.values()]
          .filter((row) => matches(row, where))
          .map((row) => ({ ...row, payment: paymentOf(row.id) }))),
      updateMany: vi.fn(async () => ({ count: 0 })),
      deleteMany: deleteMany(db.bookings),
    },
    payment: {
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const row of db.payments.values()) {
          if (!matches(row, where)) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        [...db.payments.values()].find((row) => matches(row, where)) ?? null),
      deleteMany: deleteMany(db.payments),
    },
    checkoutAttempt: { updateMany: vi.fn(async () => ({ count: 0 })) },
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(prismaMock)),
  };

  const stripeMock = {
    checkout: {
      sessions: {
        retrieve: vi.fn(async (id: string) => {
          const session = sessions.get(id);
          if (!session) throw new Error(`No such checkout.session: ${id}`);
          return { ...session };
        }),
      },
    },
  };

  return { db, sessions, prismaMock, stripeMock };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/stripe/config", () => ({ stripe: stripeMock }));
vi.mock("@/lib/authorization-expiry", () => ({ scanBookingAuthorizations: vi.fn(async () => null) }));
vi.mock("@/lib/day-care-hours-gap", () => ({
  sweepHoursProposals: vi.fn(async () => ({ expired: 0, cancelled: 0, reminded: 0, errors: [] })),
}));
vi.mock("@/lib/google-review-requests", () => ({
  getBookingCompletionDate: vi.fn(),
  sendGoogleReviewForBookings: vi.fn(),
}));
vi.mock("@/lib/booking-completion", () => ({ groupNearbyBookings: () => [] }));

import { GET as runCleanup } from "@/app/api/cron/cleanup-bookings/route";

const twoHoursAgo = () => new Date(Date.now() - 2 * 60 * 60 * 1000);

function addAbandonedBooking(id: string, sessionId: string | null) {
  db.bookings.set(id, { id, status: "PENDING", depositPaid: false, createdAt: twoHoursAgo() });
  db.payments.set(`pay_${id}`, {
    id: `pay_${id}`,
    bookingId: id,
    status: "PENDING",
    stripePaymentId: null,
    stripeCheckoutSessionId: sessionId,
  });
}

function addSession(id: string, bookingId: string, status: string, paymentIntent: string | null) {
  sessions.set(id, {
    id,
    object: "checkout.session",
    mode: "payment",
    status,
    payment_intent: paymentIntent,
    customer: null,
    metadata: { bookingId },
  });
}

function cronRequest() {
  return new NextRequest("http://localhost/api/cron/cleanup-bookings", {
    headers: { authorization: "Bearer secret-de-test" },
  });
}

describe("nettoyage des demandes abandonnées sans webhook Checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "secret-de-test");
    db.bookings.clear();
    db.payments.clear();
    sessions.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("C1 : session terminée sans webhook : la demande est gardée et l'empreinte rattachée ; session expirée : supprimée", async () => {
    addAbandonedBooking("booking_paid", "cs_paid");
    addSession("cs_paid", "booking_paid", "complete", "pi_paid");
    addAbandonedBooking("booking_expired", "cs_expired");
    addSession("cs_expired", "booking_expired", "expired", null);
    addAbandonedBooking("booking_unreadable", "cs_unknown");
    addAbandonedBooking("booking_legacy", null);

    const response = await runCleanup(cronRequest());

    expect(response.status).toBe(200);
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_paid");
    expect(db.bookings.has("booking_paid")).toBe(true);
    expect(db.payments.get("pay_booking_paid")).toMatchObject({ stripePaymentId: "pi_paid", status: "PROCESSING" });
    // Session illisible chez Stripe : rien n'est prouvé, la demande reste.
    expect(db.bookings.has("booking_unreadable")).toBe(true);
    expect(db.bookings.has("booking_expired")).toBe(false);
    expect(db.bookings.has("booking_legacy")).toBe(false);
    expect((await response.json()).deletedAbandoned).toBe(2);
  });
});
