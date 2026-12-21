"use client";

import { useId } from "react";
import { CheckCircle2, MapPin } from "lucide-react";
import type { Locale } from "@/lib/i18n-core";
import { formatEuroAmount, MINUS_SIGN } from "@/lib/booking-locale-format";
import type { ResidentOfferState } from "@/lib/residents";
import { getResidentText, type ResidentTextKey } from "@/lib/residents-texts";

// Offre résidents de Bussy-Saint-Georges dans le récapitulatif (planche 21).
// La commune déclarée par le client est lue dans son adresse (méthode R2, à
// l'essai) ; le serveur refait la même lecture, contrôle l'usage unique et recalcule le prix avant le
// paiement.

type Props = {
  locale: Locale;
  state: ResidentOfferState;
  // Vrai : la remise résidents est celle retenue (non-cumul).
  selected: boolean;
  address: string;
  onAddressChange: (address: string) => void;
  onCheck: () => void;
  onEdit: () => void;
  // « Continuer sans la remise locale », « Continuer à {prix} »,
  // « Continuer au tarif habituel » : l'offre est écartée pour cette demande.
  onDecline: () => void;
  baseAmount: number;
  discountAmount: number;
  // Total affiché sans la remise résidents.
  usualTotal: number;
};

const box = "rounded-2xl border p-3 text-sm text-gray-800 sm:p-4";
const secondaryButton = "min-h-11 max-w-full rounded-lg border bg-white px-3 text-left text-sm font-bold break-words";

export function ResidentOffer(props: Props) {
  const { locale, state } = props;
  const t = (key: ResidentTextKey, values?: Record<string, string>) => getResidentText(locale, key, values);
  const price = (amount: number) => formatEuroAmount(amount, locale);
  const addressId = useId();

  const badge = (
    <p className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
      <MapPin className="size-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{t("title")}</span>
    </p>
  );

  if (state === "TO_CHECK") {
    return (
      <section data-no-translate role="group" aria-label={t("title")} className={`${box} border-emerald-200 bg-emerald-50`}>
        {badge}
        <p className="mt-2">{t("r1")}</p>
        <label htmlFor={addressId} className="mt-3 block font-bold text-gray-950">{t("addressLabel")}</label>
        <textarea
          id={addressId}
          value={props.address}
          onChange={(event) => props.onAddressChange(event.target.value)}
          rows={2}
          maxLength={300}
          autoComplete="street-address"
          className="mt-1 block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base"
        />
        <button
          type="button"
          onClick={props.onCheck}
          disabled={props.address.trim().length === 0}
          className="mt-2 min-h-11 max-w-full rounded-lg bg-orange-800 px-3 text-sm font-bold text-white hover:bg-orange-900 disabled:opacity-50"
        >
          {t("check")}
        </button>
      </section>
    );
  }

  if (state === "APPLIED") {
    if (!props.selected) {
      return (
        <section data-no-translate role="group" aria-label={t("title")} className={`${box} border-gray-200 bg-white`}>
          {badge}
          <p className="mt-2">{t("singleUse")}</p>
        </section>
      );
    }
    return (
      <section data-no-translate role="group" aria-label={t("appliedSubtitle")} className={`${box} border-emerald-200 bg-emerald-50`}>
        <p className="flex items-center gap-1.5 font-extrabold text-gray-950">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <span className="min-w-0 break-words">{t("appliedTitle")} · {t("appliedSubtitle")}</span>
        </p>
        <dl className="mt-3 space-y-1">
          <Row label={t("rateBefore")} value={price(props.baseAmount)} />
          <Row label={t("title")} value={`${MINUS_SIGN}${price(props.discountAmount)}`} />
        </dl>
        <p className="mt-2 text-xs text-gray-600">{t("singleUse")}</p>
      </section>
    );
  }

  if (state === "AMBIGUOUS") {
    return (
      <section data-no-translate role="group" aria-label={t("toCheck")} className={`${box} border-amber-300 bg-amber-50`}>
        <p className="font-extrabold text-amber-900">{t("toCheck")}</p>
        <p className="mt-1">{t("r2")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={props.onEdit} className={`${secondaryButton} border-amber-400 text-amber-900`}>
            {t("editAddress")}
          </button>
          <button type="button" onClick={props.onDecline} className={`${secondaryButton} border-gray-300 text-gray-800`}>
            {t("r2b")}
          </button>
        </div>
      </section>
    );
  }

  if (state === "OUTSIDE") {
    return (
      <section data-no-translate role="group" aria-label={t("outsideTitle")} className={`${box} border-gray-200 bg-white`}>
        <p className="font-extrabold text-gray-950">{t("outsideTitle")} · {t("outsideLine")}</p>
        <p className="mt-1">{t("r3")}</p>
        <p className="mt-1 text-xs text-gray-600">{t("notApplicable")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={props.onDecline} className={`${secondaryButton} border-gray-300 text-gray-800`}>
            {t("continueAt", { prix: price(props.usualTotal) })}
          </button>
          <button type="button" onClick={props.onEdit} className={`${secondaryButton} border-gray-300 text-gray-800`}>
            {t("editAddress")}
          </button>
        </div>
      </section>
    );
  }

  if (state === "USED") {
    return (
      <section data-no-translate role="group" aria-label={t("notEligibleTitle")} className={`${box} border-gray-200 bg-white`}>
        <p className="font-extrabold text-gray-950">{t("notEligibleTitle")} · {t("usedTitle")}</p>
        <p className="mt-1">{t("r4")}</p>
        <button type="button" onClick={props.onDecline} className={`mt-2 ${secondaryButton} border-gray-300 text-gray-800`}>
          {t("continueUsual")}
        </button>
      </section>
    );
  }

  return (
    <section data-no-translate role="group" aria-label={t("notEligibleTitle")} className={`${box} border-gray-200 bg-white`}>
      <p className="font-extrabold text-gray-950">{t("notEligibleTitle")} · {t("offerTerms")}</p>
      <p className="mt-1">{t("excludedRule")}</p>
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
