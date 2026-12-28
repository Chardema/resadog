import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import {
  getAvailabilityRequest,
  parseUTCDate,
  type AvailabilityBooking,
} from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { addCalendarDays } from "@/lib/booking-dates";
import {
  buildPublicCalendarRequest,
  getPublicCalendarBounds,
  isPublicCalendarServiceType,
  PUBLIC_CALENDAR_HORIZON_DAYS,
} from "@/lib/public-calendar";
import { getPublicCalendar } from "@/lib/public-calendar-server";
import {
  buildMonthWeeks,
  isSelectable,
  isValidEnd,
  isValidStart,
  moveFocusDate,
  selectDate,
  type CalendarRules,
} from "@/lib/calendar-grid";

type StoredBooking = AvailabilityBooking & { status: string };
type Block = { date: Date; serviceType: string; available: boolean; maxSlots: number };

const TODAY = "2027-03-01";

function booking(id: string, serviceType: string, start: string, end: string, status = "CONFIRMED"): StoredBooking {
  return {
    id,
    serviceType,
    startDate: parseUTCDate(start),
    endDate: parseUTCDate(end),
    startTime: null,
    endTime: null,
    specialRequests: null,
    status,
  };
}

function block(serviceType: string, date: string, available = false, maxSlots = 0): Block {
  return { date: parseUTCDate(date), serviceType, available, maxSlots };
}

/** Faux client Prisma : mêmes filtres que la vraie requête (voir disponibilites-lot1). */
function fakeDb(bookings: StoredBooking[], blocks: Block[] = []) {
  type Where = {
    status?: { in?: string[] };
    serviceType?: { in: string[] };
    OR?: { status: { in: string[] }; serviceType: { in: string[] } }[];
    startDate?: { lte?: Date };
    endDate?: { gte?: Date };
    date?: { gte?: Date; lte?: Date };
  };
  return {
    $executeRaw: async () => 0,
    availability: {
      findMany: async ({ where }: { where: Omit<Where, "serviceType"> & { serviceType: string } }) =>
        blocks.filter((item) =>
          item.serviceType === where.serviceType &&
          (!where.date?.gte || item.date >= where.date.gte) &&
          (!where.date?.lte || item.date <= where.date.lte)
        ),
    },
    booking: {
      findMany: async ({ where }: { where: Where }) =>
        bookings.filter((stored) =>
          (!where.status?.in || where.status.in.includes(stored.status)) &&
          (!where.serviceType || where.serviceType.in.includes(stored.serviceType)) &&
          (!where.OR || where.OR.some(({ status, serviceType }) =>
            status.in.includes(stored.status) && serviceType.in.includes(stored.serviceType))) &&
          (!where.startDate?.lte || stored.startDate <= where.startDate.lte) &&
          (!where.endDate?.gte || stored.endDate >= where.endDate.gte)
        ),
    },
  } as unknown as Prisma.TransactionClient;
}

const stored = [
  booking("a", "BOARDING", "2027-03-10", "2027-03-12"),
  booking("b", "BOARDING", "2027-03-12", "2027-03-15"), // arrivée le jour d'un départ
  booking("c", "DAY_CARE", "2027-03-11", "2027-03-11"),
  booking("d", "HOUSE_SITTING", "2027-03-20", "2027-03-22"),
  booking("attente", "BOARDING", "2027-03-25", "2027-03-27", "PENDING"), // ne compte pas
];
const blocks = [
  block("BOARDING", "2027-03-18"),
  block("DAY_CARE", "2027-03-13"),
  block("HOUSE_SITTING", "2027-03-30"),
];

const SERVICES = ["BOARDING", "DAY_CARE", "HOUSE_SITTING"] as const;

