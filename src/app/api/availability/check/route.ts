import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { getClientIp } from "@/lib/auth/password";
import { distributedRateLimit } from "@/lib/rate-limit";
import { isHourlyServiceType, SERVICE_TYPES, type AppServiceType } from "@/lib/services";
import {
  getAvailabilityRequest,
  getDateKeysInRange,
  type AvailabilityRequest,
  parseUTCDate,
  toDateKey,
} from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";

type RequestedSlot = {
  date: string;
  startTime: string;
  duration: number;
};

function parseRequestedSlots(value: string | null): RequestedSlot[] {
  if (!value) return [];

  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter((slot): slot is RequestedSlot =>
      typeof slot?.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(slot.date) &&
      typeof slot.startTime === "string" &&
      /^\d{2}:\d{2}$/.test(slot.startTime) &&
      typeof slot.duration === "number" &&
      Number.isFinite(slot.duration)
    );
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  try {
    const identifier = getClientIp(request);
    const rateLimit = await distributedRateLimit(`availability-check:${identifier}`, {
      maxRequests: 60,
      windowSeconds: 60,
    });

    if (!rateLimit.success) {
      return NextResponse.json(
        { error: "Trop de vérifications de disponibilités. Veuillez réessayer dans un instant." },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.resetIn) },
        }
      );
    }

    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const serviceType = searchParams.get("serviceType");
    const requestedSlots = parseRequestedSlots(searchParams.get("slots"));
    const selectedDates = (searchParams.get("dates") || "")
      .split(",")
      .map((date) => date.trim())
      .filter(Boolean);

    if (!startDate || !endDate) {
      return NextResponse.json(
        { error: "Les dates de début et de fin sont requises" },
        { status: 400 }
      );
    }

    if (!serviceType) {
      return NextResponse.json(
        { error: "Le type de service est requis" },
        { status: 400 }
      );
    }

    if (!SERVICE_TYPES.includes(serviceType as AppServiceType)) {
      return NextResponse.json(
        { error: "Le type de service est invalide" },
        { status: 400 }
      );
    }

    // Parser les dates en UTC pour éviter les problèmes de fuseau horaire
    const start = parseUTCDate(startDate);
    const end = parseUTCDate(endDate);

    // Même règle que la création de la demande et l'acceptation admin.
    // Pour les visites/promenades, le client peut sélectionner des dates non
    // consécutives : on ne contrôle que celles-ci.
    const availabilityRequest: AvailabilityRequest = isHourlyServiceType(serviceType)
      ? (() => {
          const dayKeys = selectedDates.length > 0
            ? [...new Set(selectedDates)].sort().map((date) => toDateKey(parseUTCDate(date)))
            : getDateKeysInRange(start, end);
          return { serviceType, dayKeys, occupiedKeys: dayKeys, slots: requestedSlots };
        })()
      : getAvailabilityRequest({
          id: "",
          startDate: start,
          endDate: end,
          serviceType,
        });
    const unavailable = await findUnavailableDatesInDb(prisma, availabilityRequest);
    const unavailableDates = unavailable.map(({ date }) => date);

    return NextResponse.json({
      available: unavailableDates.length === 0,
      totalDays: availabilityRequest.dayKeys.length,
      availableDays: availabilityRequest.dayKeys.filter((dateKey) => !unavailableDates.includes(dateKey)).length,
      unavailableDates,
      message:
        unavailableDates.length === 0
          ? "Toutes les dates sont disponibles ✅"
          : `${unavailableDates.length} date(s) non disponible(s)`,
    });
  } catch (error) {
    console.error("Erreur lors de la vérification des disponibilités:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue lors de la vérification" },
      { status: 500 }
    );
  }
}
