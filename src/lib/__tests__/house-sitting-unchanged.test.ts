import { createHash } from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { calculateBookingPrice, HOUSE_SITTING_DURATION_TIERS } from "@/lib/pricing";

// La garderie change (heure de reprise, horaires des parcs) ; la garde à
// domicile, elle, ne doit pas bouger : préréglages, libellés et prix.
const page = fs.readFileSync("src/components/booking/DateSelector.tsx", "utf8");
const houseSittingBlock = page.slice(page.indexOf("  if (isHouseSitting) {"), page.indexOf('  if (serviceType === "DAY_CARE") {'));

describe("garde à domicile inchangée", () => {
  // Empreinte d'origin/main fe8535b, puis une seule ligne changée : le résumé
  // des journées écrit ses dates avec formatTunnelDate, sans la classe
  // capitalize (« jeudi 1er avril → … », dates de Design), chaque date dans
  // une span inline-block (jamais coupée en deux), la flèche accrochée à la
  // fin de la 1re date ; horaires et prix inchangés. Puis la durée par jour
  // écrite par formatDailyDuration (« 10 Std. pro Tag » en allemand, plus
  // « 10 h ») : seul le formateur change. Enfin la mise en page sous 640 px
  // (marges de la garderie, boutons de durée, horaires pratiques) : classes
  // et rendu des boutons de durée seulement. Enfin le calendrier public (lot 2a,
  // PR 10) : il remplace les deux champs date quand il est chargé, rien d'autre
  // ne bouge (préréglages, horaires, durée, prix : vérifiés ci-dessous).
  it("garde exactement le bloc du tunnel (empreinte, dates sans capitalize, boutons de durée)", () => {
    expect(houseSittingBlock.length).toBe(6943);
    expect(createHash("sha256").update(houseSittingBlock).digest("hex")).toBe("13d19df41a4aac0511216b87ca5a808b4887eafde141face6177c0fc3a572cd7");
    expect(houseSittingBlock).not.toMatch(/DayCarePickup|park-hours|PARK_/);
    expect(houseSittingBlock).toContain('{formatDailyDuration(dailyDurationMinutes, locale)} {t("par jour")} · {t(durationTier.label)}');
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
