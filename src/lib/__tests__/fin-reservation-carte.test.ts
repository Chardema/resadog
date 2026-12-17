import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Stripe simulé : aucun appel réseau, aucune clé.
const mocks = vi.hoisted(() => ({ retrieve: vi.fn(), updateMany: vi.fn() }));

vi.mock("@/lib/stripe/config", () => ({ stripe: { paymentIntents: { retrieve: mocks.retrieve } } }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { booking: { updateMany: mocks.updateMany } } }));
vi.mock("@/lib/email", () => ({
  sendBookingAuthorizationAlertAdminEmail: vi.fn(),
  sendBookingAuthorizationExpiredEmail: vi.fn(),
  sendBookingAuthorizationReminderEmail: vi.fn(),
}));

import { storeAuthorizationExpiry } from "@/lib/authorization-expiry";

const CAPTURE_BEFORE = 1_798_200_000;
const paymentIntent = (status: string, captureBefore: number | null) => ({
  id: "pi_test",
  status,
  latest_charge: { id: "ch_test", payment_method_details: { card: { capture_before: captureBefore } } },
});

describe("fin de réservation de la carte (Booking.authorizationExpiresAt)", () => {
  beforeEach(() => {
    mocks.retrieve.mockReset();
    mocks.updateMany.mockReset().mockResolvedValue({ count: 2 });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("enregistre capture_before sur toutes les gardes du paiement", async () => {
    mocks.retrieve.mockResolvedValue(paymentIntent("requires_capture", CAPTURE_BEFORE));

    const stored = await storeAuthorizationExpiry("pi_test", ["b1", "b2"]);

    expect(stored).toEqual(new Date(CAPTURE_BEFORE * 1000));
    expect(mocks.retrieve).toHaveBeenCalledWith("pi_test", { expand: ["latest_charge"] });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["b1", "b2"] } },
      data: { authorizationExpiresAt: new Date(CAPTURE_BEFORE * 1000) },
    });
  });

  it("n'écrit rien si le paiement n'attend pas de capture", async () => {
    mocks.retrieve.mockResolvedValue(paymentIntent("succeeded", CAPTURE_BEFORE));
    expect(await storeAuthorizationExpiry("pi_test", ["b1"])).toBeNull();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("n'écrit rien sans capture_before", async () => {
    mocks.retrieve.mockResolvedValue(paymentIntent("requires_capture", null));
    expect(await storeAuthorizationExpiry("pi_test", ["b1"])).toBeNull();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("une erreur Stripe ne bloque pas le webhook", async () => {
    mocks.retrieve.mockRejectedValue(new Error("réseau coupé"));
    await expect(storeAuthorizationExpiry("pi_test", ["b1"])).resolves.toBeNull();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("aucune garde : aucun appel Stripe", async () => {
    expect(await storeAuthorizationExpiry("pi_test", [])).toBeNull();
    expect(mocks.retrieve).not.toHaveBeenCalled();
  });

  it("appelée à checkout.session.completed, en lecture seule", () => {
    const webhook = readFileSync("src/app/api/stripe/webhook/route.ts", "utf8");
    expect(webhook).toContain("await storeAuthorizationExpiry(paymentIntentId, bookingIds);");
    const source = readFileSync("src/lib/authorization-expiry.ts", "utf8");
    const body = source.slice(source.indexOf("export async function storeAuthorizationExpiry"), source.indexOf("export function formatParisDateTime"));
    expect(body).not.toMatch(/\.capture\(|\.cancel\(|\.update\(|\.create\(/);
  });
});
