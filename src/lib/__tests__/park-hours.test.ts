import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getParkHoursRoute } from "@/app/api/park-hours/route";
import {
  buildParkClosing,
  computePickupMinutes,
  getClosingMinutes,
  getLatestOperatingClosing,
  PARK_SCHEDULE_IDS,
  planParkPickup,
  type ParkHoursResponse,
} from "@/lib/park-hours";
import { getParkHours, PARK_HOURS_TEST_FIXTURE_ENV } from "@/lib/park-hours-source";

// Format réel de api.themeparks.wiki (lu le 6/12/2026), réduit à quelques jours.
const disneylandPark = {
  id: PARK_SCHEDULE_IDS.disneylandPark,
  name: "Disneyland Park",
  timezone: "Europe/Paris",
  schedule: [
    { date: "2026-12-12", type: "EXTRA_HOURS", openingTime: "2026-12-12T08:00:00+01:00", closingTime: "2026-12-12T09:00:00+01:00" },
    { date: "2026-12-12", type: "OPERATING", openingTime: "2026-12-12T09:00:00+01:00", closingTime: "2026-12-12T22:30:00+01:00" },
    { date: "2026-12-13", type: "OPERATING", openingTime: "2026-12-13T09:00:00+01:00", closingTime: "2026-12-13T21:00:00+01:00" },
    // Soirée privée après la fermeture : ignorée (pas OPERATING).
    { date: "2026-12-13", type: "TICKETED_EVENT", openingTime: "2026-12-13T21:30:00+01:00", closingTime: "2026-12-14T00:30:00+01:00" },
    { date: "2026-12-31", type: "OPERATING", openingTime: "2026-12-31T09:00:00+01:00", closingTime: "2027-01-01T01:00:00+01:00" },
  ],
};
const adventureWorld = {
  id: PARK_SCHEDULE_IDS.disneyAdventureWorld,
  name: "Disney Adventure World",
  timezone: "Europe/Paris",
  schedule: [
    { date: "2026-12-12", type: "OPERATING", openingTime: "2026-12-12T09:00:00+01:00", closingTime: "2026-12-12T21:00:00+01:00" },
    { date: "2026-12-13", type: "OPERATING", openingTime: "2026-12-13T09:00:00+01:00", closingTime: "2026-12-13T22:00:00+01:00" },
    { date: "2026-12-31", type: "OPERATING", openingTime: "2026-12-31T09:00:00+01:00", closingTime: "2026-12-31T22:00:00+01:00" },
  ],
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function scheduleFetch(overrides: Partial<Record<string, () => Promise<Response>>> = {}) {
  return vi.fn(async (url: string | URL | Request) => {
    const href = String(url);
    const id = Object.values(PARK_SCHEDULE_IDS).find((entityId) => href.includes(entityId));
    if (id && overrides[id]) return overrides[id]!();
    if (id === PARK_SCHEDULE_IDS.disneylandPark) return jsonResponse(disneylandPark);
    if (id === PARK_SCHEDULE_IDS.disneyAdventureWorld) return jsonResponse(adventureWorld);
    throw new Error(`URL inattendue ${href}`);
  });
}

// Aucun appel réel : tout fetch global non simulé fait échouer le test.
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Appel réseau réel interdit dans les tests"); }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("reprise « jusqu'à la fermeture » : fermeture + 45 min, demi-heure supérieure", () => {
  it.each([
    ["22:30", "23:30"],
    ["22:00", "23:00"],
    ["21:15", "22:00"],
    ["21:45", "22:30"],
    ["20:00", "21:00"],
    ["19:50", "21:00"],
  ])("fermeture %s → reprise %s", (closing, expected) => {
    const [hours, minutes] = closing.split(":").map(Number);
    const result = buildParkClosing("2026-12-12", hours * 60 + minutes);
    expect(result.pickupTime).toBe(expected);
    expect(result.pickupAfterMidnight).toBe(false);
  });

  it("refuse une reprise à minuit ou après (pas de plafond à 23 h 59)", () => {
    expect(buildParkClosing("2026-12-31", 23 * 60 + 15)).toMatchObject({ pickupMinutes: 24 * 60, pickupAfterMidnight: true });
    expect(buildParkClosing("2026-12-31", 23 * 60 + 30)).toMatchObject({ pickupTime: "00:30", pickupAfterMidnight: true });
    expect(computePickupMinutes(23 * 60)).toBe(23 * 60 + 60);
  });

  it("seuil de minuit : fermeture à 22 h 45 → reprise 23 h 30 ; dès 23 h 00 → indisponible", () => {
    expect(buildParkClosing("2026-12-19", 22 * 60 + 45)).toMatchObject({ pickupTime: "23:30", pickupAfterMidnight: false });
    expect(buildParkClosing("2026-12-19", 22 * 60 + 50)).toMatchObject({ pickupAfterMidnight: true });
    expect(buildParkClosing("2026-12-19", 23 * 60)).toMatchObject({ pickupTime: "00:00", pickupAfterMidnight: true });
    const response: ParkHoursResponse = { status: "OK", closings: [buildParkClosing("2026-12-19", 23 * 60)] };
    expect(planParkPickup(["2026-12-19"], response)).toMatchObject({ kind: "AFTER_MIDNIGHT", latest: { closingTime: "23:00" } });
  });

  it("lit une fermeture à 1 h du matin comme 25 h le jour du parc (heure de Paris)", () => {
    expect(getClosingMinutes("2026-12-31", "2027-01-01T01:00:00+01:00")).toBe(25 * 60);
    // Heure d'été : 23:00 à Paris = 21:00 UTC.
    expect(getClosingMinutes("2027-07-14", "2027-07-14T21:00:00Z")).toBe(23 * 60);
    expect(getClosingMinutes("2026-12-31", "2026-12-30T22:00:00+01:00")).toBeNull();
  });

  it("garde la fermeture OPERATING la plus tardive des deux parcs", () => {
    const schedules = [disneylandPark, adventureWorld];
    expect(getLatestOperatingClosing(schedules, "2026-12-12")).toBe(22 * 60 + 30);
    // 21 h au Parc Disneyland, 22 h à Adventure World ; la soirée privée est ignorée.
    expect(getLatestOperatingClosing(schedules, "2026-12-13")).toBe(22 * 60);
    expect(getLatestOperatingClosing(schedules, "2027-02-01")).toBeNull();
  });
});