describe("C45 : le calendrier utilise la règle de la vérification de la demande", () => {
  for (const serviceType of SERVICES) {
    it(`${serviceType} : une date est libre au calendrier si et seulement si la demande d'un séjour d'un jour/une nuit sur cette date passe`, async () => {
      const db = fakeDb(stored, blocks);
      const calendar = await getPublicCalendar(db, serviceType, TODAY);
      const unavailable = new Set(calendar.unavailableDates);

      for (let offset = 0; offset < 60; offset++) {
        const date = addCalendarDays(TODAY, offset);
        const candidate = booking("nouvelle", serviceType, date, date, "PENDING");
        const refused = (await findUnavailableDatesInDb(db, getAvailabilityRequest(candidate))).length > 0;
        expect(unavailable.has(date), `${serviceType} ${date}`).toBe(refused);
      }
    });
  }

  it("hébergement : arrivée le jour d'un départ et départ le jour d'une arrivée restent libres", async () => {
    const calendar = await getPublicCalendar(fakeDb(stored, blocks), "BOARDING", TODAY);
    const unavailable = new Set(calendar.unavailableDates);
    // a : nuits 10 et 11 ; b : nuits 12, 13 et 14. Le 15 (départ de b) est libre.
    expect([...unavailable].filter((date) => date >= "2027-03-09" && date <= "2027-03-16")).toEqual([
      "2027-03-10",
      "2027-03-11",
      "2027-03-12",
      "2027-03-13",
      "2027-03-14",
    ]);
  });

  it("les blocages manuels rendent la date indisponible, les demandes non acceptées ne comptent pas", async () => {
    const calendar = await getPublicCalendar(fakeDb(stored, blocks), "BOARDING", TODAY);
    expect(calendar.unavailableDates).toContain("2027-03-18");
    expect(calendar.unavailableDates).not.toContain("2027-03-25");
  });

  it("garderie : chaque jour d'hébergement est pris, arrivée et départ compris", async () => {
    const calendar = await getPublicCalendar(fakeDb(stored, blocks), "DAY_CARE", TODAY);
    // a et b : présence du 10 au 15. La garde à domicile (20 au 22) ne compte pas.
    expect(calendar.unavailableDates).toEqual([
      "2027-03-10",
      "2027-03-11",
      "2027-03-12",
      "2027-03-13",
      "2027-03-14",
      "2027-03-15",
    ]);
  });

  it("hébergement : un jour de garderie n'est ni une arrivée, ni un départ", async () => {
    const db = fakeDb([booking("g", "DAY_CARE", "2027-04-10", "2027-04-10")]);
    const calendar = await getPublicCalendar(db, "BOARDING", TODAY);
    expect(calendar.unavailableDates).toEqual(["2027-04-10"]);
    expect(calendar.noDepartureDates).toEqual(["2027-04-10"]);

    const rules: CalendarRules = {
      mode: "nights",
      min: TODAY,
      max: calendar.to,
      unavailable: new Set(calendar.unavailableDates),
      noDeparture: new Set(calendar.noDepartureDates),
    };
    expect(isValidStart(rules, "2027-04-10")).toBe(false);
    // Arriver la veille imposerait un départ le jour de la garderie.
    expect(isValidStart(rules, "2027-04-09")).toBe(false);
    expect(isValidEnd(rules, "2027-04-08", "2027-04-10")).toBe(false);
    expect(isValidEnd(rules, "2027-04-08", "2027-04-09")).toBe(true);
    expect(isValidStart(rules, "2027-04-11")).toBe(true);
  });

  it("garde terminée : le jour reste pris pour l'autre service, pas pour le même", async () => {
    const db = fakeDb([
      booking("pension", "BOARDING", "2027-04-10", "2027-04-12", "COMPLETED"),
      booking("garderie", "DAY_CARE", "2027-04-20", "2027-04-20", "COMPLETED"),
    ]);
    const dayCare = await getPublicCalendar(db, "DAY_CARE", TODAY);
    expect(dayCare.unavailableDates).toEqual(["2027-04-10", "2027-04-11", "2027-04-12"]);
    const boarding = await getPublicCalendar(db, "BOARDING", TODAY);
    expect(boarding.unavailableDates).toEqual(["2027-04-20"]);
    expect(boarding.noDepartureDates).toEqual(["2027-04-20"]);
  });

  it("garde à domicile : ni l'hébergement ni la garderie ne la bloquent", async () => {
    const calendar = await getPublicCalendar(fakeDb(stored, blocks), "HOUSE_SITTING", TODAY);
    expect(calendar.unavailableDates).toEqual(["2027-03-20", "2027-03-21", "2027-03-22", "2027-03-30"]);
  });

  it("la requête du calendrier est celle de la vérification : mêmes jours, mêmes nuits", () => {
    const { from, to } = getPublicCalendarBounds(TODAY);
    const request = buildPublicCalendarRequest("BOARDING", from, to);
    expect(request.dayKeys[0]).toBe(TODAY);
    expect(request.dayKeys).toHaveLength(PUBLIC_CALENDAR_HORIZON_DAYS + 1);
    expect(request.occupiedKeys).toEqual(request.dayKeys);
    expect(request.slots).toEqual([]);
  });

  it("le serveur appelle findUnavailableDatesInDb et n'en recopie pas la règle", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/lib/public-calendar-server.ts"), "utf8");
    expect(source).toContain("findUnavailableDatesInDb");
    expect(source).not.toMatch(/countBookingsByDate|findUnavailableDates\(/);
  });
});

