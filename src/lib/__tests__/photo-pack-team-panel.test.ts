import { describe, expect, it } from "vitest";
import { getPackLine } from "@/components/admin/PhotoPackTeamPanel";
import type { PhotoPackTeamView } from "@/lib/photo-pack";

const pack: PhotoPackTeamView = {
  status: "PAID", amountCents: 2500, removalReason: null, refundReason: null, refundFailed: false,
  stayEndsAt: "2026-12-21T16:00:00.000Z", deliverBefore: "2026-12-24T16:00:00.000Z",
  deliveredAt: null, linkExpiresOn: null, linkExpired: false, linkHasPassword: false,
  deliveryNotifiedAt: null, lastResentOn: null, resentAfterExpiry: 0, attention: false,
};

describe("ligne d'un pack dans le panneau de l'équipe", () => {
  it("ne double pas le point d'un mois abrégé", () => {
    expect(getPackLine(pack, "TODO")).toBe("Fin de garde lun. 21 déc. À livrer avant jeu. 24 déc., 17 h 00. Lien à coller.");
    const delivered = { ...pack, status: "DELIVERED" as const, deliveredAt: "2026-12-22T10:00:00.000Z", linkExpiresOn: "2027-01-04" };
    expect(getPackLine(delivered, "DELIVERED")).toMatch(/^Livré le mar\. 22 déc\. Lien valable jusqu'au /);
  });

  it("termine la phrase quand le mois n'est pas abrégé", () => {
    expect(getPackLine({ ...pack, stayEndsAt: "2027-05-03T15:00:00.000Z", deliverBefore: "2027-05-06T15:00:00.000Z" }, "TODO")).toMatch(/^Fin de garde lun\. 3 mai\. À livrer/);
  });
});
