import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Porte d'acceptation (spec 07, C21 à C26). La vraie fonction
// claimBookingForConfirmation est exécutée ; Prisma, Stripe, l'authentification
// et Resend sont simulés : aucun appel réseau, aucune base.
const { session, prismaMock, txMock, stripeMock, emailMock, cancellationMock } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  const txMock = {
    $executeRaw: vi.fn(),
    booking: { findUnique: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn(), create: vi.fn() },
    payment: { update: vi.fn() },
    bookingInstallment: { upsert: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
    pet: { findMany: vi.fn(), create: vi.fn() },
  };
  return {
    session: { role: "ADMIN" },
    txMock,
    prismaMock: {
      booking: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
      payment: { findFirst: vi.fn(), update: vi.fn() },
      $transaction: vi.fn(async (callback: (tx: typeof txMock) => unknown) => callback(txMock)),
    },
    stripeMock: {
      paymentIntents: { retrieve: vi.fn(), capture: vi.fn(), cancel: vi.fn(), create: vi.fn() },
      paymentMethods: { retrieve: vi.fn() },
      refunds: { create: vi.fn() },
      checkout: { sessions: { create: vi.fn() } },
    },
    emailMock: {
      sendBookingConfirmationEmail: vi.fn(),
      sendBookingRefundCompletedEmail: vi.fn(),
      sendBookingTeamCancellationEmail: vi.fn(),
      sendBookingDepositConfirmationEmail: vi.fn(),
      sendBookingAuthorizationExpiredEmail: vi.fn(),
      sendBookingAuthorizationAlertAdminEmail: vi.fn(),
    },
    cancellationMock: { processTeamCancellationPayment: vi.fn() },
  };
});

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "admin_1", role: session.role } })) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/stripe/config", () => ({ stripe: stripeMock }));
vi.mock("@/lib/email", () => emailMock);
vi.mock("@/lib/loyalty-ledger", () => ({ awardBookingLoyalty: vi.fn(), reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/complete-bookings", () => ({ completeBookings: vi.fn() }));
vi.mock("@/lib/booking-availability-server", async (original) => ({
  ...(await original<object>()),
  findUnavailableDatesInDb: vi.fn(async () => []),
}));
vi.mock("@/lib/first-booking-offer", () => ({
  FIRST_BOOKING_CONFLICT_ADMIN_MESSAGE: "Offre déjà utilisée",
  findFirstBookingConflictForAcceptance: vi.fn(async () => null),
}));
vi.mock("@/lib/team-booking-cancellation", () => ({
  ...cancellationMock,
  TeamCancellationPaymentError: class TeamCancellationPaymentError extends Error {},
}));

import { PATCH } from "@/app/api/admin/bookings/[bookingId]/status/route";
import { POST as POST_DIRECT } from "@/app/api/admin/bookings/direct/route";
import { calculateDirectPrice } from "@/lib/direct-booking";
import { addCalendarDays, getTodayDateKey } from "@/lib/booking-dates";

const completePet = (overrides: Record<string, unknown> = {}) => ({
  id: "pet_1",
  name: "Rex",
  species: "DOG",
  breed: "Labrador",
  age: 6,
  birthDate: new Date("2020-03-01T12:00:00.000Z"),
  birthDateProofUrl: "https://utfs.io/f/preuve.pdf",
  birthDateVerifiedAt: new Date("2026-11-01T10:00:00.000Z"),
  weight: 28,
  gender: "MALE",
  spayedNeutered: true,
  medicalInfo: "Aucune",
  medications: "Aucun",
  behaviorNotes: "Calme",
  feedingSchedule: "Matin et soir",
  vetInfo: "Clinique du parc",
  emergencyContact: "06 00 00 00 00",
  ...overrides,
});

const makeBooking = (overrides: Record<string, unknown> = {}) => ({
  id: "booking_1",
  status: "PENDING",
  serviceType: "BOARDING",
  totalPrice: 300,
  startDate: new Date("2027-04-26T00:00:00.000Z"),
  endDate: new Date("2027-05-01T00:00:00.000Z"),
  startTime: "10:00",
  endTime: "18:00",
  specialRequests: null,
  notes: null,
  paymentPlan: "FULL",
  depositAmount: 300,
  balanceAmount: null,
  balanceDueAt: null,
  discountSource: null,
  updatedAt: new Date(),
  client: {
    id: "user_1",
    email: "client@example.test",
    name: "Client",
    role: "CLIENT",
    emailVerified: new Date("2026-10-01T10:00:00.000Z"),
  },
  pets: [completePet()],
  pet: null,
  payment: {
    id: "payment_1",
    amount: 300,
    status: "PROCESSING",
    stripePaymentId: "pi_full",
    stripePaymentMethodId: null,
    paymentMethod: null,
    paidAt: null,
  },
  ...overrides,
});

const patch = (body: Record<string, unknown>) =>
  PATCH(
    new NextRequest("http://localhost/api/admin/bookings/booking_1/status", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ bookingId: "booking_1" }) }
  );
const accept = () => patch({ status: "CONFIRMED" });

const useBooking = (booking: ReturnType<typeof makeBooking>) => {
  prismaMock.booking.findUnique.mockResolvedValue(booking);
  txMock.booking.findUnique.mockResolvedValue(booking);
  txMock.booking.findUniqueOrThrow.mockResolvedValue({ ...booking, status: "CONFIRMED" });
};

const stripeCalls = () => [
  stripeMock.paymentIntents.retrieve,
  stripeMock.paymentIntents.capture,
  stripeMock.paymentIntents.cancel,
  stripeMock.paymentIntents.create,
  stripeMock.paymentMethods.retrieve,
  stripeMock.refunds.create,
  stripeMock.checkout.sessions.create,
].reduce((count, fn) => count + fn.mock.calls.length, 0);

const expectRefusedWithoutStripe = async (response: Response, code: string, error: string) => {
  const body = await response.json();
  expect(response.status).toBe(409);
  expect(body.code).toBe(code);
  expect(body.error).toBe(error);
  expect(stripeCalls()).toBe(0);
  // Aucun passage en ACCEPTING ni en CONFIRMED : l'état ne change pas.
  expect(txMock.booking.updateMany).not.toHaveBeenCalled();
  expect(prismaMock.booking.updateMany).not.toHaveBeenCalled();
  expect(txMock.payment.update).not.toHaveBeenCalled();
  expect(emailMock.sendBookingConfirmationEmail).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  session.role = "ADMIN";
  vi.spyOn(console, "error").mockImplementation(() => {});
  txMock.$executeRaw.mockResolvedValue(1);
  txMock.booking.updateMany.mockResolvedValue({ count: 1 });
  txMock.payment.update.mockResolvedValue({});
  txMock.bookingInstallment.upsert.mockResolvedValue({ id: "inst_1" });
  prismaMock.booking.updateMany.mockResolvedValue({ count: 1 });
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_full", status: "requires_capture" });
  stripeMock.paymentIntents.capture.mockResolvedValue({ id: "pi_full", status: "succeeded", amount_received: 30000 });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("PATCH status CONFIRMED : porte d'acceptation (C21, C23, C24)", () => {
  it("dossier complet : la porte laisse passer, la capture a lieu comme aujourd'hui", async () => {
    useBooking(makeBooking());

    const response = await accept();

    expect(response.status).toBe(200);
    expect(txMock.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "booking_1", status: "PENDING" },
      data: { status: "ACCEPTING" },
    });
    expect(stripeMock.paymentIntents.capture).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "fiche incomplète",
      makeBooking({ pets: [completePet({ weight: null })] }),
      "PET_PROFILE_INCOMPLETE",
      "Impossible d’accepter : la fiche de Rex n’est pas complète.",
    ],
    [
      "date de naissance non vérifiée",
      makeBooking({ pets: [completePet({ birthDateVerifiedAt: null })] }),
      "PET_BIRTH_DATE_UNVERIFIED",
      "Impossible d’accepter : la date de naissance de Rex n’est pas vérifiée.",
    ],
    [
      "adresse e-mail du client non confirmée",
      makeBooking({ client: { ...makeBooking().client, emailVerified: null } }),
      "CLIENT_EMAIL_UNCONFIRMED",
      "Impossible d’accepter : l’adresse e-mail du client n’est pas confirmée.",
    ],
  ])("%s : 409 avec le code stable, aucun appel Stripe, état inchangé", async (_label, booking, code, error) => {
    useBooking(booking);

    await expectRefusedWithoutStripe(await accept(), code, error);
  });

  it("C23 : un champ vidé après la validation bloque l'acceptation", async () => {
    useBooking(makeBooking({ pets: [completePet({ emergencyContact: "  " })] }));

    await expectRefusedWithoutStripe(
      await accept(),
      "PET_PROFILE_INCOMPLETE",
      "Impossible d’accepter : la fiche de Rex n’est pas complète."
    );
  });

  it("plusieurs animaux : le second, incomplet, bloque et il est nommé", async () => {
    useBooking(makeBooking({ pets: [completePet(), completePet({ id: "pet_2", name: "Mia", vetInfo: null })] }));

    await expectRefusedWithoutStripe(
      await accept(),
      "PET_PROFILE_INCOMPLETE",
      "Impossible d’accepter : la fiche de Mia n’est pas complète."
    );
  });

  it("ancienne réservation (animal sur `pet`, sans `pets`) : même porte", async () => {
    useBooking(makeBooking({ pets: [], pet: completePet({ birthDateVerifiedAt: null }) }));

    await expectRefusedWithoutStripe(
      await accept(),
      "PET_BIRTH_DATE_UNVERIFIED",
      "Impossible d’accepter : la date de naissance de Rex n’est pas vérifiée."
    );
  });

  it("demande PENDING déjà en base, faite avant la porte avec un animal non vérifié : ne passe plus", async () => {
    // Fiche sans justificatif ni vérification : la fiche est incomplète
    // (justificatif exigé tant que la date n'est pas vérifiée), cause signalée en premier.
    useBooking(makeBooking({
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      pets: [completePet({ birthDateProofUrl: null, birthDateVerifiedAt: null })],
    }));

    await expectRefusedWithoutStripe(
      await accept(),
      "PET_PROFILE_INCOMPLETE",
      "Impossible d’accepter : la fiche de Rex n’est pas complète."
    );
  });

  it("la porte se lit après le verrou : un dossier devenu incomplet pendant l'attente est refusé", async () => {
    const booking = makeBooking();
    useBooking(booking);
    txMock.booking.findUnique
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce(makeBooking({ pets: [completePet({ birthDateVerifiedAt: null })] }));

    await expectRefusedWithoutStripe(
      await accept(),
      "PET_BIRTH_DATE_UNVERIFIED",
      "Impossible d’accepter : la date de naissance de Rex n’est pas vérifiée."
    );
    expect(txMock.$executeRaw).toHaveBeenCalled();
  });

  it("reprise d'une validation interrompue (ACCEPTING depuis plus de 10 min) : pas de nouveau refus", async () => {
    useBooking(makeBooking({
      status: "ACCEPTING",
      updatedAt: new Date(Date.now() - 30 * 60 * 1000),
      pets: [completePet({ birthDateVerifiedAt: null })],
    }));

    const response = await accept();

    expect(response.status).toBe(200);
    expect(stripeMock.paymentIntents.capture).toHaveBeenCalledTimes(1);
  });
});

