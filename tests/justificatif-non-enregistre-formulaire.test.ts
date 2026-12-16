import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BIRTH_DATE_PROOF_NOT_SAVED, emptyPetFormData, withoutBirthDateProof } from "@/components/pets/PetProfileForm";

describe("justificatif non enregistré : le formulaire le retire", () => {
  it("vide la clé, le jeton et l'adresse, et garde le reste de la fiche", () => {
    const form = { ...emptyPetFormData, name: "Filou", birthDateProofKey: "cle", birthDateProofToken: "jeton", birthDateProofUrl: "https://exemple.test/f" };
    expect(withoutBirthDateProof(form)).toEqual({ ...form, birthDateProofKey: "", birthDateProofToken: "", birthDateProofUrl: "" });
  });

  it("le code attendu est celui renvoyé par les deux routes", () => {
    expect(BIRTH_DATE_PROOF_NOT_SAVED).toBe("BIRTH_DATE_PROOF_NOT_SAVED");
    for (const route of ["src/app/api/pets/route.ts", "src/app/api/pets/[id]/route.ts"]) {
      expect(readFileSync(route, "utf8")).toContain('code: "BIRTH_DATE_PROOF_NOT_SAVED"');
    }
  });

  it("les pages de création et de modification retirent le justificatif sur ce code", () => {
    for (const page of ["src/app/(site)/pets/new/page.tsx", "src/app/(site)/pets/[id]/edit/page.tsx"]) {
      expect(readFileSync(page, "utf8")).toContain("if (data.code === BIRTH_DATE_PROOF_NOT_SAVED) setFormData(withoutBirthDateProof);");
    }
  });

  it("« Justificatif ajouté » n'a plus l'allure d'un bouton", () => {
    const form = readFileSync("src/components/pets/PetProfileForm.tsx", "utf8");
    const line = form.slice(form.lastIndexOf("<p", form.indexOf("Justificatif ajouté")), form.indexOf("Justificatif ajouté"));
    expect(line).not.toContain("border");
    expect(line).not.toContain("bg-white");
    expect(line).toContain("CheckCircle2");
  });
});
