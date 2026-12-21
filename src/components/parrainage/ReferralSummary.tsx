"use client";

import { CheckCircle2, Gift } from "lucide-react";
import type { Locale } from "@/lib/i18n-core";
import { MINUS_SIGN } from "@/lib/booking-locale-format";
import { REFERRAL_AMOUNT } from "@/lib/parrainage";
import { formatReferralDeadline, getReferralText, referralPrice, type ReferralTextKey } from "@/lib/parrainage-texts";

// Récapitulatif du parrainage dans le tunnel (planche 20). États : remise
// appliquée, seuil non atteint, autre avantage meilleur, avantage perdu au
// paiement (code expiré ou première garde déjà consommée), et crédit du
// parrain saisi mais non retenu (il reste intact). Le serveur recalcule tout
// avant le paiement.

export type ReferralSummaryState =
  | { kind: "applied"; discountAmount: number; expiresAt: string }
  | { kind: "threshold" }
  | { kind: "other" }
  | { kind: "lost"; reason: "p3a" | "p3c"; onContinue: () => void }
  | { kind: "creditKept" };

export function ReferralSummary({ locale, state }: { locale: Locale; state: ReferralSummaryState }) {
  const t = (key: ReferralTextKey, values?: Record<string, string>) => getReferralText(locale, key, values);
  const price = (amount: number) => referralPrice(amount, locale);

  if (state.kind === "applied") {
    return (
      <section data-no-translate role="group" aria-label={t("codeLabel")} className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm sm:p-4 text-gray-800">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
          <Gift className="size-3" aria-hidden="true" />
          {t("codeLabel")} · {t("applied")}
        </p>
        <dl className="mt-3 space-y-1">
          <Row label={t("discount")} value={`${MINUS_SIGN}${price(state.discountAmount)}`} />
        </dl>
        <p className="mt-2 text-xs text-gray-600">{t("validUntil", { date: formatReferralDeadline(state.expiresAt, locale) })}</p>
      </section>
    );
  }

  if (state.kind === "creditKept") {
    return (
      <section data-no-translate role="group" aria-label={t("bestTitle")} className="rounded-2xl border border-gray-200 bg-white p-3 text-sm sm:p-4 text-gray-800">
        <p className="flex items-center gap-1.5 font-extrabold text-gray-950">
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          {t("bestTitle")}
        </p>
        <p className="mt-1">{t("creditKept")}</p>
        <dl className="mt-2 space-y-1">
          <Row label={t("creditLine", { montant: price(REFERRAL_AMOUNT) })} value={t("kept")} />
        </dl>
      </section>
    );
  }

  if (state.kind === "other") {
    return (
      <section data-no-translate role="group" aria-label={t("bestTitle")} className="rounded-2xl border border-gray-200 bg-white p-3 text-sm sm:p-4 text-gray-800">
        <p className="flex items-center gap-1.5 font-extrabold text-gray-950">
          <CheckCircle2 className="size-4 text-emerald-700" aria-hidden="true" />
          {t("bestTitle")}
        </p>
      </section>
    );
  }

  return (
    <section data-no-translate role="group" aria-label={t("refused")} className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm sm:p-4 text-gray-800">
      <p className="font-extrabold text-amber-900">
        {t("refused")}{state.kind === "threshold" ? ` · ${t("thresholdTitle")}` : ""}
      </p>
      <p className="mt-1">{state.kind === "threshold" ? t("thresholdRule") : t(state.reason)}</p>
      {state.kind === "lost" && (
        <button
          type="button"
          onClick={state.onContinue}
          className="mt-2 min-h-11 rounded-lg border border-amber-400 bg-white px-3 text-sm font-bold text-amber-900"
        >
          {t("continueWithout")}
        </button>
      )}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <dt className="min-w-0">{label}</dt>
      <dd className="ml-auto shrink-0">{value}</dd>
    </div>
  );
}
