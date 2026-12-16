import { describe, expect, it } from "vitest";
import {
  ACCEPTANCE_GATE_TEXTS,
  getAcceptanceGate,
  getPuppySurchargeMismatches,
} from "@/lib/booking-acceptance-gate";
import { calculateBookingPrice } from "@/lib/pricing";

const completePet = (overrides: Record<string, unknown> = {}) => ({
  name: "Rex",
  breed: "Labrador",
  birthDate: new Date("2020-03-01T12:00:00.000Z"),
  birthDateProofUrl: "https://utfs.io/f/preuve.pdf",
  birthDateVerifiedAt: new Date("2026-11-01T10:00:00.000Z"),
  weight: 28,
  gender: "MALE",
  spayedNeutered: true,
  medicalInfo: "Aucune",
  medications: "Aucun",
  behaviorNotes: "Calme",
  feedingSchedule: "Matin et soir",
  vetInfo: "Clinique du parc",
  emergencyContact: "06 00 00 00 00",
  ...overrides,
});
const verifiedClient = { role: "CLIENT", emailVerified: new Date("2026-10-01T10:00:00.000Z") };

describe("getAcceptanceGate (C21, C24, C25)", () => {
  it("dossier complet : aucune cause", () => {
    expect(getAcceptanceGate({ client: verifiedClient, pets: [completePet()] }).failures).toEqual([]);
  });

  it("donne toutes les causes, dans l'ordre fiche, date de naissance, adresse", () => {
    const gate = getAcceptanceGate({
      client: { role: "CLIENT", emailVerified: null },
      pets: [completePet({ name: "Mia", weight: 0 }), completePet({ birthDateVerifiedAt: null })],
    });

    expect(gate.failures).toEqual([
      { code: "PET_PROFILE_INCOMPLETE", message: "Impossible d’accepter : la fiche de Mia n’est pas complète." },
      { code: "PET_BIRTH_DATE_UNVERIFIED", message: "Impossible d’accepter : la date de naissance de Rex n’est pas vérifiée." },
      { code: "CLIENT_EMAIL_UNCONFIRMED", message: ACCEPTANCE_GATE_TEXTS.emailUnconfirmed },
    ]);
    expect(gate.incompletePetNames).toEqual(["Mia"]);
    expect(gate.unverifiedPetNames).toEqual(["Rex"]);
  });

  it("client administrateur : ni justificatif ni vérification exigés (requiresPetBirthDateProof)", () => {
    const gate = getAcceptanceGate({
      client: { role: "ADMIN", emailVerified: new Date() },
      pets: [completePet({ birthDateProofUrl: null, birthDateVerifiedAt: null })],
    });

    expect(gate.birthDateProofRequired).toBe(false);
    expect(gate.failures).toEqual([]);
  });

  it("client : justificatif exigé tant que la date n'est pas vérifiée (règle getPetProfileCompletion)", () => {
    const gate = getAcceptanceGate({
      client: verifiedClient,
      pets: [completePet({ birthDateProofUrl: null, birthDateVerifiedAt: null })],
    });

    expect(gate.failures.map((failure) => failure.code)).toEqual(["PET_PROFILE_INCOMPLETE", "PET_BIRTH_DATE_UNVERIFIED"]);
  });
});

describe("getPuppySurchargeMismatches (T21, C27)", () => {
  const stay = {
    serviceType: "BOARDING",
    requestedAt: new Date("2026-12-01T10:00:00.000Z"),
    startDate: new Date("2027-04-26T00:00:00.000Z"),
    endDate: new Date("2027-04-29T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "10:00",
  };
  const grossPrice = (pet: { age?: number | null; birthDate?: Date | null }) => calculateBookingPrice({
    ...stay,
    startDate: "2027-04-26",
    endDate: "2027-04-29",
    pets: [{ id: "pet_1", species: "DOG", ...pet }],
  }).priceBeforeDiscounts;
  const adult = { id: "pet_1", name: "Rex", species: "DOG" as const, age: 6, birthDate: new Date("2020-03-01T12:00:00.000Z"), birthDateVerifiedAt: new Date() };
  const puppy = { ...adult, age: 0.4, birthDate: new Date("2026-11-01T12:00:00.000Z") };

  it("supplément compté à tort (adulte vérifié) : alerte « n'est pas dû »", () => {
    const priceBeforeDiscounts = grossPrice({ age: 0.5, birthDate: null });
    expect(priceBeforeDiscounts).toBeGreaterThan(grossPrice({ age: 6, birthDate: null }));

    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts, pets: [adult] }))
      .toEqual([{ petName: "Rex", surchargeDue: false }]);
  });

  it("supplément oublié (chiot vérifié) : alerte « est dû »", () => {
    const priceBeforeDiscounts = grossPrice({ age: 6, birthDate: null });

    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts, pets: [puppy] }))
      .toEqual([{ petName: "Rex", surchargeDue: true }]);
  });

  it("prix enregistré cohérent avec la date vérifiée : aucune alerte", () => {
    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts: grossPrice({ birthDate: adult.birthDate }), pets: [adult] })).toEqual([]);
    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts: grossPrice({ birthDate: puppy.birthDate }), pets: [puppy] })).toEqual([]);
  });

  it("pas d'alerte sans date vérifiée, sans prix enregistré, ou si l'écart vient d'autre chose", () => {
    const counted = grossPrice({ age: 0.5, birthDate: null });
    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts: counted, pets: [{ ...adult, birthDateVerifiedAt: null }] })).toEqual([]);
    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts: null, pets: [adult] })).toEqual([]);
    expect(getPuppySurchargeMismatches({ ...stay, priceBeforeDiscounts: counted + 7, pets: [adult] })).toEqual([]);
  });

  it("visite à domicile : pas de supplément chiot, donc pas d'alerte", () => {
    expect(getPuppySurchargeMismatches({
      ...stay,
      serviceType: "DROP_IN",
      priceBeforeDiscounts: 1,
      visitSlots: [{ date: "2027-04-26", startTime: "10:00", duration: 30 }],
      pets: [adult],
    })).toEqual([]);
  });
});
