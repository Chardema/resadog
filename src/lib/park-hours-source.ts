/**
 * Lecture côté serveur des plannings des deux parcs (api.themeparks.wiki,
 * gratuite, sans clé, non officielle). Cache de plusieurs heures, aucune tâche
 * planifiée. Toute erreur (réseau, délai, format) donne UNAVAILABLE : le tunnel
 * garde ses autres choix et la réservation n'est jamais bloquée.
 */

import fs from "node:fs";
import { isCompleteDateKey } from "@/lib/booking-dates";
import {
  getClosingsFromSchedules,
  PARK_HOURS_MAX_DAYS,
  PARK_SCHEDULE_IDS,
  type ParkHoursResponse,
} from "@/lib/park-hours";
import { isProductionDeployment } from "@/lib/runtime-env";

export const PARK_SCHEDULE_URL = (entityId: string) => `https://api.themeparks.wiki/v1/entity/${entityId}/schedule`;
// Les horaires changent rarement : six heures de cache.
export const PARK_SCHEDULE_REVALIDATE_SECONDS = 6 * 60 * 60;
export const PARK_SCHEDULE_TIMEOUT_MS = 2500;

// Réglage de test (captures, essais locaux) : un fichier JSON remplace l'API.
// Ignoré en production (VERCEL_ENV=production), quel que soit son contenu.
//   { "unavailable": true }                       → panne simulée
//   { "schedules": [<planning parc 1>, <parc 2>] } → plannings fournis
export const PARK_HOURS_TEST_FIXTURE_ENV = "PARK_HOURS_TEST_FIXTURE";

type TestFixture = { unavailable?: boolean; schedules?: unknown[] };

function readTestFixture(): TestFixture | null {
  const fixturePath = process.env[PARK_HOURS_TEST_FIXTURE_ENV];
  if (!fixturePath || isProductionDeployment()) return null;
  try {
    return JSON.parse(fs.readFileSync(fixturePath, "utf8")) as TestFixture;
  } catch {
    return { unavailable: true };
  }
}

/** Planning brut d'un parc, ou null (erreur HTTP, délai dépassé, JSON invalide). */
async function fetchParkSchedule(entityId: string, fetchImpl: typeof fetch, timeoutMs: number): Promise<unknown | null> {
  try {
    const response = await fetchImpl(PARK_SCHEDULE_URL(entityId), {
      headers: { accept: "application/json" },
      next: { revalidate: PARK_SCHEDULE_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(timeoutMs),
    } as RequestInit);
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    return Array.isArray((payload as { schedule?: unknown })?.schedule) ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Fermeture la plus tardive des deux parcs pour chaque date. Si l'un des parcs
 * ne répond pas, rien n'est proposé : la plus tardive serait peut-être fausse.
 */
export async function getParkHours(
  dates: string[],
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<ParkHoursResponse> {
  const validDates = [...new Set(dates.filter(isCompleteDateKey))].sort().slice(0, PARK_HOURS_MAX_DAYS);
  if (validDates.length === 0) return { status: "OK", closings: [] };

  const fixture = readTestFixture();
  if (fixture) {
    if (fixture.unavailable || !Array.isArray(fixture.schedules)) return { status: "UNAVAILABLE", closings: [] };
    return { status: "OK", closings: getClosingsFromSchedules(fixture.schedules, validDates) };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? PARK_SCHEDULE_TIMEOUT_MS;
  const schedules = await Promise.all(
    Object.values(PARK_SCHEDULE_IDS).map((entityId) => fetchParkSchedule(entityId, fetchImpl, timeoutMs))
  );
  if (schedules.some((schedule) => schedule === null)) return { status: "UNAVAILABLE", closings: [] };
  return { status: "OK", closings: getClosingsFromSchedules(schedules, validDates) };
}
