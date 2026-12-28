/**
 * Hébergement et garderie : deux acceptations simultanées le même jour.
 *
 * Test d'intégration sur une vraie base PostgreSQL migrée : il ne s'exécute
 * que si AUTH_DB_TESTS=1 (verrous réels). Clients fictifs (example.test)
 * supprimés à la fin. Aucun appel à Stripe, aucun e-mail (simulés).
 */
import type Stripe from "stripe";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getBookingDateKeys } from "@/lib/booking-availability";
import { lockCapacityDates } from "@/lib/booking-availability-server";
import { assertBookingCapacity, claimBookingForConfirmation, confirmInterruptedAcceptance, releaseBookingConfirmationClaim } from "@/lib/booking-confirmation";
import { handleHoursGapCheckoutCompleted } from "@/lib/day-care-hours-gap";
import { prisma } from "@/lib/db/prisma";

const { refund } = vi.hoisted(() => ({ refund: vi.fn(async () => ({ id: "re_blocage", status: "succeeded" })) }));
vi.mock("@/lib/stripe/config", () => ({ stripe: { refunds: { create: refund } } }));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendDayCareHoursGapEmail: vi.fn(async () => null),
  sendDayCareHoursGapTeamEmail: vi.fn(async () => null),
}));

const EMAIL_DOMAIN = "blocage-croise.example.test";
let sequence = 0;

