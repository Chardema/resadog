"use client";

import { useEffect, useState } from "react";
import { PARK_HOURS_MAX_DAYS, type ParkHoursResponse } from "@/lib/park-hours";

const PARK_HOURS_CLIENT_TIMEOUT_MS = 5000;
export const PARK_HOURS_UNAVAILABLE: ParkHoursResponse = { status: "UNAVAILABLE", closings: [] };

/**
 * Fermeture des parcs pour les journées `dates` (via /api/park-hours).
 * null pendant le chargement ; panne, délai dépassé ou réponse illisible :
 * UNAVAILABLE (le tunnel affiche alors le choix « fermeture » indisponible).
 */
export function useParkHours(dates: string[]): ParkHoursResponse | null {
  const requestKey = dates.length > 0 && dates.length <= PARK_HOURS_MAX_DAYS ? `${dates[0]}_${dates[dates.length - 1]}` : "";
  const [loaded, setLoaded] = useState<{ key: string; response: ParkHoursResponse } | null>(null);

  useEffect(() => {
    if (!requestKey) return;
    const [from, to] = requestKey.split("_");
    const controller = new AbortController();
    let cancelled = false;
    const timeout = window.setTimeout(() => controller.abort(), PARK_HOURS_CLIENT_TIMEOUT_MS);
    fetch(`/api/park-hours?from=${from}&to=${to}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : PARK_HOURS_UNAVAILABLE))
      .then((data: ParkHoursResponse) => {
        if (!cancelled) setLoaded({ key: requestKey, response: data?.status === "OK" && Array.isArray(data.closings) ? data : PARK_HOURS_UNAVAILABLE });
      })
      .catch(() => { if (!cancelled) setLoaded({ key: requestKey, response: PARK_HOURS_UNAVAILABLE }); })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [requestKey]);

  if (!requestKey) return PARK_HOURS_UNAVAILABLE;
  return loaded?.key === requestKey ? loaded.response : null;
}
