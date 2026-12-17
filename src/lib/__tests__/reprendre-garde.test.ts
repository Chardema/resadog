import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-core";

// « Reprendre la même garde » (lot 3, R3) : bouton sur une garde terminée,
// route qui relit la garde côté serveur, préremplissage sans prix, et
// calendrier en un seul toucher (C16). Prisma et la session sont simulés.

const { mockAuth, mockBookingFindUnique } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockBookingFindUnique: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { booking: { findUnique: mockBookingFindUnique } },
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: "fr" }),
}));

import { GET as getResume } from "@/app/api/bookings/[bookingId]/reprise/route";
import { buildBookingResume, canResumeBooking, getResumeDuration } from "@/lib/booking-resume";
import {
  adjustKeptSelection,
  selectDateKeepingDuration,
  type CalendarRules,
} from "@/lib/calendar-grid";

const T11 = "Reprendre la même garde";
const T12 = "Choisissez de nouvelles dates. Le prix est celui d’aujourd’hui.";
const T13 = "Nous avons repris cette garde. Il reste à choisir vos dates.";
const T14 = "Nous n’avons pas pu reprendre cette garde. Vous pouvez faire une nouvelle demande.";
const T15_NIGHTS = "Nous avons gardé la même durée. Pour changer le départ, touchez un autre jour.";
const T15_DAYS = "Nous avons gardé la même durée. Pour changer le dernier jour, touchez une autre date.";

const ROOT = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

function pet(overrides: Record<string, unknown> = {}) {
  return {
    id: "pet-1",
    ownerId: "user-1",
    name: "Biscuit",
    breed: "Beagle",
    birthDate: new Date("2021-04-02T00:00:00.000Z"),
    birthDateProofUrl: null,
    birthDateProofKey: "proof-1",
    birthDateVerifiedAt: new Date("2026-11-01T00:00:00.000Z"),
    weight: 12,
    gender: "MALE",
    spayedNeutered: true,
    medicalInfo: "Aucune",
    medications: "Aucun",
    behaviorNotes: "Calme",
    feedingSchedule: "Matin et soir",
    vetInfo: "Clinique du parc",
    emergencyContact: "06 00 00 00 00",
    ...overrides,
  };
}

function booking(overrides: Record<string, unknown> = {}) {
  return {
    clientId: "user-1",
    status: "COMPLETED",
    serviceType: "BOARDING",
    startDate: new Date("2026-10-10T00:00:00.000Z"),
    endDate: new Date("2026-10-13T00:00:00.000Z"),
    startTime: "17:00",
    endTime: "11:00",
    pets: [pet()],
    pet: null,
    ...overrides,
  };
}

async function callRoute(bookingId = "booking-1") {
  const request = new NextRequest(`http://localhost/api/bookings/${bookingId}/reprise`);
  return getResume(request, { params: Promise.resolve({ bookingId }) });
}

describe("GET /api/bookings/[bookingId]/reprise", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "user-1" } });
  });

  it("401 sans session, sans lire la base", async () => {
    mockAuth.mockResolvedValue(null);
    const response = await callRoute();
    expect(response.status).toBe(401);
    expect(mockBookingFindUnique).not.toHaveBeenCalled();
  });

  it("garde terminée du client : prestation, animaux, durée et heures, sans prix ni notes", async () => {
    mockBookingFindUnique.mockResolvedValue(booking());
    const response = await callRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({
      resumable: true,
      serviceType: "BOARDING",
      petIds: ["pet-1"],
      duration: 3,
      startTime: "17:00",
      endTime: "11:00",
    });
    // Prix du jour : aucun montant, remise, note ni code promo ne sort de la route.
    expect(JSON.stringify(body)).not.toMatch(/price|prix|amount|total|discount|coupon|promo|notes/i);
  });

  it("garde d'un autre client : même refus qu'une garde absente (404, sans raison)", async () => {
    mockBookingFindUnique.mockResolvedValue(booking({ clientId: "user-2" }));
    const foreign = await callRoute();
    mockBookingFindUnique.mockResolvedValue(null);
    const missing = await callRoute();
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    await expect(foreign.json()).resolves.toEqual({ resumable: false });
    await expect(missing.json()).resolves.toEqual({ resumable: false });
  });

  it("animal supprimé : refus (T14 côté page)", async () => {
    mockBookingFindUnique.mockResolvedValue(booking({ pets: [], pet: null }));
    const response = await callRoute();
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ resumable: false });
  });

  it("fiche non validée ou animal d'un autre propriétaire : refus", async () => {
    for (const bad of [
      pet({ birthDateVerifiedAt: null }),
      pet({ vetInfo: "" }),
      pet({ ownerId: "user-2" }),
    ]) {
      mockBookingFindUnique.mockResolvedValue(booking({ pets: [pet({ id: "pet-0" }), bad] }));
      const response = await callRoute();
      expect(response.status).toBe(404);
    }
  });

  it("prestation retirée (hors catalogue) : refus", async () => {
    mockBookingFindUnique.mockResolvedValue(booking({ serviceType: "GROOMING" }));
    expect((await callRoute()).status).toBe(404);
  });

  it("erreur de base : 500 sans détail technique", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockBookingFindUnique.mockRejectedValue(new Error("connexion perdue"));
    const response = await callRoute();
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ resumable: false });
    spy.mockRestore();
  });
});

