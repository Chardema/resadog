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
const readOutbox = () => fs.readdirSync(outbox).sort().map((file) => JSON.parse(fs.readFileSync(path.join(outbox, file), "utf8")));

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
    expect(mail.subject).toBe("Dossier complet : Jeanne Dupont, Rex / File complete: Jeanne Dupont, Rex");
    expect(mail.text).toContain("Le dossier de Rex est complet. Vous pouvez répondre à la demande du ");
    expect(mail.text).toContain("Carte réservée environ 7 jours à partir de la demande.");
    expect(mail.text).toContain("Rex’s file is complete. You can reply to the request for ");
    expect(mail.text).toContain("Card authorisation lasts about 7 days from the request.");
    expect(mail.text).toContain("Traiter la demande : http://localhost:3101/admin/bookings");
    expect(mail.text).toContain("Review the request: http://localhost:3101/admin/bookings");
  });

  it("plusieurs animaux : « Rex et Mina » / « Rex and Mina », phrase et carte dans le corps", async () => {
    const { alertDossierCompleted } = await import("@/lib/booking-dossier");
    const mina = { ...completePet, id: "pet-2", name: "Mina" };
    state.bookings = [makeBooking(completePet, { pets: [completePet, mina] })];

    expect(await alertDossierCompleted(incompletePet as never)).toBe(1);

    const [mail] = readOutbox();
    expect(mail.subject).toBe("Dossier complet : Jeanne Dupont, Rex et Mina / File complete: Jeanne Dupont, Rex and Mina");
    expect(mail.text).toContain("Le dossier de Rex et Mina est complet.");
    expect(mail.text).toContain("Rex and Mina’s file is complete.");
    // La phrase est dans le corps, plus dans le sous-titre gris de l'en-tête.
    expect(mail.html).toContain("English version below</p>");
    expect(mail.html).not.toMatch(/Le dossier de[^<]*· English version below/);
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
    expect(e8.text).toContain("Votre dossier est complet : Mégane peut maintenant répondre à votre demande.");
    expect(e8.text).toMatch(/Suivre ma demande : http:\/\/localhost:3101\/suivi#[A-Za-z0-9_-]{43}/);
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

  it("demande en attente dont un autre animal reste incomplet : jamais « vous pouvez réserver », bouton vers /suivi", async () => {
    const other = { ...incompletePet, id: "pet-2", name: "Mina" };
    // Rex (vérifié maintenant) est complet, Mina ne l'est pas : le dossier n'est pas complet.
    state.bookings = [makeBooking(completePet, { pets: [completePet, other] })];

    const response = await callRoute();

    expect(response.status).toBe(200);
    const e8 = readOutbox().find((mail) => mail.to === "jeanne@example.test");
    expect(e8.subject).toBe("Date de naissance vérifiée / Date of birth verified");
    expect(e8.text).not.toContain("vous pouvez réserver");
    expect(e8.text).not.toContain("Vous pouvez maintenant réserver");
    expect(e8.text).not.toContain("Faire une réservation");
    expect(e8.text).not.toContain("/booking");
    expect(e8.text).toContain("La date de naissance de Rex est vérifiée.");
    // Le dossier n'est pas complet : on ne dit pas que Mégane peut répondre.
    expect(e8.text).not.toContain("Votre dossier est complet");
    expect(e8.text).not.toContain("Your file is complete");
    expect(e8.text).toMatch(/Suivre ma demande : http:\/\/localhost:3101\/suivi#[A-Za-z0-9_-]{43}/);
  });

  it("salutation dans le corps, plus dans l'en-tête", async () => {
    state.bookings = [makeBooking(completePet)];

    await callRoute();

    const e8 = readOutbox().find((mail) => mail.to === "jeanne@example.test");
    expect(e8.html).not.toContain("Bonjour Jeanne, · English version below");
    expect(e8.html).toContain("English version below</p>");
    expect(e8.html).toMatch(/<p style="margin:0; color:#344054[^>]*>Bonjour Jeanne,<\/p>/);
    expect(e8.html).toMatch(/<p style="margin:0; color:#344054[^>]*>Hello Jeanne,<\/p>/);
  });

  it("sans demande en attente : l'e-mail d'avant garde « vous pouvez réserver »", async () => {
    state.bookings = [];

    await callRoute();

    const e8 = readOutbox().find((mail) => mail.to === "jeanne@example.test");
    expect(e8.text).toContain("Vous pouvez maintenant réserver");
  });

  it("sans demande en attente : la salutation est dans le corps, pas dans l'en-tête", async () => {
    state.bookings = [];

    await callRoute();

    const e8 = readOutbox().find((mail) => mail.to === "jeanne@example.test");
    expect(e8.html).not.toMatch(/Bonjour Jeanne,[^<]*<\/p>\s*<\/td>/);
    // Salutation seule sur sa ligne, puis la phrase de validation (Design, 16/12).
    expect(e8.html).toMatch(/<p style="margin:0; color:#344054[^>]*>\s*Bonjour Jeanne,\s*<\/p>\s*<p style="margin:16px 0 0; color:#344054[^>]*>\s*Le profil de Rex est validé\.\s*<\/p>/);
    expect(e8.html).toMatch(/<p style="margin:0; color:#344054[^>]*>\s*Hello Jeanne,\s*<\/p>\s*<p style="margin:16px 0 0; color:#344054[^>]*>\s*Rex's profile has been approved\.\s*<\/p>/);
  });
});

describe("E6 et E7 : rendus", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrastWithWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

  it("E6 : texte de la relance, bouton vers la fiche de l'animal à compléter", async () => {
    const { sendBookingAuthorizationReminderEmail } = await import("@/lib/email");
    await sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Rex",
      missing: [{ kind: "profile", animal: "Rex", petId: "pet-1" }, { kind: "proof", animal: "Rex", petId: "pet-1" }],
    });
    const [mail] = readOutbox();
    expect(mail.text).toContain("http://localhost:3101/pets/pet-1/edit");
    expect(mail.text).not.toMatch(/localhost:3101\/pets\s/);
    expect(mail.text).toContain("Il manque : fiche de Rex à compléter, justificatif de date de naissance.");
    expect(mail.text).not.toContain("vérification par Mégane");
    expect(mail.text).not.toContain("check by Mégane");
    expect(mail.text).not.toContain("verificación por parte de Mégane");
  });

  it("E6 : élision devant une voyelle ou un h (« fiche d’Alba »)", async () => {
    const { sendBookingAuthorizationReminderEmail } = await import("@/lib/email");
    await sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Alba",
      missing: [{ kind: "profile", animal: "Alba", petId: "pet-9" }],
    });
    const [mail] = readOutbox();
    expect(mail.text).toContain("fiche d’Alba à compléter");
  });

  it("E6 et E7 : fond des boutons #b4470c, blanc dessus à 4,5:1 au moins", async () => {
    const { sendBookingAuthorizationReminderEmail, sendBookingAuthorizationExpiredEmail } = await import("@/lib/email");
    await sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Rex",
      missing: [{ kind: "profile", animal: "Rex", petId: "pet-1" }],
    });
    await sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Rex");
    for (const mail of readOutbox()) {
      expect(mail.html).toContain("background:#b4470c");
      expect(mail.html).not.toContain("#c66a2d");
    }
    expect(contrastWithWhite("#b4470c")).toBeGreaterThanOrEqual(4.5);
  });

  it("E6 et E7 : l'aperçu est la première phrase, pas l'objet; l'espace sous les titres EN et ES", async () => {
    const { sendBookingAuthorizationReminderEmail, sendBookingAuthorizationExpiredEmail } = await import("@/lib/email");
    await sendBookingAuthorizationReminderEmail("jeanne@example.test", "Jeanne", {
      petName: "Rex",
      missing: [{ kind: "profile", animal: "Rex", petId: "pet-1" }],
    });
    // Un e-mail à la fois : l'ordre des fichiers de la boîte locale n'est pas garanti (Linux).
    const [e6] = readOutbox();
    fs.rmSync(outbox, { recursive: true, force: true });
    await sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Rex", { dossierComplete: true });
    const [e7] = readOutbox();
    expect(e6.html).toContain("<title>Mégane ne peut pas encore répondre à votre demande pour Rex.</title>");
    expect(e7.html).toContain("<title>La demande pour Rex est fermée : la réservation de votre carte s’est terminée avant la réponse de Mégane.</title>");
    for (const mail of [e6, e7]) {
      expect(mail.html).not.toMatch(/<h2 style="margin:0; /);
      expect(mail.html.match(/<h2 style="margin:0 0 16px; /g)).toHaveLength(2);
    }
  });

  it("E7 : dossier incomplet, texte d'avant; la fiche est gardée", async () => {
    const { sendBookingAuthorizationExpiredEmail } = await import("@/lib/email");
    await sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Rex", { dossierComplete: false });
    const [mail] = readOutbox();
    expect(mail.text).toContain("La demande pour Rex est fermée : le dossier n’était pas complet avant la fin de la réservation de votre carte. Rien n’a été débité.");
    expect(mail.text).toContain("La fiche de Rex est gardée.");
    expect(mail.text).toContain("Rex’s profile is saved.");
    expect(mail.text).toContain("La ficha de Rex se conserva.");
    expect(mail.text).not.toContain("Vos dates");
    expect(mail.text).toContain("http://localhost:3101/booking");
  });

  it("E7 : dossier complet, variante FR, EN et ES", async () => {
    const { sendBookingAuthorizationExpiredEmail } = await import("@/lib/email");
    await sendBookingAuthorizationExpiredEmail("jeanne@example.test", "Jeanne", "Rex", { dossierComplete: true });
    const [mail] = readOutbox();
    expect(mail.text).toContain("La demande pour Rex est fermée : la réservation de votre carte s’est terminée avant la réponse de Mégane. Rien n’a été débité.");
    expect(mail.text).toContain("The request for Rex is closed: your card authorisation ended before Mégane replied. Nothing has been charged.");
    expect(mail.text).toContain("La solicitud para Rex está cerrada: la autorización en su tarjeta terminó antes de la respuesta de Mégane. No se ha cobrado nada.");
    expect(mail.text).not.toContain("n’était pas complet");
  });
});

describe("e-mail de bienvenue : étape 4 dans la liste", () => {
  it("l'étape 4 commence comme les autres étapes (verbe), FR et EN, avec la phrase « sous 48 h »", async () => {
    const { sendWelcomeEmail } = await import("@/lib/email");
    await sendWelcomeEmail("jeanne@example.test", "Jeanne");
    const [mail] = readOutbox();
    expect(mail.text).toContain("4) attendez notre réponse. Réponse en principe sous 48 h, une fois votre dossier complet.");
    expect(mail.text).toContain("4) wait for our reply. You will normally get a reply within 48 h, once your file is complete.");
    expect(mail.html).toContain("<li>Attendez notre réponse. Réponse en principe sous 48 h, une fois votre dossier complet.");
    expect(mail.html).toContain("<li>Wait for our reply. You will normally get a reply within 48 h, once your file is complete.");
  });

  it("bouton « Ajouter mon animal » / « Add my pet » : fond #b4470c (blanc dessus >= 4,5:1)", async () => {
    const { sendWelcomeEmail } = await import("@/lib/email");
    await sendWelcomeEmail("jeanne@example.test", "Jeanne");
    const [mail] = readOutbox();
    for (const label of ["Ajouter mon animal", "Add my pet"]) {
      const button = mail.html.match(new RegExp(`<a[^>]*>\\s*${label}\\s*</a>`))?.[0] ?? "";
      expect(button).toContain("#b4470c");
      expect(button).not.toContain("#c66a2d");
    }
  });

  it("vérification d'adresse : boutons « Confirmer mon adresse email » / « Confirm my email address » en #b4470c", async () => {
    const { sendEmailVerificationEmail } = await import("@/lib/email");
    await sendEmailVerificationEmail("jeanne@example.test", "Jeanne", "http://localhost:3101/verify?token=abc");
    const [mail] = readOutbox();
    for (const label of ["Confirmer mon adresse email", "Confirm my email address"]) {
      const button = mail.html.match(new RegExp(`<a[^>]*>\\s*${label}\\s*</a>`))?.[0] ?? "";
      expect(button).toContain("#b4470c");
      expect(button).not.toContain("#c66a2d");
    }
  });

  it("avis Google : boutons « Partager mon expérience sur Google » / « Share my experience on Google » en #92400e", async () => {
    const { buildGoogleReviewEmail } = await import("@/lib/email");
    const { html } = buildGoogleReviewEmail("Jeanne", "Rex");
    for (const label of ["Partager mon expérience sur Google", "Share my experience on Google"]) {
      const button = html.match(new RegExp(`<a[^>]*>\\s*${label}\\s*</a>`))?.[0] ?? "";
      expect(button).toContain("#92400e");
      expect(button).not.toContain("#b7791f");
    }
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
