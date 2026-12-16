import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isPetProfileSaveBlocked } from "@/components/pets/PetProfileForm";

const pages = ["src/app/(site)/pets/new/page.tsx", "src/app/(site)/pets/[id]/edit/page.tsx"];
const form = readFileSync("src/components/pets/PetProfileForm.tsx", "utf8");

describe("justificatif en cours d'envoi : « Enregistrer » attend", () => {
  it("bloque l'enregistrement pendant l'envoi comme pendant la sauvegarde", () => {
    expect(isPetProfileSaveBlocked({ saving: false, proofUploading: false })).toBe(false);
    expect(isPetProfileSaveBlocked({ saving: false, proofUploading: true })).toBe(true);
    expect(isPetProfileSaveBlocked({ saving: true, proofUploading: false })).toBe(true);
    expect(isPetProfileSaveBlocked({ saving: true, proofUploading: true })).toBe(true);
  });

  it("le formulaire prévient la page au début et à la fin de l'envoi", () => {
    expect(form).toContain("onProofUploadingChange?.(uploading);");
    const upload = form.slice(form.indexOf("const uploadBirthDateProof"), form.indexOf("const updateField"));
    expect(upload.indexOf("setProofUploading(true);")).toBeLessThan(upload.indexOf("await fetch("));
    expect(upload).toMatch(/finally \{\s*setProofUploading\(false\);/);
  });

  it.each(pages)("%s : bouton désactivé et envoi du formulaire refusé pendant l'envoi", (page) => {
    const source = readFileSync(page, "utf8");
    expect(source).toContain("onProofUploadingChange={setProofUploading}");
    expect(source).toMatch(/<Button type="submit" disabled=\{isPetProfileSaveBlocked\(\{ saving: \w+, proofUploading \}\)\}/);
    expect(source).toMatch(/event\.preventDefault\(\);\s*\/\/[^\n]*\n\s*if \(proofUploading\) return;/);
  });

  it("bouton d'envoi à 44 px, libellé immobile quand la roue apparaît", () => {
    const button = form.slice(form.indexOf("aria-busy={proofUploading}"), form.indexOf("Ajouter le justificatif"));
    expect(button).toContain("min-h-11");
    expect(button).not.toContain("min-h-10");
    expect(button).toContain('<span className="relative inline-flex items-center px-6">');
    expect(button).toContain('className="absolute left-0 h-4 w-4 animate-spin"');
  });
});
