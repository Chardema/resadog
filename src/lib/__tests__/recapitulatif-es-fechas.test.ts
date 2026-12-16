import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";

// Revue Design de bc559ad (PR #58) : « Fechas en cuestión: » (traduction
// générée) devient « Fechas: », écrit à la main dans i18n.es.ts.
// Les étapes et la barre du bas sont sorties de la page dans components/booking.
const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8")).join("\n");

describe("récapitulatif en espagnol", () => {
  it("« Fechas: » devant les dates d'une ligne du détail du prix", () => {
    expect(translateFrenchText("Dates concernées : ", "es")).toBe("Fechas: ");
    expect(translateFrenchText("Dates concernées :", "es")).toBe("Fechas:");
    // « Dates concernées » sans deux-points (dates indisponibles) ne change pas.
    expect(translateFrenchText("Dates concernées", "es")).toBe("Fechas afectadas");
    expect(booking).toContain("Dates concernées : {dateSummary}");
  });
});