describe("C44 : aucune raison, aucune donnée d'un autre client", () => {
  it("la réponse ne contient que le service, la période et des dates", async () => {
    const calendar = await getPublicCalendar(fakeDb(stored, blocks), "BOARDING", TODAY);
    expect(Object.keys(calendar).sort()).toEqual(["from", "noDepartureDates", "serviceType", "to", "unavailableDates"]);
    expect(calendar.unavailableDates.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))).toBe(true);
    const json = JSON.stringify(calendar);
    for (const word of ["BLOCKED", "BOOKED", "OTHER_SERVICE", "DAY_CARE", "SLOT_TAKEN", "reason", "status", "CONFIRMED", "PENDING", "specialRequests", "attente"]) {
      expect(json).not.toContain(word);
    }
  });

  it("un blocage et une réservation donnent la même liste de dates indisponibles", async () => {
    const booked = await getPublicCalendar(fakeDb([booking("x", "BOARDING", "2027-04-01", "2027-04-02")]), "BOARDING", TODAY);
    const blocked = await getPublicCalendar(fakeDb([], [block("BOARDING", "2027-04-01")]), "BOARDING", TODAY);
    expect(booked.unavailableDates).toEqual(blocked.unavailableDates);
  });
});

describe("C48 : horizon et service", () => {
  it("horizon de 366 jours à partir d'aujourd'hui", () => {
    expect(getPublicCalendarBounds(TODAY)).toEqual({ from: TODAY, to: addCalendarDays(TODAY, 366) });
  });

  it("seuls l'hébergement, la garderie et la garde à domicile ont un calendrier", () => {
    expect(SERVICES.every(isPublicCalendarServiceType)).toBe(true);
    for (const other of ["DOG_WALKING", "PET_VISIT", "", null, "boarding"]) {
      expect(isPublicCalendarServiceType(other)).toBe(false);
    }
  });
});