describe("une seule reprise pour plusieurs journées", () => {
  const response: ParkHoursResponse = {
    status: "OK",
    closings: [
      buildParkClosing("2026-12-12", 22 * 60 + 30),
      buildParkClosing("2026-12-13", 22 * 60),
      buildParkClosing("2026-12-31", 25 * 60),
    ],
  };

  it("calcule la reprise sur la fermeture la plus tardive des jours choisis", () => {
    const plan = planParkPickup(["2026-12-12", "2026-12-13"], response);
    expect(plan).toMatchObject({ kind: "OK", pickupTime: "23:30", latest: { date: "2026-12-12", closingTime: "22:30" } });
    expect(plan.kind === "OK" && plan.closings.map((closing) => closing.date)).toEqual(["2026-12-12", "2026-12-13"]);
  });

  it("refuse le choix si une des journées passe minuit", () => {
    expect(planParkPickup(["2026-12-31"], response)).toMatchObject({ kind: "AFTER_MIDNIGHT", latest: { closingTime: "01:00" } });
    expect(planParkPickup(["2026-12-13", "2026-12-31"], response).kind).toBe("AFTER_MIDNIGHT");
  });

  it("n'invente rien pour une date hors horizon", () => {
    expect(planParkPickup(["2026-12-13", "2027-01-16"], response)).toMatchObject({ kind: "UNKNOWN", unknownDates: ["2027-01-16"] });
  });

  it("distingue chargement et source muette", () => {
    expect(planParkPickup(["2026-12-12"], null)).toEqual({ kind: "LOADING" });
    expect(planParkPickup(["2026-12-12"], { status: "UNAVAILABLE", closings: [] })).toEqual({ kind: "UNAVAILABLE" });
  });
});