describe("statuts : seule une garde terminée se reprend (C21)", () => {
  it("COMPLETED seulement", () => {
    expect(canResumeBooking({ status: "COMPLETED" })).toBe(true);
    for (const status of ["PENDING", "ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS", "CANCELLED", "EXPIRED"]) {
      expect(canResumeBooking({ status })).toBe(false);
      expect(buildBookingResume(booking({ status }), "user-1")).toBeNull();
    }
  });

  it("ancien champ `pet` relu quand `pets` est vide", () => {
    expect(buildBookingResume(booking({ pets: [], pet: pet({ id: "pet-9" }) }), "user-1")?.petIds).toEqual(["pet-9"]);
  });

  it("durée : nuits en hébergement, jours sinon, aucune pour visites et promenades", () => {
    const start = new Date("2026-10-10T00:00:00.000Z");
    const end = new Date("2026-10-13T00:00:00.000Z");
    expect(getResumeDuration("BOARDING", start, end)).toBe(3);
    expect(getResumeDuration("DAY_CARE", start, end)).toBe(4);
    expect(getResumeDuration("HOUSE_SITTING", start, start)).toBe(1);
    expect(getResumeDuration("DROP_IN", start, end)).toBeNull();
    expect(getResumeDuration("DOG_WALKING", start, end)).toBeNull();
  });
});

describe("historique : bouton T11 et aide T12", () => {
  const render = async (status: string) => {
    const { BookingHistoryView } = await import("@/components/dashboard/BookingHistoryView");
    return renderToString(createElement(BookingHistoryView, {
      bookings: [{
        id: "booking-1",
        startDate: "2026-10-10T00:00:00.000Z",
        endDate: "2026-10-13T00:00:00.000Z",
        status,
        serviceType: "BOARDING",
        pets: [{ name: "Biscuit" }],
        totalPrice: 81,
        createdAt: "2026-10-01T12:00:00.000Z",
      }],
      filter: "all",
      onFilterChange: () => {},
      now: new Date("2026-12-06T12:00:00.000Z"),
      bookingToCancel: null,
      cancelConfirmed: false,
      cancelLoading: false,
      cancelError: "",
      onAskCancel: () => {},
      onCancelConfirmedChange: () => {},
      onConfirmCancel: () => {},
      onCloseCancel: () => {},
    }));
  };

  it("garde terminée : lien /booking?garde=<id> et aide", async () => {
    const html = await render("COMPLETED");
    expect(html).toContain('href="/booking?garde=booking-1"');
    expect(html).toContain(T11);
    expect(html).toContain(T12);
  });

  it("annulée, expirée, en cours ou à venir : aucun bouton", async () => {
    for (const status of ["CANCELLED", "EXPIRED", "PENDING", "CONFIRMED", "IN_PROGRESS"]) {
      const html = await render(status);
      expect(html).not.toContain(T11);
      expect(html).not.toContain("garde=");
    }
  });
});

describe("page de réservation : préremplissage sans prix (C17, C18)", () => {
  const page = read("src/app/(site)/booking/page.tsx");
  const resumeBlock = page.slice(page.indexOf("/reprise`"), page.indexOf("}, [resumeBookingId, status]);"));

  it("lit ?garde= et vide dates, notes et code promo", () => {
    expect(page).toContain('searchParams.get("garde")');
    expect(resumeBlock).toContain('startDate: ""');
    expect(resumeBlock).toContain('endDate: ""');
    expect(resumeBlock).toContain('notes: ""');
    expect(resumeBlock).toContain('promoCode: ""');
  });

  it("prix du jour : rien de l'ancien prix n'est repris, le calcul garde pricingNow", () => {
    expect(resumeBlock).not.toMatch(/price|prix|amount|discount|coupon/i);
    expect(page).toMatch(/requestedAt: pricingNow/);
  });

  it("T14 sur refus, T13 tant que les dates manquent", () => {
    expect(page).toContain(T14);
    expect(read("src/components/booking/BookingStep2.tsx")).toContain(T13);
  });
});

