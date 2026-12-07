import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";

// Revue Design de bc559ad (PR #58) : « Fechas en cuestión: » (traduction
// générée) devient « Fechas: », écrit à la main dans i18n.es.ts.
const booking = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/booking/page.tsx"), "utf8");

describe("récapitulatif en espagnol", () => {
  it("« Fechas: » devant les dates d'une ligne du détail du prix", () => {
    expect(translateFrenchText("Dates concernées : ", "es")).toBe("Fechas: ");
    expect(translateFrenchText("Dates concernées :", "es")).toBe("Fechas:");
    // « Dates concernées » sans deux-points (dates indisponibles) ne change pas.
    expect(translateFrenchText("Dates concernées", "es")).toBe("Fechas afectadas");
    expect(booking).toContain("Dates concernées : {dateSummary}");
  });
});
