import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Revue Design de bc559ad (PR #58) : à l'ordinateur, au moins 12 px entre le
// bandeau du code promo et la rangée Retour / Payer, aucun espace sans bandeau.
// Les étapes et la barre du bas sont sorties de la page dans components/booking.
const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8")).join("\n");

describe("ordinateur : bandeau au-dessus de la rangée Retour / Payer", () => {
  // L'écart mesuré dans le navigateur (≥ 12 px, M-A1 à l'étape 2, M-B et M-C à
  // l'étape 3) est contrôlé par npm run check:coupon-recalcul.
  it("l'écart vient du space-y du parent, aucune marge du conteneur ne le réduit", () => {
    const slots = [...booking.matchAll(/<div className="([^"]*empty:hidden[^"]*)">\{renderCouponBanner\("inline"\)\}<\/div>/g)];
    expect(slots).toHaveLength(2);
    for (const [, className] of slots) {
      expect(className.split(" ")).toEqual(expect.arrayContaining(["hidden", "md:block", "empty:hidden"]));
      expect(className).not.toMatch(/(^|\s)(md:)?(m|my|mt|mb)-/);
    }
    const [step2, step3] = slots.map((slot) => slot.index!);
    // Le bloc de chaque étape est maintenant le composant BookingStepN.
    const stepBlock = (step: number) => booking.indexOf(`export function BookingStep${step}(`);
    expect(stepBlock(2)).toBeLessThan(step2);
    expect(step2).toBeLessThan(stepBlock(3));
    expect(stepBlock(3)).toBeLessThan(step3);
    expect(booking.slice(stepBlock(2), step2)).toMatch(/key=\{2\}[\s\S]{0,400}className="space-y-8"/);
    expect(booking.slice(stepBlock(3), step3)).toMatch(/key=\{3\}[\s\S]{0,400}className="space-y-6"/);
  });
});
