import { describe, expect, it } from "vitest";
import { formatBookingDateRanges, formatBookingNightsSpan } from "@/lib/booking-locale-format";

// Ligne des dates du récapitulatif pour l'hébergement : « 2 nuits, du 19 déc.
// au 21 déc. » pour un séjour du 19 au 21 (arrivée et départ), au lieu des
// seules nuits « 19 déc. au 20 déc. ». Espaces insécables (U+00A0) entre le
// nombre et le mot et dans chaque date : la coupure tombe sur « au / to / al ».
const NB = " ";
const NIGHTS_19_20 = ["2026-12-19", "2026-12-20"];

describe("nuits d'un hébergement dans le récapitulatif", () => {
  it("écrit 2 nuits du 19 au 21 déc. dans les 4 langues", () => {
    expect(formatBookingNightsSpan(NIGHTS_19_20, "fr")).toBe(`2${NB}nuits, du 19${NB}déc. au 21${NB}déc.`);
    expect(formatBookingNightsSpan(NIGHTS_19_20, "en")).toBe(`2${NB}nights, 19${NB}Dec to 21${NB}Dec`);
    expect(formatBookingNightsSpan(NIGHTS_19_20, "es")).toBe(`2${NB}noches, del 19${NB}dic al 21${NB}dic`);
    expect(formatBookingNightsSpan(NIGHTS_19_20, "de")).toBe(`2${NB}Nächte, 19.–⁠21.${NB}Dez.`);
  });

  it("ne remplace pas l'affichage des nuits seules : la date de départ est celle du séjour", () => {
    expect(formatBookingDateRanges(NIGHTS_19_20, "fr")).toBe(`19${NB}déc. au 20${NB}déc.`);
    expect(formatBookingNightsSpan(NIGHTS_19_20, "fr")).toContain(`au 21${NB}déc.`);
  });

  it("met « nuit » au singulier pour une seule nuit", () => {
    const one = ["2026-12-19"];
    expect(formatBookingNightsSpan(one, "fr")).toBe(`1${NB}nuit, du 19${NB}déc. au 20${NB}déc.`);
    expect(formatBookingNightsSpan(one, "en")).toBe(`1${NB}night, 19${NB}Dec to 20${NB}Dec`);
    expect(formatBookingNightsSpan(one, "es")).toBe(`1${NB}noche, del 19${NB}dic al 20${NB}dic`);
    expect(formatBookingNightsSpan(one, "de")).toBe(`1${NB}Nacht, 19.–⁠20.${NB}Dez.`);
  });

  it("passe d'un mois à l'autre : 30 déc. au 2 janv.", () => {
    const nights = ["2026-12-30", "2026-12-31", "2027-01-01"];
    expect(formatBookingNightsSpan(nights, "fr")).toBe(`3${NB}nuits, du 30${NB}déc. au 2${NB}janv.`);
    expect(formatBookingNightsSpan(nights, "en")).toBe(`3${NB}nights, 30${NB}Dec to 2${NB}Jan`);
    expect(formatBookingNightsSpan(nights, "es")).toBe(`3${NB}noches, del 30${NB}dic al 2${NB}ene`);
    expect(formatBookingNightsSpan(nights, "de")).toBe(`3${NB}Nächte, 30.${NB}Dez. – 2.${NB}Jan.`);
  });

  it("compte les nuits sur les dates, pas sur les périodes facturées", () => {
    // Séjour du 19 au 21 facturé en 3 périodes de 24 h : 3 dates de ligne, 2 nuits.
    const billed = ["2026-12-19", "2026-12-20", "2026-12-21"];
    expect(formatBookingNightsSpan(billed, "fr", "2026-12-21")).toBe(`2${NB}nuits, du 19${NB}déc. au 21${NB}déc.`);
    expect(formatBookingNightsSpan(billed, "fr", "2026-12-21T10:00:00.000Z")).toBe(`2${NB}nuits, du 19${NB}déc. au 21${NB}déc.`);
    // Départ plus tard que les nuits de la ligne : la ligne garde ses nuits.
    expect(formatBookingNightsSpan(NIGHTS_19_20, "fr", "2026-12-24")).toBe(`2${NB}nuits, du 19${NB}déc. au 21${NB}déc.`);
  });

  it("rend une chaîne vide si les nuits ne se suivent pas : l'affichage actuel reste", () => {
    const gap = ["2026-12-19", "2026-12-21"];
    for (const locale of ["fr", "en", "es", "de"] as const) {
      expect(formatBookingNightsSpan(gap, locale)).toBe("");
    }
    expect(formatBookingDateRanges(gap, "fr")).toBe(`19${NB}déc., 21${NB}déc.`);
    expect(formatBookingNightsSpan([], "fr")).toBe("");
    expect(formatBookingNightsSpan(undefined, "fr")).toBe("");
  });
});
