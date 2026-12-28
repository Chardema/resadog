/**
 * Hébergement et garderie : deux acceptations simultanées le même jour.
 *
 * Test d'intégration sur une vraie base PostgreSQL migrée : il ne s'exécute
 * que si AUTH_DB_TESTS=1 (verrous réels). Clients fictifs (example.test)
 * supprimés à la fin. Aucun appel à Stripe, aucun e-mail.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { assertBookingCapacity, claimBookingForConfirmation } from "@/lib/booking-confirmation";
import { prisma } from "@/lib/db/prisma";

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

  it("les deux passent sans jour commun, et avec une garde à domicile", async () => {
    expect(await acceptTogether(
      await createRequest("BOARDING", "2035-03-10", "2035-03-12"),
      await createRequest("DAY_CARE", "2035-03-13", "2035-03-13"),
      await createRequest("HOUSE_SITTING", "2035-03-10", "2035-03-12"),
    )).toEqual(["ACCEPTED", "ACCEPTED", "ACCEPTED"]);
  });
});
