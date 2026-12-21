"use client";

import { Moon } from "lucide-react";
import type { Locale } from "@/lib/i18n-core";
import { LAST_MINUTE_FEE, type Species } from "@/lib/pricing";
import { getIsolatedNightText, isolatedNightPrice, type IsolatedNightTextKey } from "@/lib/nuit-isolee-texts";

// Récapitulatif de la nuit isolée (planche 19). Deux états : remise active
// (tarif, remise, total, éventuel supplément de dernière minute) ou prix
// modifié (une nuit voisine s'est libérée : ancien total, tarif normal,
// nouveau total). Le serveur recalcule tout avant le paiement.

type Props = {
  locale: Locale;
  species: Species;
  // Prix de la nuit avant remise, supplément de dernière minute exclu.
  baseAmount: number;
  discountAmount: number;
  lastMinuteFee: number;
  // Rempli quand le serveur a retiré la remise : total attendu avant, et après.
  changed?: { previousTotal: number; newTotal: number } | null;
  // Prix modifié : le client accepte le nouveau total avant de payer.
  onConfirm?: () => void;
};

export function IsolatedNightSummary({ locale, species, baseAmount, discountAmount, lastMinuteFee, changed, onConfirm }: Props) {
  const t = (key: IsolatedNightTextKey, values?: Record<string, string>) => getIsolatedNightText(locale, key, values);
  const price = (amount: number) => isolatedNightPrice(amount, locale);
  const isDog = species === "DOG";
  const discounted = Math.round((baseAmount - discountAmount) * 100) / 100;

  if (changed) {
    return (
      <section data-no-translate role="group" aria-label={t("changedTitle")} className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm sm:p-4 text-gray-800">
        <p className="font-extrabold text-amber-900">{t("changedTitle")}</p>
        <p className="mt-1">{t("i3")}</p>
        <dl className="mt-3 space-y-1">
          <Row label={t("previousTotal")} value={price(changed.previousTotal)} />
          <Row label={t(isDog ? "standardRateDog" : "standardRateCat")} value={price(baseAmount)} />
          <Row label={t("newTotal")} value={price(changed.newTotal)} strong />
        </dl>
        <button
          type="button"
          onClick={onConfirm}
          className="mt-3 min-h-11 w-full rounded-xl bg-orange-800 px-4 text-sm font-bold text-white hover:bg-orange-900"
        >
          {t("changedAction")}
        </button>
      </section>
    );
  }

  return (
    <section data-no-translate role="group" aria-label={t("badge")} className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm sm:p-4 text-gray-800">
      <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
        <Moon className="size-3" aria-hidden="true" />
        {t("badge")}
      </p>
      <p className="mt-2">{t("i1")}</p>
      <p className="mt-1 text-xs text-gray-600">{t("rule")} {t("window")}</p>
      <dl className="mt-3 space-y-1">
        <Row label={t(isDog ? "rateDog" : "rateCat")} value={price(baseAmount)} />
        <Row label={t("discount")} value={`−${price(discountAmount)}`} />
        <Row label={t("total")} value={price(discounted)} strong />
      </dl>
      {lastMinuteFee > 0 && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-white p-2.5 sm:p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-800">{t("lastMinuteTitle")}</p>
          <dl className="mt-2 space-y-1">
            <Row label={t("subtotal")} value={price(discounted)} />
            <Row label={t("lastMinute")} value={`+${price(lastMinuteFee)}`} />
            <Row label={t("payTotal")} value={price(discounted + lastMinuteFee)} strong />
          </dl>
          <p className="mt-2 text-xs text-gray-600">{t("i2", { montant: price(LAST_MINUTE_FEE) })}</p>
        </div>
      )}
      <p className="mt-2 text-xs text-gray-600">{t("recheck")}</p>
    </section>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-3 ${strong ? "font-extrabold" : ""}`}>
      <dt className="min-w-0">{label}</dt>
      <dd className="ml-auto shrink-0">{value}</dd>
    </div>
  );
}
