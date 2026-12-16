import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getPublicCalendar } from "@/lib/public-calendar-server";
import {
  isPublicCalendarServiceType,
  PUBLIC_CALENDAR_CACHE_SECONDS,
  PUBLIC_CALENDAR_STALE_SECONDS,
} from "@/lib/public-calendar";

// Route publique : aucun cookie, aucun en-tête de la requête n'est lu, pour que
// la réponse soit la même pour tous et servie par le cache du CDN. La demande
// et l'acceptation revérifient toujours la disponibilité (api/bookings,
// claimBookingForConfirmation) : un retard de quelques minutes est sans effet.
const CACHE_CONTROL = `public, s-maxage=${PUBLIC_CALENDAR_CACHE_SECONDS}, stale-while-revalidate=${PUBLIC_CALENDAR_STALE_SECONDS}`;

export async function GET(request: Request) {
  const serviceType = new URL(request.url).searchParams.get("serviceType");

  if (!isPublicCalendarServiceType(serviceType)) {
    return NextResponse.json(
      { error: "Le type de service est invalide" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const calendar = await getPublicCalendar(prisma, serviceType);
    return NextResponse.json(calendar, { headers: { "Cache-Control": CACHE_CONTROL } });
  } catch (error) {
    console.error("Public calendar failed:", error);
    return NextResponse.json(
      { error: "Calendrier indisponible" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
