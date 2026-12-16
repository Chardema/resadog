import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildParkClosing, type ParkHoursResponse } from "@/lib/park-hours";
import type { DayCarePickupChoice } from "@/lib/day-care-pickup";

// Écran G1/G2 rendu côté serveur, en français, avec des horaires de parc fixés.
let parkHours: ParkHoursResponse | null = null;

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: "fr" }),
}));
vi.mock("@/components/booking/useParkHours", () => ({
  useParkHours: () => parkHours,
}));

const day = "2026-12-19";

async function renderPickup(response: ParkHoursResponse | null, pickupChoice?: DayCarePickupChoice) {
  parkHours = response;
  const { DayCarePickup } = await import("@/components/booking/DayCarePickup");
  return renderToStaticMarkup(createElement(DayCarePickup, {
    startDate: day,
    endDate: day,
    startTime: "09:00",
    endTime: pickupChoice === "PARK_CLOSING" ? "23:30" : "18:00",
    pets: [{ id: "biscuit", species: "DOG", age: 4 }],
    pickupChoice,
    onTimesChange: () => {},
    onPickupChange: () => {},
  })).replace(/ /g, " ");
}

// Carte « Jusqu'à la fermeture du parc » : du titre à la fin de son <label>.
const closingCard = (html: string) => {
  const start = html.lastIndexOf("<label", html.indexOf("Jusqu’à la fermeture du parc"));
  return html.slice(start, html.indexOf("</label>", start));
};

describe("choix « Jusqu'à la fermeture du parc »", () => {
  it("source muette : reste visible, indisponible, avec sa raison et son prix", async () => {
    const card = closingCard(await renderPickup({ status: "UNAVAILABLE", closings: [] }));
    expect(card).toContain('value="PARK_CLOSING"');
    expect(card).toContain("disabled");
    expect(card).toContain("border-dashed");
    expect(card).toContain("Les horaires du parc ne sont pas disponibles pour le moment");
    expect(card).toContain("45 €");
  });

  it("fermeture à 23 h 00 : indisponible (minuit), avec le renvoi vers l'hébergement", async () => {
    const html = await renderPickup({ status: "OK", closings: [buildParkClosing(day, 23 * 60)] });
    const card = closingCard(html);
    expect(card).toContain("disabled");
    expect(card).toContain("La reprise passerait minuit");
    expect(html).toContain("Fermeture du parc le samedi 19 décembre : 23 h 00");
    expect(html).toContain("La garderie se termine avant minuit. Pour rester plus tard, choisissez l’hébergement :");
  });

  it("fermeture à 22 h 30 : reprise à 23 h 30, choisissable", async () => {
    const card = closingCard(await renderPickup({ status: "OK", closings: [buildParkClosing(day, 22 * 60 + 30)] }));
    expect(card).toContain("Reprise à 23 h 30");
    expect(card).not.toContain("disabled");
  });
});

