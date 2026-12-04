import { describe, expect, it } from "vitest";
import {
  addCalendarDays,
  buildDateRange,
  getCalendarDayDifference,
  getInclusiveCalendarDayCount,
  isCompleteDateKey,
  parisAppointment,
} from "@/lib/booking-dates";

// Saisie de l'année au clavier dans un champ date : le navigateur envoie « 0002-12-16 », « 0020-12-16 »,
// « 0202-12-16 » avant « 2026-12-16 ». La page /booking tombait (« Invalid time value ») dès « 0002 ».
describe("dates incomplètes pendant la saisie", () => {
  const partial = ["0002-12-16", "0020-12-16", "0202-12-16", "1999-12-16"];

  it("une année avant 2000, une date impossible ou vide n'est pas une date complète", () => {
    for (const key of [...partial, "2026-02-30", "2026-13-01", "2026-00-10", "", "2026-12"]) {
      expect(isCompleteDateKey(key), key).toBe(false);
    }
    expect(isCompleteDateKey("2026-12-16")).toBe(true);
    expect(isCompleteDateKey("2028-02-29")).toBe(true);
  });

  it("parisAppointment rend null au lieu de lever une erreur", () => {
    for (const key of partial) {
      expect(() => parisAppointment(key, "09:00"), key).not.toThrow();
      expect(parisAppointment(key, "09:00"), key).toBeNull();
    }
    expect(parisAppointment(new Date(Number.NaN), "09:00")).toBeNull();
    expect(parisAppointment("2026-12-16", "09:00")?.toISOString()).toBe("2026-12-16T08:00:00.000Z");
  });

  it("les calculs de séjour ignorent une date incomplète", () => {
    for (const key of partial) {
      expect(addCalendarDays(key, 1), key).toBe("");
      expect(getCalendarDayDifference(key, "2026-12-20"), key).toBe(0);
      expect(getInclusiveCalendarDayCount(key, "2026-12-20"), key).toBe(0);
      expect(buildDateRange(key, "2026-12-20"), key).toEqual([]);
    }
    expect(addCalendarDays("2026-12-16", 1)).toBe("2026-12-17");
    expect(getCalendarDayDifference("2026-12-16", "2026-12-20")).toBe(4);
  });
});
