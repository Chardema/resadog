import type { Prisma } from "@prisma/client";
import { parseUTCDate, toDateKey, type UnavailableDate } from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { addCalendarDays } from "@/lib/booking-dates";
import { assessIsolatedNight, recheckIsolatedNight, type IsolatedNightCheckout } from "@/lib/nuit-isolee";

// Lecture des trois nuits (veille, nuit choisie, lendemain) avec la règle de
// disponibilité unique du site. La base est injectée : les tests n'ouvrent
// aucune connexion.

type Db = Prisma.TransactionClient;

export type NightEntry = Pick<UnavailableDate, "date" | "reason">;

/** Nuits indisponibles parmi la veille, la nuit choisie et le lendemain (dates AAAA-MM-JJ). */
export async function loadIsolatedNightEntries(
  db: Db,
  nightKey: string,
  options: { excludeBookingId?: string } = {}
): Promise<NightEntry[]> {
  const dayKeys = [addCalendarDays(nightKey, -1), nightKey, addCalendarDays(nightKey, 1)];
  const unavailable = await findUnavailableDatesInDb(
    db,
    { serviceType: "BOARDING", dayKeys, occupiedKeys: dayKeys, slots: [] },
    options
  );
  return unavailable.map(({ date, reason }) => ({ date: toDateKey(parseUTCDate(date)), reason }));
}

/** Recontrôle au paiement d'une réservation remisée « nuit isolée ». */
export async function recheckIsolatedNightInDb(
  db: Db,
  booking: { id: string; startDate: Date | string }
): Promise<IsolatedNightCheckout> {
  const nightKey = typeof booking.startDate === "string" ? booking.startDate.slice(0, 10) : booking.startDate.toISOString().slice(0, 10);
  return recheckIsolatedNight(nightKey, await loadIsolatedNightEntries(db, nightKey, { excludeBookingId: booking.id }));
}

/**
 * Éligibilité décidée par le serveur. Réglage coupé ou demande hors règle :
 * aucune lecture de la base, le comportement reste celui d'avant.
 */
export async function assessIsolatedNightInDb(
  db: Db,
  input: Omit<Parameters<typeof assessIsolatedNight>[0], "entries">
) {
  const preliminary = assessIsolatedNight({ ...input, entries: null });
  if (preliminary.eligible || preliminary.reason !== "NOT_ISOLATED") return preliminary;
  return assessIsolatedNight({ ...input, entries: await loadIsolatedNightEntries(db, input.startDate) });
}
