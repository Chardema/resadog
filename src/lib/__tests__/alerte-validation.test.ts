import { describe, expect, it } from "vitest";
import { getScheduleAlert, type ScheduleBooking } from "@/lib/schedule-alert";

function garde(id: string, overrides: Partial<ScheduleBooking>): ScheduleBooking {
  return {
    id,
    status: "CONFIRMED",
    serviceType: "BOARDING",
    startDate: "2027-03-10",
    endDate: "2027-03-12",
    startTime: "10:00",
    endTime: "17:00",
    label: id,
    ...overrides,
  };
}

const demande = (overrides: Partial<ScheduleBooking>) => garde("demande", { status: "PENDING", ...overrides });

describe("alerte avant d'accepter une demande", () => {
  it("ne dit rien sans autre garde le même jour", () => {
    expect(getScheduleAlert(demande({ startDate: "2027-03-20", endDate: "2027-03-22" }), [garde("autre", {})])).toEqual([]);
  });

  it("liste les autres gardes du même jour avec leurs heures", () => {
    const alert = getScheduleAlert(
      demande({ startDate: "2027-03-12", endDate: "2027-03-14", startTime: "19:30", endTime: "11:00" }),
      [garde("pension Rex", {}), garde("garderie Lola", { serviceType: "DAY_CARE", startDate: "2027-03-14", endDate: "2027-03-14", startTime: "14:00", endTime: "18:00" })]
    );

    expect(alert.map((day) => day.date)).toEqual(["2027-03-12", "2027-03-14"]);
    expect(alert[0].requestTimes).toBe("arrivée 19:30");
    expect(alert[0].others).toEqual([{ id: "pension Rex", label: "pension Rex", times: "départ 17:00" }]);
    expect(alert[1].others).toEqual([{ id: "garderie Lola", label: "garderie Lola", times: "de 14:00 à 18:00" }]);
    expect(alert.flatMap((day) => day.warnings)).toEqual([]);
  });

  it("signale une arrivée à moins de 2 h d'un départ", () => {
    const [day] = getScheduleAlert(
      demande({ startDate: "2027-03-12", endDate: "2027-03-14", startTime: "18:30" }),
      [garde("pension Rex", { endTime: "17:00" })]
    );

    expect(day.warnings).toEqual([
      {
        kind: "TIGHT",
        bookingId: "pension Rex",
        message: "Arrivée de cette demande à 18:30, départ de pension Rex à 17:00 : moins de 2 h d'écart.",
      },
    ]);
  });

  it("élide « de » devant un nom de garde qui commence par une voyelle ou un h", () => {
    const [day] = getScheduleAlert(
      demande({ startDate: "2027-03-12", endDate: "2027-03-14", startTime: "18:30" }),
      [garde("Hébergement · Rex (Jean)", { endTime: "17:00" })]
    );

    expect(day.warnings[0].message).toBe(
      "Arrivée de cette demande à 18:30, départ d'Hébergement · Rex (Jean) à 17:00 : moins de 2 h d'écart."
    );
  });

  it("signale un départ à moins de 2 h de l'arrivée d'une autre garde", () => {
    const [day] = getScheduleAlert(
      demande({ startDate: "2027-03-08", endDate: "2027-03-10", startTime: "09:00", endTime: "09:00" }),
      [garde("pension Rex", { startTime: "10:30" })]
    ).filter((alertDay) => alertDay.date === "2027-03-10");

    expect(day.warnings.map((warning) => warning.kind)).toEqual(["TIGHT"]);
    expect(day.warnings[0].message).toContain("moins de 2 h");
  });

  it("ne signale rien à 2 h d'écart pile", () => {
    const [day] = getScheduleAlert(
      demande({ startDate: "2027-03-12", endDate: "2027-03-14", startTime: "19:00" }),
      [garde("pension Rex", { endTime: "17:00" })]
    );
    expect(day.warnings).toEqual([]);
  });

  it("signale un chevauchement d'heures le même jour", () => {
    const [day] = getScheduleAlert(
      demande({ serviceType: "DAY_CARE", startDate: "2027-03-11", endDate: "2027-03-11", startTime: "09:00", endTime: "13:00" }),
      [garde("garde à domicile Max", { serviceType: "HOUSE_SITTING", startDate: "2027-03-11", endDate: "2027-03-11", startTime: "12:00", endTime: "15:00" })]
    );

    expect(day.warnings).toEqual([
      {
        kind: "OVERLAP",
        bookingId: "garde à domicile Max",
        message: "Horaires qui se chevauchent avec garde à domicile Max (de 12:00 à 15:00).",
      },
    ]);
  });

  it("signale le chevauchement d'une visite avec une autre visite", () => {
    const [day] = getScheduleAlert(
      demande({ serviceType: "DROP_IN", startDate: "2027-03-11", endDate: "2027-03-11", visitSlots: [{ date: "2027-03-11", startTime: "09:00", duration: 30 }] }),
      [garde("visite Lola", { serviceType: "DROP_IN", startDate: "2027-03-11", endDate: "2027-03-11", visitSlots: [{ date: "2027-03-11", startTime: "09:20", duration: 30 }] })]
    );
    expect(day.warnings.map((warning) => warning.kind)).toEqual(["OVERLAP"]);
  });

  it("signale « heure non précisée » pour une garde sans heure", () => {
    const [day] = getScheduleAlert(
      demande({ startDate: "2027-03-12", endDate: "2027-03-14", startTime: null }),
      [garde("pension Rex", { endTime: null })]
    );

    expect(day.requestTimes).toBe("arrivée heure non précisée");
    expect(day.others[0].times).toBe("départ heure non précisée");
    expect(day.warnings).toEqual([
      { kind: "NO_TIME", bookingId: "demande", message: "Cette demande : heure non précisée." },
      { kind: "NO_TIME", bookingId: "pension Rex", message: "pension Rex : heure non précisée." },
    ]);
  });

  it("liste sans alerte une pension simplement en cours ce jour-là", () => {
    const [day] = getScheduleAlert(
      demande({ serviceType: "DAY_CARE", startDate: "2027-03-11", endDate: "2027-03-11", startTime: "09:00", endTime: "17:00" }),
      [garde("pension Rex", {})]
    );
    expect(day.others[0].times).toBe("en cours toute la journée");
    expect(day.warnings).toEqual([]);
  });

  it("ignore les demandes non acceptées et la demande elle-même", () => {
    const request = demande({ startDate: "2027-03-12", endDate: "2027-03-14", startTime: "18:00" });
    expect(getScheduleAlert(request, [request, garde("autre demande", { status: "PENDING" }), garde("annulée", { status: "CANCELLED" })])).toEqual([]);
  });
});
