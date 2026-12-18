import type { BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { ACTIONABLE_BOOKING_WHERE } from "@/lib/admin-actionable-bookings";
import {
  ACCEPTANCE_GATE_TEXTS,
  ACCEPTANCE_PET_SELECT,
  formatAcceptanceGateText,
  getAcceptanceGate,
  getBookingPets,
  getPuppySurchargeMismatches,
} from "@/lib/booking-acceptance-gate";
import { addCalendarDays, getTodayDateKey } from "@/lib/booking-dates";
import { extractServiceDetails } from "@/lib/booking-details";
import { getTrackingMissingItems } from "@/lib/booking-tracking-view";
import { isDirectPayment } from "@/lib/direct-booking";
import { getScheduleAlert, type ScheduleAlertDay, type ScheduleBooking } from "@/lib/schedule-alert";
import { getServiceLabel, isHourlyServiceType, isOvernightServiceType } from "@/lib/services";
import type { AdminAcceptanceGate } from "@/components/admin/AcceptanceGateNotice";
import {
  DOSSIER_TAG_LABELS,
  TODAY_TEXTS,
  formatEuros,
  formatStay,
  formatStayDates,
  formatTodayHeading,
  getAcceptAmount,
  getAcceptConfirmationText,
  getCardHoldText,
  getUrgencyText,
  sortRequestsToAnswer,
  type DossierTag,
} from "@/lib/admin-today";

// Chargement de l'écran du jour, à chaque ouverture (aucun cache partagé).
// « À répondre » lit exactement ACTIONABLE_BOOKING_WHERE : mêmes nombres que
// la vue d'ensemble et la page des réservations (C1).

// Libellés d'état déjà affichés dans l'espace équipe.
const IN_PROGRESS_LABELS: Record<string, string> = {
  ACCEPTING: "Validation en cours",
  CANCELLING: "Annulation en cours",
};
const CONFIRMED_LABEL = "Confirmée";
const ACCEPTED_STATUSES: BookingStatus[] = ["CONFIRMED", "IN_PROGRESS"];
const UPCOMING_DAYS = 7;

export type TodayRequestView = {
  id: string;
  status: string;
  clientName: string;
  petNames: string;
  serviceLabel: string;
  stay: string;
  // Dates seules, sans heures (récapitulatif du matin, E2).
  dates: string;
  amount: string;
  tag: { kind: DossierTag | "IN_PROGRESS"; label: string };
  cardHold: string;
  urgency: string | null;
  // Seule une demande PENDING peut être acceptée ou refusée ici.
  canAnswer: boolean;
  gate: AdminAcceptanceGate | null;
  scheduleAlert: ScheduleAlertDay[];
  confirmText: string;
};

export type TodayMomentView = {
  key: string;
  bookingId: string;
  kind: "ARRIVAL" | "DEPARTURE";
  text: string;
  detail: string;
  sortTime: string;
};

export type TodayFollowView = {
  key: string;
  bookingId: string;
  title: string;
  detail: string;
  label: string;
};

export type AdminTodayData = {
  heading: string;
  dateLabel: string;
  requests: TodayRequestView[];
  moments: TodayMomentView[];
  alerts: { bookingId: string; label: string; days: ScheduleAlertDay[] }[];
  follow: TodayFollowView[];
};

type Pet = { id: string; name: string };
const petNamesOf = (booking: { pets: Pet[]; pet: Pet | null }) =>
  getBookingPets(booking).map((pet) => pet.name).join(", ") || "Animal non renseigné";
const clientNameOf = (client: { name: string | null }) => client.name || "Client";
const dateKey = (date: Date) => date.toISOString().slice(0, 10);

function toScheduleBooking(booking: {
  id: string; status: string; serviceType: string; startDate: Date; endDate: Date;
  startTime: string | null; endTime: string | null; specialRequests: string | null;
  pets: Pet[]; pet: Pet | null; client: { name: string | null };
}): ScheduleBooking {
  return {
    id: booking.id,
    status: booking.status,
    serviceType: booking.serviceType,
    startDate: dateKey(booking.startDate),
    endDate: dateKey(booking.endDate),
    startTime: booking.startTime,
    endTime: booking.endTime,
    visitSlots: extractServiceDetails(booking.specialRequests)?.visitSlots,
    label: `${getServiceLabel(booking.serviceType)} · ${petNamesOf(booking)} (${clientNameOf(booking.client)})`,
  };
}

// Arrivées et départs du jour, avec les mêmes moments que l'alerte du lot 1 :
// hébergement, arrivée le premier jour et départ le dernier ; garde de jour,
// arrivée et départ chaque jour ; visite et promenade, chaque créneau du jour.
function momentsOnDay(booking: ScheduleBooking, day: string): { kind: "ARRIVAL" | "DEPARTURE"; time: string | null }[] {
  if (booking.startDate > day || booking.endDate < day) return [];
  if (isHourlyServiceType(booking.serviceType) && booking.visitSlots?.length) {
    return booking.visitSlots
      .filter((slot) => slot.date === day)
      .flatMap((slot) => {
        const [hours, minutes] = slot.startTime.split(":").map(Number);
        const end = hours * 60 + minutes + slot.duration;
        const endTime = Number.isFinite(end)
          ? `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`
          : null;
        return [{ kind: "ARRIVAL" as const, time: slot.startTime || null }, { kind: "DEPARTURE" as const, time: endTime }];
      });
  }
  const daily = !isOvernightServiceType(booking.serviceType);
  const moments: { kind: "ARRIVAL" | "DEPARTURE"; time: string | null }[] = [];
  if (daily || booking.startDate === day) moments.push({ kind: "ARRIVAL", time: booking.startTime ?? null });
  if (daily || booking.endDate === day) moments.push({ kind: "DEPARTURE", time: booking.endTime ?? null });
  return moments;
}

function dossierTag(booking: Parameters<typeof getTrackingMissingItems>[0]): DossierTag {
  if (getTrackingMissingItems(booking).length > 0) return "TO_COMPLETE";
  return booking.client.emailVerified ? "COMPLETE" : "ADDRESS";
}

export async function loadAdminToday(now = new Date()): Promise<AdminTodayData> {
  const today = getTodayDateKey(now);
  const todayStart = new Date(`${today}T00:00:00.000Z`);
  const weekEnd = new Date(`${addCalendarDays(today, UPCOMING_DAYS)}T00:00:00.000Z`);

  const requests = await prisma.booking.findMany({
    where: ACTIONABLE_BOOKING_WHERE,
    include: {
      pet: { select: ACCEPTANCE_PET_SELECT },
      pets: { select: ACCEPTANCE_PET_SELECT },
      client: { select: { name: true, role: true, emailVerified: true } },
      payment: { select: { amount: true, paymentMethod: true, stripePaymentId: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  // Gardes acceptées utiles : celles du jour, de la semaine, et celles qui
  // touchent les dates des demandes (alerte du lot 1).
  const horizon = new Date(Math.max(weekEnd.getTime(), ...requests.map((booking) => booking.endDate.getTime())));
  const accepted = await prisma.booking.findMany({
    where: { status: { in: ACCEPTED_STATUSES }, endDate: { gte: todayStart }, startDate: { lte: horizon } },
    include: {
      pet: { select: { id: true, name: true } },
      pets: { select: { id: true, name: true } },
      client: { select: { name: true } },
    },
    orderBy: { startDate: "asc" },
  });

  const schedule = [...requests, ...accepted].map(toScheduleBooking);
  const scheduleById = new Map(schedule.map((booking) => [booking.id, booking]));

  const requestViews: TodayRequestView[] = sortRequestsToAnswer(requests, now).map((booking) => {
    const pending = booking.status === "PENDING";
    const awaitsGate = pending && !isDirectPayment(booking.payment?.paymentMethod);
    const gate = awaitsGate ? getAcceptanceGate(booking) : null;
    const tag = pending ? dossierTag(booking) : null;
    const clientName = clientNameOf(booking.client);
    const petNames = petNamesOf(booking);
    const scheduleBooking = scheduleById.get(booking.id) as ScheduleBooking;
    return {
      id: booking.id,
      status: booking.status,
      clientName,
      petNames,
      serviceLabel: getServiceLabel(booking.serviceType),
      stay: formatStay(booking),
      dates: formatStayDates(booking.startDate, booking.endDate),
      amount: `${formatEuros(booking.totalPrice)} €`,
      tag: tag
        ? { kind: tag, label: DOSSIER_TAG_LABELS[tag] }
        : { kind: "IN_PROGRESS", label: IN_PROGRESS_LABELS[booking.status] ?? booking.status },
      cardHold: getCardHoldText(booking),
      urgency: pending ? getUrgencyText(booking, now) : null,
      canAnswer: pending,
      gate: gate && {
        emailConfirmed: gate.emailConfirmed,
        birthDateProofRequired: gate.birthDateProofRequired,
        incompletePetNames: gate.incompletePetNames,
        unverifiedPetNames: gate.unverifiedPetNames,
        failures: gate.failures.map((failure) => failure.message),
        puppySurchargeMismatches: getPuppySurchargeMismatches({
          serviceType: booking.serviceType,
          requestedAt: booking.createdAt,
          startDate: booking.startDate,
          endDate: booking.endDate,
          startTime: booking.startTime,
          endTime: booking.endTime,
          priceBeforeDiscounts: booking.priceBeforeDiscounts,
          visitSlots: scheduleBooking.visitSlots,
          pets: getBookingPets(booking),
        }),
      },
      scheduleAlert: pending ? getScheduleAlert(scheduleBooking, schedule) : [],
      confirmText: getAcceptConfirmationText({
        clientName,
        petNames,
        startDate: booking.startDate,
        endDate: booking.endDate,
        amount: getAcceptAmount(booking),
      }),
    };
  });

  const moments: TodayMomentView[] = accepted
    .flatMap((booking) => {
      const scheduleBooking = scheduleById.get(booking.id) as ScheduleBooking;
      return momentsOnDay(scheduleBooking, today).map((moment, index) => ({
        key: `${booking.id}-${moment.kind}-${index}`,
        bookingId: booking.id,
        kind: moment.kind,
        // Même forme que le récapitulatif du matin (E2).
        text: `${moment.kind === "ARRIVAL" ? "Arrivée" : "Départ"} : ${petNamesOf(booking)}, ${moment.time ?? TODAY_TEXTS.wholeDay}`,
        detail: `${getServiceLabel(booking.serviceType)} · ${clientNameOf(booking.client)}`,
        sortTime: moment.time ?? "99:99",
      }));
    })
    .sort((a, b) => a.sortTime.localeCompare(b.sortTime));

  // Alertes du lot 1 du jour : demandes dont l'heure gêne une garde acceptée aujourd'hui.
  const alerts = requestViews
    .filter((request) => request.canAnswer)
    .map((request) => ({
      bookingId: request.id,
      label: (scheduleById.get(request.id) as ScheduleBooking).label,
      days: request.scheduleAlert.filter((day) => day.date === today && day.warnings.length > 0),
    }))
    .filter((alert) => alert.days.length > 0);

  const follow: TodayFollowView[] = [];
  for (const booking of accepted) {
    if (booking.status !== "CONFIRMED" || dateKey(booking.startDate) <= today || booking.startDate > weekEnd) continue;
    follow.push({
      key: `${booking.id}-confirmed`,
      bookingId: booking.id,
      title: `${petNamesOf(booking)} · ${clientNameOf(booking.client)}`,
      detail: `${getServiceLabel(booking.serviceType)} · ${formatStay(booking)}`,
      label: CONFIRMED_LABEL,
    });
  }
  for (const booking of requests) {
    if (booking.status !== "PENDING") continue;
    const missing = getTrackingMissingItems(booking);
    const title = `${petNamesOf(booking)} · ${clientNameOf(booking.client)}`;
    const detail = `${getServiceLabel(booking.serviceType)} · ${formatStay(booking)}`;
    // Justificatif attendu du client.
    if (missing.some((item) => item.kind === "proof")) {
      follow.push({ key: `${booking.id}-proof`, bookingId: booking.id, title, detail, label: DOSSIER_TAG_LABELS.TO_COMPLETE });
    }
    // Justificatif reçu, à vérifier par l'équipe (T7).
    for (const item of missing.filter((entry) => entry.kind === "verification")) {
      follow.push({
        key: `${booking.id}-verify-${item.petId}`,
        bookingId: booking.id,
        title,
        detail,
        label: formatAcceptanceGateText(ACCEPTANCE_GATE_TEXTS.birthDateUnverified, item.animal),
      });
    }
  }

  return {
    heading: TODAY_TEXTS.heading,
    dateLabel: formatTodayHeading(now),
    requests: requestViews,
    moments,
    alerts,
    follow,
  };
}
