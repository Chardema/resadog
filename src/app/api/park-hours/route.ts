import { NextRequest, NextResponse } from "next/server";
import { buildDateRange, getTodayDateKey, isCompleteDateKey } from "@/lib/booking-dates";
import { PARK_HOURS_MAX_DAYS } from "@/lib/park-hours";
import { getParkHours, PARK_SCHEDULE_REVALIDATE_SECONDS } from "@/lib/park-hours-source";

// Fermeture des parcs pour les journées de garderie choisies (tunnel, fiche
// de l'équipe). Réponse toujours 200 : UNAVAILABLE veut dire « pas de suggestion ».
export async function GET(request: NextRequest) {
  const from = request.nextUrl.searchParams.get("from") || "";
  const to = request.nextUrl.searchParams.get("to") || from;
  const dates = isCompleteDateKey(from) && isCompleteDateKey(to) && from >= getTodayDateKey()
    ? buildDateRange(from, to).slice(0, PARK_HOURS_MAX_DAYS)
    : [];

  const result = await getParkHours(dates);
  return NextResponse.json(result, {
    headers: {
      // Une panne est vite réessayée ; une réponse complète reste en cache.
      "Cache-Control": result.status === "OK"
        ? `public, s-maxage=${PARK_SCHEDULE_REVALIDATE_SECONDS}, stale-while-revalidate=3600`
        : "public, s-maxage=300",
    },
  });
}
