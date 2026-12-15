import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { keepTrailingEmoji, withWordBreaks } from "@/lib/word-breaks";

const TITLE = "Nouvelle Réservation ✨";

describe("✨ du titre de /booking accroché au dernier mot", () => {
  it.each(["fr", "en", "es", "de"] as const)("%s", (locale) => {
    const title = withWordBreaks(locale === "fr" ? TITLE : translateFrenchText(TITLE, locale));
    expect(title).toMatch(/\p{L} ✨$/u);
    expect(title).not.toMatch(/ ✨/);
  });

  it("émoji final seulement, rien d'autre ne change", () => {
    expect(keepTrailingEmoji("Derniers détails 📝")).toBe("Derniers détails 📝");
    expect(keepTrailingEmoji("✨ Simulation libre")).toBe("✨ Simulation libre");
    expect(keepTrailingEmoji("Payer & confirmer")).toBe("Payer & confirmer");
  });

  it("le titre passe par BreakableText (withWordBreaks)", () => {
    const page = readFileSync(path.join(process.cwd(), "src/components/booking/BookingHeader.tsx"), "utf8");
    expect(page).toContain("<h1 className=\"text-3xl sm:text-4xl font-extrabold text-gray-900 mb-2\"><BreakableText>Nouvelle Réservation ✨</BreakableText></h1>");
  });
});
