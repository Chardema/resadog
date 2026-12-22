"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { dateKeyToLocalDate } from "@/lib/booking-dates";
import { formatLetterDate } from "@/lib/booking-locale-format";
import {
  addMonths,
  buildMonthWeeks,
  firstDayOfMonth,
  isFreeDate,
  isSelectable,
  isValidEnd,
  monthKeyOf,
  moveFocusDate,
  adjustKeptSelection,
  refusedRange,
  selectDate,
  selectDateKeepingDuration,
  type CalendarRules,
  type CalendarSelectionMode,
} from "@/lib/calendar-grid";
import { getIsolatedNightText } from "@/lib/nuit-isolee-texts";
import { localeCodes } from "./bookingShared";
import type { PublicAvailability } from "./usePublicAvailability";

const WEEKDAY_REFERENCE_MONDAY = "2026-12-14";

/** Cinq lignes de six cases : même hauteur chargé ou non, la page ne saute pas. */
const SKELETON_CELLS = 42;

const cellBase =
  "relative flex h-11 min-w-0 w-full items-center justify-center rounded-lg border text-sm font-semibold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-1";

export function AvailabilityCalendar({ availability, mode, startDate, endDate, today, onSelect, onAwaitingEndChange, keepDuration, onFullRange, isolatedDays }: {
  availability: PublicAvailability;
  mode: CalendarSelectionMode;
  startDate: string;
  endDate: string;
  today: string;
  onSelect: (startDate: string, endDate: string) => void;
  /** Vrai entre le clic d'arrivée et le choix du départ ; faux dès que le calendrier disparaît. */
  onAwaitingEndChange?: (awaitingEnd: boolean) => void;
  /** Reprise d'une garde (C16) : nuits ou jours remplis d'office au 1er toucher. */
  keepDuration?: number;
  /** Alerte de disponibilité : clic refusé sur une période dont une date est prise. */
  onFullRange?: (startDate: string, endDate: string) => void;
  /** Nuit isolée (réglage actif) : nuits libres entre deux nuits occupées, repérées « −15 % ». */
  isolatedDays?: ReadonlySet<string>;
}) {
  const { t, locale } = useLanguage();
  const localeCode = localeCodes[locale];

  if (availability.status === "unavailable") {
    // Ton calme : ni rouge ni « erreur », la saisie des dates reste en dessous.
    return (
      <div className="flex gap-3 rounded-xl border border-orange-100 bg-orange-50/60 px-4 py-3 text-sm text-gray-800" data-calendar-state={"unavailable"}>
        <CalendarDays className="mt-0.5 size-5 shrink-0 text-gray-500" aria-hidden="true" />
        <p>{t("Le calendrier n’est pas disponible pour le moment. Vous pouvez saisir vos dates ci-dessous.")}</p>
      </div>
    );
  }

  if (availability.status === "loading") {
    return (
      <div role="status" aria-busy="true" data-calendar-state={"loading"} className="space-y-3">
        <span className="sr-only">{t("Chargement des dates libres")}</span>
        <div className="h-11" aria-hidden="true" />
        <div className="grid grid-cols-7 gap-1" aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => <div key={index} className="h-5" />)}
          {Array.from({ length: SKELETON_CELLS }, (_, index) => (
            <div key={index} className="h-11 min-w-0 animate-pulse rounded-lg bg-stone-200/70" />
          ))}
        </div>
        <div className="h-5" aria-hidden="true" />
      </div>
    );
  }

  return (
    <ReadyCalendar
      key={mode}
      availability={availability}
      mode={mode}
      startDate={startDate}
      endDate={endDate}
      today={today}
      localeCode={localeCode}
      onSelect={onSelect}
      onAwaitingEndChange={onAwaitingEndChange}
      keepDuration={keepDuration}
      onFullRange={onFullRange}
      isolatedDays={isolatedDays}
    />
  );
}

