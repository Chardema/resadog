import { isHourlyServiceType, isOvernightServiceType } from "@/lib/services";

/**
 * Alerte affichée sur une demande avant de l'accepter : les autres gardes du
 * même jour avec leurs heures, une arrivée à moins de 2 h d'un départ, un
 * chevauchement d'heures. Information seulement : rien n'empêche d'accepter.
 */

export const TIGHT_HANDOVER_MINUTES = 120;

/** Statuts d'une garde acceptée, comparée à la demande. */
const ACCEPTED_STATUSES = new Set(["ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"]);

export type ScheduleBooking = {
  id: string;
  status: string;
  serviceType: string;
  /** AAAA-MM-JJ ou date ISO. */
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  visitSlots?: { date: string; startTime: string; duration: number }[];
  /** Texte affiché pour désigner la garde (service, animaux, client). */
  label: string;
};

type Moment = { kind: "ARRIVAL" | "DEPARTURE" | "WINDOW"; start: number | null; end: number | null };

export type ScheduleWarning =
  | { kind: "TIGHT"; bookingId: string; message: string }
  | { kind: "OVERLAP"; bookingId: string; message: string }
  | { kind: "NO_TIME"; bookingId: string; message: string };

export type ScheduleAlertDay = {
  date: string;
  /** Horaires de la demande ce jour-là. */
  requestTimes: string;
  others: { id: string; label: string; times: string }[];
  warnings: ScheduleWarning[];
};

const dateKey = (value: string) => value.slice(0, 10);