describe("textes de l'écran", () => {
  it("une seule explication de la reprise « fermeture », sans « 30 à 45 minutes »", async () => {
    const html = await renderPickup({ status: "OK", closings: [buildParkClosing(day, 22 * 60 + 30)] }, "PARK_CLOSING");
    expect(html).toContain("<strong>Reprise à 23 h 30.</strong> Fermeture à 22 h 30, plus 45 minutes pour sortir du parc, arrondi à la demi-heure. Mégane vous attend jusqu’à 15 minutes après cette heure.");
    expect(html).not.toMatch(/30 à 45 minutes|arrondies à la demi-heure suivante/);
    expect(html.split("Mégane vous attend").length - 1).toBe(1);
  });

  it("raccourcis de dépôt : 8 h, 9 h, 10 h, sans reprise ni prix", async () => {
    const html = await renderPickup({ status: "OK", closings: [buildParkClosing(day, 22 * 60 + 30)] });
    const shortcuts = html.slice(html.indexOf('id="day-care-start-time"'), html.indexOf("Fermeture du parc le"));
    expect(shortcuts).toMatch(/>8 h<\/button>.*>9 h<\/button>.*>10 h<\/button>/);
    expect(shortcuts).not.toMatch(/→|€|Dépose tôt|Journée standard|Dépose tard/);
  });

  it("apostrophes typographiques dans tous les états de l'écran", async () => {
    const closing = (minutes: number): ParkHoursResponse => ({ status: "OK", closings: [buildParkClosing(day, minutes)] });
    const states: [ParkHoursResponse | null, DayCarePickupChoice | undefined][] = [
      [null, undefined],
      [{ status: "UNAVAILABLE", closings: [] }, undefined],
      [closing(23 * 60), "CUSTOM"],
      [closing(22 * 60 + 30), "PARK_CLOSING"],
      [closing(22 * 60 + 30), "PARK_DAY"],
    ];
    for (const [response, choice] of states) {
      expect(await renderPickup(response, choice)).not.toContain("&#x27;");
    }
  });

  it("heures de fermeture écrites « 22 h 00 », « 23 h 00 », comme « 22 h 30 »", async () => {
    const html = await renderPickup({ status: "OK", closings: [buildParkClosing(day, 22 * 60)] }, "PARK_CLOSING");
    expect(html).toContain("Fermeture du parc le samedi 19 décembre : 22 h 00");
    expect(html).toContain("<strong>Reprise à 23 h 00.</strong> Fermeture à 22 h 00,");
    // Les raccourcis de dépôt restent « 8 h », « 9 h », « 10 h ».
    expect(html).toMatch(/>8 h<\/button>/);
  });

  it("crédit ThemeParks.wiki : zone cliquable d'au moins 44 px de haut", async () => {
    const html = await renderPickup({ status: "OK", closings: [buildParkClosing(day, 22 * 60 + 30)] });
    expect(html).toMatch(/<a href="https:\/\/themeparks.wiki\/"[^>]*class="[^"]*\bmin-h-11\b[^"]*"[^>]*>Powered by ThemeParks.wiki<\/a>/);
  });
});

describe("tunnel : total et disponibilité attendent l'heure de reprise", () => {
  // Les étapes et la barre du bas sont sorties de la page dans components/booking.
  const page = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => fs.readFileSync(file, "utf8")).join("\n");

  it("cache le total, la disponibilité et le badge « Disponible » tant que rien n'est choisi", () => {
    expect(page).toContain("{calculateTotalPrice() > 0 && !dayCarePickupMissing && (");
    expect(page).toContain("{!dayCarePickupMissing && (availabilityStatus.checking || availabilityStatus.message) && (");
    expect(page).toContain("{dayCarePickupMissing ? null : availabilityStatus.checking ? (");
    expect(page).toContain("{finalDisplayedTotal > 0 && !dayCarePickupMissing");
  });

  it("écrit « Choisissez une heure de reprise » dans les deux boutons grisés", () => {
    expect(page.split("{dayCarePickupMissing ? <>Choisissez une heure de reprise</> : <>Voir le récapitulatif →</>}").length - 1).toBe(2);
  });

  it("sur mobile, un seul bouton grisé : celui de la page est masqué, la barre du bas reste", () => {
    // Sous md la barre du bas porte « Voir le récapitulatif » : le bloc de la page (bouton et phrase sous le bouton) n'est visible qu'à partir de md.
    expect(page).toContain('<div className="flex-1 min-w-0 max-[479px]:flex-none max-md:hidden">');
    expect(page).toContain('className="w-full min-w-0 h-auto min-h-14 whitespace-normal leading-tight rounded-xl bg-gray-900 hover:bg-orange-800"');
    // Sous md, la phrase sur l'adresse passe sous le champ ; à partir de md elle reste sous le bouton.
    expect(page).toContain('<p className="text-sm leading-5 text-gray-700 md:hidden">Saisissez l&apos;adresse de la prestation pour continuer.</p>');
    expect(page).toMatch(/Sticky Mobile Bottom Bar[\s\S]*md:hidden/);
  });

  it("cadre « journée sélectionnée » : vert seulement une fois la reprise choisie", () => {
    const selector = fs.readFileSync("src/components/booking/DateSelector.tsx", "utf8");
    const dayCareBlock = selector.slice(selector.indexOf('  if (serviceType === "DAY_CARE") {'), selector.indexOf("  const stayDurationMinutes"));
    expect(dayCareBlock).toContain('${pickupChosen ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-gray-200 bg-white text-gray-800"}');
    expect(dayCareBlock).toContain("{pickupChosen ? <CheckCircle2 className=\"size-4\" /> : <CalendarDays");
  });
});
