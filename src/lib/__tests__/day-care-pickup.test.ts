import { describe, expect, it } from "vitest";
import { formatClockTime, formatDailyDuration } from "@/lib/booking-locale-format";
import {
  DAY_CARE_DROP_OFF_TIMES,
  getBoardingNightPrice,
  getDayCareDayPrice,
  getDayCareFromPrice,
  getDayCareLatePrice,
  isDayCarePickupMissing,
  PARK_DAY_END_TIME,
} from "@/lib/day-care-pickup";

const day = "2026-12-12";
const dog = [{ id: "biscuit", species: "DOG" as const, age: 4 }];
const cat = [{ id: "mina", species: "CAT" as const, age: 4 }];
const puppy = [{ id: "pixel", species: "DOG" as const, birthDate: "2026-06-01" }];

describe("prix de chaque choix de reprise, selon l'heure de dépôt et l'animal", () => {
  it.each([
    // [animal, dépôt, reprise, prix] : 10 h pile = 35 € ; au-delà, tarif 24 h.
    ["chien", dog, "09:30", PARK_DAY_END_TIME, 35],
    ["chien", dog, "09:00", PARK_DAY_END_TIME, 45],
    ["chien", dog, "08:00", "20:00", 45],
    ["chien", dog, "09:30", "23:30", 45],
    ["chat", cat, "09:30", PARK_DAY_END_TIME, 30],
    ["chat", cat, "09:00", PARK_DAY_END_TIME, 35],
    ["chat", cat, "09:30", "23:30", 35],
    ["chiot", puppy, "09:30", PARK_DAY_END_TIME, 40],
    ["chiot", puppy, "09:00", PARK_DAY_END_TIME, 50],
  ])("%s, %s → %s : %s €", (_label, pets, start, end, expected) => {
    expect(getDayCareDayPrice(pets, day, start, end)).toBe(expected);
  });

  it("« Autre heure » affiche le prix d'une journée courte (dès 35 € chien, 30 € chat)", () => {
    expect(getDayCareFromPrice(dog, day)).toBe(35);
    expect(getDayCareFromPrice(cat, day)).toBe(30);
  });

  it("un choix impossible (dépôt après la reprise) n'a pas de prix", () => {
    expect(getDayCareDayPrice(dog, day, "20:00", PARK_DAY_END_TIME)).toBe(0);
    expect(getDayCareDayPrice([], day, "09:00", "18:00")).toBe(0);
  });

  it("une option indisponible garde un prix : journée jusqu'à 23 h 59", () => {
    expect(getDayCareLatePrice(dog, day, "09:30")).toBe(45);
    expect(getDayCareLatePrice(cat, day, "09:30")).toBe(35);
  });

  it("garde trois raccourcis de dépôt (8 h, 9 h, 10 h), sans heure de reprise ni prix", () => {
    expect(DAY_CARE_DROP_OFF_TIMES).toEqual(["08:00", "09:00", "10:00"]);
  });

  it("propose l'hébergement après minuit au prix du calcul existant", () => {
    expect(getBoardingNightPrice(dog, day, "09:30")).toBe(45);
    expect(getBoardingNightPrice(cat, day, "09:30")).toBe(35);
  });
});

describe("heures affichées sans coupure", () => {
  it.each([
    ["fr", "19:30", "19 h 30"],
    ["fr", "20:00", "20 h"],
    ["en", "19:30", "7:30 pm"],
    ["en", "09:30", "9:30 am"],
    ["es", "19:30", "19:30"],
    ["de", "09:30", "09:30 Uhr"],
  ] as const)("%s %s → %j", (locale, time, expected) => {
    expect(formatClockTime(time, locale)).toBe(expected);
  });
});

describe("pas de total ni de disponibilité sans heure de reprise", () => {
  it("garderie, mêmes dates : attend le choix commun", () => {
    expect(isDayCarePickupMissing("DAY_CARE", true, {}, ["biscuit"])).toBe(true);
    expect(isDayCarePickupMissing("DAY_CARE", true, { all: "PARK_DAY" }, ["biscuit"])).toBe(false);
  });

  it("garderie, dates par animal : attend un choix pour chaque animal", () => {
    expect(isDayCarePickupMissing("DAY_CARE", false, { biscuit: "CUSTOM" }, ["biscuit", "mina"])).toBe(true);
    expect(isDayCarePickupMissing("DAY_CARE", false, { biscuit: "CUSTOM", mina: "PARK_CLOSING" }, ["biscuit", "mina"])).toBe(false);
  });

  it("ne concerne pas les autres services (garde à domicile comprise)", () => {
    expect(isDayCarePickupMissing("HOUSE_SITTING", true, {}, ["biscuit"])).toBe(false);
    expect(isDayCarePickupMissing("BOARDING", false, {}, ["biscuit"])).toBe(false);
  });
});

describe("durée d'une journée de garderie", () => {
  it("« 14 h » en français, « 14 Std. » en allemand", () => {
    expect(formatDailyDuration(14 * 60, "fr")).toBe("14 h");
    expect(formatDailyDuration(14 * 60, "de")).toBe("14\u00a0Std.");
    expect(formatDailyDuration(14 * 60 + 30, "de")).toBe("14\u00a0Std. 30\u00a0Min.");
    expect(formatDailyDuration(14 * 60 + 30, "fr")).toBe("14 h 30");
  });
});