describe("lecture des plannings et repli silencieux (fetch simulé)", () => {
  it("lit les deux parcs, une requête chacun", async () => {
    const fetchImpl = scheduleFetch();
    const result = await getParkHours(["2026-12-12", "2026-12-31"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[0][0])).toBe(`https://api.themeparks.wiki/v1/entity/${PARK_SCHEDULE_IDS.disneylandPark}/schedule`);
    // Cache de six heures demandé à Next, pas de tâche planifiée.
    expect((fetchImpl.mock.calls[0] as unknown[])[1]).toMatchObject({ next: { revalidate: 6 * 60 * 60 } });
    expect(result.status).toBe("OK");
    expect(result.closings.map((closing) => [closing.date, closing.closingTime, closing.pickupTime])).toEqual([
      ["2026-12-12", "22:30", "23:30"],
      ["2026-12-31", "01:00", "02:00"],
    ]);
  });

  it("omet une date hors horizon sans erreur", async () => {
    const result = await getParkHours(["2027-01-16"], { fetchImpl: scheduleFetch() as unknown as typeof fetch });
    expect(result).toEqual({ status: "OK", closings: [] });
  });

  it.each([
    ["erreur HTTP", () => Promise.resolve(new Response("panne", { status: 503 }))],
    ["JSON illisible", () => Promise.resolve(new Response("<html>", { status: 200 }))],
    ["format inattendu", () => Promise.resolve(jsonResponse({ schedule: "fermé" }))],
    ["réseau coupé", () => Promise.reject(new TypeError("fetch failed"))],
  ])("%s sur un des parcs : UNAVAILABLE, aucune suggestion", async (_label, failure) => {
    const fetchImpl = scheduleFetch({ [PARK_SCHEDULE_IDS.disneyAdventureWorld]: failure });
    await expect(getParkHours(["2026-12-12"], { fetchImpl: fetchImpl as unknown as typeof fetch })).resolves.toEqual({ status: "UNAVAILABLE", closings: [] });
  });

  it("abandonne une source trop lente au bout du délai", async () => {
    const hanging = vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }));
    const started = Date.now();
    const result = await getParkHours(["2026-12-12"], { fetchImpl: hanging as unknown as typeof fetch, timeoutMs: 30 });
    expect(result.status).toBe("UNAVAILABLE");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("route /api/park-hours : panne → 200 et UNAVAILABLE, jamais d'erreur", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:00Z"));
    const response = await getParkHoursRoute(new NextRequest("http://localhost/api/park-hours?from=2026-12-12&to=2026-12-12"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "UNAVAILABLE", closings: [] });
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=300");
  });

  it("route /api/park-hours : une date de fin lointaine est bornée à 14 journées", async () => {
    vi.stubEnv("VERCEL_ENV", "");
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "park-hours-")), "fixture.json");
    fs.writeFileSync(file, JSON.stringify({ schedules: [disneylandPark, adventureWorld] }));
    vi.stubEnv(PARK_HOURS_TEST_FIXTURE_ENV, file);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:00Z"));
    const started = Date.now();
    const response = await getParkHoursRoute(new NextRequest("http://localhost/api/park-hours?from=2026-12-12&to=9999-12-31"));
    expect((await response.json()).closings.map((closing: { date: string }) => closing.date)).toEqual(["2026-12-12", "2026-12-13"]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("route /api/park-hours : date passée ou invalide → aucune requête", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:00Z"));
    for (const query of ["from=2026-12-01", "from=demain", ""]) {
      const response = await getParkHoursRoute(new NextRequest(`http://localhost/api/park-hours?${query}`));
      expect(await response.json()).toEqual({ status: "OK", closings: [] });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("réglage de test des horaires (captures)", () => {
  const writeFixture = (content: unknown) => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "park-hours-")), "fixture.json");
    fs.writeFileSync(file, JSON.stringify(content));
    return file;
  };

  it("remplace l'API hors production", async () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv(PARK_HOURS_TEST_FIXTURE_ENV, writeFixture({ schedules: [disneylandPark, adventureWorld] }));
    const fetchImpl = vi.fn();
    const result = await getParkHours(["2026-12-12"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.closings[0]).toMatchObject({ closingTime: "22:30", pickupTime: "23:30" });

    vi.stubEnv(PARK_HOURS_TEST_FIXTURE_ENV, writeFixture({ unavailable: true }));
    await expect(getParkHours(["2026-12-12"], { fetchImpl: fetchImpl as unknown as typeof fetch })).resolves.toEqual({ status: "UNAVAILABLE", closings: [] });
  });

  it("n'est jamais actif en production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv(PARK_HOURS_TEST_FIXTURE_ENV, writeFixture({ unavailable: true }));
    const fetchImpl = scheduleFetch();
    const result = await getParkHours(["2026-12-12"], { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("OK");
  });
});

describe("mentions de la source sur l'écran client", () => {
  it("affiche le crédit exigé par themeparks.wiki et ne présente pas les horaires comme officiels", () => {
    const source = fs.readFileSync("src/components/booking/DayCarePickup.tsx", "utf8");
    expect(source).toContain('href="https://themeparks.wiki/"');
    expect(source).toContain("Powered by ThemeParks.wiki");
    expect(source).toContain("Horaires indicatifs, source non officielle. Ils peuvent changer.");
    expect(source).toContain("La Patte Dorée est un service indépendant, non affilié à Disneyland Paris.");
    expect(source).not.toMatch(/publiés par Disneyland Paris/);
  });
});
