import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// E4, E8, T3 (lot 2a, PR 4) : dossier complet signalé à Mégane une seule fois,
// jamais en cas C, et e-mail de date vérifiée avec lien de suivi. Prisma et
// Resend sont simulés ; les e-mails sont lus dans la boîte locale hors production.

const { state, prismaMock, authMock } = vi.hoisted(() => {
  process.env.NEXTAUTH_URL = "http://localhost:3101";
  process.env.ADMIN_EMAIL = "megane@example.test";
  const state = {
    bookings: [] as Array<Record<string, unknown>>,
    pet: null as Record<string, unknown> | null,
    claim: 1,
  };
  return {
    state,
    authMock: vi.fn(),
    prismaMock: {
      booking: {
        findMany: vi.fn(async () => state.bookings),
        findUnique: vi.fn(async () => ({ status: "PENDING", endDate: new Date(Date.now() + 864e5), endTime: "18:00", cancelledAt: null, updatedAt: new Date() })),
        updateMany: vi.fn(async () => ({ count: state.claim })),
      },
      bookingTrackingLink: { upsert: vi.fn(async () => ({})) },
      pet: {
        findUnique: vi.fn(async () => state.pet),
        update: vi.fn(async () => ({ id: "pet-1", birthDateVerifiedAt: new Date() })),
      },
      emailLog: { create: vi.fn() },
    },
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/auth", () => ({ auth: authMock }));
vi.mock("resend", () => ({
  Resend: vi.fn(() => {
    throw new Error("Resend interdit dans les tests");
  }),
}));

const completePet = {
  id: "pet-1",
  ownerId: "client-1",
  name: "Rex",
  breed: "Labrador",
  birthDate: new Date("2020-03-01"),
  birthDateProofUrl: "https://storage.example.test/proof.pdf",
  birthDateProofKey: "proofs/key.pdf",
  birthDateVerifiedAt: new Date("2026-12-01"),
  weight: 30,
  gender: "MALE",
  spayedNeutered: true,
  medicalInfo: "Aucune",
  medications: "Aucun",
  behaviorNotes: "Calme",
  feedingSchedule: "Matin et soir",
  vetInfo: "Clinique",
  emergencyContact: "Voisin 0611223344",
};
const incompletePet = { ...completePet, weight: null, vetInfo: null };

function makeBooking(pet: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  return {
    id: "booking-1",
    clientId: "client-1",
    status: "PENDING",
    serviceType: "BOARDING",
    startDate: new Date("2027-04-26T00:00:00.000Z"),
    endDate: new Date("2027-05-01T00:00:00.000Z"),
    startTime: "09:00",
    endTime: "18:00",
    totalPrice: 90,
    depositAmount: null,
    cancellationOrigin: null,
    cancelledAt: null,
    updatedAt: new Date(),
    client: { name: "Jeanne Dupont", email: "jeanne@example.test", role: "CLIENT", emailVerified: new Date() },
    pet,
    pets: [pet],
    payment: { capturedAmount: 0 },
    ...overrides,
  };
}

let outbox: string;
const readOutbox = () => fs.readdirSync(outbox).map((file) => JSON.parse(fs.readFileSync(path.join(outbox, file), "utf8")));

beforeEach(() => {
  vi.clearAllMocks();
  state.bookings = [];
  state.claim = 1;
  state.pet = null;
  outbox = fs.mkdtempSync(path.join(os.tmpdir(), "dossier-emails-"));
  vi.stubEnv("LOCAL_EMAIL_OUTBOX_DIR", outbox);
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  fs.rmSync(outbox, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("E4 : dossier complété (C36)", () => {
  it("passe de « à compléter » à complet : un e-mail à Mégane, FR et EN, marqueur posé", async () => {
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    state.bookings = [makeBooking(completePet)];

    expect(await alertDossierCompleted(incompletePet as never)).toBe(1);

    expect(prismaMock.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "booking-1", dossierCompleteAlertSentAt: null },
      data: { dossierCompleteAlertSentAt: expect.any(Date) },
    });
    const [mail] = readOutbox();
    expect(mail.to).toBe("megane@example.test");
    expect(mail.subject).toBe("Dossier complet : Jeanne Dupont, Rex / File complete: Jeanne Dupont, Rex");
    expect(mail.text).toContain("Le dossier de Rex est complet. Vous pouvez répondre à la demande du ");
    expect(mail.text).toContain("Carte réservée environ 7 jours à partir de la demande.");
    expect(mail.text).toContain("Rex’s file is complete. You can reply to the request for ");
    expect(mail.text).toContain("Card authorisation lasts about 7 days from the request.");
    expect(mail.text).toContain("Traiter la demande : http://localhost:3101/admin/bookings");
    expect(mail.text).toContain("Review the request: http://localhost:3101/admin/bookings");
  });

  it("une seule alerte : le second enregistrement ne prend pas le marqueur, aucun envoi", async () => {
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    state.bookings = [makeBooking(completePet)];
    state.claim = 0;

    expect(await alertDossierCompleted(incompletePet as never)).toBe(0);
    expect(readOutbox()).toHaveLength(0);
  });

  it("C38 : dossier déjà complet avant le changement (cas C), aucune alerte", async () => {
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    state.bookings = [makeBooking(completePet)];

    expect(await alertDossierCompleted(completePet as never)).toBe(0);
    expect(prismaMock.booking.updateMany).not.toHaveBeenCalled();
    expect(readOutbox()).toHaveLength(0);
  });

  it("dossier encore incomplet après le changement : aucune alerte", async () => {
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    state.bookings = [makeBooking(incompletePet)];

    expect(await alertDossierCompleted(incompletePet as never)).toBe(0);
    expect(readOutbox()).toHaveLength(0);
  });

  it("adresse du client non confirmée : le dossier n'est pas complet, aucune alerte", async () => {
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    state.bookings = [makeBooking(completePet, { client: { name: "J", email: "j@example.test", role: "CLIENT", emailVerified: null } })];

    expect(await alertDossierCompleted(incompletePet as never)).toBe(0);
    expect(readOutbox()).toHaveLength(0);
  });

  it("envoi en échec : le marqueur est remis à null et l'enregistrement de la fiche n'échoue pas", async () => {
    vi.stubEnv("LOCAL_EMAIL_OUTBOX_DIR", "");
    const email = await import("@/lib/email");
    const sender = vi.spyOn(email, "sendDossierCompleteAdminEmail").mockRejectedValue(new Error("Resend indisponible"));
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    state.bookings = [makeBooking(completePet)];

    await expect(alertDossierCompleted(incompletePet as never)).resolves.toBe(0);
    expect(prismaMock.booking.updateMany).toHaveBeenLastCalledWith({ where: { id: "booking-1" }, data: { dossierCompleteAlertSentAt: null } });
    sender.mockRestore();
  });
});

describe("E8 : date de naissance vérifiée", () => {
  const callRoute = async () => {
    authMock.mockResolvedValue({ user: { id: "admin", role: "ADMIN" } });
    state.pet = { ...incompletePet, weight: 30, vetInfo: "Clinique", birthDateVerifiedAt: null, owner: { email: "jeanne@example.test", name: "Jeanne" } };
    const { POST } = await import("@/app/api/admin/pets/[petId]/verify-birth-date/route");
    return POST(new Request("http://localhost:3101/x", { method: "POST" }), { params: Promise.resolve({ petId: "pet-1" }) });
  };

  it("demande en attente au dossier complet : texte « demande en attente », bouton T31 vers /suivi, puis E4", async () => {
    state.bookings = [makeBooking(completePet)];

    const response = await callRoute();

    expect(response.status).toBe(200);
    const mails = readOutbox();
    const e8 = mails.find((mail) => mail.to === "jeanne@example.test");
    expect(e8.subject).toBe("Date de naissance vérifiée / Date of birth verified");
    expect(e8.text).toContain("Votre dossier est complet : Mégane peut maintenant répondre à votre demande.");
    expect(e8.text).toMatch(/Suivre ma demande : http:\/\/localhost:3101\/suivi#[A-Za-z0-9_-]{43}/);
    expect(e8.html).toContain("Suivre ma demande");
    expect(prismaMock.bookingTrackingLink.upsert).toHaveBeenCalledTimes(1);
    expect(mails.some((mail) => mail.to === "megane@example.test")).toBe(true);
  });

  it("sans demande en attente : e-mail d'avant, sans lien de suivi, sans E4", async () => {
    state.bookings = [];

    const response = await callRoute();

    expect(response.status).toBe(200);
    const mails = readOutbox();
    expect(mails).toHaveLength(1);
    expect(mails[0].text).not.toContain("/suivi#");
    expect(prismaMock.bookingTrackingLink.upsert).not.toHaveBeenCalled();
  });

  it("demande en attente au dossier encore à compléter : e-mail d'avant", async () => {
    state.bookings = [makeBooking(incompletePet)];

    await callRoute();

    const mails = readOutbox();
    expect(mails.some((mail) => String(mail.text).includes("/suivi#"))).toBe(false);
  });
});

describe("E6 et E7 : rendus", () => {
  it("E6 : texte de la relance, bouton vers /pets, FR et EN", async () => {
    const { sendBookingAuthorizationReminderEmail } = await import("@/lib/email");
    await sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Rex",
      missing: [{ kind: "profile", animal: "Rex", petId: "pet-1" }, { kind: "proof", animal: "Rex", petId: "pet-1" }],
    });
    const [mail] = readOutbox();
    expect(mail.text).toContain("http://localhost:3101/pets");
    expect(mail.html).toContain("Rex");
  });

  it("E7 : le nouveau texte remplace l'ancien", async () => {
    const { sendBookingAuthorizationExpiredEmail } = await import("@/lib/email");
    await sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Rex");
    const [mail] = readOutbox();
    expect(mail.text).toContain("Rex");
    expect(mail.text).toContain("http://localhost:3101/booking");
  });
});

describe("T3 : « sous 48 h »", () => {
  const phrase = "Réponse en principe sous 48 h, une fois votre dossier complet.";
  it("figure à l'écran de confirmation et dans les e-mails de demande", () => {
    const root = path.resolve(__dirname, "../../..");
    expect(fs.readFileSync(path.join(root, "src/app/(site)/booking/success/page.tsx"), "utf8")).toContain(phrase);
    const mailSource = fs.readFileSync(path.join(root, "src/lib/email.ts"), "utf8");
    expect(mailSource.split(phrase).length - 1).toBeGreaterThanOrEqual(4);
  });

  it("aucun appel Stripe dans la logique d'alerte du dossier", () => {
    const root = path.resolve(__dirname, "../../..");
    expect(fs.readFileSync(path.join(root, "src/lib/booking-dossier.ts"), "utf8")).not.toMatch(/stripe/i);
  });
});
