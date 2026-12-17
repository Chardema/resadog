"use client";

import { useEffect, useState } from "react";
import { isPublicCalendarServiceType, type PublicCalendarResponse } from "@/lib/public-calendar";

export const PUBLIC_AVAILABILITY_TIMEOUT_MS = 5000;

export type PublicAvailability =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; from: string; to: string; unavailable: ReadonlySet<string>; noDeparture: ReadonlySet<string> };

const UNAVAILABLE: PublicAvailability = { status: "unavailable" };
const LOADING: PublicAvailability = { status: "loading" };

// Une seule requête en vol par service, même si plusieurs sélecteurs de dates
// (un par animal) sont affichés ; le cache HTTP fait le reste.
const inFlight = new Map<string, Promise<PublicAvailability>>();

function parse(data: Partial<PublicCalendarResponse> | null): PublicAvailability {
  if (
    !data ||
    typeof data.from !== "string" ||
    typeof data.to !== "string" ||
    !Array.isArray(data.unavailableDates)
  ) {
    return UNAVAILABLE;
  }
  return {
    status: "ready",
    from: data.from,
    to: data.to,
    unavailable: new Set(data.unavailableDates),
    // Réponse en cache d'avant ce champ : on retombe sur l'ancien comportement.
    noDeparture: new Set(Array.isArray(data.noDepartureDates) ? data.noDepartureDates : []),
  };
}

function load(serviceType: string): Promise<PublicAvailability> {
  const pending = inFlight.get(serviceType);
  if (pending) return pending;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), PUBLIC_AVAILABILITY_TIMEOUT_MS);
  const request = fetch(`/api/availability/public?serviceType=${encodeURIComponent(serviceType)}`, { signal: controller.signal })
    .then((response) => (response.ok ? response.json() : null))
    .then(parse)
    .catch(() => UNAVAILABLE)
    .finally(() => {
      window.clearTimeout(timeout);
      inFlight.delete(serviceType);
    });
  inFlight.set(serviceType, request);
  return request;
}

/**
 * Dates libres et indisponibles du service, lues depuis la route publique en
 * cache. Chargé côté navigateur seulement : la page reste statique.
 * « unavailable » : panne, délai dépassé ou réponse illisible, ou service sans
 * calendrier (visites, promenades).
 */
export function usePublicAvailability(serviceType: string): PublicAvailability {
  const enabled = isPublicCalendarServiceType(serviceType);
  const [loaded, setLoaded] = useState<{ serviceType: string; value: PublicAvailability } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    load(serviceType).then((value) => {
      if (!cancelled) setLoaded({ serviceType, value });
    });
    return () => { cancelled = true; };
  }, [enabled, serviceType]);

  if (!enabled) return UNAVAILABLE;
  return loaded?.serviceType === serviceType ? loaded.value : LOADING;
}
