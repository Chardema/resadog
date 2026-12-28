import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { SERVICE_TYPES, type AppServiceType } from "@/lib/services";
import type { Prisma, ServiceType } from "@prisma/client";
import { z } from "zod";
import {
  findUnavailableDates,
  getBookingSlotsForDate,
  getDateKeysInRange,
  getOccupiedDateKeys,
  type UnavailableDate,
} from "@/lib/booking-availability";
import { CAPACITY_BOOKING_STATUSES, getCapacityServiceTypes } from "@/lib/booking-availability-server";

const availabilitySchema = z.object({
  date: z.string().datetime(),
  available: z.boolean(),
  serviceType: z.enum(SERVICE_TYPES),
  maxSlots: z.number().int().min(0).max(10).optional(),
  notes: z.string().optional(),
});

const vacationSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  action: z.enum(["BLOCK", "RESTORE"]),
  label: z.string().trim().max(120).optional(),
});

const VACATION_PREFIX = "[VACATION]";
const MAX_VACATION_DAYS = 120;

type PreviousAvailability = {
  available: boolean;
  maxSlots: number;
  notes: string | null;
};

type VacationMetadata = {
  label: string;
  previous: PreviousAvailability | null;
};

function parseVacationMetadata(notes: string | null | undefined): VacationMetadata | null {
  if (!notes?.startsWith(VACATION_PREFIX)) return null;

  try {
    return JSON.parse(notes.slice(VACATION_PREFIX.length)) as VacationMetadata;
  } catch {
    return null;
  }
}

function parseCalendarDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