function toMinutes(value?: string | null) {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function formatMinutes(value: number) {
  return `${String(Math.floor(value / 60) % 24).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function daysBetween(start: string, end: string) {
  const days: string[] = [];
  const current = new Date(`${dateKey(start)}T12:00:00Z`);
  const last = new Date(`${dateKey(end)}T12:00:00Z`);
  while (current <= last) {
    days.push(current.toISOString().slice(0, 10));
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return days;
}

/** Jours où la garde demande une présence à heure fixe (arrivée, départ, passage). */
function scheduledDays(booking: ScheduleBooking) {
  if (isHourlyServiceType(booking.serviceType)) {
    const dates = (booking.visitSlots || []).map((slot) => slot.date);
    return dates.length > 0 ? [...new Set(dates)].sort() : daysBetween(booking.startDate, booking.endDate);
  }
  if (isOvernightServiceType(booking.serviceType)) {
    return [...new Set([dateKey(booking.startDate), dateKey(booking.endDate)])];
  }
  return daysBetween(booking.startDate, booking.endDate);
}

function touchesDay(booking: ScheduleBooking, day: string) {
  if (isHourlyServiceType(booking.serviceType) && booking.visitSlots?.length) {
    return booking.visitSlots.some((slot) => slot.date === day);
  }
  return dateKey(booking.startDate) <= day && day <= dateKey(booking.endDate);
}

/** Moments de la garde ce jour-là ; tableau vide si elle est simplement en cours. */
function momentsOnDay(booking: ScheduleBooking, day: string): Moment[] {
  const start = toMinutes(booking.startTime);
  const end = toMinutes(booking.endTime);

  if (isHourlyServiceType(booking.serviceType)) {
    const slots = (booking.visitSlots || []).filter((slot) => slot.date === day);
    if (slots.length === 0) return [{ kind: "WINDOW", start, end: start === null ? null : end }];
    return slots.map((slot) => {
      const slotStart = toMinutes(slot.startTime);
      return { kind: "WINDOW", start: slotStart, end: slotStart === null ? null : slotStart + slot.duration };
    });
  }

  const arrives = dateKey(booking.startDate) === day;
  const leaves = dateKey(booking.endDate) === day;
  const daily = !isOvernightServiceType(booking.serviceType);
  const moments: Moment[] = [];
  if (arrives || daily) moments.push({ kind: "ARRIVAL", start, end: start });
  if (leaves || daily) moments.push({ kind: "DEPARTURE", start: end, end });
  return moments;
}

function describeMoments(booking: ScheduleBooking, moments: Moment[]) {
  if (moments.length === 0) return "en cours toute la journée";
  const time = (value: number | null) => (value === null ? "heure non précisée" : formatMinutes(value));
  if (moments.every((moment) => moment.kind === "WINDOW")) {
    return moments
      .map((moment) => (moment.start === null || moment.end === null ? "heure non précisée" : `de ${time(moment.start)} à ${time(moment.end)}`))
      .join(", ");
  }
  const arrival = moments.find((moment) => moment.kind === "ARRIVAL");
  const departure = moments.find((moment) => moment.kind === "DEPARTURE");
  if (arrival && departure && !isOvernightServiceType(booking.serviceType)) {
    return arrival.start === null || departure.start === null
      ? "heure non précisée"
      : `de ${time(arrival.start)} à ${time(departure.start)}`;
  }
  return moments
    .map((moment) => `${moment.kind === "ARRIVAL" ? "arrivée" : "départ"} ${time(moment.start)}`)
    .join(", ");
}

/** Plage occupée ce jour-là, pour repérer les chevauchements. */
function spans(booking: ScheduleBooking, moments: Moment[]) {
  if (moments.some((moment) => moment.kind === "WINDOW")) {
    return moments.filter((moment): moment is Moment & { start: number; end: number } =>
      moment.start !== null && moment.end !== null
    );
  }
  const arrival = moments.find((moment) => moment.kind === "ARRIVAL")?.start ?? null;
  const departure = moments.find((moment) => moment.kind === "DEPARTURE")?.start ?? null;
  if (!isOvernightServiceType(booking.serviceType)) {
    return arrival !== null && departure !== null ? [{ start: arrival, end: departure }] : [];
  }
  // Hébergement : l'arrivée et le départ sont des instants.
  return [arrival, departure].filter((value): value is number => value !== null).map((value) => ({ start: value, end: value }));
}

function overlaps(first: { start: number; end: number }, second: { start: number; end: number }) {
  const firstIsInstant = first.start === first.end;
  const secondIsInstant = second.start === second.end;
  if (!firstIsInstant && !secondIsInstant) return first.start < second.end && second.start < first.end;
  return Math.max(first.start, second.start) <= Math.min(first.end, second.end);
}

// « de Hébergement » devient « d'Hébergement » : élision devant une voyelle ou un h.
export function withDe(label: string) {
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(label) ? `d'${label}` : `de ${label}`;
}

function hasMissingTime(moments: Moment[]) {
  return moments.some((moment) => moment.start === null || moment.end === null);
}

export function getScheduleAlert(request: ScheduleBooking, bookings: ScheduleBooking[]): ScheduleAlertDay[] {
  const others = bookings.filter((booking) => booking.id !== request.id && ACCEPTED_STATUSES.has(booking.status));
  const days: ScheduleAlertDay[] = [];

  for (const day of scheduledDays(request)) {
    const sameDay = others.filter((booking) => touchesDay(booking, day));
    if (sameDay.length === 0) continue;

    const requestMoments = momentsOnDay(request, day);
    const requestSpans = spans(request, requestMoments);
    const warnings: ScheduleWarning[] = [];

    if (hasMissingTime(requestMoments)) {
      warnings.push({ kind: "NO_TIME", bookingId: request.id, message: "Cette demande : heure non précisée." });
    }

    for (const other of sameDay) {
      const otherMoments = momentsOnDay(other, day);
      if (otherMoments.length === 0) continue;

      if (hasMissingTime(otherMoments)) {
        warnings.push({ kind: "NO_TIME", bookingId: other.id, message: `${other.label} : heure non précisée.` });
      }

      const otherSpans = spans(other, otherMoments);
      const overlap = requestSpans.some((first) => otherSpans.some((second) => overlaps(first, second)));
      if (overlap) {
        warnings.push({
          kind: "OVERLAP",
          bookingId: other.id,
          message: `Horaires qui se chevauchent avec ${other.label} (${describeMoments(other, otherMoments)}).`,
        });
        continue;
      }

      // Passages à domicile exclus : ni arrivée ni départ d'animal chez nous.
      if (isHourlyServiceType(request.serviceType) || isHourlyServiceType(other.serviceType)) continue;

      const pairs: [Moment | undefined, Moment | undefined, string][] = [
        [requestMoments.find((m) => m.kind === "ARRIVAL"), otherMoments.find((m) => m.kind === "DEPARTURE"), "Arrivée de cette demande à {a}, départ {deOther} à {b}"],
        [otherMoments.find((m) => m.kind === "ARRIVAL"), requestMoments.find((m) => m.kind === "DEPARTURE"), "Départ de cette demande à {b}, arrivée {deOther} à {a}"],
      ];
      for (const [arrival, departure, template] of pairs) {
        if (arrival?.start == null || departure?.start == null) continue;
        if (Math.abs(arrival.start - departure.start) >= TIGHT_HANDOVER_MINUTES) continue;
        warnings.push({
          kind: "TIGHT",
          bookingId: other.id,
          message: `${template
            .replace("{a}", formatMinutes(arrival.start))
            .replace("{b}", formatMinutes(departure.start))
            .replace("{deOther}", withDe(other.label))} : moins de 2 h d'écart.`,
        });
      }
    }

    days.push({
      date: day,
      requestTimes: describeMoments(request, requestMoments),
      others: sameDay.map((booking) => ({
        id: booking.id,
        label: booking.label,
        times: describeMoments(booking, momentsOnDay(booking, day)),
      })),
      warnings,
    });
  }

  return days;
}
