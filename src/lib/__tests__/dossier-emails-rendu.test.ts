import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";

// Rendu des e-mails du lot 2a PR 4 (E4, E6, E7, E8) dans la boîte locale, pour
// les captures de Design. Ne tourne que si DOSSIER_RENDU_DIR est défini :
//   DOSSIER_RENDU_DIR=/chemin/vers/dossier npx vitest run src/lib/__tests__/dossier-emails-rendu.test.ts
// Aucun envoi : hors production, Resend n'est jamais appelé.

const target = process.env.DOSSIER_RENDU_DIR;

vi.mock("@/lib/db/prisma", () => ({ prisma: { emailLog: { create: vi.fn() } } }));
vi.mock("resend", () => ({
  Resend: vi.fn(() => {
    throw new Error("Resend interdit dans les tests");
  }),
}));

describe.skipIf(!target)("rendu des e-mails du dossier", () => {
  it("écrit E4, E6, E7 et E8 dans la boîte locale", async () => {
    process.env.LOCAL_EMAIL_OUTBOX_DIR = target;
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.spyOn(console, "info").mockImplementation(() => {});
    const email = await import("@/lib/email");
    await email.sendDossierCompleteAdminEmail({
      bookingId: "b1",
      clientName: "Jeanne Dupont",
      clientEmail: "jeanne@example.test",
      petName: "Rex",
      startDate: new Date("2027-04-26T00:00:00.000Z"),
      endDate: new Date("2027-05-01T00:00:00.000Z"),
    });
    await email.sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Rex",
      missing: [{ kind: "profile", animal: "Rex", petId: "pet-1" }, { kind: "proof", animal: "Rex", petId: "pet-1" }],
    });
    await email.sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Rex");
    await email.sendPetBirthDateVerifiedPendingRequestEmail("jeanne@example.test", "Jeanne", "Rex", "http://localhost:3101/suivi#EXEMPLE");
    expect(fs.readdirSync(target!).filter((file) => file.endsWith(".json"))).toHaveLength(4);
  });
});
