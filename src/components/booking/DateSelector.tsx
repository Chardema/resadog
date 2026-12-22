"use client";

import { useState } from "react";
import { AlertCircle, CalendarDays, CheckCircle2, MoonStar, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import {
  calculateSameDayDurationMinutes,
  calculateServiceDurationMinutes,
  DOG_CARE_PERIOD_MINUTES,
  EXTENDED_DAY_CARE_NOTICE,
  getHouseSittingDurationTier,
  isExtendedDayCareDuration,
} from "@/lib/pricing";
import { formatDailyDuration, formatLetterDate, formatStayMoment, formatTunnelDate } from "@/lib/booking-locale-format";
import { DayCarePickup } from "@/components/booking/DayCarePickup";
import type { DayCarePickupChoice, DayCarePricingPet } from "@/lib/day-care-pickup";
import {
  addCalendarDays,
  buildDateRange,
  dateKeyToLocalDate,
  getCalendarDayDifference,
  getInclusiveCalendarDayCount,
  getNextWeekendRange,
  getTodayDateKey,
  isPositiveSameDayTimeRange,
} from "@/lib/booking-dates";
import { isValidStay, resolveStayEnd, type CalendarRules } from "@/lib/calendar-grid";
import { AvailabilityCalendar } from "./AvailabilityCalendar";
import { usePublicAvailability } from "./usePublicAvailability";
import { useIsolatedNightEnabled } from "@/components/nuit-isolee/IsolatedNightFlag";
import { getIsolatedNightDays } from "@/lib/nuit-isolee";
import { isPublicCalendarServiceType } from "@/lib/public-calendar";
import { AvailabilityAlertOffer } from "@/components/alerte/AvailabilityAlertOffer";
import { useAvailabilityAlertEnabled } from "@/components/alerte/AvailabilityAlertFlag";
import { alertSpeciesForPets } from "@/lib/availability-alert-texts";
import { boardingDefaultTime, defaultVisitDuration, defaultVisitTime, isHourlyService, localeCodes, sortVisitSlots } from "./bookingShared";
import type { DateConfig, VisitSlot } from "./types";
export const DateSelector = ({ config, onChange, serviceType, pricingPets = [], dayCarePickup, onDayCarePickupChange, onAwaitingEndChange, keepDuration }: {
  config: DateConfig;
  onChange: (c: DateConfig) => void;
  serviceType: string;
  // Garderie : animaux pour le prix de chaque choix, et heure de reprise choisie.
  pricingPets?: DayCarePricingPet[];
  dayCarePickup?: DayCarePickupChoice;
  onDayCarePickupChange?: (choice: DayCarePickupChoice | undefined) => void;
  // Calendrier : départ encore attendu après le clic d'arrivée.
  onAwaitingEndChange?: (awaitingEnd: boolean) => void;
  // Reprise d'une garde : durée remplie d'office au 1er toucher du calendrier.
  keepDuration?: number;
}) => {
  const { t, locale } = useLanguage();
  const today = getTodayDateKey();
  const tomorrow = addCalendarDays(today, 1);
  const weekend = getNextWeekendRange(today);
  const localeCode = localeCodes[locale];
  const isHourly = isHourlyService(serviceType);
  const isHouseSitting = serviceType === "HOUSE_SITTING";
  const [batchStartDate, setBatchStartDate] = useState("");
  const [batchEndDate, setBatchEndDate] = useState("");
  const [batchVisitsPerDay, setBatchVisitsPerDay] = useState(1);
  const [batchDuration, setBatchDuration] = useState(defaultVisitDuration());
  const [batchTimes, setBatchTimes] = useState<string[]>([defaultVisitTime, "13:00", "18:00"]);
  // Calendrier des dates libres (garderie, hébergement, garde à domicile) : chargé
  // côté navigateur. S'il ne répond pas, la saisie des dates reste celle d'avant.
  const calendarEligible = isPublicCalendarServiceType(serviceType);
  const availability = usePublicAvailability(serviceType);
  const calendarOn = calendarEligible && availability.status !== "unavailable";
  // Nuit isolée (réglage serveur) : repère sur les nuits concernées, hébergement seulement.
  const isolatedNightEnabled = useIsolatedNightEnabled();
  const isolatedDays = isolatedNightEnabled && serviceType === "BOARDING" && availability.status === "ready"
    ? new Set(getIsolatedNightDays({ unavailable: availability.unavailable, noDeparture: availability.noDeparture, now: new Date(), startTime: config.startTime }))
    : undefined;
  // Alerte de disponibilité (réglage serveur) : période refusée car complète.
  const alertEnabled = useAvailabilityAlertEnabled();
  const [fullRange, setFullRange] = useState<{ serviceType: string; start: string; end: string } | null>(null);
  const shownFullRange = alertEnabled && fullRange?.serviceType === serviceType ? fullRange : null;
  const renderCalendar = (mode: "nights" | "days", onSelect: (startDate: string, endDate: string) => void) =>
    calendarEligible ? (
      <>
        <AvailabilityCalendar
          availability={availability}
          mode={mode}
          startDate={config.startDate}
          endDate={config.endDate}
          today={today}
          onSelect={alertEnabled ? (startDate, endDate) => { setFullRange(null); onSelect(startDate, endDate); } : onSelect}
          onAwaitingEndChange={onAwaitingEndChange}
          keepDuration={keepDuration}
          onFullRange={alertEnabled ? (start, end) => setFullRange({ serviceType, start, end }) : undefined}
          isolatedDays={isolatedDays}
        />
        {shownFullRange && isPublicCalendarServiceType(serviceType) && (
          <AvailabilityAlertOffer
            key={`${shownFullRange.start}:${shownFullRange.end}`}
            serviceType={serviceType}
            species={alertSpeciesForPets(pricingPets)}
            startDate={shownFullRange.start}
            endDate={shownFullRange.end}
          />
        )}
      </>
    ) : null;

  const formatDate = (dateKey: string, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
    formatLetterDate(dateKeyToLocalDate(dateKey), localeCode, options);

  const shortcutClass = (selected: boolean) =>
    `min-h-11 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${selected
      ? "border-orange-500 bg-orange-50 text-orange-900 shadow-sm"
      : "border-gray-200 bg-white text-gray-700 hover:border-orange-300 hover:bg-orange-50/50"} disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-gray-200 disabled:hover:bg-white`;

  // Boutons de durée : nombre au-dessus de l'unité, l'unité passe à la ligne
  // dans le bouton. L'espace entre les deux garde le nom lu « 2 journées ».
  const durationClass = (selected: boolean) =>
    cn(shortcutClass(selected), "flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-center");
  const renderDuration = (count: number, unit: string) => (
    <>
      <span className="text-base font-bold leading-none">{count}</span>{" "}
      <span className="block text-xs font-semibold leading-tight">
        {/* « 24 h », « 24 Std. », « 24-hour » d'un seul tenant. */}
        {unit.split(/(24[\s-]\S+)/).map((part, index) => index % 2 ? <span key={index} className="whitespace-nowrap">{part}</span> : part)}
      </span>
    </>
  );

  const renderDateShortcuts = (selectedDate: string, setDate: (date: string) => void, setWeekendRange?: () => void, isDisabled?: (date: string, weekend: boolean) => boolean) => (
    // Sous 640 px, les boutons passent à la ligne au lieu de rogner « Aujourd’hui » ou « Dieses Wochenende ».
    <div className="flex flex-wrap gap-2 sm:grid sm:grid-cols-3 [&>button]:grow" aria-label={t("Dates rapides")}>
      <button type="button" className={shortcutClass(selectedDate === today)} aria-pressed={selectedDate === today} disabled={isDisabled?.(today, false)} onClick={() => setDate(today)}>
        <span className="block">{t("Aujourd’hui")}</span>
        <span className="block text-xs font-normal text-gray-500">{formatDate(today, { day: "numeric", month: "short" })}</span>
      </button>
      <button type="button" className={shortcutClass(selectedDate === tomorrow)} aria-pressed={selectedDate === tomorrow} disabled={isDisabled?.(tomorrow, false)} onClick={() => setDate(tomorrow)}>
        <span className="block">{t("Demain")}</span>
        <span className="block text-xs font-normal text-gray-500">{formatDate(tomorrow, { day: "numeric", month: "short" })}</span>
      </button>
      <button type="button" className={shortcutClass(selectedDate === weekend.startDate && selectedDate !== today && selectedDate !== tomorrow)} aria-pressed={selectedDate === weekend.startDate && selectedDate !== today && selectedDate !== tomorrow} disabled={isDisabled?.(weekend.startDate, true)} onClick={() => {
        if (setWeekendRange) setWeekendRange();
        else setDate(weekend.startDate);
      }}>
        <span className="block">{t("Ce week-end")}</span>
        <span className="block text-xs font-normal text-gray-500">{formatDate(weekend.startDate, { day: "numeric", month: "short" })}</span>
      </button>
    </div>
  );

  const selectedSlotItems = config.visitSlots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.date)
    .sort((a, b) => `${a.slot.date}T${a.slot.startTime}`.localeCompare(`${b.slot.date}T${b.slot.startTime}`));
  const selectedDateCount = new Set(selectedSlotItems.map(({ slot }) => slot.date)).size;
  const groupedSlots = selectedSlotItems.reduce<Record<string, typeof selectedSlotItems>>((acc, item) => {
    acc[item.slot.date] = acc[item.slot.date] || [];
    acc[item.slot.date].push(item);
    return acc;
  }, {});

  const normalizeVisitSlots = (slots: VisitSlot[]) => {
    const byKey = new Map<string, VisitSlot>();
    slots.filter((slot) => slot.date).forEach((slot) => byKey.set(`${slot.date}-${slot.startTime}`, slot));
    return sortVisitSlots([...byKey.values()]);
  };
  const updateVisitSlot = (index: number, changes: Partial<VisitSlot>) => onChange({
    ...config,
    visitSlots: config.visitSlots.map((slot, slotIndex) => slotIndex === index ? { ...slot, ...changes } : slot),
  });
  const removeVisitSlot = (index: number) => onChange({ ...config, visitSlots: config.visitSlots.filter((_, slotIndex) => slotIndex !== index) });
  const addSingleSlot = (date?: string) => {
    const slotDate = date || batchStartDate || today;
    onChange({
      ...config,
      startDate: config.startDate || slotDate,
      endDate: slotDate > config.endDate ? slotDate : (config.endDate || slotDate),
      visitSlots: normalizeVisitSlots([...config.visitSlots, { date: slotDate, startTime: batchTimes[0] || defaultVisitTime, duration: batchDuration }]),
    });
  };
  const addRangeSlots = () => {
    const endDate = batchEndDate || batchStartDate;
    const dates = buildDateRange(batchStartDate, endDate);
    if (dates.length === 0) return;
    const newSlots = dates.flatMap((date) => Array.from({ length: batchVisitsPerDay }, (_, index) => ({
      date,
      startTime: batchTimes[index] || defaultVisitTime,
      duration: batchDuration,
    })));
    onChange({
      ...config,
      startDate: config.startDate && config.startDate < batchStartDate ? config.startDate : batchStartDate,
      endDate: config.endDate && config.endDate > endDate ? config.endDate : endDate,
      visitSlots: normalizeVisitSlots([...config.visitSlots, ...newSlots]),
    });
  };
  const batchDayCount = getInclusiveCalendarDayCount(batchStartDate, batchEndDate || batchStartDate);
  const batchSlotCount = batchDayCount * batchVisitsPerDay;

  if (isHourly) {
    const quickPresets = [
      { label: "1 passage", helper: "Matin", visits: 1, times: ["09:00"] },
      { label: "2 passages", helper: "Matin et midi", visits: 2, times: ["09:00", "13:00"] },
      { label: "3 passages", helper: "Matin, midi et soir", visits: 3, times: ["09:00", "13:00", "18:00"] },
    ];
    const setBatchDate = (date: string) => {
      setBatchStartDate(date);
      setBatchEndDate(date);
    };
    return (
      <div data-no-translate className="space-y-5">
        <section className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><Sparkles className="size-5" /></div>
            <div>
              <h3 className="font-bold text-gray-950">{t("Composer le planning")}</h3>
              <p className="mt-1 text-sm leading-5 text-gray-500">{t("Ajoutez un jour ponctuel ou plusieurs jours d’un coup. Vous pourrez ensuite ajuster chaque passage.")}</p>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block">{t("Choisir rapidement")}</Label>
              {renderDateShortcuts(batchStartDate, setBatchDate, () => {
                setBatchStartDate(weekend.startDate);
                setBatchEndDate(weekend.endDate);
              })}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="batch-start-date">{t("Date de début")}</Label>
                <Input id="batch-start-date" type="date" min={today} className="min-w-0 bg-white" value={batchStartDate} onChange={(event) => {
                  setBatchStartDate(event.target.value);
                  if (!batchEndDate || batchEndDate < event.target.value) setBatchEndDate(event.target.value);
                }} />
              </div>
              <div>
                <Label htmlFor="batch-end-date">{t("Date de fin")}</Label>
                <Input id="batch-end-date" type="date" min={batchStartDate || today} className="min-w-0 bg-white" value={batchEndDate} onChange={(event) => setBatchEndDate(event.target.value)} />
              </div>
            </div>
            <div>
              <Label className="mb-2 block">{t("Rythme souhaité")}</Label>
              <div className="grid gap-2 sm:grid-cols-3">
                {quickPresets.map((preset) => (
                  <button key={preset.label} type="button" aria-pressed={batchVisitsPerDay === preset.visits} onClick={() => {
                    setBatchVisitsPerDay(preset.visits);
                    setBatchTimes((times) => times.map((time, index) => preset.times[index] || time));
                  }} className={shortcutClass(batchVisitsPerDay === preset.visits)}>
                    <span className="block">{t(preset.label)}</span>
                    <span className="mt-0.5 block text-xs font-normal text-gray-500">{t(preset.helper)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="batch-duration">{t("Durée de chaque passage")}</Label>
                <select id="batch-duration" className="h-11 w-full rounded-md border border-gray-200 bg-white px-3 text-sm" value={batchDuration} onChange={(event) => setBatchDuration(Number(event.target.value))}>
                  <option value={30}>30 min</option><option value={60}>1 h</option><option value={90}>1 h 30</option><option value={120}>2 h</option>
                </select>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {Array.from({ length: batchVisitsPerDay }, (_, index) => (
                  <div key={index} className={batchVisitsPerDay === 1 ? "sm:col-span-3" : ""}>
                    <Label htmlFor={`batch-time-${index}`}>{batchVisitsPerDay === 1 ? t("Heure") : `${index + 1}`}</Label>
                    <Input id={`batch-time-${index}`} type="time" className="min-w-0 bg-white" value={batchTimes[index] || defaultVisitTime} onChange={(event) => setBatchTimes((times) => {
                      const next = [...times]; next[index] = event.target.value; return next;
                    })} />
                  </div>
                ))}
              </div>
            </div>
            {batchSlotCount > 0 && (
              <p className="rounded-xl bg-orange-50 px-3 py-2 text-center text-sm font-medium text-orange-900">
                {batchSlotCount} {t(batchSlotCount > 1 ? "passages prêts à être ajoutés" : "passage prêt à être ajouté")} · {batchDayCount} {t(batchDayCount > 1 ? "jours" : "jour")}
              </p>
            )}
            <Button type="button" className="h-12 w-full rounded-xl bg-orange-800 font-bold hover:bg-orange-900" onClick={addRangeSlots} disabled={!batchStartDate || batchDayCount === 0}>
              <Plus className="mr-2 size-4" />{t(config.visitSlots.length > 0 ? "Ajouter au planning" : "Créer le planning")}
            </Button>
          </div>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="font-bold text-gray-950">{t("Planning sélectionné")}</h3>
              <p className="mt-1 text-xs text-gray-500">
                {selectedSlotItems.length > 0
                  ? `${selectedSlotItems.length} ${t(selectedSlotItems.length > 1 ? "passages" : "passage")} · ${selectedDateCount} ${t(selectedDateCount > 1 ? "jours" : "jour")}`
                  : t("Aucun passage ajouté pour le moment.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => addSingleSlot()}><Plus className="mr-1 size-4" />{t("Passage")}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ ...config, startDate: "", endDate: "", visitSlots: [] })} disabled={selectedSlotItems.length === 0}><RotateCcw className="mr-1 size-4" />{t("Vider")}</Button>
            </div>
          </div>
          {selectedSlotItems.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-gray-300 bg-gray-50 p-5 text-center text-sm text-gray-600">{t("Choisissez une date et ajoutez-la au planning.")}</div>
          ) : (
            <div className="mt-4 space-y-3">
              {Object.entries(groupedSlots).map(([date, items]) => (
                <div key={date} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p data-no-translate className="font-bold text-gray-950">{formatTunnelDate(date, locale)}</p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => addSingleSlot(date)} aria-label={t("Ajouter un passage ce jour")}><Plus className="size-4" /></Button>
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2 sm:gap-2">
                    {items.map(({ slot, index }) => (
                      <div key={`${slot.date}-${slot.startTime}-${index}`} className="grid grid-cols-[minmax(0,1fr)_40px] gap-2 sm:grid-cols-[1fr_1fr_40px]">
                        {/* Sous 640 px : heure puis durée l'une sous l'autre, bouton à droite de l'heure. */}
                        <Input type="time" aria-label={t("Heure du passage")} className="w-full min-w-0 bg-white px-2 sm:min-w-auto" value={slot.startTime} onChange={(event) => updateVisitSlot(index, { startTime: event.target.value })} />
                        <select aria-label={t("Durée du passage")} className="col-span-2 row-start-2 h-10 w-full min-w-0 rounded-md border border-gray-200 bg-white px-2 text-sm sm:col-span-1 sm:row-start-auto sm:w-auto sm:min-w-auto" value={slot.duration} onChange={(event) => updateVisitSlot(index, { duration: Number(event.target.value) })}>
                          <option value={30}>30 min</option><option value={60}>1 h</option><option value={90}>1 h 30</option><option value={120}>2 h</option>
                        </select>
                        <Button type="button" variant="outline" size="icon" className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto" onClick={() => removeVisitSlot(index)} aria-label={t("Supprimer ce passage")}><Trash2 className="size-4" /></Button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  if (isHouseSitting) {
    const dayCount = getInclusiveCalendarDayCount(config.startDate, config.endDate);
    const dailyDurationMinutes = calculateSameDayDurationMinutes(config);
    const durationTier = getHouseSittingDurationTier(dailyDurationMinutes);
    const datesValid = dayCount > 0;
    const timeRangeValid = isPositiveSameDayTimeRange(config.startTime, config.endTime);
    const schedulePresets = [
      { label: "Demi-journée", helper: "08:00–13:00", startTime: "08:00", endTime: "13:00" },
      { label: "Journée Disneyland", helper: "09:30–19:30", startTime: "09:30", endTime: "19:30" },
      { label: "Soirée au parc", helper: "18:00–22:30", startTime: "18:00", endTime: "22:30" },
      { label: "Disney + soirée", helper: "09:30–23:30", startTime: "09:30", endTime: "23:30" },
    ];
    const setHouseStartDate = (date: string) => onChange({
      ...config,
      startDate: date,
      endDate: !config.endDate || config.endDate < date ? date : config.endDate,
    });
    const setSingleHouseDate = (date: string) => onChange({ ...config, startDate: date, endDate: date });
    const setHouseDayCount = (days: number) => {
      const startDate = config.startDate || today;
      onChange({ ...config, startDate, endDate: addCalendarDays(startDate, days - 1) });
    };

    return (
      <div data-no-translate className="space-y-5">
        {/* Petit écran : pas de cadre ni de marge propre, comme la garderie. */}
        <section className="sm:rounded-2xl sm:border sm:border-orange-100 sm:bg-white sm:p-5 sm:shadow-sm">
          <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><CalendarDays className="size-5" /></div>
            <div>
              <h3 className="font-bold text-gray-950">{t("Planifier les journées de garde")}</h3>
              <p className="mt-1 text-sm text-gray-500">{t("Choisissez une ou plusieurs journées. Les mêmes horaires seront appliqués chaque jour, sans nuitée.")}</p>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <Label className="mb-2 block">{t("Dates rapides")}</Label>
              {renderDateShortcuts(config.startDate, setSingleHouseDate, () => onChange({ ...config, startDate: weekend.startDate, endDate: weekend.endDate }))}
            </div>
            <div>
              <Label className="mb-2 block">{t("Nombre de journées")}</Label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((days) => (
                  <button key={days} type="button" className={durationClass(dayCount === days)} aria-pressed={dayCount === days} onClick={() => setHouseDayCount(days)}>
                    {renderDuration(days, t(days > 1 ? "journées" : "journée"))}
                  </button>
                ))}
              </div>
            </div>
            {renderCalendar("days", (startDate, endDate) => onChange({ ...config, startDate, endDate }))}
            {!calendarOn && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="house-start-date">{t("Première journée")}</Label>
                <Input id="house-start-date" type="date" min={today} className="bg-white" value={config.startDate} onChange={(event) => setHouseStartDate(event.target.value)} />
              </div>
              <div>
                <Label htmlFor="house-end-date">{t("Dernière journée")}</Label>
                <Input id="house-end-date" type="date" min={config.startDate || today} className="bg-white" value={config.endDate} onChange={(event) => onChange({ ...config, endDate: event.target.value })} />
              </div>
            </div>
            )}
            <div>
              <Label className="mb-2 block">{t("Horaires pratiques")}</Label>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {schedulePresets.map((preset) => {
                  const selected = config.startTime === preset.startTime && config.endTime === preset.endTime;
                  return (
                    <button key={preset.label} type="button" aria-pressed={selected} className={`${shortcutClass(selected)} min-w-0 break-words`} onClick={() => onChange({ ...config, startTime: preset.startTime, endTime: preset.endTime })}>
                      <span className="block">{t(preset.label)}</span>
                      <span className="block text-xs font-normal text-gray-500">{preset.helper}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="house-start-time">{t("Début chaque jour")}</Label><Input id="house-start-time" type="time" className="bg-white" value={config.startTime} onChange={(event) => onChange({ ...config, startTime: event.target.value })} /></div>
              <div><Label htmlFor="house-end-time">{t("Fin chaque jour")}</Label><Input id="house-end-time" type="time" className="bg-white" value={config.endTime} onChange={(event) => onChange({ ...config, endTime: event.target.value })} /></div>
            </div>
          </div>
        </section>

        {datesValid && timeRangeValid && durationTier ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-2"><CheckCircle2 className="size-4 shrink-0" /><strong>{dayCount} {t(dayCount > 1 ? "journées sélectionnées" : "journée sélectionnée")}</strong></span>
              <span className="font-semibold">{formatDailyDuration(dailyDurationMinutes, locale)} {t("par jour")} · {t(durationTier.label)}</span>
            </div>
            <p data-no-translate className="mt-2"><span className="inline-block">{formatTunnelDate(config.startDate, locale)}{dayCount > 1 ? "\u00a0→" : ""}</span>{dayCount > 1 ? <> <span className="inline-block">{formatTunnelDate(config.endDate, locale)}</span></> : null} · {config.startTime}–{config.endTime}</p>
          </div>
        ) : (config.startDate || config.endDate) && !timeRangeValid ? (
          <div className="flex gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{t("La fin doit être après le début le même jour. Les créneaux de nuit ne sont pas acceptés.")}</span></div>
        ) : null}

        <div className="rounded-xl border border-orange-100 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          {t("Chaque date correspond à une garde en journée aux horaires choisis. Pour une présence pendant la nuit, choisissez l’hébergement.")}
        </div>
      </div>
    );
  }

  if (serviceType === "DAY_CARE") {
    const dayCount = getInclusiveCalendarDayCount(config.startDate, config.endDate);
    const durationMinutes = calculateSameDayDurationMinutes(config);
    const timeRangeValid = isPositiveSameDayTimeRange(config.startTime, config.endTime);
    const datesValid = dayCount > 0;
    const extendedDayCare = isExtendedDayCareDuration(durationMinutes);
    const setDayCareStartDate = (date: string) => onChange({
      ...config,
      startDate: date,
      endDate: !config.endDate || config.endDate < date ? date : config.endDate,
    });
    const setSingleDayCareDate = (date: string) => onChange({ ...config, startDate: date, endDate: date });
    const setDayCareDayCount = (days: number) => {
      const startDate = config.startDate || today;
      onChange({ ...config, startDate, endDate: addCalendarDays(startDate, days - 1) });
    };

    // Sans heure de reprise choisie, la fin 18 h par défaut n'est pas un choix du client.
    const pickupChosen = Boolean(dayCarePickup);

    return (
      <div data-no-translate className="space-y-5">
        {/* Petit écran : pas de cadre ni de marge propre, le contenu garde la largeur de l'écran. */}
        <section className="sm:rounded-2xl sm:border sm:border-orange-100 sm:bg-white sm:p-5 sm:shadow-sm">
          <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><CalendarDays className="size-5" /></div>
            <div><h3 className="font-bold text-gray-950">{t("Planifier les journées de garde")}</h3><p className="mt-1 text-sm text-gray-500">{t("Choisissez une ou plusieurs journées. Les mêmes horaires seront appliqués chaque jour, sans nuitée.")}</p></div>
          </div>
          <div className="space-y-5">
            {renderDateShortcuts(config.startDate, setSingleDayCareDate, () => onChange({ ...config, startDate: weekend.startDate, endDate: weekend.endDate }))}
            <div>
              <Label className="mb-2 block">{t("Nombre de journées")}</Label>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((days) => (
                  <button key={days} type="button" className={durationClass(dayCount === days)} aria-pressed={dayCount === days} onClick={() => setDayCareDayCount(days)}>
                    {renderDuration(days, t(days > 1 ? "journées" : "journée"))}
                  </button>
                ))}
              </div>
            </div>
            {renderCalendar("days", (startDate, endDate) => onChange({ ...config, startDate, endDate }))}
            {!calendarOn && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="day-care-start-date">{t("Première journée")}</Label>
                <Input id="day-care-start-date" type="date" className="bg-white" value={config.startDate} onChange={(event) => setDayCareStartDate(event.target.value)} min={today} />
              </div>
              <div>
                <Label htmlFor="day-care-end-date">{t("Dernière journée")}</Label>
                <Input id="day-care-end-date" type="date" className="bg-white" value={config.endDate} onChange={(event) => onChange({ ...config, endDate: event.target.value })} min={config.startDate || today} />
              </div>
            </div>
            )}
            <DayCarePickup
              startDate={config.startDate}
              endDate={config.endDate}
              startTime={config.startTime}
              endTime={config.endTime}
              pets={pricingPets}
              pickupChoice={dayCarePickup}
              onTimesChange={(startTime, endTime) => onChange({ ...config, startTime, endTime })}
              onPickupChange={(choice) => onDayCarePickupChange?.(choice)}
            />
          </div>
        </section>
        {datesValid && timeRangeValid ? (
          // Vert (succès) seulement une fois la reprise choisie ; avant, simple rappel neutre.
          <div className={`rounded-2xl border px-4 py-3 text-sm ${pickupChosen ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-gray-200 bg-white text-gray-800"}`}>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-2">{pickupChosen ? <CheckCircle2 className="size-4" /> : <CalendarDays className="size-4 text-gray-500" aria-hidden="true" />}<strong>{dayCount} {t(dayCount > 1 ? "journées sélectionnées" : "journée sélectionnée")}</strong></span>
              {pickupChosen && <span className="font-semibold">{formatDailyDuration(durationMinutes, locale)} {t("par jour")}</span>}
            </div>
            {pickupChosen && extendedDayCare && <p className="mt-2 flex gap-2 text-amber-900"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{t(EXTENDED_DAY_CARE_NOTICE)}</span></p>}
          </div>
        ) : (config.startDate || config.endDate) && !timeRangeValid && pickupChosen ? (
          <div className="flex gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{t("L’heure de fin doit être postérieure à l’heure de début.")}</span></div>
        ) : null}
        <div className="rounded-xl border border-orange-100 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          {t("Chaque date correspond à une garde en journée aux horaires choisis. Pour une présence pendant la nuit, choisissez l’hébergement.")}
        </div>
      </div>
    );
  }

  const stayDurationMinutes = calculateServiceDurationMinutes(config);
  const stayPeriods = stayDurationMinutes > 0
    ? Math.ceil(stayDurationMinutes / DOG_CARE_PERIOD_MINUTES)
    : 0;
  const stayValid = getCalendarDayDifference(config.startDate, config.endDate) > 0 && stayPeriods > 0;
  const hasPartialPeriod = stayDurationMinutes % DOG_CARE_PERIOD_MINUTES !== 0;
  // Calendrier chargé : raccourcis et durées suivent les mêmes règles que ses clics
  // (jour bloqué ni départ ni lendemain d'arrivée) ; sinon saisie libre comme avant.
  const stayRules: CalendarRules | null = calendarOn && availability.status === "ready"
    ? {
      mode: "nights",
      min: today > availability.from ? today : availability.from,
      max: availability.to,
      unavailable: availability.unavailable,
      noDeparture: availability.noDeparture,
    }
    : null;
  const boardingEndFor = (date: string) => stayRules
    ? resolveStayEnd(stayRules, date, config.endDate)
    : !config.endDate || config.endDate <= date ? addCalendarDays(date, 1) : config.endDate;
  const setBoardingStart = (date: string) => {
    const endDate = boardingEndFor(date);
    if (endDate) onChange({ ...config, startDate: date, endDate });
  };
  const isStayInvalid = (startDate: string, endDate: string) => stayRules !== null && !isValidStay(stayRules, startDate, endDate);
  const setStayLength = (periods: number) => {
    const startDate = config.startDate || today;
    const startTime = config.startTime || boardingDefaultTime;
    onChange({ ...config, startDate, endDate: addCalendarDays(startDate, periods), startTime, endTime: startTime });
  };
  return (
    <div data-no-translate className="space-y-5">
      {/* Petit écran : pas de cadre ni de marge propre, comme la garderie. */}
      <section className="sm:rounded-2xl sm:border sm:border-orange-100 sm:bg-white sm:p-5 sm:shadow-sm">
        <div className="mb-5 flex gap-3 border-b border-gray-100 pb-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700"><MoonStar className="size-5" /></div>
          <div><h3 className="font-bold text-gray-950">{t("Planifier le séjour")}</h3><p className="mt-1 text-sm text-gray-500">{t("Choisissez l’arrivée et le départ. Le tarif est calculé depuis l’heure d’arrivée, par période de 24 h commencée.")}</p></div>
        </div>
        <div className="space-y-5">
          <div><Label className="mb-2 block">{t("Arrivée rapide")}</Label>{renderDateShortcuts(
            config.startDate,
            setBoardingStart,
            () => onChange({ ...config, startDate: weekend.startDate, endDate: weekend.endDate, startTime: boardingDefaultTime, endTime: boardingDefaultTime }),
            (date, isWeekend) => isWeekend ? isStayInvalid(weekend.startDate, weekend.endDate) : boardingEndFor(date) === null,
          )}</div>
          <div>
            <Label className="mb-2 block">{t("Durée du séjour")}</Label>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 7].map((periods) => <button key={periods} type="button" className={durationClass(stayPeriods === periods && !hasPartialPeriod)} aria-pressed={stayPeriods === periods && !hasPartialPeriod} disabled={isStayInvalid(config.startDate || today, addCalendarDays(config.startDate || today, periods))} onClick={() => setStayLength(periods)}>{renderDuration(periods, t(periods > 1 ? "périodes de 24 h" : "période de 24 h"))}</button>)}
            </div>
          </div>
          {renderCalendar("nights", (startDate, endDate) => onChange({
            ...config,
            startDate,
            endDate,
            startTime: config.startTime || boardingDefaultTime,
            endTime: config.endTime || config.startTime || boardingDefaultTime,
          }))}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              {calendarOn ? <p className="text-sm font-medium text-gray-900">{t("Arrivée")} <span data-no-translate className="font-bold">{config.startDate ? formatDate(config.startDate) : ""}</span></p> : <Label htmlFor="boarding-start-date">{t("Arrivée")}</Label>}
              {!calendarOn && <Input id="boarding-start-date" type="date" className="mt-1 bg-white" value={config.startDate} onChange={(event) => setBoardingStart(event.target.value)} min={today} />}
              <Label htmlFor="boarding-start-time" className="mt-3">{t("Heure d’arrivée")}</Label>
              <Input id="boarding-start-time" type="time" className="mt-1 bg-white" value={config.startTime} onChange={(event) => onChange({ ...config, startTime: event.target.value })} />
            </div>
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
              {calendarOn ? <p className="text-sm font-medium text-gray-900">{t("Départ")} <span data-no-translate className="font-bold">{config.endDate ? formatDate(config.endDate) : ""}</span></p> : <Label htmlFor="boarding-end-date">{t("Départ")}</Label>}
              {!calendarOn && <Input id="boarding-end-date" type="date" className="mt-1 bg-white" value={config.endDate} onChange={(event) => onChange({ ...config, endDate: event.target.value })} min={config.startDate ? addCalendarDays(config.startDate, 1) : tomorrow} />}
              <Label htmlFor="boarding-end-time" className="mt-3">{t("Heure de départ")}</Label>
              <Input id="boarding-end-time" type="time" className="mt-1 bg-white" value={config.endTime} onChange={(event) => onChange({ ...config, endTime: event.target.value })} />
            </div>
          </div>
        </div>
      </section>
      {stayValid && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-950">
          <div className="flex items-center gap-2 text-sm font-bold"><CheckCircle2 className="size-4" />{stayPeriods} {t(stayPeriods > 1 ? "périodes de 24 h facturées" : "période de 24 h facturée")}</div>
          <p data-no-translate className="mt-1 text-sm"><span className="inline-block">{formatStayMoment(config.startDate, config.startTime, locale)}{"\u00a0→"}</span> <span className="inline-block">{formatStayMoment(config.endDate, config.endTime, locale)}</span></p>
          <p className="mt-1 text-xs text-emerald-800">{formatDailyDuration(stayDurationMinutes, locale)} · {hasPartialPeriod ? t("La dernière période est entamée et facturée en entier.") : t("Durée exacte, sans dépassement.")}</p>
        </div>
      )}
    </div>
  );
};