describe("plan acompte : la garde sk_test_ (503) reste avant la porte", () => {
  const depositBooking = (pets = [completePet({ weight: null })]) => makeBooking({
    paymentPlan: "DEPOSIT_BALANCE",
    depositAmount: 90,
    balanceAmount: 210,
    balanceDueAt: new Date("2027-04-18T22:00:00.000Z"),
    pets,
    payment: { ...makeBooking().payment, amount: 90, stripePaymentId: "pi_deposit", stripePaymentMethodId: "pm_saved" },
  });

  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "preview");
  });

  it("clé live : 503 avant la porte, ni verrou ni appel Stripe", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_factice_0000");
    useBooking(depositBooking());

    const response = await accept();

    expect(response.status).toBe(503);
    expect(txMock.booking.findUnique).not.toHaveBeenCalled();
    expect(stripeCalls()).toBe(0);
  });

  it("clé de test : la porte refuse le dossier incomplet en 409, sans appel Stripe", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_dummy");
    useBooking(depositBooking());

    await expectRefusedWithoutStripe(
      await accept(),
      "PET_PROFILE_INCOMPLETE",
      "Impossible d’accepter : la fiche de Rex n’est pas complète."
    );
  });
});

describe("C25 : rôle administrateur exempté du justificatif comme aujourd'hui", () => {
  const adminClient = { ...makeBooking().client, role: "ADMIN" };

  it("client administrateur sans justificatif ni vérification : acceptation possible", async () => {
    useBooking(makeBooking({
      client: adminClient,
      pets: [completePet({ birthDateProofUrl: null, birthDateVerifiedAt: null })],
    }));

    const response = await accept();

    expect(response.status).toBe(200);
    expect(stripeMock.paymentIntents.capture).toHaveBeenCalledTimes(1);
  });

  it("l'exemption ne couvre que la date de naissance : fiche et adresse restent contrôlées", async () => {
    useBooking(makeBooking({
      client: { ...adminClient, emailVerified: null },
      pets: [completePet({ birthDateProofUrl: null, birthDateVerifiedAt: null })],
    }));

    await expectRefusedWithoutStripe(
      await accept(),
      "CLIENT_EMAIL_UNCONFIRMED",
      "Impossible d’accepter : l’adresse e-mail du client n’est pas confirmée."
    );
  });
});