describe("calendar-grid : règles de sélection", () => {
  const rules = (mode: "nights" | "days", unavailable: string[]): CalendarRules => ({
    mode,
    min: "2027-03-05",
    max: "2028-03-01",
    unavailable: new Set(unavailable),
  });
  const idle = { start: "", end: "", awaitingEnd: false };

  it("les dates passées et au-delà de l'horizon ne sont pas sélectionnables", () => {
    const r = rules("days", []);
    expect(isSelectable(r, idle, "2027-03-04")).toBe(false);
    expect(isSelectable(r, idle, "2027-03-05")).toBe(true);
    expect(isSelectable(r, idle, "2028-03-02")).toBe(false);
  });

  it("une date indisponible n'est pas sélectionnable", () => {
    expect(selectDate(rules("days", ["2027-03-10"]), idle, "2027-03-10")).toBeNull();
  });

  it("hébergement : le départ peut tomber un jour pris, pas une nuit intermédiaire", () => {
    const r = rules("nights", ["2027-03-12"]);
    const first = selectDate(r, idle, "2027-03-10")!;
    expect(first).toEqual({ start: "2027-03-10", end: "2027-03-11", awaitingEnd: true });
    expect(isValidEnd(r, "2027-03-10", "2027-03-12")).toBe(true);
    expect(isValidEnd(r, "2027-03-10", "2027-03-13")).toBe(false);
    expect(isValidEnd(r, "2027-03-10", "2027-03-10")).toBe(false);
    expect(selectDate(r, first, "2027-03-12")).toEqual({ start: "2027-03-10", end: "2027-03-12", awaitingEnd: false });
  });

  it("hébergement : un jour bloqué n'est pas un départ possible, une nuit prise le reste", async () => {
    // Le 12 est une nuit prise (départ possible), le 18 est bloqué (départ refusé par le serveur).
    const calendar = await getPublicCalendar(fakeDb(stored, blocks), "BOARDING", TODAY);
    const r: CalendarRules = {
      mode: "nights",
      min: TODAY,
      max: calendar.to,
      unavailable: new Set(calendar.unavailableDates),
      noDeparture: new Set(calendar.noDepartureDates),
    };
    // Le 11 porte aussi une garderie : pas de départ ce jour-là.
    expect(calendar.noDepartureDates).toEqual(["2027-03-11", "2027-03-18"]);
    expect(isValidEnd(r, "2027-03-17", "2027-03-18")).toBe(false);
    expect(selectDate(r, { start: "2027-03-17", end: "2027-03-18", awaitingEnd: true }, "2027-03-18")).toBeNull();
    // Départ un jour dont la nuit est prise : accepté par le serveur, donc par le calendrier.
    expect(isValidEnd(r, "2027-03-09", "2027-03-10")).toBe(true);
    const accepted = await findUnavailableDatesInDb(
      fakeDb(stored, blocks),
      getAvailabilityRequest(booking("n", "BOARDING", "2027-03-09", "2027-03-10", "PENDING"))
    );
    expect(accepted).toEqual([]);
    const refused = await findUnavailableDatesInDb(
      fakeDb(stored, blocks),
      getAvailabilityRequest(booking("n", "BOARDING", "2027-03-17", "2027-03-18", "PENDING"))
    );
    expect(refused.map(({ date }) => date)).toEqual(["2027-03-18"]);
  });

  it("hébergement : la veille d'un jour bloqué n'est pas une arrivée mais reste un départ", () => {
    // Le 25 est bloqué : arriver le 24 imposerait un départ le 25, refusé par le serveur.
    const r: CalendarRules = { ...rules("nights", ["2027-03-25"]), noDeparture: new Set(["2027-03-25"]) };
    expect(isValidStart(r, "2027-03-24")).toBe(false);
    expect(isSelectable(r, idle, "2027-03-24")).toBe(false);
    expect(selectDate(r, idle, "2027-03-24")).toBeNull();
    expect(isValidStart(r, "2027-03-23")).toBe(true);
    // Départ la veille : 21 puis 24.
    const first = selectDate(r, idle, "2027-03-21")!;
    expect(isValidEnd(r, "2027-03-21", "2027-03-24")).toBe(true);
    expect(selectDate(r, first, "2027-03-24")).toEqual({ start: "2027-03-21", end: "2027-03-24", awaitingEnd: false });
    // Aucun départ pré-rempli sur un jour bloqué, quelle que soit l'arrivée.
    for (let day = 5; day <= 31; day += 1) {
      const date = `2027-03-${String(day).padStart(2, "0")}`;
      const picked = selectDate(r, idle, date);
      if (picked) expect(r.noDeparture!.has(picked.end)).toBe(false);
    }
    // Garderie : inchangée.
    const days: CalendarRules = { ...rules("days", []), noDeparture: new Set(["2027-03-25"]) };
    expect(isValidStart(days, "2027-03-24")).toBe(true);
  });

  it("garderie : tous les jours entre l'arrivée et la fin doivent être libres", () => {
    const r = rules("days", ["2027-03-12"]);
    expect(isValidEnd(r, "2027-03-10", "2027-03-11")).toBe(true);
    expect(isValidEnd(r, "2027-03-10", "2027-03-12")).toBe(false);
    expect(isValidEnd(r, "2027-03-10", "2027-03-13")).toBe(false);
  });

  it("un clic qui ne peut pas être un départ recommence une sélection", () => {
    const r = rules("days", ["2027-03-12"]);
    const first = selectDate(r, idle, "2027-03-10")!;
    expect(selectDate(r, first, "2027-03-14")).toEqual({ start: "2027-03-14", end: "2027-03-14", awaitingEnd: true });
  });

  it("la grille commence le lundi et couvre le mois", () => {
    const weeks = buildMonthWeeks("2027-03");
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0].indexOf("2027-03-01")).toBe(0); // 1er mars 2027 : lundi
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it("les flèches, Début, Fin et les pages déplacent le focus", () => {
    expect(moveFocusDate("2027-03-10", "ArrowRight")).toBe("2027-03-11");
    expect(moveFocusDate("2027-03-10", "ArrowLeft")).toBe("2027-03-09");
    expect(moveFocusDate("2027-03-10", "ArrowDown")).toBe("2027-03-17");
    expect(moveFocusDate("2027-03-10", "ArrowUp")).toBe("2027-03-03");
    expect(moveFocusDate("2027-03-10", "Home")).toBe("2027-03-08");
    expect(moveFocusDate("2027-03-10", "End")).toBe("2027-03-14");
    expect(moveFocusDate("2027-03-10", "PageDown")).toBe("2027-04-10");
    expect(moveFocusDate("2027-03-10", "PageUp")).toBe("2027-02-10");
    expect(moveFocusDate("2027-03-10", "a")).toBeNull();
  });
});

