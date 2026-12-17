import { describe, expect, it } from "vitest";
import { isValidStay, resolveStayEnd, type CalendarRules } from "@/lib/calendar-grid";

// Le 2026-12-20 est un jour bloqué : ni départ, ni lendemain d'une arrivée le 19.
const rules: CalendarRules = {
  mode: "nights",
  min: "2026-12-17",
  max: "2027-03-01",
  unavailable: new Set(["2026-12-24"]),
  noDeparture: new Set(["2026-12-20"]),
};

describe("raccourcis hébergement : mêmes règles que le calendrier", () => {
  it("refuse un séjour qui part un jour bloqué", () => {
    expect(isValidStay(rules, "2026-12-18", "2026-12-20")).toBe(false);
    expect(isValidStay(rules, "2026-12-17", "2026-12-21")).toBe(true);
  });

  it("refuse une arrivée la veille d'un jour bloqué", () => {
    expect(isValidStay(rules, "2026-12-19", "2026-12-21")).toBe(false);
    expect(resolveStayEnd(rules, "2026-12-19", "")).toBeNull();
  });

  it("garde le départ déjà choisi s'il reste valable, sinon prend le lendemain", () => {
    expect(resolveStayEnd(rules, "2026-12-17", "2026-12-22")).toBe("2026-12-22");
    expect(resolveStayEnd(rules, "2026-12-17", "2026-12-20")).toBe("2026-12-18");
    expect(resolveStayEnd(rules, "2026-12-17", "")).toBe("2026-12-18");
  });

  it("refuse un séjour de 7 périodes qui traverse un jour pris", () => {
    expect(isValidStay(rules, "2026-12-21", "2026-12-28")).toBe(false);
  });
});
