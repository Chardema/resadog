import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Retouches B et C de la relecture Design (13/12), décidées par Christopher.
const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
// Les étapes et la barre du bas sont sorties de la page dans components/booking.
const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => read(file)).join("\n");
const success = read("src/app/(site)/booking/success/page.tsx");

describe("B : étape 1 sous 768 px, un seul bouton « Choisir les dates → »", () => {
  // Le bloc de l'étape 1 est maintenant le composant BookingStep1.
  const step1 = booking.slice(booking.indexOf("export function BookingStep1("), booking.indexOf("export function BookingStep2("));

  it("le bouton de la page n'est visible qu'à partir de 768 px", () => {
    const button = step1.match(/<Button[^>]*>Continuer vers les dates<\/Button>/)?.[0] ?? "";
    expect(button).not.toBe("");
    expect(button).toContain("max-md:hidden");
  });

  it("« Annuler » reste dans la page à toutes les largeurs", () => {
    // onClick contient « => » : on prend la classe du bouton qui précède « Annuler ».
    const cancel = step1.match(/<Button type="button" variant="ghost"[^\n]*className="([^"]*)">Annuler<\/Button>/)?.[1];
    expect(cancel).toBeDefined();
    expect(cancel).not.toMatch(/(^|\s)(max-md:hidden|hidden)(\s|$)/);
  });

  it("la barre du bas, masquée à partir de 768 px, porte « Choisir les dates → » à l'étape 1", () => {
    // La barre est maintenant le composant BookingBottomBar : son JSX commence après « return ( ».
    const bar = booking.slice(booking.indexOf("  return (", booking.indexOf("export function BookingBottomBar(")));
    expect(bar).toMatch(/^[^\n]*\n\s*<div className="fixed inset-x-0 bottom-0[^"]*md:hidden">/);
    expect(bar).toMatch(/\{step === 1 && \(\s*<Button[\s\S]*?Choisir les dates →[\s\S]*?<\/Button>\s*\)\}/);
  });
});

describe("C : page « Demande reçue » sans redirection automatique", () => {
  it("aucun compte à rebours ni départ automatique vers l'espace client", () => {
    expect(success).not.toContain("router.push");
    expect(success).not.toContain("useRouter");
    expect(success).not.toContain("countdown");
    expect(success).not.toContain("Redirection automatique");
  });

  it("le bouton « Aller à mon espace client » mène toujours à /dashboard", () => {
    expect(success).toMatch(/<Link href="\/dashboard">\s*<Button[^>]*>\s*Aller à mon espace client\s*<\/Button>\s*<\/Link>/);
  });

  it("la chaîne retirée n'est plus dans les catalogues EN, ES et DE", () => {
    for (const lang of ["en", "es", "de"]) {
      expect(read(`src/lib/i18n.${lang}.generated.ts`)).not.toContain("Redirection automatique");
    }
  });
});