function ReadyCalendar({ availability, mode, startDate, endDate, today, localeCode, onSelect, onAwaitingEndChange, keepDuration, onFullRange, isolatedDays }: {
  availability: Extract<PublicAvailability, { status: "ready" }>;
  mode: CalendarSelectionMode;
  startDate: string;
  endDate: string;
  today: string;
  localeCode: string;
  onSelect: (startDate: string, endDate: string) => void;
  onAwaitingEndChange?: (awaitingEnd: boolean) => void;
  keepDuration?: number;
  onFullRange?: (startDate: string, endDate: string) => void;
  isolatedDays?: ReadonlySet<string>;
}) {
  const { t, locale } = useLanguage();
  const rules: CalendarRules = {
    mode,
    min: today > availability.from ? today : availability.from,
    max: availability.to,
    unavailable: availability.unavailable,
    noDeparture: availability.noDeparture,
  };
  const firstMonth = monthKeyOf(rules.min);
  const lastMonth = monthKeyOf(rules.max);

  const [month, setMonth] = useState(() => {
    const target = startDate && startDate >= rules.min ? monthKeyOf(startDate) : firstMonth;
    return target > lastMonth ? lastMonth : target;
  });
  const [focusDate, setFocusDate] = useState(() => (startDate >= rules.min && startDate <= rules.max ? startDate : rules.min));
  // Départ attendu : vrai tant que la sélection est celle posée par le dernier clic d'arrivée.
  const [anchor, setAnchor] = useState<{ start: string; end: string } | null>(null);
  const awaitingEnd = Boolean(anchor && anchor.start === startDate && anchor.end === endDate);
  const selection = { start: startDate, end: endDate, awaitingEnd };
  // Reprise d'une garde (C16) : le 1er toucher garde la durée, le suivant
  // ajuste la sélection ainsi remplie, puis tout redevient habituel.
  const [keepFirstTap, setKeepFirstTap] = useState(() => Boolean(keepDuration) && !startDate);
  const [kept, setKept] = useState<{ start: string; end: string } | null>(null);
  const keptActive = Boolean(kept && kept.start === startDate && kept.end === endDate);
  // Après le remplissage d'office, un jour pris peut encore servir de départ.
  const clickSelection = keptActive ? { ...selection, awaitingEnd: true } : selection;

  // Prévient la page (revalidation du code promo) ; au démontage, plus rien n'est attendu.
  useEffect(() => {
    onAwaitingEndChange?.(awaitingEnd);
  }, [awaitingEnd, onAwaitingEndChange]);
  useEffect(() => () => onAwaitingEndChange?.(false), [onAwaitingEndChange]);

  const gridRef = useRef<HTMLTableElement>(null);
  const moveFocusAfterRender = useRef(false);
  useEffect(() => {
    if (!moveFocusAfterRender.current) return;
    moveFocusAfterRender.current = false;
    Array.from(gridRef.current?.querySelectorAll("button") ?? [])
      .find((button) => button.dataset.date === focusDate)
      ?.focus();
  }, [focusDate, month]);

  const formatLong = (dateKey: string) =>
    formatLetterDate(dateKeyToLocalDate(dateKey), localeCode, { weekday: "long", day: "numeric", month: "long" });
  // Majuscule sur la première lettre seulement : « Enero de 2027 », pas « Enero De 2027 ».
  const rawMonthLabel = formatLetterDate(dateKeyToLocalDate(firstDayOfMonth(month)), localeCode, { month: "long", year: "numeric" });
  const monthLabel = rawMonthLabel.charAt(0).toLocaleUpperCase(localeCode) + rawMonthLabel.slice(1);
  const weekdays = Array.from({ length: 7 }, (_, index) => {
    const date = dateKeyToLocalDate(WEEKDAY_REFERENCE_MONDAY);
    date.setDate(date.getDate() + index);
    return {
      short: new Intl.DateTimeFormat(localeCode, { weekday: "short" }).format(date).replace(/\.$/, "").slice(0, 3),
      long: new Intl.DateTimeFormat(localeCode, { weekday: "long" }).format(date),
    };
  });

  const chooseMonth = (next: string) => {
    if (next < firstMonth || next > lastMonth) return;
    setMonth(next);
    const day = focusDate.slice(8);
    const candidate = `${next}-${day}`;
    const clamped = candidate < rules.min ? rules.min : candidate > rules.max ? rules.max : candidate;
    setFocusDate(monthKeyOf(clamped) === next ? clamped : firstDayOfMonth(next) < rules.min ? rules.min : firstDayOfMonth(next));
  };

  const pick = (date: string) => {
    const keepNow = keepFirstTap && Boolean(keepDuration);
    const next = keepNow
      ? selectDateKeepingDuration(rules, date, keepDuration ?? 0)
      : keptActive
        ? adjustKeptSelection(rules, selection, date)
        : selectDate(rules, selection, date);
    setFocusDate(date);
    // Alerte de disponibilité : période demandée dont une date est prise
    // (clic sur un jour pris, ou départ au-delà d'un jour pris).
    const refused = onFullRange ? refusedRange(rules, clickSelection, date) : null;
    if (!next) {
      if (refused) onFullRange?.(refused.start, refused.end);
      return;
    }
    if (keepNow) setKeepFirstTap(false);
    setKept(keepNow && !next.awaitingEnd ? { start: next.start, end: next.end } : null);
    setAnchor(next.awaitingEnd ? { start: next.start, end: next.end } : null);
    // Dans le même rendu que les dates : la page ne revalide pas la nuit posée par l'arrivée.
    onAwaitingEndChange?.(next.awaitingEnd);
    onSelect(next.start, next.end);
    if (refused) onFullRange?.(refused.start, refused.end);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, date: string) => {
    const target = moveFocusDate(date, event.key);
    if (!target) return;
    event.preventDefault();
    const clamped = target < rules.min ? rules.min : target > rules.max ? rules.max : target;
    moveFocusAfterRender.current = true;
    setFocusDate(clamped);
    setMonth(monthKeyOf(clamped));
  };

  const inRange = (date: string) => Boolean(startDate && endDate) && date > startDate && date < endDate;
  const isEdge = (date: string) => date === startDate || (Boolean(endDate) && date === endDate);

  const navButton = "flex size-11 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-700 transition hover:border-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-40 disabled:hover:border-gray-200";

  return (
    <div className="space-y-3" data-calendar-state={"ready"} data-no-translate>
      {/* Après le 1er toucher, la sélection paraît finie : on dit qu'un 2e toucher est attendu. */}
      <p className="text-sm text-gray-600" aria-live="polite" data-calendar-hint={keptActive ? "kept-duration" : awaitingEnd ? "awaiting-end" : "idle"}>
        {keptActive
          ? mode === "days"
            ? t("Nous avons gardé la même durée. Pour changer le dernier jour, touchez une autre date.")
            : t("Nous avons gardé la même durée. Pour changer le départ, touchez un autre jour.")
          : awaitingEnd
          ? mode === "days"
            ? t("Touchez le dernier jour. Pour une seule journée, touchez à nouveau la même date.")
            : t("Arrivée choisie. Touchez maintenant le jour du départ.")
          : t("Choisissez vos dates. Les jours grisés ne sont pas disponibles.")}
      </p>
      <div className="rounded-2xl border border-gray-200 bg-white p-2 sm:p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <button type="button" className={navButton} aria-label={t("Mois précédent")} disabled={month <= firstMonth} onClick={() => chooseMonth(addMonths(month, -1))}>
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <p className="text-base font-bold text-gray-950" aria-live="polite">{monthLabel}</p>
          <button type="button" className={navButton} aria-label={t("Mois suivant")} disabled={month >= lastMonth} onClick={() => chooseMonth(addMonths(month, 1))}>
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </div>
        <table ref={gridRef} role="grid" aria-label={monthLabel} className="w-full table-fixed border-separate border-spacing-0.5">
          <thead>
            <tr>
              {weekdays.map((day) => (
                <th key={day.long} scope="col" abbr={day.long} className="pb-1 text-center text-xs font-medium text-gray-500">{day.short}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {buildMonthWeeks(month).map((week, weekIndex) => (
              <tr key={weekIndex}>
                {week.map((date, dayIndex) => {
                  if (!date) return <td key={dayIndex} />;
                  const past = date < rules.min || date > rules.max;
                  const clickable = !past && isSelectable(rules, clickSelection, date);
                  // « Libre » = choisissable : la veille d'un jour bloqué est grisée comme arrivée.
                  const free = isFreeDate(date, rules) && clickable;
                  const selected = isEdge(date);
                  const departureOnTakenDay = clickSelection.awaitingEnd && !free && !past && isValidEnd(rules, startDate, date);
                  const isolated = Boolean(isolatedDays?.has(date)) && free && !selected;
                  const state = selected
                    ? t("Votre choix")
                    : departureOnTakenDay
                      ? t("Départ")
                      : free
                        ? isolated
                          ? `${t("Libre").toLowerCase()}, ${getIsolatedNightText(locale, "badge")}`
                          : t("Libre").toLowerCase()
                        : past
                          ? ""
                          : t("Indisponible").toLowerCase();
                  return (
                    <td key={dayIndex} role="gridcell" aria-selected={selected || inRange(date)} className="p-0 text-center">
                      <button
                        type="button"
                        data-date={date}
                        disabled={past}
                        aria-disabled={!past && !clickable ? true : undefined}
                        aria-current={date === today ? "date" : undefined}
                        aria-label={state ? `${formatLong(date)}, ${state}` : formatLong(date)}
                        tabIndex={date === focusDate ? 0 : -1}
                        onClick={() => pick(date)}
                        onKeyDown={(event) => onKeyDown(event, date)}
                        className={cn(
                          cellBase,
                          past && "cursor-default border-transparent text-gray-300",
                          !past && !free && !selected && "border-stone-200 bg-stone-100 text-gray-500 line-through",
                          !past && !clickable && "cursor-not-allowed",
                          !past && free && !selected && !inRange(date) && "border-gray-200 bg-white text-gray-900 hover:border-orange-400 active:border-orange-600 active:bg-orange-50",
                          inRange(date) && !selected && "border-orange-100 bg-orange-100 text-orange-950",
                          selected && "border-orange-800 bg-orange-800 text-white no-underline",
                          date === today && !selected && "border-gray-900"
                        )}
                      >
                        {Number(date.slice(8))}
                        {isolated && (
                          <span aria-hidden="true" className="absolute inset-x-0 bottom-0.5 text-center text-[9px] font-bold leading-none text-emerald-700">{locale === "en" ? "−15%" : "−15 %"}</span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
        <li className="flex items-center gap-1.5"><span className="size-3.5 rounded border border-gray-300 bg-white" aria-hidden="true" />{t("Libre")}</li>
        <li className="flex items-center gap-1.5"><span className="size-3.5 rounded border border-stone-300 bg-stone-200" aria-hidden="true" />{t("Indisponible")}</li>
        <li className="flex items-center gap-1.5"><span className="size-3.5 rounded bg-orange-800" aria-hidden="true" />{t("Votre choix")}</li>
        {isolatedDays && isolatedDays.size > 0 && (
          <li className="flex items-center gap-1.5"><span className="size-3.5 rounded border border-emerald-300 bg-emerald-50" aria-hidden="true" />{getIsolatedNightText(locale, "legend")}</li>
        )}
      </ul>
    </div>
  );
}
