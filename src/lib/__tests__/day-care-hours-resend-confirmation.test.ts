import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// « Renvoyer confirmation » après un changement d'horaires (revue Design,
// point 9) : la confirmation renvoyée relit la réservation en base, donc porte
// les nouveaux horaires et jamais les anciens.

type StoredBooking = Record<string, unknown> & { startTime: string; endTime: string };

const { store, mockAuth, mockSend, prismaMock } = vi.hoisted(() => {
  const store: { booking: StoredBooking | null } = { booking: null };
  const readBooking = vi.fn(async () => (store.booking ? structuredClone(store.booking) : null));
  const client = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    // Aucun blocage, aucune autre garde acceptée ce jour-là.
    availability: { findMany: vi.fn(async () => []) },
    booking: {
      findMany: vi.fn(async () => []),
      findUnique: readBooking,
      update: vi.fn(async ({ data }: { data: Partial<StoredBooking> }) => {
        store.booking = { ...store.booking!, ...data };
        return store.booking;
      }),
    },
    bookingHoursChange: {
      create: vi.fn(async ({ data }: { data: object }) => ({ id: "change-1", ...data })),
      update: vi.fn(),
    },
    // Aucune modification avec écart en attente.
    bookingHoursProposal: { findFirst: vi.fn(async () => null) },
    emailLog: { create: vi.fn() },
  };
  const prismaMock = {
    ...client,
    $transaction: vi.fn(async (callback: (tx: typeof client) => unknown) => callback(client)),
  };
  return { store, mockAuth: vi.fn(), mockSend: vi.fn(), prismaMock };
});

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
// Resend simulé : les vrais e-mails sont construits, rien ne part.
vi.mock("resend", () => ({
  Resend: vi.fn(function ResendMock() {
    return { emails: { send: mockSend } };
  }),
}));

import { PATCH as patchHours } from "@/app/api/admin/bookings/[bookingId]/hours/route";
import { POST as resendConfirmation } from "@/app/api/admin/bookings/[bookingId]/resend-confirmation/route";

const params = { params: Promise.resolve({ bookingId: "booking-1" }) };

const sentEmails = () => mockSend.mock.calls.map(([payload]) => payload as { subject: string; html: string; text: string });

describe("Renvoyer confirmation après un changement d'horaires", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    mockAuth.mockResolvedValue({ user: { id: "megane", name: "Mégane", role: "SITTER" } });
    mockSend.mockResolvedValue({ data: { id: "email" }, error: null });
    // Roma : garderie confirmée le 12 décembre, 8 h 15 – 20 h 10, 45 €.
    store.booking = {
      id: "booking-1",
      serviceType: "DAY_CARE",
      status: "CONFIRMED",
      createdAt: new Date("2026-11-20T10:00:00Z"),
      startDate: new Date("2026-12-12T00:00:00Z"),
      endDate: new Date("2026-12-12T00:00:00Z"),
      startTime: "08:15",
      endTime: "20:10",
      totalPrice: 45,
      priceBeforeDiscounts: 45,
      discountSource: "NONE",
      discountAmount: 0,
      notes: "Détail facturation: prix net 45.00 EUR",
      specialRequests: "Roma a peur de l'orage.",
      pets: [{ id: "roma", name: "Roma", species: "DOG", age: 4, birthDate: null }],
      pet: null,
      client: { name: "Camille", email: "camille@example.com" },
    };
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("envoie les nouveaux horaires et plus les anciens", async () => {
    const patch = await patchHours(new NextRequest("http://localhost/api/admin/bookings/booking-1/hours", {
      method: "PATCH",
      body: JSON.stringify({ startTime: "08:15", endTime: "23:30" }),
      headers: { "content-type": "application/json" },
    }), params);
    expect(patch.status).toBe(200);
    expect(store.booking).toMatchObject({ startTime: "08:15", endTime: "23:30" });

    const response = await resendConfirmation(new NextRequest("http://localhost/api/admin/bookings/booking-1/resend-confirmation", { method: "POST" }), params);
    expect(response.status).toBe(200);

    const confirmation = sentEmails().find((email) => email.subject.startsWith("Réservation validée"));
    expect(confirmation).toBeDefined();
    for (const body of [confirmation!.html, confirmation!.text]) {
      expect(body).toContain("12 décembre 2026 à 08:15 (Paris)");
      expect(body).toContain("12 décembre 2026 à 23:30 (Paris)");
      expect(body).not.toContain("20:10");
      expect(body).not.toMatch(/20\s?h\s?10/);
    }
  });
});
