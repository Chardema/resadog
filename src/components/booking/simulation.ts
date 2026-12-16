import type { Pet } from "./types";

export const MAX_SIM_PETS = 4;

export type SimCounts = {
  adultDog: number;
  puppy: number;
  adultCat: number;
  kitten: number;
};

export const DEFAULT_SIM_COUNTS: SimCounts = {
  adultDog: 1,
  puppy: 0,
  adultCat: 0,
  kitten: 0,
};

export function buildSimulatedPets(counts: SimCounts): Pet[] {
  const virtualPets: Pet[] = [];
  for (let i = 1; i <= counts.adultDog; i += 1) {
    virtualPets.push({
      id: `sim-adult-dog-${i}`,
      name: counts.adultDog > 1 ? `Chien adulte ${i}` : "Chien adulte",
      breed: "Simulation",
      species: "DOG",
      age: 3,
      birthDate: null,
    });
  }
  for (let i = 1; i <= counts.puppy; i += 1) {
    virtualPets.push({
      id: `sim-puppy-${i}`,
      name: counts.puppy > 1 ? `Chiot ${i}` : "Chiot",
      breed: "Simulation",
      species: "DOG",
      age: 0.5,
      birthDate: null,
    });
  }
  for (let i = 1; i <= counts.adultCat; i += 1) {
    virtualPets.push({
      id: `sim-adult-cat-${i}`,
      name: counts.adultCat > 1 ? `Chat adulte ${i}` : "Chat adulte",
      breed: "Simulation",
      species: "CAT",
      age: 3,
      birthDate: null,
    });
  }
  for (let i = 1; i <= counts.kitten; i += 1) {
    virtualPets.push({
      id: `sim-kitten-${i}`,
      name: counts.kitten > 1 ? `Chaton ${i}` : "Chaton",
      breed: "Simulation",
      species: "CAT",
      age: 0.5,
      birthDate: null,
    });
  }
  return virtualPets;
}
