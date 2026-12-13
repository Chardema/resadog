import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ACTIONABLE_BOOKING_WHERE,
  ADMIN_VISIBLE_BOOKING_WHERE,
  isActionableBooking,
} from "@/lib/admin-actionable-bookings";

const booking = (status: string, stripePaymentId: string | null = null) => ({ status, payment: { stripePaymentId } });

describe("règle « demande à traiter »", () => {
  it("compte une demande au paiement finalisé, une acceptation et une annulation en cours", () => {
    const bookings = [
      booking("PENDING", "pi_1"),
      booking("PENDING", null),
      { status: "PENDING", payment: null },
      booking("ACCEPTING"),
      booking("CANCELLING"),
      booking("CONFIRMED", "pi_2"),
      booking("CANCELLED", "pi_3"),
      booking("EXPIRED"),
    ];
    expect(bookings.filter(isActionableBooking)).toHaveLength(3);
  });

  it("exclut les paiements non finalisés", () => {
    expect(isActionableBooking(booking("PENDING", null))).toBe(false);
    expect(isActionableBooking({ status: "PENDING" })).toBe(false);
    expect(isActionableBooking(booking("PENDING", "pi_1"))).toBe(true);
  });

  it("filtre Prisma équivalent", () => {
    expect(ACTIONABLE_BOOKING_WHERE).toEqual({
      OR: [
        { status: "PENDING", payment: { is: { stripePaymentId: { not: null } } } },
        { status: { in: ["ACCEPTING", "CANCELLING"] } },
      ],
    });
    expect(ADMIN_VISIBLE_BOOKING_WHERE).toEqual({ OR: [{ status: { not: "PENDING" } }, ACTIONABLE_BOOKING_WHERE] });
  });

  it("partagée par la vue d'ensemble, l'API et l'écran des réservations", () => {
    const dashboard = readFileSync("src/app/(admin)/admin/dashboard/page.tsx", "utf8");
    const api = readFileSync("src/app/api/admin/bookings/route.ts", "utf8");
    const screen = readFileSync("src/app/(admin)/admin/bookings/page.tsx", "utf8");
    expect(dashboard).toContain("prisma.booking.count({ where: ACTIONABLE_BOOKING_WHERE })");
    expect(api).toContain("whereClause = ACTIONABLE_BOOKING_WHERE");
    expect(api).toContain("= ADMIN_VISIBLE_BOOKING_WHERE");
    expect(screen).toContain("if (isActionableBooking(booking)) base.pending += 1;");
    for (const source of [dashboard, api, screen]) {
      expect(source).not.toMatch(/\["PENDING", "ACCEPTING", "CANCELLING"\]/);
    }
  });
});
