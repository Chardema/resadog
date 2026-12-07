import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { getPetBreedOrSpecies } from "@/lib/pets";

// Sous-titre du carnet de santé : « Biscuit · Chien », « Mimi · Maine Coon ».
// Avant, `pet.breed || pet.species === "DOG" ? "Chien" : "Chat"` n'affichait
// jamais la race et montrait « Chien » pour un chat dont la race est renseignée.
describe("race ou espèce de l'animal", () => {
  it("chien sans race : « Chien »", () => {
    expect(getPetBreedOrSpecies({ species: "DOG", breed: null })).toEqual({ label: "Chien", isBreed: false });
    expect(getPetBreedOrSpecies({ species: "DOG" })).toEqual({ label: "Chien", isBreed: false });
  });

  it("chat sans race : « Chat »", () => {
    expect(getPetBreedOrSpecies({ species: "CAT", breed: null })).toEqual({ label: "Chat", isBreed: false });
  });

  it("chien avec race : la race", () => {
    expect(getPetBreedOrSpecies({ species: "DOG", breed: "Golden Retriever" })).toEqual({ label: "Golden Retriever", isBreed: true });
  });

  it("chat avec race : la race, plus jamais « Chien »", () => {
    expect(getPetBreedOrSpecies({ species: "CAT", breed: "Maine Coon" })).toEqual({ label: "Maine Coon", isBreed: true });
  });

  it("race vide ou faite d'espaces : l'espèce ; race entourée d'espaces : rognée", () => {
    expect(getPetBreedOrSpecies({ species: "CAT", breed: "" })).toEqual({ label: "Chat", isBreed: false });
    expect(getPetBreedOrSpecies({ species: "DOG", breed: "   " })).toEqual({ label: "Chien", isBreed: false });
    expect(getPetBreedOrSpecies({ species: "CAT", breed: " \t\n" })).toEqual({ label: "Chat", isBreed: false });
    expect(getPetBreedOrSpecies({ species: "CAT", breed: "  Maine Coon " })).toEqual({ label: "Maine Coon", isBreed: true });
  });

  it("l'espèce est traduite en anglais, espagnol et allemand", () => {
    expect(["en", "es", "de"].map((locale) => translateFrenchText("Chien", locale as "en"))).toEqual(["Dog", "Perro", "Hund"]);
    expect(["en", "es", "de"].map((locale) => translateFrenchText("Chat", locale as "en"))).toEqual(["Cat", "Gato", "Katze"]);
  });

  it("le carnet de santé affiche la race hors traduction, après « · »", () => {
    const page = readFileSync("src/app/(site)/pets/[id]/health/page.tsx", "utf8");
    expect(page).not.toMatch(/breed \|\| pet\.species/);
    expect(page).toContain("{pet.name} · {breedOrSpecies.isBreed ? <span data-no-translate>{breedOrSpecies.label}</span> : breedOrSpecies.label}");
  });
});