async function cleanUp() {
  const where = { client: { email: { endsWith: `@${EMAIL_DOMAIN}` } } };
  await prisma.payment.deleteMany({ where: { booking: where } });
  await prisma.booking.deleteMany({ where });
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${EMAIL_DOMAIN}` } } });
}

async function createRequest(serviceType: "BOARDING" | "DAY_CARE" | "HOUSE_SITTING", startDate: string, endDate: string) {
  sequence += 1;
  const client = await prisma.user.create({
    data: { email: `client-${sequence}@${EMAIL_DOMAIN}`, name: "Camille Exemple", emailVerified: new Date() },
  });
  const pet = await prisma.pet.create({
    data: {
      name: "Filou", species: "DOG", breed: "Labrador", age: 6, weight: 28, gender: "MALE", spayedNeutered: true, ownerId: client.id,
      birthDate: new Date("2020-03-01"), birthDateProofUrl: "https://example.test/preuve.pdf", birthDateVerifiedAt: new Date(),
      medicalInfo: "Aucune", medications: "Aucun", behaviorNotes: "Calme", feedingSchedule: "Matin et soir",
      vetInfo: "Clinique du parc", emergencyContact: "06 00 00 00 00",
    },
  });
  const booking = await prisma.booking.create({
    data: {
      clientId: client.id, petId: pet.id, pets: { connect: { id: pet.id } }, serviceType, status: "PENDING",
      startDate: new Date(startDate), endDate: new Date(endDate), startTime: "08:00", endTime: "18:00", totalPrice: 50,
      payment: { create: { amount: 50, stripePaymentId: `pi_blocage_${sequence}` } },
    },
  });
  return booking.id;
}

/** Accepte les demandes en même temps et rend le résultat de chacune. */
async function acceptTogether(...ids: string[]) {
  const results = await Promise.allSettled(ids.map((id) => claimBookingForConfirmation(id)));
  return results.map((result) => (result.status === "fulfilled" ? "ACCEPTED" : (result.reason as { code?: string }).code ?? String(result.reason)));
}

describe.skipIf(process.env.AUTH_DB_TESTS !== "1")("acceptations simultanées, hébergement et garderie", () => {
  beforeEach(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it.each([
    ["arrivée", "2035-03-10"],
    ["milieu du séjour", "2035-03-11"],
    ["départ", "2035-03-12"],
  ])("une seule passe : garderie le jour de l'étape « %s »", async (_label, date) => {
    for (let round = 0; round < 5; round += 1) {
      await cleanUp();
      const ids = [await createRequest("BOARDING", "2035-03-10", "2035-03-12"), await createRequest("DAY_CARE", date, date)];

      expect((await acceptTogether(...ids)).sort()).toEqual(["ACCEPTED", "UNAVAILABLE"]);
      expect(await prisma.booking.count({ where: { id: { in: ids }, status: "ACCEPTING" } })).toBe(1);
    }
  });

  it.each([
    ["hébergement", "garderie", "BOARDING", "DAY_CARE"],
    ["garderie", "hébergement", "DAY_CARE", "BOARDING"],
  ] as const)("%s en cours d'acceptation : la demande de %s attend, puis est refusée", async (_first, _second, firstType, secondType) => {
    const request = (type: "BOARDING" | "DAY_CARE") =>
      createRequest(type, type === "BOARDING" ? "2035-03-10" : "2035-03-12", "2035-03-12");
    const first = await prisma.booking.findUniqueOrThrow({ where: { id: await request(firstType) } });
    const second = await request(secondType);

    let settled = false;
    let secondResult: Promise<string[]> | undefined;
    await prisma.$transaction(async (tx) => {
      await assertBookingCapacity(tx, first);
      await tx.booking.update({ where: { id: first.id }, data: { status: "ACCEPTING" } });
      // Première acceptation pas encore validée : la seconde doit attendre le verrou.
      secondResult = acceptTogether(second).finally(() => { settled = true; });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
    });
    expect(await secondResult).toEqual(["UNAVAILABLE"]);
  });

  it("écart payé pendant l'enregistrement d'un hébergement (ancienne règle) : le webhook attend, puis rembourse sans changer la garde", async () => {
    const dayCare = await prisma.booking.update({
      where: { id: await createRequest("DAY_CARE", "2035-03-12", "2035-03-12") }, data: { status: "CONFIRMED" },
    });
    const boarding = await prisma.booking.findUniqueOrThrow({ where: { id: await createRequest("BOARDING", "2035-03-10", "2035-03-12") } });
    const proposal = await prisma.bookingHoursProposal.create({
      data: {
        bookingId: dayCare.id, proposedById: "equipe", proposedByName: "Équipe",
        previousStartTime: "08:00", previousEndTime: "18:00", newStartTime: "08:00", newEndTime: "23:00",
        previousTotalCents: 5000, newTotalCents: 6000, gapCents: 1000, deadlineAt: new Date("2035-03-11T19:00:00Z"),
      },
    });
    const session = {
      id: "cs_blocage", payment_status: "paid", payment_intent: "pi_ecart_blocage", amount_total: 1000, currency: "eur",
      metadata: { type: "day_care_hours_gap", hoursProposalId: proposal.id },
    } as unknown as Stripe.Checkout.Session;

    let settled = false;
    let payment: Promise<string> | undefined;
    await prisma.$transaction(async (tx) => {
      // Sans la règle croisée, qui refuserait cet hébergement aujourd'hui.
      await lockCapacityDates(tx, boarding.serviceType, getBookingDateKeys(boarding));
      await tx.booking.update({ where: { id: boarding.id }, data: { status: "ACCEPTING" } });
      payment = handleHoursGapCheckoutCompleted(session).finally(() => { settled = true; });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
    });

    expect(await payment).toBe("LATE_REFUNDED");
    expect(refund).toHaveBeenCalledTimes(1);
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: dayCare.id } })).toMatchObject({ endTime: "18:00", totalPrice: 50 });
    expect(await prisma.bookingHoursProposal.findUniqueOrThrow({ where: { id: proposal.id } }))
      .toMatchObject({ status: "CANCELLED", latePaymentIntentId: "pi_ecart_blocage", lateRefundStatus: "SUCCEEDED" });
  });

  it("hébergement terminé : la garderie du jour du départ est refusée, un hébergement ce jour-là passe", async () => {
    const stay = await createRequest("BOARDING", "2035-03-10", "2035-03-12");
    await prisma.booking.update({ where: { id: stay }, data: { status: "COMPLETED" } });

    expect(await acceptTogether(await createRequest("DAY_CARE", "2035-03-12", "2035-03-12"))).toEqual(["UNAVAILABLE"]);
    expect(await acceptTogether(await createRequest("BOARDING", "2035-03-12", "2035-03-14"))).toEqual(["ACCEPTED"]);
  });

  it("validation interrompue reprise par le webhook : attend le verrou, puis constate le conflit sans rien modifier", async () => {
    const boarding = await prisma.booking.findUniqueOrThrow({ where: { id: await createRequest("BOARDING", "2035-03-10", "2035-03-12") } });
    const dayCare = await createRequest("DAY_CARE", "2035-03-12", "2035-03-12");
    await prisma.booking.update({ where: { id: dayCare }, data: { status: "ACCEPTING" } });

    let settled = false;
    let repair: ReturnType<typeof confirmInterruptedAcceptance> | undefined;
    await prisma.$transaction(async (tx) => {
      await lockCapacityDates(tx, boarding.serviceType, getBookingDateKeys(boarding));
      await tx.booking.update({ where: { id: boarding.id }, data: { status: "CONFIRMED" } });
      repair = confirmInterruptedAcceptance(dayCare).finally(() => { settled = true; });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
    });
    expect(await repair).toMatchObject({ outcome: "OTHER_SERVICE_CONFLICT" });
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: dayCare } })).status).toBe("ACCEPTING");

    await prisma.booking.update({ where: { id: boarding.id }, data: { status: "CANCELLED" } });
    expect(await confirmInterruptedAcceptance(dayCare)).toEqual({ outcome: "CONFIRMED" });
    expect(await confirmInterruptedAcceptance(dayCare)).toEqual({ outcome: "UNCHANGED" });
  });

  it("conflit constaté par le webhook : ne libère que cette prise, pas celle relancée par l'équipe", async () => {
    const boarding = await createRequest("BOARDING", "2035-03-10", "2035-03-12");
    const dayCare = await createRequest("DAY_CARE", "2035-03-12", "2035-03-12");
    const status = async () => (await prisma.booking.findUniqueOrThrow({ where: { id: dayCare } })).status;
    await prisma.booking.update({ where: { id: boarding }, data: { status: "CONFIRMED" } });
    await prisma.booking.update({ where: { id: dayCare }, data: { status: "ACCEPTING" } });
    const conflict = await confirmInterruptedAcceptance(dayCare);
    if (conflict.outcome !== "OTHER_SERVICE_CONFLICT") throw new Error(conflict.outcome);

    // Un autre rejeu libère la demande, le jour se libère, l'équipe accepte de nouveau.
    await releaseBookingConfirmationClaim(dayCare, conflict.claimedAt);
    expect(await status()).toBe("PENDING");
    await prisma.booking.update({ where: { id: boarding }, data: { status: "CANCELLED" } });
    expect(await acceptTogether(dayCare)).toEqual(["ACCEPTED"]);

    await releaseBookingConfirmationClaim(dayCare, conflict.claimedAt);
    expect(await status()).toBe("ACCEPTING");
  });

  it("conflit constaté par le webhook, puis écriture ordinaire : la prise est quand même libérée", async () => {
    const boarding = await createRequest("BOARDING", "2035-03-10", "2035-03-12");
    const dayCare = await createRequest("DAY_CARE", "2035-03-12", "2035-03-12");
    await prisma.booking.update({ where: { id: boarding }, data: { status: "CONFIRMED" } });
    await prisma.booking.update({ where: { id: dayCare }, data: { status: "ACCEPTING" } });
    const conflict = await confirmInterruptedAcceptance(dayCare);
    if (conflict.outcome !== "OTHER_SERVICE_CONFLICT") throw new Error(conflict.outcome);

    await prisma.booking.update({ where: { id: dayCare }, data: { paymentPlan: "DEPOSIT_BALANCE", depositAmount: 15 } });

    expect(await releaseBookingConfirmationClaim(dayCare, conflict.claimedAt)).toBe("RELEASED");
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: dayCare } })).status).toBe("PENDING");
    expect(await releaseBookingConfirmationClaim(dayCare, conflict.claimedAt)).toBe("NOT_ACCEPTING");
  });

  it("les deux passent sans jour commun, et avec une garde à domicile", async () => {
    expect(await acceptTogether(
      await createRequest("BOARDING", "2035-03-10", "2035-03-12"),
      await createRequest("DAY_CARE", "2035-03-13", "2035-03-13"),
      await createRequest("HOUSE_SITTING", "2035-03-10", "2035-03-12"),
    )).toEqual(["ACCEPTED", "ACCEPTED", "ACCEPTED"]);
  });
});
