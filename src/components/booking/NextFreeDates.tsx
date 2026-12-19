"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { addCalendarDays, dateKeyToLocalDate, getTodayDateKey } from "@/lib/booking-dates";
import { formatLetterDate } from "@/lib/booking-locale-format";
import { isValidStart, type CalendarRules } from "@/lib/calendar-grid";
import { localeCodes } from "./bookingShared";
import { usePublicAvailability, type PublicAvailability } from "./usePublicAvailability";

/** Dates montrées : 5 sur téléphone, 7 dès la largeur « md » (les deux dernières se masquent). */
const DATE_COUNT = 7;
const PHONE_DATE_COUNT = 5;

const BOOKING_HREF = "/booking?service=BOARDING";

function dateHref(date: string) {
  return `/booking?${new URLSearchParams({ service: "BOARDING", date })}`;
}

const buttonBase =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 sm:w-auto sm:px-6";

/**
 * Prochaines dates libres de l'hébergement (une nuit par date), sur l'accueil
 * et sur /tarifs. Lit la route publique en cache côté navigateur : la page qui
 * l'affiche reste statique. Chargement et dates ont la même hauteur, la page
 * ne saute pas quand elles arrivent. Calendrier muet : texte calme et bouton
 * principal vers la réservation, qui reste utilisable.
 */
export function NextFreeDates({ className }: { className?: string }) {
  const { t, locale } = useLanguage();
  const availability = usePublicAvailability("BOARDING");
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      data-free-dates={availability.status}
      className={cn("min-w-0 rounded-2xl border border-orange-100 bg-white p-3 shadow-sm sm:p-5", className)}
    >
      <h2 id={titleId} className="mb-3 text-base font-extrabold text-gray-900 sm:text-lg">
        {t("Prochaines dates libres")}
      </h2>

      {availability.status === "unavailable" ? (
        <div className="mb-3 flex gap-3 rounded-xl border border-orange-100 bg-orange-50/60 px-4 py-3 text-sm text-gray-800">
          <CalendarDays className="mt-0.5 size-5 shrink-0 text-gray-500" aria-hidden="true" />
          <p>{t("Le calendrier n’est pas disponible pour le moment. Vous pouvez choisir vos dates à l’étape suivante.")}</p>
        </div>
      ) : availability.status === "loading" ? (
        <LoadingDates label={t("Chargement des dates libres")} />
      ) : (
        <ReadyDates availability={availability} localeCode={localeCodes[locale]} />
      )}

      <Link
        href={BOOKING_HREF}
        className={cn(
          buttonBase,
          availability.status === "unavailable"
            ? "bg-orange-700 text-white shadow-sm hover:bg-orange-800"
            : "border border-orange-200 bg-white text-gray-900 hover:bg-orange-50"
        )}
      >
        <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
        {t("Voir les dates libres")}
      </Link>
    </section>
  );
}

const cellSize = "h-[3.25rem] min-w-11";

function LoadingDates({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" data-calendar-state="loading" className="mb-3">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-5 gap-1.5 md:grid-cols-7" aria-hidden="true">
        {Array.from({ length: DATE_COUNT }, (_, index) => (
          <div key={index} className={cn(cellSize, "animate-pulse rounded-xl bg-stone-200/70", index >= PHONE_DATE_COUNT && "max-md:hidden")} />
        ))}
      </div>
      {/* Place de la légende : même hauteur qu'une fois chargé. */}
      <div className="mt-2 h-5" aria-hidden="true" />
    </div>
  );
}

function ReadyDates({ availability, localeCode }: {
  availability: Extract<PublicAvailability, { status: "ready" }>;
  localeCode: string;
}) {
  const { t } = useLanguage();
  const [touched, setTouched] = useState<string | null>(null);
  const today = getTodayDateKey();
  const rules: CalendarRules = {
    mode: "nights",
    min: today > availability.from ? today : availability.from,
    max: availability.to,
    unavailable: availability.unavailable,
    noDeparture: availability.noDeparture,
  };
  const dates = Array.from({ length: DATE_COUNT }, (_, index) => addCalendarDays(rules.min, index));
  const free = t("Libre").toLowerCase();
  const taken = t("Indisponible").toLowerCase();

  return (
    <div className="mb-3" data-calendar-state="ready">
      <ul className="grid grid-cols-5 gap-1.5 md:grid-cols-7">
        {dates.map((date, index) => {
          const local = dateKeyToLocalDate(date);
          const weekday = new Intl.DateTimeFormat(localeCode, { weekday: "short" }).format(local);
          const long = formatLetterDate(local, localeCode, { weekday: "long", day: "numeric", month: "long" });
          const isFree = date <= rules.max && isValidStart(rules, date);
          const face = (
            <span aria-hidden="true" className="flex flex-col items-center leading-tight">
              <span className="text-xs font-medium">{weekday}</span>
              <span className="text-base font-bold tabular-nums">{Number(date.slice(8))}</span>
            </span>
          );
          return (
            <li key={date} className={cn("min-w-0", index >= PHONE_DATE_COUNT && "max-md:hidden")}>
              {isFree ? (
                <Link
                  href={dateHref(date)}
                  data-date={date}
                  onClick={() => setTouched(date)}
                  className={cn(
                    cellSize,
                    "flex w-full items-center justify-center rounded-xl border bg-white text-gray-900 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1",
                    touched === date
                      ? "border-orange-700 bg-orange-50 text-orange-900 ring-2 ring-orange-600/40"
                      : "border-gray-200 hover:border-orange-400 active:border-orange-600 active:bg-orange-50"
                  )}
                >
                  <span className="sr-only">{`${long}, ${free}`}</span>
                  {face}
                </Link>
              ) : (
                <div
                  data-date={date}
                  className={cn(cellSize, "flex w-full items-center justify-center rounded-xl border border-stone-200 bg-stone-100 text-gray-500 line-through")}
                >
                  <span className="sr-only">{`${long}, ${taken}`}</span>
                  {face}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ul className="mt-2 flex h-5 flex-wrap items-center gap-x-4 text-xs text-gray-600">
        <li className="flex items-center gap-1.5"><span className="size-3.5 rounded border border-gray-300 bg-white" aria-hidden="true" />{t("Libre")}</li>
        <li className="flex items-center gap-1.5"><span className="size-3.5 rounded border border-stone-300 bg-stone-200" aria-hidden="true" />{t("Indisponible")}</li>
      </ul>
    </div>
  );
}
