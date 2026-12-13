import { describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import {
  findUnavailableDates,
  getAvailabilityRequest,
  getNightDateKeys,
  parseUTCDate,
  type AvailabilityBooking,
} from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { assertBookingCapacity, BookingConfirmationError } from "@/lib/booking-confirmation";

type StoredBooking = AvailabilityBooking & { status: string };

function booking(
  id: string,
  serviceType: string,
  start: string,
  end: string,
  extra: Partial<StoredBooking> = {}
): StoredBooking {
  return {
    id,
    serviceType,
    startDate: parseUTCDate(start),
    endDate: parseUTCDate(end),
    startTime: null,
    endTime: null,
    specialRequests: null,
    status: "CONFIRMED",
    ...extra,
  };
}

function visit(id: string, serviceType: string, date: string, startTime: string, duration: number): StoredBooking {
  return booking(id, serviceType, date, date, {
    specialRequests: `[RESADOG_SERVICE_DETAILS]${JSON.stringify({ visitSlots: [{ date, startTime, duration }] })}[/RESADOG_SERVICE_DETAILS]`,
  });
}

/** Faux client Prisma : applique les mêmes filtres que la vraie requête. */
function fakeDb(
  bookings: StoredBooking[],
  availabilities: { date: Date; serviceType: string; available: boolean; maxSlots: number }[] = []
) {
  type Where = {
    id?: { not?: string };
    status?: { in?: string[] };
    serviceType?: string;
    startDate?: { lte?: Date };
    endDate?: { gte?: Date };
    date?: { gte?: Date; lte?: Date };
  };
  return {
    $executeRaw: async () => 0,
    availability: {
      findMany: async ({ where }: { where: Where }) =>
        availabilities.filter((availability) =>
          availability.serviceType === where.serviceType &&
          (!where.date?.gte || availability.date >= where.date.gte) &&
          (!where.date?.lte || availability.date <= where.date.lte)
        ),
    },
    booking: {
      findMany: async ({ where }: { where: Where }) =>
        bookings.filter((stored) =>
          (!where.id?.not || stored.id !== where.id.not) &&
          (!where.status?.in || where.status.in.includes(stored.status)) &&
          (!where.serviceType || stored.serviceType === where.serviceType) &&
          (!where.startDate?.lte || stored.startDate <= where.startDate.lte) &&
          (!where.endDate?.gte || stored.endDate >= where.endDate.gte)
        ),
    },
  } as unknown as Prisma.TransactionClient;
}

async function requestUnavailable(db: Prisma.TransactionClient, candidate: StoredBooking) {
  return findUnavailableDatesInDb(db, getAvailabilityRequest(candidate));
}

async function acceptanceError(db: Prisma.TransactionClient, candidate: StoredBooking) {
  try {
    await assertBookingCapacity(db, candidate as Parameters<typeof assertBookingCapacity>[1]);
    return null;
  } catch (error) {
    return error;
  }
}

describe("hébergement : un seul animal par nuit, nuits en [arrivée, départ)", () => {
  const existing = booking("existant", "BOARDING", "2027-03-10", "2027-03-12");

  it("compte les nuits sans le jour du départ", () => {
    expect(getNightDateKeys(parseUTCDate("2027-03-10"), parseUTCDate("2027-03-12"))).toEqual([
      "2027-03-10",
      "2027-03-11",
    ]);
    expect(getNightDateKeys(parseUTCDate("2027-03-10"), parseUTCDate("2027-03-10"))).toEqual(["2027-03-10"]);
  });

  it("accepte une arrivée le jour d'un départ, à la demande et à l'acceptation", async () => {
    const db = fakeDb([existing]);
    const candidate = booking("nouvelle", "BOARDING", "2027-03-12", "2027-03-14", { status: "PENDING" });

    expect(await requestUnavailable(db, candidate)).toEqual([]);
    expect(await acceptanceError(db, candidate)).toBeNull();
  });

  it("accepte un départ le jour d'une arrivée", async () => {
    const db = fakeDb([existing]);
    const candidate = booking("nouvelle", "BOARDING", "2027-03-08", "2027-03-10", { status: "PENDING" });

    expect(await requestUnavailable(db, candidate)).toEqual([]);
    expect(await acceptanceError(db, candidate)).toBeNull();
  });

  it("refuse le chevauchement d'une nuit à la demande", async () => {
    const db = fakeDb([existing]);
    const candidate = booking("nouvelle", "BOARDING", "2027-03-11", "2027-03-13", { status: "PENDING" });

    expect(await requestUnavailable(db, candidate)).toEqual([{ date: "2027-03-11", reason: "BOOKED" }]);
  });

  it("refuse le chevauchement d'une nuit à l'acceptation", async () => {
    const db = fakeDb([existing]);
    const candidate = booking("nouvelle", "BOARDING", "2027-03-11", "2027-03-13", { status: "PENDING" });

    const error = await acceptanceError(db, candidate);
    expect(error).toBeInstanceOf(BookingConfirmationError);
    expect((error as BookingConfirmationError).code).toBe("UNAVAILABLE");
    expect((error as BookingConfirmationError).message).toContain("un seul animal hébergé par nuit");
  });

  it("ne compte pas la réservation elle-même ni les demandes non acceptées", async () => {
    const candidate = booking("nouvelle", "BOARDING", "2027-03-10", "2027-03-12", { status: "ACCEPTING" });
    const pending = booking("attente", "BOARDING", "2027-03-10", "2027-03-12", { status: "PENDING" });
    const db = fakeDb([candidate, pending]);

    expect(await acceptanceError(db, candidate)).toBeNull();
  });

  it("garde les blocages manuels et le mode vacances sur tous les jours, départ compris", async () => {
    const db = fakeDb([], [
      { date: parseUTCDate("2027-03-14"), serviceType: "BOARDING", available: false, maxSlots: 0 },
    ]);
    const candidate = booking("nouvelle", "BOARDING", "2027-03-12", "2027-03-14", { status: "PENDING" });

    expect(await requestUnavailable(db, candidate)).toEqual([{ date: "2027-03-14", reason: "BLOCKED" }]);
    expect(await acceptanceError(db, candidate)).toBeInstanceOf(BookingConfirmationError);
  });
});

describe("services différents : aucun blocage croisé", () => {
  it("ne bloque pas une garderie pendant un hébergement", async () => {
    const db = fakeDb([booking("pension", "BOARDING", "2027-03-10", "2027-03-14")]);
    const candidate = booking("garderie", "DAY_CARE", "2027-03-11", "2027-03-11", {
      status: "PENDING",
      startTime: "08:00",
      endTime: "18:00",
    });

    expect(await requestUnavailable(db, candidate)).toEqual([]);
    expect(await acceptanceError(db, candidate)).toBeNull();
  });
});

describe("limites d'un même service inchangées", () => {
  it("une seule garderie par jour", async () => {
    const db = fakeDb([booking("garderie-1", "DAY_CARE", "2027-03-11", "2027-03-11")]);
    const candidate = booking("garderie-2", "DAY_CARE", "2027-03-11", "2027-03-11", { status: "PENDING" });

    expect(await requestUnavailable(db, candidate)).toEqual([{ date: "2027-03-11", reason: "BOOKED" }]);
    expect(await acceptanceError(db, candidate)).toBeInstanceOf(BookingConfirmationError);
  });

  it("une seule garde à domicile par jour, jour de fin compris", async () => {
    const db = fakeDb([booking("maison-1", "HOUSE_SITTING", "2027-03-10", "2027-03-12")]);
    const candidate = booking("maison-2", "HOUSE_SITTING", "2027-03-12", "2027-03-13", { status: "PENDING" });

    expect(await requestUnavailable(db, candidate)).toEqual([{ date: "2027-03-12", reason: "BOOKED" }]);
  });

  it("pas deux visites au même créneau, mais deux créneaux distincts possibles", async () => {
    const db = fakeDb([visit("visite-1", "DROP_IN", "2027-03-11", "09:00", 30)]);

    expect(await requestUnavailable(db, visit("visite-2", "DROP_IN", "2027-03-11", "09:15", 30))).toEqual([
      { date: "2027-03-11", reason: "SLOT_TAKEN" },
    ]);
    expect(await requestUnavailable(db, visit("visite-3", "DROP_IN", "2027-03-11", "14:00", 30))).toEqual([]);
  });

  it("pas deux promenades au même créneau, refusé aussi à l'acceptation", async () => {
    const db = fakeDb([visit("promenade-1", "DOG_WALKING", "2027-03-11", "10:00", 60)]);
    const candidate = { ...visit("promenade-2", "DOG_WALKING", "2027-03-11", "10:30", 60), status: "PENDING" };

    expect(await acceptanceError(db, candidate)).toBeInstanceOf(BookingConfirmationError);
  });
});

describe("réservation sans heure", () => {
  it("une visite sans heure occupe la journée entière", () => {
    const withoutTime = booking("ancienne", "DROP_IN", "2027-03-11", "2027-03-11");
    const candidate = getAvailabilityRequest(visit("nouvelle", "DROP_IN", "2027-03-11", "17:00", 30));

    expect(findUnavailableDates(candidate, [withoutTime], [])).toEqual([
      { date: "2027-03-11", reason: "SLOT_TAKEN" },
    ]);
  });

  it("un hébergement sans heure compte ses nuits comme les autres", () => {
    const withoutTime = booking("ancienne", "BOARDING", "2027-03-10", "2027-03-12");

    expect(
      findUnavailableDates(getAvailabilityRequest(booking("n", "BOARDING", "2027-03-12", "2027-03-13")), [withoutTime], [])
    ).toEqual([]);
    expect(
      findUnavailableDates(getAvailabilityRequest(booking("n", "BOARDING", "2027-03-11", "2027-03-13")), [withoutTime], [])
    ).toEqual([{ date: "2027-03-11", reason: "BOOKED" }]);
  });
});
