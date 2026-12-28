/**
 * Repère les réservations acceptées qui ne passeraient plus la règle de
 * disponibilité actuelle (un seul animal hébergé par nuit, limites d'un même
 * service, hébergement et garderie le même jour, blocages manuels). LECTURE SEULE : transaction en READ ONLY, aucune
 * écriture, aucun e-mail.
 *
 * Usage : DATABASE_URL=... npx tsx scripts/find-availability-conflicts.ts [--from=AAAA-MM-JJ]
 * Par défaut, seules les réservations qui finissent aujourd'hui ou plus tard
 * sont examinées.
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { findExistingConflicts } from "../src/lib/availability-conflicts";
import { CAPACITY_BOOKING_STATUSES } from "../src/lib/booking-availability-server";
import type { AvailabilityBlock } from "../src/lib/booking-availability";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL n'est pas défini.");
  process.exit(1);
}

const fromArgument = process.argv.find((argument) => argument.startsWith("--from="))?.slice("--from=".length);
if (fromArgument && !/^\d{4}-\d{2}-\d{2}$/.test(fromArgument)) {
  console.error("--from attend une date AAAA-MM-JJ.");
  process.exit(1);
}
const from = new Date(`${fromArgument || new Date().toISOString().slice(0, 10)}T00:00:00Z`);

const pool = new Pool({ connectionString });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const { storedBookings, availabilities } = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const storedBookings = await tx.booking.findMany({
      where: { status: { in: [...CAPACITY_BOOKING_STATUSES, "COMPLETED"] }, endDate: { gte: from } },
      select: {
        id: true,
        status: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
        serviceType: true,
        specialRequests: true,
      },
    });
    const availabilities = await tx.availability.findMany({
      where: { date: { gte: from } },
      select: { date: true, serviceType: true, available: true, maxSlots: true },
    });
    return { storedBookings, availabilities };
  });
  // Une garde terminée ne compte que face à l'autre service (hébergement et garderie).
  const bookings = storedBookings.filter(({ status }) => status !== "COMPLETED");
  const completedBookings = storedBookings.filter(({ status }) => status === "COMPLETED");

  const availabilitiesByService = new Map<string, AvailabilityBlock[]>();
  for (const availability of availabilities) {
    const list = availabilitiesByService.get(availability.serviceType) || [];
    list.push(availability);
    availabilitiesByService.set(availability.serviceType, list);
  }

  const conflicts = findExistingConflicts(bookings, availabilitiesByService, completedBookings);
  console.log(`${bookings.length} réservation(s) acceptée(s) examinée(s) depuis le ${from.toISOString().slice(0, 10)}.`);
  if (conflicts.length === 0) {
    console.log("Aucun conflit avec la règle actuelle.");
    return;
  }

  console.log(`${conflicts.length} conflit(s) :`);
  for (const conflict of conflicts) {
    const others = conflict.withBookingIds.length > 0 ? ` avec ${conflict.withBookingIds.join(", ")}` : "";
    console.log(`- ${conflict.date} · ${conflict.serviceType} · ${conflict.bookingId} · ${conflict.reason}${others}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
