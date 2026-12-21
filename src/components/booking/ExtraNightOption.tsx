"use client";

import { useEffect, useMemo, useState } from "react";
import { Moon, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatClockTime } from "@/lib/booking-locale-format";
import { previewTunnelExtraNight, type ExtraNightPet, type TunnelExtraNightPreview } from "@/lib/extra-night";
import type { ExtraNightSide } from "@/lib/pricing";
import {
  extraNightPrice,
  extraNightText,
  formatExtraNightDay,
  formatNightDates,
  type ExtraNightTextKey,
} from "@/lib/extra-night-texts";

// Tunnel (planche 18, écrans 1 à 3) : une nuit de plus juste avant ou après
// la garde, côté libre seulement. L'ajout prolonge les dates du formulaire,
// le retrait les rend ; le serveur recalcule tout à la validation.

const SIDES: ExtraNightSide[] = ["BEFORE", "AFTER"];
const MINUS = "−";

export function ExtraNightOption({
  pet,
  base,
  startTime,
  endTime,
  isPremium,
  requestedAt,
  selectedSide,
  canOffer,
  pageTotal,
  onAdd,
  onRemove,
}: {
  pet: ExtraNightPet;
  // Dates de la garde sans la nuit ajoutée.
  base: { startDate: string; endDate: string };
  startTime: string;
  endTime: string;
  isPremium: boolean;
  requestedAt: Date;
  selectedSide: ExtraNightSide | null;
  // Faux avec un code ou l'offre 1re réservation : pas de nouvelle proposition.
  canOffer: boolean;
  // Total à payer calculé par la page (fait foi une fois la nuit ajoutée).
  pageTotal: number;
  onAdd: (preview: TunnelExtraNightPreview) => void;
  onRemove: () => void;
}) {
  const { locale } = useLanguage();
  const t = (key: ExtraNightTextKey, values?: Record<string, string>) => extraNightText(locale, key, values);
  const price = (cents: number) => extraNightPrice(cents, locale);

  const { startDate, endDate } = base;
  const previews = useMemo(() => SIDES
    .map((side) => previewTunnelExtraNight({ pet, startDate, endDate, startTime, endTime, side, isPremium, requestedAt }))
    .filter((preview): preview is TunnelExtraNightPreview => preview !== null),
  [pet, startDate, endDate, startTime, endTime, isPremium, requestedAt]);

  // Côté libre : la garde prolongée doit être disponible en entier.
  const rangesKey = previews.map((preview) => `${preview.side}:${preview.startDate}:${preview.endDate}`).join("|");
  const [free, setFree] = useState<{ key: string; sides: ExtraNightSide[] } | null>(null);
  useEffect(() => {
    if (selectedSide || !canOffer || previews.length === 0) return;
    let cancelled = false;
    Promise.all(previews.map(async (preview) => {
      const params = new URLSearchParams({ startDate: preview.startDate, endDate: preview.endDate, serviceType: "BOARDING" });
      try {
        const response = await fetch(`/api/availability/check?${params}`);
        const data = response.ok ? await response.json() : null;
        return data?.available === true ? preview.side : null;
      } catch {
        return null;
      }
    })).then((sides) => {
      if (!cancelled) setFree({ key: rangesKey, sides: sides.filter((side): side is ExtraNightSide => side !== null) });
    });
    return () => { cancelled = true; };
    // rangesKey résume previews : pas de nouvel appel à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangesKey, selectedSide, canOffer]);

  const [tab, setTab] = useState<ExtraNightSide>("AFTER");
  const at = (dateKey: string, time: string) =>
    t("atParis", { date: formatExtraNightDay(dateKey, locale), heure: formatClockTime(time, locale) });

  const row = (label: React.ReactNode, value: React.ReactNode, strong = false) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <dt className={strong ? "font-bold text-gray-950" : "text-gray-700"}>{label}</dt>
      <dd className="ml-auto text-right font-bold text-gray-950">{value}</dd>
    </div>
  );

  // Nuit ajoutée : récapitulatif mis à jour et retrait.
  const chosen = selectedSide ? previews.find((preview) => preview.side === selectedSide) : null;
  if (selectedSide && chosen) {
    const nights = formatNightDates(chosen.nightStart, chosen.nightEnd, locale);
    const totalCents = Math.round(pageTotal * 100);
    return (
      <section data-no-translate aria-live="polite" className="rounded-2xl border-2 border-amber-400/70 bg-white p-4 text-sm">
        <p className="text-base font-bold text-gray-950">{t("updatedSummary")}</p>
        <dl className="mt-2 space-y-1.5">
          {row(t(selectedSide === "BEFORE" ? "arrival" : "departure"), selectedSide === "BEFORE" ? at(chosen.startDate, startTime) : at(chosen.endDate, endTime))}
          {row(
            chosen.originalPeriods === 1 ? t("originalPeriodsOne") : t("originalPeriods", { n: String(chosen.originalPeriods) }),
            price(chosen.originalTotalCents)
          )}
          {chosen.otherDiscountBetter
            ? row(<>{t("nightLine", nights)} {t("notCombined")}</>, <s className="text-gray-500">{MINUS}{price(chosen.nightFullCents - chosen.nightCents)}</s>)
            : row(t("nightLine", nights), <>{price(chosen.nightCents)} <s className="font-medium text-gray-500">{price(chosen.nightFullCents)}</s></>)}
          {/* Montant toujours positif : complément à régler, ou économie si le total baisse. */}
          {canOffer && (totalCents >= chosen.originalTotalCents
            ? row(t("complement"), price(totalCents - chosen.originalTotalCents))
            : row(t("savings"), price(chosen.originalTotalCents - totalCents)))}
          {row(t("newTotal"), price(totalCents), true)}
        </dl>
        {chosen.otherDiscountBetter && (
          <div className="mt-3 rounded-xl bg-[#f6eee2] p-3">
            <p className="text-gray-700">{t("nonCumul")}</p>
            <p className="mt-1 font-semibold text-gray-950">{t("n5", { total: price(totalCents) })}</p>
          </div>
        )}
        <button
          type="button"
          onClick={onRemove}
          className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-left font-bold text-orange-800 underline-offset-2 hover:underline"
        >
          <X className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("remove")}
        </button>
        <p className="text-xs leading-5 text-gray-600">{t("removeNote")}</p>
      </section>
    );
  }

  if (selectedSide || !canOffer || !free || free.key !== rangesKey) return null;
  const offered = previews.filter((preview) => free.sides.includes(preview.side));
  if (offered.length === 0) return null;
  const current = offered.find((preview) => preview.side === tab) ?? offered[0];
  const nights = formatNightDates(current.nightStart, current.nightEnd, locale);
  const differenceCents = current.newTotalCents - current.originalTotalCents;

  return (
    <section data-no-translate className="rounded-2xl border-2 border-amber-400/70 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-2 text-base font-bold text-gray-950">
          <Moon className="h-4 w-4 shrink-0 text-orange-800" aria-hidden="true" />
          {t("title")}
        </p>
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">{t("badge")}</span>
      </div>
      <p className="mt-1 text-gray-700">{t("hint")}</p>
      {offered.length > 1 && (
        <div role="group" className="mt-3 grid grid-cols-2 gap-2">
          {offered.map((preview) => {
            const active = preview.side === current.side;
            const dates = formatNightDates(preview.nightStart, preview.nightEnd, locale);
            return (
              <button
                key={preview.side}
                type="button"
                aria-pressed={active}
                onClick={() => setTab(preview.side)}
                className={`flex min-h-12 flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center leading-tight ${active ? "border-2 border-orange-800 bg-orange-50 font-bold text-orange-900" : "border-gray-300 bg-white text-gray-900"}`}
              >
                <span>{t(preview.side === "BEFORE" ? "before" : "after")}</span>
                <span>{dates.debut} → {dates.fin}</span>
              </button>
            );
          })}
        </div>
      )}
      <dl className="mt-3 space-y-1.5">
        {current.otherDiscountBetter
          ? row(<>{t("nightLine", nights)} {t("notCombined")}</>, <s className="text-gray-500">{MINUS}{price(current.nightFullCents - current.nightCents)}</s>)
          : row(t("nightLine", nights), <>{price(current.nightCents)} <s className="font-medium text-gray-500">{price(current.nightFullCents)}</s></>)}
        {row(t("newTotal"), price(current.newTotalCents), true)}
      </dl>
      {current.otherDiscountBetter && (
        <p className="mt-2 rounded-xl bg-[#f6eee2] p-3 font-semibold text-gray-950">{t("n5", { total: price(current.newTotalCents) })}</p>
      )}
      <button
        type="button"
        onClick={() => onAdd(current)}
        className="mt-3 min-h-12 w-full rounded-xl bg-orange-800 px-4 text-base font-bold text-white hover:bg-orange-900"
      >
        {differenceCents > 0 ? t("addButton", { prix: price(differenceCents) }) : t("addPlain")}
      </button>
    </section>
  );
}