describe("calendrier en un seul toucher (C16)", () => {
  const rules = (mode: "nights" | "days", unavailable: string[] = []): CalendarRules => ({
    mode,
    min: "2027-03-01",
    max: "2027-05-31",
    unavailable: new Set(unavailable),
  });

  it("cas normal : l'arrivée remplit le départ selon la durée", () => {
    expect(selectDateKeepingDuration(rules("nights"), "2027-03-10", 3))
      .toEqual({ start: "2027-03-10", end: "2027-03-13", awaitingEnd: false });
    expect(selectDateKeepingDuration(rules("days"), "2027-03-10", 3))
      .toEqual({ start: "2027-03-10", end: "2027-03-12", awaitingEnd: false });
  });

  it("jour indisponible dans la durée : retour aux deux touchers", () => {
    expect(selectDateKeepingDuration(rules("nights", ["2027-03-11"]), "2027-03-10", 3))
      .toEqual({ start: "2027-03-10", end: "2027-03-11", awaitingEnd: true });
    expect(selectDateKeepingDuration(rules("days", ["2027-03-12"]), "2027-03-10", 3))
      .toEqual({ start: "2027-03-10", end: "2027-03-10", awaitingEnd: true });
    // Hébergement : le jour du départ peut être pris.
    expect(selectDateKeepingDuration(rules("nights", ["2027-03-13"]), "2027-03-10", 3))
      .toEqual({ start: "2027-03-10", end: "2027-03-13", awaitingEnd: false });
    // Arrivée elle-même indisponible : rien ne change.
    expect(selectDateKeepingDuration(rules("nights", ["2027-03-10"]), "2027-03-10", 3)).toBeNull();
  });

  it("second toucher après l'arrivée : remplace le départ", () => {
    const kept = { start: "2027-03-10", end: "2027-03-13", awaitingEnd: false };
    expect(adjustKeptSelection(rules("nights"), kept, "2027-03-15"))
      .toEqual({ start: "2027-03-10", end: "2027-03-15", awaitingEnd: false });
  });

  it("toucher avant l'arrivée : l'arrivée se déplace, même durée", () => {
    const kept = { start: "2027-03-10", end: "2027-03-13", awaitingEnd: false };
    expect(adjustKeptSelection(rules("nights"), kept, "2027-03-05"))
      .toEqual({ start: "2027-03-05", end: "2027-03-08", awaitingEnd: false });
    const keptDays = { start: "2027-03-10", end: "2027-03-12", awaitingEnd: false };
    expect(adjustKeptSelection(rules("days"), keptDays, "2027-03-05"))
      .toEqual({ start: "2027-03-05", end: "2027-03-07", awaitingEnd: false });
  });

  it("toucher avant l'arrivée avec un jour pris dans la durée : nouvelle arrivée, deux touchers", () => {
    const kept = { start: "2027-03-10", end: "2027-03-13", awaitingEnd: false };
    expect(adjustKeptSelection(rules("nights", ["2027-03-06"]), kept, "2027-03-05"))
      .toEqual({ start: "2027-03-05", end: "2027-03-06", awaitingEnd: true });
  });

  it("le calendrier affiche T15 tant que la durée gardée est en place", () => {
    const calendar = read("src/components/booking/AvailabilityCalendar.tsx");
    expect(calendar).toContain(T15_NIGHTS);
    expect(calendar).toContain(T15_DAYS);
    expect(calendar).toContain('"kept-duration"');
  });
});

describe("traductions T11 à T15", () => {
  it("chaque texte est traduit en anglais, espagnol et allemand", () => {
    for (const text of [T11, T12, T13, T14, T15_NIGHTS, T15_DAYS]) {
      for (const locale of ["en", "es", "de"] as Locale[]) {
        const translated = translateFrenchText(text, locale);
        expect(translated, `${locale} : ${text}`).not.toBe(text);
        expect(translated).not.toContain(String.fromCharCode(0x2014));
      }
    }
    expect(translateFrenchText(T11, "en")).toBe("Book the same care again");
    expect(translateFrenchText(T14, "de")).toBe("Wir konnten diese Betreuung nicht übernehmen. Sie können eine neue Anfrage stellen.");
  });
});
