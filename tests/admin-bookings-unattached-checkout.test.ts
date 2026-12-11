import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Liste admin des demandes : une demande payée dont le webhook
// checkout.session.completed manque n'a pas encore de PaymentIntent. Elle doit
// quand même apparaître, après relecture de sa session Checkout chez Stripe.
//
// Stripe et Prisma sont simulés : la base est un petit magasin en mémoire qui
// applique les filtres de la liste (relation payment comprise).

type Row = Record<string, unknown> & { id: string };

const { db, sessions, prismaMock, stripeMock } = vi.hoisted(() => {
  const db = { bookings: new Map<string, Row>(), payments: new Map<string, Row>() };
  const sessions = new Map<string, Record<string, unknown>>();

  const paymentOf = (bookingId: string) =>
    [...db.payments.values()].find((row) => row.bookingId === bookingId) ?? null;

  const matchValue = (actual: unknown, expected: unknown): boolean => {
    if (expected === undefined) return true;
    if (expected === null) return actual == null;
    if (typeof expected === "object") {
      const ops = expected as Record<string, unknown>;
      if ("in" in ops && !(ops.in as unknown[]).includes(actual)) return false;
      if ("not" in ops && matchValue(actual, ops.not)) return false;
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

  const prismaMock = {
    booking: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        [...db.bookings.values()]
          .filter((row) => matches(row, where))
          .map((row) => ({ ...row, payment: paymentOf(row.id) }))),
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
    },
    checkoutAttempt: { updateMany: vi.fn(async () => ({ count: 0 })) },
    emailLog: { findMany: vi.fn(async () => []) },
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
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "admin_1", role: "ADMIN" } })) }));
vi.mock("@/lib/finance-server", () => ({ loadFinanceReport: vi.fn(async () => null) }));
vi.mock("@/lib/day-care-hours-gap", () => ({ sweepHoursProposals: vi.fn(async () => undefined) }));

import { GET as getAdminBookings } from "@/app/api/admin/bookings/route";

function addPendingBooking(id: string, sessionId: string) {
  db.bookings.set(id, {
    id,
    status: "PENDING",
    serviceType: "BOARDING",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    startDate: new Date("2026-12-20T00:00:00Z"),
    endDate: new Date("2026-12-22T00:00:00Z"),
    startTime: null,
    endTime: null,
    totalPrice: 120,
    notes: null,
    specialRequests: null,
    client: { id: "client_1", name: "Client", email: "client@example.test", subscription: null },
    pets: [],
    pet: null,
  });
  db.payments.set(`pay_${id}`, {
    id: `pay_${id}`,
    bookingId: id,
    status: "PENDING",
    stripePaymentId: null,
    stripeCheckoutSessionId: sessionId,
  });
  sessions.set(sessionId, {
    id: sessionId,
    object: "checkout.session",
    mode: "payment",
    status: "complete",
    payment_intent: `pi_${id}`,
    customer: null,
    metadata: { bookingId: id },
  });
}

describe("liste admin sans webhook checkout.session.completed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.bookings.clear();
    db.payments.clear();
    sessions.clear();
  });

  it.each(["all", "pending"])("D3 : filtre %s : la demande payée sans PaymentIntent rattaché apparaît", async (filter) => {
    addPendingBooking("booking_paid", "cs_paid");

    const response = await getAdminBookings(new NextRequest(`http://localhost/api/admin/bookings?filter=${filter}`));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.bookings.map((booking: { id: string }) => booking.id)).toEqual(["booking_paid"]);
    expect(db.payments.get("pay_booking_paid")).toMatchObject({ stripePaymentId: "pi_booking_paid", status: "PROCESSING" });
  });
});