describe("C22 : refus par l'équipe inchangé, même sur un dossier incomplet", () => {
  it("refus d'une demande PENDING incomplète : la carte est libérée comme aujourd'hui", async () => {
    const booking = makeBooking({
      client: { ...makeBooking().client, emailVerified: null },
      pets: [completePet({ weight: null, birthDateVerifiedAt: null })],
    });
    useBooking(booking);
    cancellationMock.processTeamCancellationPayment.mockResolvedValue({ action: "AUTHORIZATION_RELEASED", amountRefunded: 0 });
    txMock.booking.findUniqueOrThrow.mockResolvedValue({ ...booking, status: "CANCELLED" });

    const response = await patch({ status: "CANCELLED", reason: "Dossier incomplet", confirmed: true });

    expect(response.status).toBe(200);
    expect(cancellationMock.processTeamCancellationPayment).toHaveBeenCalledWith("booking_1", booking.payment, undefined);
    expect(txMock.booking.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "CANCELLED", cancellationOrigin: "TEAM" }),
    }));
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
  });
});

describe("C25 : réservation directe hors de la porte", () => {
  it("la route d'acceptation renvoie toujours vers les actions de la réservation directe", async () => {
    useBooking(makeBooking({
      client: { ...makeBooking().client, emailVerified: null },
      pets: [completePet({ weight: null })],
      payment: { ...makeBooking().payment, stripePaymentId: null, paymentMethod: "DIRECT_CASH" },
    }));

    const response = await accept();
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toBe("Utilisez les actions de la réservation directe pour suivre le paiement ou l’annuler.");
    expect(body.code).toBeUndefined();
    expect(txMock.booking.findUnique).not.toHaveBeenCalled();
    expect(stripeCalls()).toBe(0);
  });

  it("création directe en CONFIRMED pour un client sans adresse confirmée et une fiche incomplète", async () => {
    const date = addCalendarDays(getTodayDateKey(), 35);
    const client = { id: "user_direct", role: "CLIENT", email: "direct@example.test", emailVerified: null };
    const pet = { id: "pet_direct", name: "Milo", species: "DOG", age: null, birthDate: new Date("2014-09-06T12:00:00Z"), ownerId: "user_direct" };
    const input = {
      requestId: "bff3cbf5-5c51-4b68-840c-63dc5d7f536a",
      clientId: client.id,
      petIds: [pet.id],
      serviceType: "BOARDING",
      startDate: date,
      endDate: date,
      startTime: "08:00",
      endTime: "23:00",
      agreementEvidence: "Accord SMS sur devis et CGV",
      paymentMethod: "DIRECT_CASH",
      paid: false,
    };
    const expectedTotal = calculateDirectPrice(input as never, [pet] as never).total;
    txMock.booking.findUnique.mockResolvedValue(null);
    txMock.user.findUnique.mockResolvedValue(client);
    txMock.pet.findMany.mockResolvedValue([pet]);
    txMock.booking.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...data }));

    const response = await POST_DIRECT(new NextRequest("http://localhost/api/admin/bookings/direct", {
      method: "POST",
      body: JSON.stringify({ ...input, expectedTotal }),
    }));

    expect(response.status).toBe(200);
    expect(txMock.booking.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "CONFIRMED", clientId: "user_direct" }),
    });
    expect(stripeCalls()).toBe(0);
  });
});