function getDateRange(startDate: Date, endDate: Date) {
  const dates: Date[] = [];
  const current = new Date(startDate);

  while (current <= endDate && dates.length <= MAX_VACATION_DAYS) {
    dates.push(new Date(current));
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return dates;
}

// GET - Récupérer les disponibilités d'un mois
// Accessible à tous les utilisateurs (authentifiés ou non) pour voir les disponibilités
export async function GET(request: Request) {
  try {
    const session = await auth();
    const canSeeBookingDetails = session?.user?.role === "ADMIN" || session?.user?.role === "SITTER";
    const { searchParams } = new URL(request.url);
    const month = searchParams.get("month");
    const year = searchParams.get("year");
    const serviceType = searchParams.get("serviceType");

    if (!month || !year) {
      return NextResponse.json(
        { error: "Mois et année requis" },
        { status: 400 }
      );
    }

    const monthNumber = Number(month);
    const yearNumber = Number(year);

    // Un mois ou une année invalide donnait une date invalide, puis une erreur
    // 500 de Prisma (repris de la PR 37).
    if (
      !Number.isInteger(monthNumber) ||
      monthNumber < 1 ||
      monthNumber > 12 ||
      !Number.isInteger(yearNumber) ||
      yearNumber < 2000 ||
      yearNumber > 2100
    ) {
      return NextResponse.json(
        { error: "Mois ou année invalide" },
        { status: 400 }
      );
    }

    const startDate = new Date(Date.UTC(yearNumber, monthNumber - 1, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(yearNumber, monthNumber, 0, 23, 59, 59, 999));
    const monthDateKeys = new Set(
      getDateKeysInRange(
        new Date(Date.UTC(yearNumber, monthNumber - 1, 1, 12, 0, 0)),
        new Date(Date.UTC(yearNumber, monthNumber, 0, 12, 0, 0))
      )
    );

    // Construire la requête avec ou sans filtre serviceType
    const whereClause: Prisma.AvailabilityWhereInput = {
      date: {
        gte: startDate,
        lte: endDate,
      },
    };

    if (serviceType && SERVICE_TYPES.includes(serviceType as AppServiceType)) {
      whereClause.serviceType = serviceType as ServiceType;
    }

    const availabilities = await prisma.availability.findMany({
      where: whereClause,
      orderBy: {
        date: "asc",
      },
    });

    const bookedDates: Record<string, {
      count: number;
      bookings: Array<{
        id: string;
        clientName: string;
        petNames: string;
        timeLabel: string | null;
      }>;
    }> = {};
    let unavailableDates: UnavailableDate[] = [];

    if (serviceType && SERVICE_TYPES.includes(serviceType as AppServiceType)) {
      const confirmedBookings = await prisma.booking.findMany({
        where: {
          status: { in: [...CAPACITY_BOOKING_STATUSES] },
          // Avec le service qui le bloque (hébergement et garderie), pour les jours pleins.
          serviceType: { in: getCapacityServiceTypes(serviceType) },
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        include: {
          client: { select: { name: true } },
          pets: { select: { name: true } },
          pet: { select: { name: true } },
        },
        orderBy: { startDate: "asc" },
      });

      for (const booking of confirmedBookings) {
        // Le détail du jour ne montre que les gardes du service affiché.
        if (booking.serviceType !== serviceType) continue;
        // Même règle que la vérification et l'acceptation : pour l'hébergement,
        // seules les nuits sont occupées, le jour du départ reste libre.
        for (const dateKey of getOccupiedDateKeys(booking)) {
          if (!monthDateKeys.has(dateKey)) continue;

          const slots = getBookingSlotsForDate(booking, dateKey);
          const timeLabel = slots.length > 0
            ? slots.map((slot) => `${slot.startTime} (${slot.duration} min)`).join(", ")
            : [booking.startTime, booking.endTime].filter(Boolean).join(" - ") || null;
          const petNames = canSeeBookingDetails
            ? booking.pets.length > 0
              ? booking.pets.map((pet) => pet.name).join(", ")
              : booking.pet?.name || "Animal"
            : "";

          if (!bookedDates[dateKey]) {
            bookedDates[dateKey] = { count: 0, bookings: [] };
          }

          bookedDates[dateKey].count += 1;
          if (canSeeBookingDetails) {
            bookedDates[dateKey].bookings.push({
              id: booking.id,
              clientName: booking.client.name || "Client",
              petNames,
              timeLabel,
            });
          }
        }
      }

      // Jours où une nouvelle garde d'un jour serait refusée : même règle que la
      // vérification du site, la création de la demande et l'acceptation
      // (capacité par date, blocages manuels). Aucun calcul propre au calendrier.
      // Visites et promenades : seul un blocage rend le jour plein, les autres
      // passages se jugent à l'heure demandée.
      const monthKeys = [...monthDateKeys].sort();
      unavailableDates = findUnavailableDates(
        { serviceType, dayKeys: monthKeys, occupiedKeys: monthKeys, slots: [] },
        confirmedBookings,
        availabilities
      );
      // Hors équipe, rien n'indique qu'un autre service occupe le jour.
      if (!canSeeBookingDetails) {
        unavailableDates = unavailableDates.map(({ date, reason }) => ({
          date,
          reason: reason === "OTHER_SERVICE" ? "BOOKED" : reason,
        }));
      }
    }

    // Les notes du jour sont internes à l'équipe : on garde la forme de la
    // réponse, mais sans leur contenu hors équipe connectée.
    const visibleAvailabilities = canSeeBookingDetails
      ? availabilities
      : availabilities.map((availability) => ({ ...availability, notes: null }));

    return NextResponse.json({ availabilities: visibleAvailabilities, bookedDates, unavailableDates });
  } catch (error) {
    console.error("Erreur lors de la récupération des disponibilités:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}

// POST - Définir une disponibilité
export async function POST(request: Request) {
  try {
    const session = await auth();

    if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
      return NextResponse.json(
        { error: "Non autorisé" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const validatedData = availabilitySchema.parse(body);

    // Créer la date en UTC pour cohérence
    const date = new Date(validatedData.date);
    // Utiliser UTC au lieu de l'heure locale
    const utcDate = new Date(Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      12, // Midi UTC pour éviter les problèmes de bascule
      0,
      0
    ));

    // Vérifier si une disponibilité existe déjà pour cette date et ce type de service
    const existing = await prisma.availability.findUnique({
      where: {
        date_serviceType: {
          date: utcDate,
          serviceType: validatedData.serviceType,
        },
      },
    });

    let availability;
    if (existing) {
      // Sans capacité envoyée, garder celle du jour : bloquer puis rouvrir ne doit
      // pas ramener une capacité de 2 à 1. Un jour rouvert après un blocage par
      // capacité 0 (vacances) repasse à 1.
      const keptMaxSlots = validatedData.available
        ? existing.maxSlots > 0 ? existing.maxSlots : 1
        : existing.maxSlots;
      // Sans note envoyée, garder celle du jour : bloquer ou débloquer ne doit
      // rien effacer. Un jour de vacances rouvert à la main sort des vacances :
      // il reprend la note qu'il avait avant, sinon le retrait des vacances
      // écraserait ce choix.
      const existingVacation = parseVacationMetadata(existing.notes);
      const keptNotes = validatedData.available && existingVacation
        ? existingVacation.previous?.notes ?? null
        : existing.notes;
      // Mettre à jour
      availability = await prisma.availability.update({
        where: {
          date_serviceType: {
            date: utcDate,
            serviceType: validatedData.serviceType,
          },
        },
        data: {
          available: validatedData.available,
          maxSlots: validatedData.maxSlots ?? keptMaxSlots,
          notes: validatedData.notes ?? keptNotes,
        },
      });
    } else {
      // Créer
      availability = await prisma.availability.create({
        data: {
          date: utcDate,
          serviceType: validatedData.serviceType,
          available: validatedData.available,
          maxSlots: validatedData.maxSlots ?? 1,
          notes: validatedData.notes,
        },
      });
    }

    return NextResponse.json({
      availability,
      message: "Disponibilité mise à jour avec succès",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 }
      );
    }

    console.error("Erreur lors de la mise à jour de la disponibilité:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}

// PUT - Bloquer ou restaurer tous les services sur une période de vacances
export async function PUT(request: Request) {
  try {
    const session = await auth();

    if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 403 });
    }

    const validatedData = vacationSchema.parse(await request.json());
    const startDate = parseCalendarDate(validatedData.startDate);
    const endDate = parseCalendarDate(validatedData.endDate);

    if (!startDate || !endDate || endDate < startDate) {
      return NextResponse.json({ error: "Période de vacances invalide" }, { status: 400 });
    }

    const dates = getDateRange(startDate, endDate);
    if (dates.length === 0 || dates.length > MAX_VACATION_DAYS) {
      return NextResponse.json(
        { error: `Une période ne peut pas dépasser ${MAX_VACATION_DAYS} jours` },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const existingAvailabilities = await tx.availability.findMany({
        where: {
          date: { gte: startDate, lte: endDate },
          serviceType: { in: [...SERVICE_TYPES] },
        },
      });
      const existingByKey = new Map(
        existingAvailabilities.map((availability) => [
          `${availability.date.toISOString()}-${availability.serviceType}`,
          availability,
        ])
      );

      if (validatedData.action === "BLOCK") {
        for (const date of dates) {
          for (const serviceType of SERVICE_TYPES) {
            const key = `${date.toISOString()}-${serviceType}`;
            const existing = existingByKey.get(key);
            const existingVacation = parseVacationMetadata(existing?.notes);
            const previous = existingVacation ? existingVacation.previous : (existing ? {
              available: existing.available,
              maxSlots: existing.maxSlots,
              notes: existing.notes,
            } : null);
            const metadata: VacationMetadata = {
              label: validatedData.label || "Vacances",
              previous,
            };

            await tx.availability.upsert({
              where: { date_serviceType: { date, serviceType } },
              update: {
                available: false,
                maxSlots: 0,
                notes: `${VACATION_PREFIX}${JSON.stringify(metadata)}`,
              },
              create: {
                date,
                serviceType,
                available: false,
                maxSlots: 0,
                notes: `${VACATION_PREFIX}${JSON.stringify(metadata)}`,
              },
            });
          }
        }

        return dates.length * SERVICE_TYPES.length;
      }

      const vacationAvailabilities = existingAvailabilities.filter((availability) =>
        availability.notes?.startsWith(VACATION_PREFIX)
      );

      for (const availability of vacationAvailabilities) {
        const metadata = parseVacationMetadata(availability.notes);

        if (!metadata?.previous) {
          await tx.availability.delete({ where: { id: availability.id } });
          continue;
        }

        await tx.availability.update({
          where: { id: availability.id },
          data: metadata.previous,
        });
      }

      return vacationAvailabilities.length;
    }, { timeout: 30_000 });

    return NextResponse.json({
      affectedDates: dates.length,
      affectedServices: result,
      message: validatedData.action === "BLOCK"
        ? "Période de vacances activée"
        : "Période de vacances retirée",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0].message }, { status: 400 });
    }

    console.error("Erreur lors de la mise à jour des vacances:", error);
    return NextResponse.json({ error: "Une erreur est survenue" }, { status: 500 });
  }
}
