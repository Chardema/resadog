import { createHash } from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { calculateBookingPrice, HOUSE_SITTING_DURATION_TIERS } from "@/lib/pricing";

// La garderie change (heure de reprise, horaires des parcs) ; la garde à
// domicile, elle, ne doit pas bouger : préréglages, libellés et prix.
const page = fs.readFileSync("src/app/(site)/booking/page.tsx", "utf8");
const houseSittingBlock = page.slice(page.indexOf("  if (isHouseSitting) {"), page.indexOf('  if (serviceType === "DAY_CARE") {'));

describe("garde à domicile inchangée", () => {
  // Empreinte mise à jour pour la mise en page sous 640 px (marges de la
  // garderie, boutons de durée, horaires pratiques) : classes seulement.
  it("garde exactement le bloc du tunnel (empreinte de la mise en page des boutons de durée)", () => {
    expect(houseSittingBlock.length).toBe(6769);
    expect(createHash("sha256").update(houseSittingBlock).digest("hex")).toBe("07fb999295a4bb7ed6faabf08df45c1a69aeb8d9149ee86e3bd307e97d5830cd");
    expect(houseSittingBlock).not.toMatch(/DayCarePickup|park-hours|PARK_/);
  });

  it("garde ses quatre préréglages, dont « Journée Disneyland » et « Disney + soirée »", () => {
    for (const preset of [
      '{ label: "Demi-journée", helper: "08:00–13:00", startTime: "08:00", endTime: "13:00" }',
      '{ label: "Journée Disneyland", helper: "09:30–19:30", startTime: "09:30", endTime: "19:30" }',
      '{ label: "Soirée au parc", helper: "18:00–22:30", startTime: "18:00", endTime: "22:30" }',
      '{ label: "Disney + soirée", helper: "09:30–23:30", startTime: "09:30", endTime: "23:30" }',
    ]) {
      expect(houseSittingBlock).toContain(preset);
    }
  });

  it("garde ses libellés traduits", () => {
    expect(translateFrenchText("Journée Disneyland", "en")).toBe("Disneyland day");
    expect(translateFrenchText("Disney + soirée", "es")).toBe("Disney + tarde-noche");
    expect(translateFrenchText("Disney + soirée", "de")).toBe("Disney + Abend");
  });

  it("garde sa grille : 45 / 60 / 80 € pour un chien, 40 / 55 / 70 € pour un chat", () => {
    expect(HOUSE_SITTING_DURATION_TIERS.map((tier) => [tier.maxMinutes, tier.prices.DOG, tier.prices.CAT])).toEqual([
      [360, 45, 40],
      [600, 60, 55],
      [null, 80, 70],
    ]);
    const price = (startTime: string, endTime: string) => calculateBookingPrice({
      serviceType: "HOUSE_SITTING",
      pets: [{ id: "biscuit", species: "DOG", age: 4 }],
      startDate: "2027-06-10",
      endDate: "2027-06-10",
      startTime,
      endTime,
    }).total;
    expect(price("09:30", "19:30")).toBe(60);
    expect(price("09:30", "23:30")).toBe(80);
    expect(price("18:00", "22:30")).toBe(45);
  });
});
