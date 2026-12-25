/**
 * Retard à la reprise : accord, débit, offre, issue incertaine et e-mail.
 *
 * Test d'intégration sur une vraie base PostgreSQL migrée : il ne s'exécute
 * que si AUTH_DB_TESTS=1. Clients fictifs (example.test) supprimés à la fin.
 * Stripe et l'envoi d'e-mails sont simulés : aucun débit, aucun envoi.
 */
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { stripeMock, sendLatePickupEmail, auth } = vi.hoisted(() => ({
  stripeMock: { paymentIntents: { create: vi.fn(), retrieve: vi.fn(), cancel: vi.fn(), list: vi.fn() } },
  sendLatePickupEmail: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("@/lib/stripe/config", () => ({ stripe: stripeMock }));
vi.mock("@/lib/email", () => ({ sendLatePickupEmail }));
vi.mock("@/lib/auth", () => ({ auth }));

import type Stripe from "stripe";
import { GET, POST } from "@/app/api/admin/bookings/[bookingId]/late-pickup/route";
import { prisma } from "@/lib/db/prisma";
import { LATE_PICKUP_LEGAL_DOCUMENT_VERSION } from "@/lib/retard-reprise";
import {
  chargeLatePickup,
  getLatePickupReminders,
  getLatePickupState,
  previewLatePickup,
  readLatePickupConsent,
  resendLatePickupEmail,
  saveLatePickupConsent,
  settleLatePickupIntent,
  storeLatePickupCard,
  verifyLatePickup,
  waiveLatePickup,
} from "@/lib/retard-reprise-server";

const EMAIL_DOMAIN = "retard-reprise.example.test";
const actor = { id: "equipe", name: "Équipe" };
const DATE = "2026-12-21";
const now = new Date("2026-12-22T12:00:00Z");
const input = { pickupDate: DATE, actualDate: DATE, actualTime: "19:16" };
const charge = { ...input, expectedAmountCents: 1000 };
let sequence = 0;

async function cleanUp() {
  const where = { client: { email: { endsWith: `@${EMAIL_DOMAIN}` } } };
  await prisma.payment.deleteMany({ where: { booking: where } });
  await prisma.booking.deleteMany({ where });
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${EMAIL_DOMAIN}` } } });
}

async function createBooking({
  consent = true, card = true, legalVersion = LATE_PICKUP_LEGAL_DOCUMENT_VERSION,
  cap = "DOG" as "DOG" | "CAT", serviceType = "DAY_CARE" as "DAY_CARE" | "BOARDING", endDate = "2026-12-22", clientId = "",
} = {}) {
  sequence += 1;
  const client = clientId
    ? { id: clientId }
    : await prisma.user.create({ data: { email: `client-${sequence}@${EMAIL_DOMAIN}`, name: "Camille Exemple" } });
  const pet = await prisma.pet.create({ data: { name: cap === "DOG" ? "Filou" : "Moka", species: cap, ownerId: client.id } });
  const booking = await prisma.booking.create({
    data: {
      clientId: client.id, petId: pet.id, pets: { connect: { id: pet.id } }, serviceType, status: "CONFIRMED",
      startDate: new Date(DATE), endDate: new Date(endDate), startTime: "08:00", endTime: "18:00", totalPrice: 50,
      payment: { create: { amount: 50, stripePaymentId: `pi_reservation_${sequence}` } },
    },
  });
  if (consent) {
    await saveLatePickupConsent(booking.id, { cap, locale: "fr" }, { legalVersion, acceptedAt: "2026-12-20T10:00:00Z" });
    if (card) {
      await prisma.latePickupConsent.update({
        where: { bookingId: booking.id },
        data: { stripeCustomerId: "cus_test", stripePaymentMethodId: "pm_test", cardLast4: "0000" },
      });
    }
  }
  return booking.id;
}

/** Un chien et un chat du même client, sur deux réservations. */
async function createPair(other: Parameters<typeof createBooking>[0] = {}) {
  const dog = await createBooking();
  const { clientId } = await prisma.booking.findUniqueOrThrow({ where: { id: dog } });
  return { dog, cat: await createBooking({ cap: "CAT", clientId, ...other }) };
}

const intentOf = (params: Stripe.PaymentIntentCreateParams, status = "succeeded") => ({
  id: `pi_${params.metadata!.latePickupFeeId}`, status, metadata: params.metadata, amount_received: status === "succeeded" ? params.amount : 0, last_payment_error: null,
}) as unknown as Stripe.PaymentIntent;

const feeOf = (bookingId: string) => prisma.latePickupFee.findFirstOrThrow({ where: { bookingId } });

describe.skipIf(process.env.AUTH_DB_TESTS !== "1")("retard à la reprise, décisions", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("RETARD_REPRISE_ACTIF", "true");
    stripeMock.paymentIntents.create.mockImplementation(async (params) => intentOf(params));
    stripeMock.paymentIntents.retrieve.mockImplementation(async (id) => ({ id, status: "requires_payment_method" }));
    stripeMock.paymentIntents.cancel.mockImplementation(async (id) => ({ id, status: "canceled" }));
    sendLatePickupEmail.mockResolvedValue({ id: "email" });
    await cleanUp();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await cleanUp();
    await prisma.$disconnect();
  });

  it("réglage éteint : ni accord demandé, ni API", async () => {
    vi.stubEnv("RETARD_REPRISE_ACTIF", "");
    expect(readLatePickupConsent({ id: "x", serviceType: "DAY_CARE", pets: [{ species: "DOG" }] }, null)).toBeNull();
    auth.mockResolvedValue({ user: { id: "a", role: "ADMIN" } });
    const params = Promise.resolve({ bookingId: "x" });
    expect((await GET(new NextRequest("http://localhost/"), { params })).status).toBe(404);
    expect((await POST(new NextRequest("http://localhost/", { method: "POST", body: "{}" }), { params })).status).toBe(404);
  });

  it("exige l'accord au plafond exact, pour la garderie et l'hébergement seulement", () => {
    const dog = { id: "x", serviceType: "BOARDING", pets: [{ species: "DOG" }] };
    expect(readLatePickupConsent(dog, undefined)).toBe("MISSING");
    expect(readLatePickupConsent(dog, { accepted: true, cap: "CAT", locale: "fr" })).toBe("MISSING");
    expect(readLatePickupConsent(dog, { accepted: "true", cap: "DOG", locale: "fr" })).toBe("MISSING");
    expect(readLatePickupConsent(dog, { accepted: true, cap: "DOG", locale: "de" })).toEqual({ cap: "DOG", locale: "de" });
    expect(readLatePickupConsent({ ...dog, serviceType: "DROP_IN" }, undefined)).toBeNull();
  });

  it("réserve l'API à l'équipe et ne débite rien au calcul", async () => {
    const params = Promise.resolve({ bookingId: await createBooking() });
    const preview = () => POST(new NextRequest("http://localhost/", { method: "POST", body: JSON.stringify({ action: "preview", ...input, pickupDate: DATE }) }), { params });
    auth.mockResolvedValue({ user: { id: "c", role: "CLIENT" } });
    expect((await preview()).status).toBe(403);
    auth.mockResolvedValue({ user: { id: "a", role: "SITTER" } });
    vi.useFakeTimers({ now, toFake: ["Date"] });
    const response = await preview();
    vi.useRealTimers();
    expect((await response.json()).preview).toMatchObject({ amountCents: 1000, billableMinutes: 61, startedHours: 2, hasCard: true, cardLast4: "0000" });
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
    expect(await prisma.latePickupFee.count({ where: { bookingId: (await params).bookingId } })).toBe(0);
  });

  it("double validation : un seul débit et un seul e-mail", async () => {
    const bookingId = await createBooking();
    await Promise.all([1, 2, 3].map(() => chargeLatePickup(bookingId, charge, actor, now)));
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "CHARGED", amountCents: 1000, emailSent: true });
    expect(stripeMock.paymentIntents.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.paymentIntents.create.mock.calls[0]).toMatchObject([
      { amount: 1000, customer: "cus_test", payment_method: "pm_test", off_session: true, confirm: true },
      { idempotencyKey: `late-pickup:${bookingId}:${DATE}` },
    ]);
    // Le webhook répété ne renvoie rien.
    await settleLatePickupIntent(intentOf(stripeMock.paymentIntents.create.mock.calls[0][0]));
    expect(sendLatePickupEmail).toHaveBeenCalledTimes(1);
    // Le paiement de la réservation n'est pas modifié, l'autre jour reste libre.
    expect(await prisma.payment.findUniqueOrThrow({ where: { bookingId } })).toMatchObject({ amount: 50, status: "PENDING" });
    const nextDay = { ...charge, pickupDate: "2026-12-22", actualDate: "2026-12-22" };
    expect(await chargeLatePickup(bookingId, nextDay, actor, new Date("2026-12-23T12:00:00Z"))).toMatchObject({ status: "CHARGED" });
  });

  it("refuse un montant différent de celui affiché", async () => {
    const bookingId = await createBooking();
    await expect(chargeLatePickup(bookingId, { ...charge, expectedAmountCents: 500 }, actor, now)).rejects.toMatchObject({ code: "AMOUNT_CHANGED" });
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("offert : 0 €, e-mail, puis plus aucun débit", async () => {
    const bookingId = await createBooking();
    expect(await waiveLatePickup(bookingId, input, actor, now)).toMatchObject({ status: "WAIVED", amountCents: 0, emailSent: true });
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "WAIVED" });
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
    expect(sendLatePickupEmail.mock.calls[0][0]).toMatchObject({ outcome: "WAIVED" });
  });

  it("refus : paiement fermé, aucune nouvelle tentative, aucun e-mail, puis offre possible", async () => {
    const bookingId = await createBooking();
    stripeMock.paymentIntents.create.mockRejectedValue({ type: "StripeCardError", code: "authentication_required", payment_intent: { id: `pi_refus_${bookingId}` } });
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "REFUSED" });
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "REFUSED" });
    expect(stripeMock.paymentIntents.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.paymentIntents.cancel).toHaveBeenCalledWith(`pi_refus_${bookingId}`);
    expect(sendLatePickupEmail).not.toHaveBeenCalled();
    expect(await waiveLatePickup(bookingId, { pickupDate: DATE }, actor, now)).toMatchObject({ status: "WAIVED", amountCents: 0 });
  });

  it("issue incertaine : à vérifier, jamais relancée ni offerte avant", async () => {
    const bookingId = await createBooking();
    stripeMock.paymentIntents.create.mockRejectedValue({ type: "StripeConnectionError" });
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "PROCESSING" });
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "PROCESSING" });
    await expect(waiveLatePickup(bookingId, input, actor, now)).rejects.toMatchObject({ code: "TO_VERIFY" });
    stripeMock.paymentIntents.list.mockResolvedValue({ data: [], has_more: false });
    expect(await verifyLatePickup(bookingId, DATE, new Date(now.getTime() + 60_000))).toMatchObject({ status: "PROCESSING" });
    const created = intentOf(stripeMock.paymentIntents.create.mock.calls[0][0]);
    stripeMock.paymentIntents.list.mockResolvedValue({ data: [created], has_more: false });
    expect(await verifyLatePickup(bookingId, DATE, now)).toMatchObject({ status: "CHARGED", emailSent: true });
    expect(stripeMock.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it("débit introuvable chez Stripe après dix minutes : non effectué", async () => {
    const bookingId = await createBooking();
    stripeMock.paymentIntents.create.mockRejectedValue(new Error("réseau"));
    await chargeLatePickup(bookingId, charge, actor, now);
    stripeMock.paymentIntents.list.mockResolvedValue({ data: [], has_more: false });
    expect(await verifyLatePickup(bookingId, DATE, new Date(now.getTime() + 11 * 60_000))).toMatchObject({ status: "REFUSED" });
  });

  it("e-mail en échec : débit conservé, renvoi sans nouveau débit", async () => {
    const bookingId = await createBooking();
    sendLatePickupEmail.mockRejectedValueOnce(new Error("panne"));
    expect(await chargeLatePickup(bookingId, charge, actor, now)).toMatchObject({ status: "CHARGED", emailSent: false });
    expect(await resendLatePickupEmail(bookingId, DATE)).toMatchObject({ status: "CHARGED", emailSent: true });
    await resendLatePickupEmail(bookingId, DATE);
    expect(sendLatePickupEmail).toHaveBeenCalledTimes(2);
    expect(stripeMock.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it("carte absente : signalée, sans décision ; carte manquée par le webhook : relue", async () => {
    const bookingId = await createBooking({ card: false });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi", customer: null, payment_method: null });
    expect(await previewLatePickup(bookingId, input, now)).toMatchObject({ hasCard: false });
    await expect(chargeLatePickup(bookingId, charge, actor, now)).rejects.toMatchObject({ code: "CARD_MISSING" });
    expect(await prisma.latePickupFee.count({ where: { bookingId } })).toBe(0);
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi", customer: "cus_test", payment_method: { id: "pm_relue", card: { last4: "0001" } } });
    expect(await previewLatePickup(bookingId, input, now)).toMatchObject({ hasCard: true, cardLast4: "0001" });
  });

  it("carte changée au second paiement : le nouvel accord efface l'ancienne carte", async () => {
    const bookingId = await createBooking();
    await saveLatePickupConsent(bookingId, { cap: "DOG", locale: "fr" }, { legalVersion: LATE_PICKUP_LEGAL_DOCUMENT_VERSION, acceptedAt: "2026-12-20T11:00:00Z" });
    expect(await prisma.latePickupConsent.findUniqueOrThrow({ where: { bookingId } })).toMatchObject({ stripePaymentMethodId: null });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi", customer: "cus_test", payment_method: { id: "pm_nouvelle", card: { last4: "0002" } } });
    await storeLatePickupCard("pi", [bookingId]);
    await chargeLatePickup(bookingId, charge, actor, now);
    expect(stripeMock.paymentIntents.create.mock.calls[0][0]).toMatchObject({ payment_method: "pm_nouvelle" });
  });

  it("ancienne réservation, version ancienne ou annulée : aucun supplément ni rappel", async () => {
    const old = await createBooking({ consent: false });
    const oldVersion = await createBooking({ legalVersion: "2026-09-12" });
    const cancelled = await createBooking();
    await prisma.booking.update({ where: { id: cancelled }, data: { status: "CANCELLED" } });
    for (const bookingId of [old, oldVersion, cancelled]) {
      expect((await getLatePickupState(bookingId)).blocked).toBeTruthy();
      await expect(chargeLatePickup(bookingId, charge, actor, now)).rejects.toThrow("aucun supplément possible");
      await expect(waiveLatePickup(bookingId, input, actor, now)).rejects.toThrow("aucun supplément possible");
    }
    expect([...(await getLatePickupReminders([old, oldVersion])).keys()]).toEqual([]);
    expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("débit confirmé après un refus reçu avant lui, jamais après une offre", async () => {
    const bookingId = await createBooking();
    stripeMock.paymentIntents.create.mockRejectedValue({ type: "StripeCardError", code: "card_declined" });
    await chargeLatePickup(bookingId, charge, actor, now);
    const intent = intentOf(stripeMock.paymentIntents.create.mock.calls[0][0]);
    await settleLatePickupIntent(intent);
    expect(await feeOf(bookingId)).toMatchObject({ status: "CHARGED" });
    await prisma.latePickupFee.updateMany({ where: { bookingId }, data: { status: "WAIVED", stripePaymentIntentId: null } });
    await settleLatePickupIntent(intent);
    expect(await feeOf(bookingId)).toMatchObject({ status: "WAIVED" });
  });

  describe("reprise commune sur deux réservations", () => {
    // 18:00 → 04:15 le lendemain : 10 heures commencées, 50 € avant plafond.
    const night = { ...input, actualDate: "2026-12-22", actualTime: "04:15" };
    const pay = (bookingId: string, expectedAmountCents: number, late: typeof input = night) =>
      chargeLatePickup(bookingId, { ...late, expectedAmountCents }, actor, now);
    const committed = async (bookingIds: string[]) => {
      const fees = await prisma.latePickupFee.findMany({ where: { bookingId: { in: bookingIds }, status: { in: ["PROCESSING", "CHARGED"] } } });
      return fees.reduce((total, { amountCents }) => total + amountCents, 0);
    };
    const emailText = (call: number) => {
      const { detail, outcome } = sendLatePickupEmail.mock.calls[call][0].content;
      return `${detail} ${outcome}`.replace(/[\u00a0\u202f]/g, " ");
    };
    const debited = () => stripeMock.paymentIntents.create.mock.calls.reduce((total, [{ amount }]) => total + amount, 0);

    it("chien puis chat : 45 € débités, plus rien ensuite", async () => {
      const { dog, cat } = await createPair();
      expect(await pay(dog, 4500)).toMatchObject({ status: "CHARGED", amountCents: 4500 });
      await expect(pay(cat, 3500)).rejects.toThrow("déjà compté");
      expect(await previewLatePickup(cat, night, now)).toMatchObject({ amountCents: 0, alreadyCents: 4500 });
      expect(debited()).toBe(4500);
    });

    it("chat puis chien : seul le reste est débité, avec un e-mail exact", async () => {
      const { dog, cat } = await createPair();
      await pay(cat, 3500);
      expect(await previewLatePickup(dog, night, now)).toMatchObject({ amountCents: 1000, alreadyCents: 3500, cap: "MIXED", capCents: 4500 });
      await expect(pay(dog, 4500)).rejects.toMatchObject({ code: "AMOUNT_CHANGED" });
      expect(await pay(dog, 1000)).toMatchObject({ status: "CHARGED", amountCents: 1000 });
      expect(debited()).toBe(4500);
      expect(emailText(1)).toContain("45 € au total");
      expect(emailText(1)).toContain("35 € sont déjà comptés");
      expect(emailText(1)).toContain("Nous avons débité 10 €");
    });

    it("validations simultanées : jamais plus de 45 €", async () => {
      for (let round = 0; round < 5; round += 1) {
        stripeMock.paymentIntents.create.mockClear();
        const { dog, cat } = await createPair();
        await Promise.allSettled([pay(dog, 4500), pay(cat, 3500), pay(dog, 4500), pay(cat, 3500)]);
        expect(await committed([dog, cat])).toBeGreaterThan(0);
        expect(await committed([dog, cat])).toBeLessThanOrEqual(4500);
        expect(debited()).toBeLessThanOrEqual(4500);
      }
    });

    it("sous le plafond : un seul supplément, pas un par animal", async () => {
      const { dog, cat } = await createPair();
      await pay(dog, 1000, input);
      await expect(pay(cat, 1000, input)).rejects.toThrow("déjà compté");
      expect(debited()).toBe(1000);
    });

    it("débit en cours : compté comme débité", async () => {
      const { dog, cat } = await createPair();
      stripeMock.paymentIntents.create.mockRejectedValueOnce({ type: "StripeConnectionError" });
      expect(await pay(dog, 4500)).toMatchObject({ status: "PROCESSING" });
      await expect(pay(cat, 3500)).rejects.toThrow("déjà compté");
    });

    it("débit refusé : l'autre réservation n'est débitée qu'une fois ce paiement fermé", async () => {
      const { dog, cat } = await createPair();
      stripeMock.paymentIntents.create.mockRejectedValueOnce({ type: "StripeCardError", code: "card_declined", payment_intent: { id: `pi_refus_${dog}` } });
      stripeMock.paymentIntents.cancel.mockRejectedValueOnce(new Error("réseau"));
      expect(await pay(dog, 4500)).toMatchObject({ status: "REFUSED" });
      stripeMock.paymentIntents.retrieve.mockResolvedValueOnce({ id: `pi_refus_${dog}`, status: "processing", metadata: {} });
      await expect(pay(cat, 3500)).rejects.toMatchObject({ code: "TO_VERIFY" });
      expect(stripeMock.paymentIntents.create).toHaveBeenCalledTimes(1);
      expect(await pay(cat, 3500)).toMatchObject({ status: "CHARGED", amountCents: 3500 });
      expect(await committed([dog, cat])).toBe(3500);
    });

    it("débit refusé puis abouti : compté avant l'autre réservation", async () => {
      const { dog, cat } = await createPair();
      stripeMock.paymentIntents.create.mockRejectedValueOnce({ type: "StripeCardError", code: "card_declined", payment_intent: { id: `pi_refus_${dog}` } });
      await pay(dog, 4500);
      stripeMock.paymentIntents.retrieve.mockResolvedValueOnce(intentOf(stripeMock.paymentIntents.create.mock.calls[0][0]));
      await expect(pay(cat, 3500)).rejects.toThrow("déjà compté");
      expect(await feeOf(dog)).toMatchObject({ status: "CHARGED" });
    });

    it("supplément offert : aucun débit ultérieur pour cette reprise", async () => {
      const { dog, cat } = await createPair();
      await waiveLatePickup(dog, night, actor, now);
      await expect(pay(cat, 3500)).rejects.toThrow("déjà offert");
      expect(stripeMock.paymentIntents.create).not.toHaveBeenCalled();
    });

    it("reste offert : l'e-mail n'annonce pas que tout est offert", async () => {
      const { dog, cat } = await createPair();
      await pay(cat, 3500);
      expect(await waiveLatePickup(dog, night, actor, now)).toMatchObject({ status: "WAIVED", amountCents: 0 });
      expect(emailText(1)).toContain("35 € sont déjà comptés");
      expect(emailText(1)).toMatch(/Nous vous offrons le reste\. Vous n’avez rien de plus à payer\.$/);
    });

    it("refus d'un côté, tout débité de l'autre : plus rien à offrir", async () => {
      const { dog, cat } = await createPair();
      stripeMock.paymentIntents.create.mockRejectedValueOnce({ type: "StripeCardError", code: "card_declined" });
      await pay(cat, 3500);
      await pay(dog, 4500);
      await expect(waiveLatePickup(cat, { pickupDate: DATE }, actor, now)).rejects.toThrow("déjà compté");
      expect(sendLatePickupEmail).toHaveBeenCalledTimes(1);
    });

    it("autre client, autre jour ou hébergement : calculs séparés", async () => {
      await pay(await createBooking(), 4500);
      await pay(await createBooking({ cap: "CAT" }), 3500);
      const stay = await createPair({ serviceType: "BOARDING", endDate: DATE });
      await pay(stay.dog, 4500);
      expect(await pay(stay.cat, 3500)).toMatchObject({ status: "CHARGED", amountCents: 3500 });
      const days = await createPair();
      await pay(days.dog, 4500);
      const nextDay = { pickupDate: "2026-12-22", actualDate: "2026-12-22", actualTime: "19:16", expectedAmountCents: 1000 };
      expect(await chargeLatePickup(days.cat, nextDay, actor, new Date("2026-12-23T12:00:00Z"))).toMatchObject({ status: "CHARGED" });
    });
  });
});