describe("C46 : route publique en cache", () => {
  const dbCalls: unknown[] = [];
  beforeEach(() => {
    vi.resetModules();
    dbCalls.length = 0;
  });

  async function loadRoute(failing = false) {
    vi.doMock("@/lib/db/prisma", () => ({
      prisma: failing
        ? { $executeRaw: async () => 0, availability: { findMany: async () => { throw new Error("boom"); } }, booking: { findMany: async () => [] } }
        : fakeDb(stored, blocks),
    }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    return import("@/app/api/availability/public/route");
  }

  it("200 : en-têtes de cache publics, sans cookie ni en-tête lus", async () => {
    const { GET } = await loadRoute();
    const response = await GET(new Request("http://localhost/api/availability/public?serviceType=BOARDING", {
      headers: { cookie: "session=secret", authorization: "Bearer secret" },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=300, stale-while-revalidate=600");
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(response.headers.get("Vary")).toBeNull();
    const body = await response.json();
    expect(body.serviceType).toBe("BOARDING");
    expect(Array.isArray(body.unavailableDates)).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/BOOKED|BLOCKED|reason/);
  });

  it("400 : type de service invalide ou absent, jamais mis en cache", async () => {
    const { GET } = await loadRoute();
    for (const url of ["http://localhost/api/availability/public", "http://localhost/api/availability/public?serviceType=PET_VISIT"]) {
      const response = await GET(new Request(url));
      expect(response.status).toBe(400);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("500 : panne de base, jamais mise en cache et sans détail", async () => {
    const { GET } = await loadRoute(true);
    const response = await GET(new Request("http://localhost/api/availability/public?serviceType=DAY_CARE"));
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.stringify(await response.json())).not.toContain("boom");
  });

  it("la route ne lit ni cookies ni en-têtes de la requête, et reste dynamique par l'URL seule", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/app/api/availability/public/route.ts"), "utf8");
    expect(source.replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/next\/headers|cookies\(|headers\(\)|getServerSession|request\.headers|\.cookies/);
  });
});

describe("C47 : les pages publiques ne dépendent d'aucun cookie ni en-tête", () => {
  const root = process.cwd();
  const files = [
    "src/app/(site)/layout.tsx",
    "src/app/(site)/page.tsx",
    "src/app/(site)/booking/layout.tsx",
    "src/app/(site)/booking/page.tsx",
    "src/app/(site)/tarifs",
    "src/components/booking/AvailabilityCalendar.tsx",
    "src/components/booking/usePublicAvailability.ts",
    "src/components/booking/DateSelector.tsx",
  ];

  function sources(target: string): string[] {
    const full = path.join(root, target);
    if (!fs.existsSync(full)) return [];
    if (fs.statSync(full).isFile()) return [fs.readFileSync(full, "utf8")];
    return fs.readdirSync(full).flatMap((entry) => sources(path.join(target, entry)));
  }

  const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("aucun cookie, en-tête, session ni rendu forcé dynamique", () => {
    const all = files.flatMap(sources);
    expect(all.length).toBeGreaterThan(5);
    for (const source of all.map(withoutComments)) {
      expect(source).not.toMatch(/from ["']next\/headers["']|\bcookies\(\)|\bheaders\(\)|getServerSession|force-dynamic|noStore|unstable_noStore/);
    }
  });

  it("le calendrier se charge dans le navigateur, depuis la route publique", () => {
    const hook = fs.readFileSync(path.join(root, "src/components/booking/usePublicAvailability.ts"), "utf8");
    expect(hook.startsWith('"use client"')).toBe(true);
    expect(hook).toContain("/api/availability/public");
    const calendar = fs.readFileSync(path.join(root, "src/components/booking/AvailabilityCalendar.tsx"), "utf8");
    expect(calendar).not.toContain("public-calendar-server");
  });
});
