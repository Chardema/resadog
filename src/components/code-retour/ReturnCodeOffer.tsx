"use client";

import { useId } from "react";
import { CheckCircle2, Ticket } from "lucide-react";
import type { Locale } from "@/lib/i18n-core";
import { MINUS_SIGN } from "@/lib/booking-locale-format";
import type { ReturnCodeNight } from "@/lib/code-retour";
import {
  formatReturnCodeDeadline,
  getReturnCodeText,
  returnCodePrice,
  type ReturnCodeTextKey,
} from "@/lib/code-retour-texts";

// Code de retour dans le récapitulatif : champ dédié, puis remises affichées
// séparément (remise longue durée, code, crédit utilisé, reliquat, total).
// Le serveur identifie le bénéficiaire, refait le calcul et consomme le code
// seulement à l'autorisation du paiement.

export type ReturnCodeOfferState =
  | { kind: "form"; loading: boolean }
  | { kind: "refused" }
  // Code retenu (non-cumul) : détail de la nuit remisée.
  | {
      kind: "applied";
      night: ReturnCodeNight;
      creditExpiresAt: string | null;
      totalAmount: number;
    }
  // Autre offre plus avantageuse : code gardé (C4).
  | { kind: "kept"; codeExpiresAt: string };

type Props = {
  locale: Locale;
  state: ReturnCodeOfferState;
  draft: string;
  onDraftChange: (value: string) => void;
  onApply: () => void;
  onContinueWithout: () => void;
};

const box = "rounded-2xl border p-3 text-sm text-gray-800 sm:p-4";
const secondaryButton = "min-h-11 max-w-full rounded-lg border bg-white px-3 text-left text-sm font-bold break-words";

export function ReturnCodeOffer({ locale, state, draft, onDraftChange, onApply, onContinueWithout }: Props) {
  const t = (key: ReturnCodeTextKey, values?: Record<string, string>) => getReturnCodeText(locale, key, values);
  const price = (cents: number) => returnCodePrice(cents, locale);
  const deadline = (value: string) => formatReturnCodeDeadline(value, locale);
  const inputId = useId();

  if (state.kind === "applied") {
    const { night } = state;
    return (
      <section data-no-translate role="group" aria-label={t("c1")} className={`${box} border-emerald-200 bg-emerald-50`}>
        <p className="flex items-center gap-1.5 font-extrabold text-gray-950">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span className="min-w-0 break-words">{t("c1")}</span>
        </p>
        <dl className="mt-3 space-y-1">
          <Row label={t("nightPrice")} value={price(night.nightCents)} />
          {night.initialDiscountCents > 0 && (
            <Row label={t("longStay")} value={`${MINUS_SIGN}${price(night.initialDiscountCents)}`} />
          )}
          <Row label={t("codeLine")} value={`${MINUS_SIGN}${price(night.codeDiscountCents)}`} />
          {night.creditUsedCents > 0 && (
            <Row
              label={t("creditLine", { montant: price(night.creditUsedCents + night.creditRemainingCents) })}
              value={`${MINUS_SIGN}${price(night.creditUsedCents)}`}
            />
          )}
          <Row label={t("total")} value={returnCodePrice(Math.round(state.totalAmount * 100), locale)} strong />
        </dl>
        {night.creditUsedCents > 0 && night.creditRemainingCents > 0 && state.creditExpiresAt && (
          <p className="mt-2 break-words text-xs text-gray-600">
            {t("c2", {
              utilise: price(night.creditUsedCents),
              reste: price(night.creditRemainingCents),
              expiration: deadline(state.creditExpiresAt),
            })}
          </p>
        )}
        {night.creditUsedCents === 0 && night.creditRemainingCents > 0 && state.creditExpiresAt && (
          <p className="mt-2 break-words text-xs text-gray-600">
            {t("p4", { montant: price(night.creditRemainingCents), expiration: deadline(state.creditExpiresAt) })}
          </p>
        )}
      </section>
    );
  }

  if (state.kind === "kept") {
    return (
      <section data-no-translate role="group" aria-label={t("code")} className={`${box} border-gray-200 bg-white`}>
        <p className="flex items-center gap-1.5 font-extrabold text-gray-950">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span className="min-w-0 break-words">{t("c4", { expiration: deadline(state.codeExpiresAt) })}</span>
        </p>
      </section>
    );
  }

  if (state.kind === "refused") {
    return (
      <section data-no-translate role="group" aria-label={t("code")} className={`${box} border-amber-300 bg-amber-50`}>
        <p className="break-words font-extrabold text-amber-900">{t("c3")}</p>
        <button type="button" onClick={onContinueWithout} className={`mt-2 ${secondaryButton} border-amber-400 text-amber-900`}>
          {t("continueWithout")}
        </button>
      </section>
    );
  }

  return (
    <section data-no-translate role="group" aria-label={t("code")} className={`${box} border-gray-200 bg-white`}>
      <label htmlFor={inputId} className="flex items-center gap-1.5 font-bold text-gray-950">
        <Ticket className="size-4 shrink-0 text-gray-600" aria-hidden="true" />
        {t("code")}
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          id={inputId}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          maxLength={40}
          spellCheck={false}
          className="min-h-11 min-w-0 flex-1 basis-40 rounded-lg border border-gray-300 bg-white px-3 text-base uppercase"
        />
        <button
          type="button"
          onClick={onApply}
          disabled={state.loading || draft.trim().length === 0}
          className="min-h-11 max-w-full rounded-lg bg-gray-900 px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          {t("apply")}
        </button>
      </div>
    </section>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-3 ${strong ? "border-t border-emerald-200 pt-1 font-extrabold text-gray-950" : ""}`}>
      <dt className="min-w-0 break-words">{label}</dt>
      <dd className="ml-auto shrink-0">{value}</dd>
    </div>
  );
}
