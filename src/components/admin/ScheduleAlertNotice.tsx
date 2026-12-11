import { AlertTriangle, CalendarDays } from "lucide-react";
import { formatLetterDate } from "@/lib/booking-locale-format";
import type { ScheduleAlertDay } from "@/lib/schedule-alert";

const formatDay = (value: string) =>
  formatLetterDate(new Date(`${value}T12:00:00Z`), "fr-FR", { weekday: "long", day: "numeric", month: "long" });

/**
 * Autres gardes du même jour, affichées avant d'accepter une demande.
 * Information seulement : l'acceptation reste possible.
 */
export function ScheduleAlertNotice({ days }: { days: ScheduleAlertDay[] }) {
  if (days.length === 0) return null;
  const hasWarnings = days.some((day) => day.warnings.length > 0);

  return (
    <div
      role="note"
      className={`rounded-lg border p-3 text-sm ${hasWarnings ? "border-amber-200 bg-amber-50 text-amber-950" : "border-gray-200 bg-gray-50 text-gray-800"}`}
    >
      <p className="flex items-center gap-2 font-bold">
        {hasWarnings ? <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" /> : <CalendarDays className="h-4 w-4 shrink-0" />}
        {hasWarnings ? "Horaires à vérifier avant d'accepter" : "Autres gardes ces jours-là"}
      </p>
      <div className="mt-2 space-y-3">
        {days.map((day) => (
          <div key={day.date}>
            <p className="font-semibold first-letter:uppercase">
              {formatDay(day.date)} · cette demande : {day.requestTimes}
            </p>
            <ul className="mt-1 space-y-0.5">
              {day.others.map((other) => (
                <li key={other.id}>
                  {other.label} : {other.times}
                </li>
              ))}
            </ul>
            {day.warnings.length > 0 && (
              <ul className="mt-1 space-y-0.5 font-semibold text-amber-900">
                {day.warnings.map((warning, index) => (
                  <li key={`${warning.kind}-${warning.bookingId}-${index}`}>{warning.message}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-gray-600">Simple information : vous pouvez accepter si l&apos;organisation vous convient.</p>
    </div>
  );
}
