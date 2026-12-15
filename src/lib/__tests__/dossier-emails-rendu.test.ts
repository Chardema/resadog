import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// Rendu des e-mails du lot 2a PR 4 (E4, E6, E7, E8, bienvenue) dans la boîte locale, pour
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
  it("écrit les e-mails (E4, E6, E7, E8, bienvenue, vérification d'adresse, avis Google) dans la boîte locale, un fichier par cas", async () => {
    process.env.LOCAL_EMAIL_OUTBOX_DIR = target;
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.spyOn(console, "info").mockImplementation(() => {});
    const email = await import("@/lib/email");
    // Chaque envoi crée un fichier horodaté : il est renommé d'après le cas.
    const capture = async (name: string, send: () => Promise<unknown>) => {
      const before = new Set(fs.readdirSync(target!));
      await send();
      const created = fs.readdirSync(target!).filter((file) => !before.has(file));
      expect(created).toHaveLength(1);
      fs.renameSync(path.join(target!, created[0]), path.join(target!, `${name}.json`));
    };
    const e4 = (petNames: string[]) => () => email.sendDossierCompleteAdminEmail({
      bookingId: "b1",
      clientName: "Jeanne Dupont",
      clientEmail: "jeanne@example.test",
      petNames,
      startDate: new Date("2027-04-26T00:00:00.000Z"),
      endDate: new Date("2027-05-01T00:00:00.000Z"),
    });
    await capture("E4-un-animal", e4(["Rex"]));
    await capture("E4-deux-animaux", e4(["Rex", "Mina"]));
    await capture("E6-relance", () => email.sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Alba",
      missing: [{ kind: "profile", animal: "Alba", petId: "pet-1" }, { kind: "proof", animal: "Alba", petId: "pet-1" }],
    }));
    await capture("E7-dossier-incomplet", () => email.sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Alba", { dossierComplete: false }));
    await capture("E7-dossier-complet", () => email.sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Alba", { dossierComplete: true }));
    await capture("E8-demande-en-attente", () => email.sendPetBirthDateVerifiedPendingRequestEmail("jeanne@example.test", "Jeanne", "Rex", "http://localhost:3101/suivi#EXEMPLE"));
    await capture("E8-autre-animal-incomplet", () => email.sendPetBirthDateVerifiedPendingRequestEmail("jeanne@example.test", "Jeanne", "Rex", "http://localhost:3101/suivi#EXEMPLE", { dossierComplete: false }));
    await capture("E8-aucune-demande", () => email.sendPetBirthDateVerifiedEmail("jeanne@example.test", "Jeanne", "Rex"));
    await capture("bienvenue", () => email.sendWelcomeEmail("jeanne@example.test", "Jeanne"));
    await capture("verification-adresse", () => email.sendEmailVerificationEmail("jeanne@example.test", "Jeanne", "http://localhost:3101/auth/verify?token=EXEMPLE"));
    await capture("avis-google", () => email.sendGoogleReviewEmail("jeanne@example.test", "Jeanne", "Rex", "rendu-avis-google"));
  });
});
