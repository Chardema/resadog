import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { canContinueStep2, getStep2Blockers, isAddressOnlyStep2Blocker, type Step2State } from "@/lib/booking-step2";

// Étape « Quand ? » d'une visite, créneau disponible et total calculé : seule
// l'adresse (moins de 8 caractères) grise « Voir le récapitulatif → ».
const addressOnly: Step2State = {
  overPetLimit: false,
  available: true,
  total: 42,
  serviceType: "DROP_IN",
  serviceAddress: "12 rue",
  dayCarePickupMissing: false,
};

describe("étape 2 : phrase sous « Voir le récapitulatif → » quand seule l'adresse manque", () => {
  it("adresse courte, rien d'autre : bouton grisé et phrase affichée", () => {
    expect(getStep2Blockers(addressOnly)).toEqual(["address"]);
    expect(canContinueStep2(addressOnly)).toBe(false);
    expect(isAddressOnlyStep2Blocker(addressOnly)).toBe(true);
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, serviceType: "DOG_WALKING", serviceAddress: "" })).toBe(true);
    // 7 caractères après suppression des espaces autour : encore trop court.
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, serviceAddress: "  1234567  " })).toBe(true);
  });

  it("créneau indisponible : pas de phrase", () => {
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, available: false })).toBe(false);
  });

  it("total à 0 : pas de phrase", () => {
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, total: 0 })).toBe(false);
  });

  it("heure de reprise manquante : pas de phrase", () => {
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, dayCarePickupMissing: true })).toBe(false);
  });

  it("trop d'animaux pour le service : pas de phrase", () => {
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, overPetLimit: true })).toBe(false);
  });

  it("adresse valide (8 caractères ou plus) : bouton actif, pas de phrase", () => {
    const valid = { ...addressOnly, serviceAddress: "12345678" };
    expect(getStep2Blockers(valid)).toEqual([]);
    expect(canContinueStep2(valid)).toBe(true);
    expect(isAddressOnlyStep2Blocker(valid)).toBe(false);
  });

  it("service sans adresse (hébergement, garderie) : jamais de phrase", () => {
    expect(isAddressOnlyStep2Blocker({ ...addressOnly, serviceType: "BOARDING", serviceAddress: "" })).toBe(false);
    expect(canContinueStep2({ ...addressOnly, serviceType: "DAY_CARE", serviceAddress: "" })).toBe(true);
  });

  it("la page grise le bouton et affiche la phrase avec ces fonctions, sans recopier la condition", () => {
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const page = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(file, "utf8")).join("\n");
    expect(page).toContain("const step2CanContinue = canContinueStep2(step2State);");
    expect(page).toContain("const step2AddressOnlyBlocker = isAddressOnlyStep2Blocker(step2State);");
    expect(page).not.toContain("serviceAddress.trim().length >= 8");
    expect(page).toMatch(/\{step2AddressOnlyBlocker && \(\s*<p className="mt-2 text-sm leading-5 text-gray-700">Saisissez l&apos;adresse de la prestation pour continuer\.<\/p>/);
  });
});

