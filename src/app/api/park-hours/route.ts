import { NextRequest, NextResponse } from "next/server";
import { addCalendarDays, buildDateRange, getTodayDateKey, isCompleteDateKey } from "@/lib/booking-dates";
import { PARK_HOURS_MAX_DAYS } from "@/lib/park-hours";
import { getParkHours, PARK_SCHEDULE_REVALIDATE_SECONDS } from "@/lib/park-hours-source";

// Fermeture des parcs pour les journées de garderie choisies (tunnel, fiche
// de l'équipe). Réponse toujours 200 : UNAVAILABLE veut dire « pas de suggestion ».
export async function GET(request: NextRequest) {
  const from = request.nextUrl.searchParams.get("from") || "";
  const to = request.nextUrl.searchParams.get("to") || from;
  const valid = isCompleteDateKey(from) && isCompleteDateKey(to) && from >= getTodayDateKey();
  // Plage bornée avant d'être construite : une date de fin lointaine ne coûte rien.
  const lastDate = valid ? [to, addCalendarDays(from, PARK_HOURS_MAX_DAYS - 1)].sort()[0] : "";
  const dates = valid ? buildDateRange(from, lastDate) : [];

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
