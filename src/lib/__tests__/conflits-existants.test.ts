import { describe, expect, it } from "vitest";
import { findExistingConflicts } from "@/lib/availability-conflicts";
import { parseUTCDate, type AvailabilityBooking } from "@/lib/booking-availability";

function accepted(id: string, serviceType: string, start: string, end: string, specialRequests: string | null = null): AvailabilityBooking {
  return { id, serviceType, startDate: parseUTCDate(start), endDate: parseUTCDate(end), startTime: null, endTime: null, specialRequests };
}

const slot = (date: string, startTime: string, duration: number) =>
  `[RESADOG_SERVICE_DETAILS]${JSON.stringify({ visitSlots: [{ date, startTime, duration }] })}[/RESADOG_SERVICE_DETAILS]`;

describe("repérage des réservations acceptées en conflit", () => {
  it("ne signale pas un départ et une arrivée le même jour", () => {
    expect(findExistingConflicts([
      accepted("a", "BOARDING", "2027-03-10", "2027-03-12"),
      accepted("b", "BOARDING", "2027-03-12", "2027-03-14"),
    ])).toEqual([]);
  });

  it("signale deux hébergements sur une même nuit, des deux côtés", () => {
    expect(findExistingConflicts([
      accepted("a", "BOARDING", "2027-03-10", "2027-03-12"),
      accepted("b", "BOARDING", "2027-03-11", "2027-03-14"),
    ])).toEqual([
      { bookingId: "a", serviceType: "BOARDING", date: "2027-03-11", reason: "BOOKED", withBookingIds: ["b"] },
      { bookingId: "b", serviceType: "BOARDING", date: "2027-03-11", reason: "BOOKED", withBookingIds: ["a"] },
    ]);
  });

  it("respecte une capacité réglée plus haut par l'admin", () => {
    const availabilities = new Map([["BOARDING", [{ date: parseUTCDate("2027-03-11"), available: true, maxSlots: 2 }]]]);
    expect(findExistingConflicts([
      accepted("a", "BOARDING", "2027-03-10", "2027-03-12"),
      accepted("b", "BOARDING", "2027-03-11", "2027-03-12"),
    ], availabilities)).toEqual([]);
  });

  it.each(["2027-03-10", "2027-03-11", "2027-03-14"])("signale une garderie pendant un hébergement, des deux côtés (%s)", (date) => {
    expect(findExistingConflicts([
      accepted("pension", "BOARDING", "2027-03-10", "2027-03-14"),
      accepted("garderie", "DAY_CARE", date, date),
    ])).toEqual([
      { bookingId: "garderie", serviceType: "DAY_CARE", date, reason: "OTHER_SERVICE", withBookingIds: ["pension"] },
      { bookingId: "pension", serviceType: "BOARDING", date, reason: "OTHER_SERVICE", withBookingIds: ["garderie"] },
    ]);
  });

  it("jour de départ et d'arrivée : les deux hébergements ne sont pas en conflit entre eux", () => {
    const conflicts = findExistingConflicts([
      accepted("a", "BOARDING", "2027-03-10", "2027-03-12"),
      accepted("b", "BOARDING", "2027-03-12", "2027-03-14"),
      accepted("garderie", "DAY_CARE", "2027-03-12", "2027-03-12"),
    ]);
    expect(conflicts.map(({ bookingId, withBookingIds }) => ({ bookingId, withBookingIds }))).toEqual([
      { bookingId: "a", withBookingIds: ["garderie"] },
      { bookingId: "b", withBookingIds: ["garderie"] },
      { bookingId: "garderie", withBookingIds: ["a", "b"] },
    ]);
  });

  it("une garde terminée compte face à l'autre service seulement, sans être listée elle-même", () => {
    expect(findExistingConflicts(
      [
        accepted("garderie", "DAY_CARE", "2027-03-12", "2027-03-12"),
        accepted("suivante", "BOARDING", "2027-03-10", "2027-03-11"),
      ],
      new Map(),
      [accepted("terminee", "BOARDING", "2027-03-10", "2027-03-12")]
    )).toEqual([
      { bookingId: "garderie", serviceType: "DAY_CARE", date: "2027-03-12", reason: "OTHER_SERVICE", withBookingIds: ["terminee"] },
    ]);
  });

  it("ignore les autres services différents", () => {
    expect(findExistingConflicts([
      accepted("pension", "BOARDING", "2027-03-10", "2027-03-14"),
      accepted("maison", "HOUSE_SITTING", "2027-03-11", "2027-03-12"),
      accepted("visite", "DROP_IN", "2027-03-11", "2027-03-11", slot("2027-03-11", "09:00", 30)),
    ])).toEqual([]);
  });

  it("signale deux visites au même créneau", () => {
    const conflicts = findExistingConflicts([
      accepted("v1", "DROP_IN", "2027-03-11", "2027-03-11", slot("2027-03-11", "09:00", 30)),
      accepted("v2", "DROP_IN", "2027-03-11", "2027-03-11", slot("2027-03-11", "09:15", 30)),
      accepted("v3", "DROP_IN", "2027-03-11", "2027-03-11", slot("2027-03-11", "15:00", 30)),
    ]);
    expect(conflicts.map(({ bookingId, reason, withBookingIds }) => ({ bookingId, reason, withBookingIds }))).toEqual([
      { bookingId: "v1", reason: "SLOT_TAKEN", withBookingIds: ["v2"] },
      { bookingId: "v2", reason: "SLOT_TAKEN", withBookingIds: ["v1"] },
    ]);
  });

  it("signale une réservation acceptée sur un jour bloqué ensuite", () => {
    const availabilities = new Map([["DAY_CARE", [{ date: parseUTCDate("2027-03-11"), available: false, maxSlots: 0 }]]]);
    expect(findExistingConflicts([accepted("g", "DAY_CARE", "2027-03-11", "2027-03-11")], availabilities)).toEqual([
      { bookingId: "g", serviceType: "DAY_CARE", date: "2027-03-11", reason: "BLOCKED", withBookingIds: [] },
    ]);
  });

  it("un jour bloqué ensuite ne cache pas l'hébergement et la garderie du même jour", () => {
    const availabilities = new Map([["DAY_CARE", [{ date: parseUTCDate("2027-03-12"), available: false, maxSlots: 0 }]]]);
    expect(findExistingConflicts([
      accepted("pension", "BOARDING", "2027-03-10", "2027-03-12"),
      accepted("garderie", "DAY_CARE", "2027-03-12", "2027-03-12"),
    ], availabilities)).toEqual([
      { bookingId: "garderie", serviceType: "DAY_CARE", date: "2027-03-12", reason: "BLOCKED", withBookingIds: [] },
      { bookingId: "garderie", serviceType: "DAY_CARE", date: "2027-03-12", reason: "OTHER_SERVICE", withBookingIds: ["pension"] },
      { bookingId: "pension", serviceType: "BOARDING", date: "2027-03-12", reason: "OTHER_SERVICE", withBookingIds: ["garderie"] },
    ]);
  });
});
