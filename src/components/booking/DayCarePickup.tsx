"use client";

import { useEffect, useId } from "react";
import { Clock3, MoonStar, TriangleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { buildDateRange, dateKeyToLocalDate, getTodayDateKey, isCompleteDateKey } from "@/lib/booking-dates";
import { BOOKING_DATE_LOCALES, formatBookingAmount, formatClockTime, labelColon } from "@/lib/booking-locale-format";
import {
  DAY_CARE_DROP_OFF_PRESETS,
  getBoardingNightPrice,
  getDayCareDayPrice,
  getDayCareFromPrice,
  getDayCareLatePrice,
  PARK_DAY_END_TIME,
  type DayCarePickupChoice,
  type DayCarePricingPet,
} from "@/lib/day-care-pickup";
import { planParkPickup } from "@/lib/park-hours";
import { useParkHours } from "@/components/booking/useParkHours";

type Props = {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  pets: DayCarePricingPet[];
  pickupChoice?: DayCarePickupChoice;
  onTimesChange: (startTime: string, endTime: string) => void;
  onPickupChange: (choice: DayCarePickupChoice | undefined) => void;
};

/**
 * Heure de dépôt et heure de reprise de la garderie (maquettes G1 et G2) :
 * rien n'est coché à l'arrivée, chaque choix montre son prix, qui suit l'heure
 * de dépôt. « Jusqu'à la fermeture du parc » dépend des horaires des parcs ;
 * sans réponse de la source, ce choix disparaît sans message.
 */
export function DayCarePickup({ startDate, endDate, startTime, endTime, pets, pickupChoice, onTimesChange, onPickupChange }: Props) {
  const { t, locale } = useLanguage();
  const groupName = useId();
  const dates = isCompleteDateKey(startDate) ? buildDateRange(startDate, endDate || startDate) : [];
  const response = useParkHours(dates);
  const plan = dates.length === 0 ? null : planParkPickup(dates, response);
  const parkPickupTime = plan?.kind === "OK" ? plan.pickupTime : null;
  const multiDay = dates.length > 1;

  // « Fermeture » cochée : la reprise suit la fermeture des dates choisies ;
  // si elle n'est plus calculable, le choix est décoché.
  const planKind = plan?.kind;
  useEffect(() => {
    if (pickupChoice !== "PARK_CLOSING" || planKind === "LOADING") return;
    if (!parkPickupTime) onPickupChange(undefined);
    else if (endTime !== parkPickupTime) onTimesChange(startTime, parkPickupTime);
  }, [pickupChoice, planKind, parkPickupTime, endTime, startTime, onTimesChange, onPickupChange]);

  const clock = (time: string) => formatClockTime(time, locale);
  const amount = (value: number) => formatBookingAmount(value, locale, true);
  const formatDay = (date: string, short = false) => dateKeyToLocalDate(date).toLocaleDateString(
    BOOKING_DATE_LOCALES[locale],
    short ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "long", day: "numeric", month: "long" }
  );
  const closingLabel = (closing: { closingTime: string; closingMinutes: number }) =>
    closing.closingMinutes >= 24 * 60 ? `${clock(closing.closingTime)} ${t("le lendemain")}` : clock(closing.closingTime);

  const priceDate = dates[0] || getTodayDateKey();
  const unit = pets.length === 1 ? t(pets[0].species === "CAT" ? "chat" : "chien") : `${pets.length} ${t("animaux")}`;
  const parkDayPrice = getDayCareDayPrice(pets, priceDate, startTime, PARK_DAY_END_TIME);
  const closingPrice = parkPickupTime ? getDayCareDayPrice(pets, priceDate, startTime, parkPickupTime) : getDayCareLatePrice(pets, priceDate, startTime);
  const customPrice = getDayCareDayPrice(pets, priceDate, startTime, endTime);
  const fromPrice = getDayCareFromPrice(pets, priceDate);

  const closingReason = !plan
    ? t("Choisissez d'abord une date")
    : plan.kind === "LOADING"
      ? t("Recherche de l'horaire du parc…")
      : plan.kind === "UNKNOWN"
        ? t(multiDay ? "Pas encore possible pour ces dates" : "Pas encore possible pour cette date")
        : plan.kind === "AFTER_MIDNIGHT"
          ? t("La reprise passerait minuit")
          : null;

  const options: {
    choice: DayCarePickupChoice;
    title: string;
    detail: string;
    price: string;
    disabled: boolean;
    hidden?: boolean;
  }[] = [
    {
      choice: "PARK_DAY",
      title: `${t("Journée au parc, jusqu'à")} ${clock(PARK_DAY_END_TIME)}`,
      detail: `${t("Reprise avant")} ${clock(PARK_DAY_END_TIME)}`,
      price: parkDayPrice > 0 ? amount(parkDayPrice) : "",
      disabled: parkDayPrice <= 0,
    },
    {
      choice: "PARK_CLOSING",
      title: t("Jusqu'à la fermeture du parc"),
      detail: parkPickupTime ? `${t("Reprise à")} ${clock(parkPickupTime)}` : closingReason || "",
      price: closingPrice > 0 ? amount(closingPrice) : "",
      disabled: !parkPickupTime || closingPrice <= 0,
      // Source muette : aucune suggestion, sans message d'erreur.
      hidden: plan?.kind === "UNAVAILABLE",
    },
    {
      choice: "CUSTOM",
      title: t("Autre heure"),
      detail: t("Vous choisissez l'heure"),
      price: pickupChoice === "CUSTOM" && customPrice > 0 ? amount(customPrice) : `${t("dès")} ${amount(fromPrice)}`,
      disabled: false,
    },
  ];

  const select = (choice: DayCarePickupChoice) => {
    if (choice === "PARK_DAY") onTimesChange(startTime, PARK_DAY_END_TIME);
    if (choice === "PARK_CLOSING" && parkPickupTime) onTimesChange(startTime, parkPickupTime);
    onPickupChange(choice);
  };

  const selectedOption = options.find((option) => option.choice === pickupChoice && !option.hidden);
  const showParkInfo = plan && (plan.kind === "OK" || plan.kind === "AFTER_MIDNIGHT");
  const latest = plan && (plan.kind === "OK" || plan.kind === "AFTER_MIDNIGHT") ? plan.latest : null;
  const customBeforeClosing = plan?.kind === "OK" && pickupChoice === "CUSTOM" && customPrice > 0 && endTime < plan.latest.closingTime;
  const boardingPrice = pets.length === 1 ? getBoardingNightPrice(pets, priceDate, startTime) : 0;
  const announcement = selectedOption && pickupChoice
    ? `${selectedOption.title}. ${pickupChoice === "CUSTOM" ? `${t("Reprise à")} ${clock(endTime)}` : selectedOption.detail}. ${selectedOption.price} ${unit}.`
    : "";

  return (
    <div className="space-y-5">
      <div>
        <Label htmlFor="day-care-start-time">{t("Heure de dépôt")}</Label>
        <Input id="day-care-start-time" type="time" className="mt-1 min-h-12 bg-white" value={startTime} onChange={(event) => onTimesChange(event.target.value, endTime)} />
        <div className="mt-2 grid gap-2">
          {DAY_CARE_DROP_OFF_PRESETS.map((preset) => {
            const selected = pickupChoice === "CUSTOM" && startTime === preset.startTime && endTime === preset.endTime;
            const price = getDayCareDayPrice(pets, priceDate, preset.startTime, preset.endTime);
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={selected}
                onClick={() => { onTimesChange(preset.startTime, preset.endTime); onPickupChange("CUSTOM"); }}
                className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${selected ? "border-orange-700 bg-orange-50 text-orange-950" : "border-gray-200 bg-white text-gray-800 hover:border-orange-300"}`}
              >
                <span><span className="font-semibold">{t(preset.label)}</span> <span className="whitespace-nowrap text-gray-600">{clock(preset.startTime)} → {clock(preset.endTime)}</span></span>
                {price > 0 && <span className="whitespace-nowrap font-bold text-gray-950">{amount(price)}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {plan?.kind === "UNKNOWN" && (
        <p className="flex gap-2 rounded-xl bg-stone-100 px-4 py-3 text-sm text-gray-800">
          <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t(multiDay ? "Les horaires du parc ne sont pas encore connus pour ces dates." : "Les horaires du parc ne sont pas encore connus pour cette date.")}</span>
        </p>
      )}

      {showParkInfo && (
        <div className="space-y-2">
          <div className="flex gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-orange-700" aria-hidden="true" />
            <div>
              {multiDay ? (
                <>
                  <p className="font-bold">{t("Fermeture du parc")}</p>
                  <ul className="mt-1 space-y-0.5">
                    {plan.closings.map((closing) => (
                      <li key={closing.date} className="flex justify-between gap-3"><span>{formatDay(closing.date, true)}</span><strong>{closingLabel(closing)}</strong></li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="font-bold">{t("Fermeture du parc le")} {formatDay(plan.closings[0].date)}{labelColon(locale)} {closingLabel(plan.closings[0])}</p>
              )}
              <p className="mt-1 text-gray-600">{t("Horaires indicatifs, source non officielle. Ils peuvent changer.")}</p>
              {/* Crédit exigé par les conditions de la source (themeparks.wiki/terms). */}
              <p className="mt-1 text-xs text-gray-600"><a href="https://themeparks.wiki/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Powered by ThemeParks.wiki</a></p>
              {multiDay && plan.kind === "OK" && <p className="mt-2 text-gray-900">{t("Une seule heure de reprise pour toutes les journées : elle est calculée sur la fermeture la plus tardive des jours choisis.")}</p>}
            </div>
          </div>
          <p className="text-xs leading-5 text-gray-600">{t("La Patte Dorée est un service indépendant, non affilié à Disneyland Paris.")}</p>
        </div>
      )}

      <fieldset className="space-y-2" aria-describedby={`${groupName}-help`}>
        <legend className="mb-2 text-sm font-semibold text-gray-950">{t("Heure de reprise")}</legend>
        {options.filter((option) => !option.hidden).map((option) => {
          const checked = pickupChoice === option.choice;
          return (
            <label
              key={option.choice}
              className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2.5 transition ${option.disabled
                ? "cursor-not-allowed border-dashed border-gray-300 bg-stone-50 text-gray-500"
                : checked
                  ? "cursor-pointer border-orange-700 bg-orange-50 ring-1 ring-orange-700"
                  : "cursor-pointer border-gray-200 bg-white hover:border-orange-300"}`}
            >
              <input
                type="radio"
                name={groupName}
                value={option.choice}
                checked={checked}
                disabled={option.disabled}
                onChange={() => select(option.choice)}
                className="size-5 shrink-0 accent-orange-700"
              />
              <span className="min-w-0 flex-1">
                <span className={`block text-[15px] font-bold leading-5 ${option.disabled ? "text-gray-700" : "text-gray-950"}`}>{option.title}</span>
                <span className="mt-0.5 block text-[13px] leading-5 text-gray-600">{option.detail}</span>
              </span>
              {option.price && (
                <span className="shrink-0 text-right">
                  <span className={`block whitespace-nowrap text-[15px] font-bold ${option.disabled ? "text-gray-700" : "text-gray-950"}`}>{option.price}</span>
                  <span className="block text-xs text-gray-600">{unit}</span>
                </span>
              )}
            </label>
          );
        })}
      </fieldset>

      {pickupChoice === "PARK_CLOSING" && plan?.kind === "OK" && (
        <p className="rounded-xl bg-stone-100 px-4 py-3 text-sm leading-6 text-gray-800">
          <strong>{t("Reprise à")} {clock(plan.pickupTime)}.</strong>{" "}
          {t("Fermeture à")} {clock(plan.latest.closingTime)}{multiDay ? ` (${formatDay(plan.latest.date, true)})` : ""}.{" "}
          {t("Comptez 45 minutes pour sortir du parc, arrondies à la demi-heure suivante.")}{" "}
          {t("Mégane vous attend jusqu'à 15 minutes après cette heure. Au-delà, prévenez-la par téléphone.")}
        </p>
      )}

      {plan?.kind === "AFTER_MIDNIGHT" && (
        <p className="flex gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
          <MoonStar className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {boardingPrice > 0
              ? <>{t("La garderie se termine avant minuit. Pour rester plus tard, choisissez l'hébergement :")} <strong>{amount(boardingPrice)}</strong>, {t("nuit incluse.")}</>
              : t("La garderie se termine avant minuit. Pour rester plus tard, choisissez l'hébergement (un seul animal par nuit).")}
          </span>
        </p>
      )}

      {pickupChoice === "CUSTOM" && (
        <div className="space-y-3">
          <div>
            <Label htmlFor="day-care-end-time">{t("Reprise à")}</Label>
            <Input id="day-care-end-time" type="time" className="mt-1 min-h-12 bg-white" value={endTime} onChange={(event) => onTimesChange(startTime, event.target.value)} />
          </div>
          {customBeforeClosing && latest && (
            <p className="flex gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
              <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>{t(multiDay ? "Le parc ferme au plus tard à" : "Le parc ferme à")} {clock(latest.closingTime)} {t(multiDay ? "sur ces journées." : "ce jour-là.")}</strong>{" "}
                {t("Si vous restez jusqu'à la fermeture, choisissez « Jusqu'à la fermeture du parc ».")}
              </span>
            </p>
          )}
        </div>
      )}

      <div id={`${groupName}-help`} className="space-y-1 text-xs leading-5 text-gray-600">
        <p>{t("Après un spectacle, comptez 30 à 45 minutes de plus pour sortir du parc. Retrait possible jusqu'à l'heure choisie, 15 minutes de tolérance ensuite.")}</p>
        {!pickupChoice && (
          <p className="flex gap-1 font-semibold text-gray-800"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{t("Choisissez une heure de reprise pour continuer.")}</p>
        )}
      </div>
      <p className="sr-only" aria-live="polite">{announcement}</p>
    </div>
  );
}
