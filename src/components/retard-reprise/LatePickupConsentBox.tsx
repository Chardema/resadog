import Link from "next/link";
import type { Locale } from "@/lib/i18n-core";
import { LATE_PICKUP_CLAUSE_ANCHOR, type LatePickupCap } from "@/lib/retard-reprise";
import { getLatePickupConsentText, getLatePickupText } from "@/lib/retard-reprise-texts";

export const LATE_PICKUP_CHECKBOX_ID = "late-pickup-checkbox";

// Case distincte des CGV et du solde, jamais cochée d'avance, avec le seul
// plafond de la réservation. Sans elle, le paiement ne part pas.
export function LatePickupConsentBox({ cap, locale, accepted, onChange, missing }: {
  cap: LatePickupCap;
  locale: Locale;
  accepted: boolean;
  onChange: (accepted: boolean) => void;
  missing: boolean;
}) {
  return (
    <div data-no-translate lang={locale} className={`rounded-xl border bg-white p-4 ${missing ? "border-2 border-red-600" : "border-gray-300"}`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          id={LATE_PICKUP_CHECKBOX_ID}
          checked={accepted}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? "late-pickup-error" : undefined}
          className="mt-1 h-5 w-5 shrink-0 cursor-pointer rounded accent-orange-600"
        />
        <div className="min-w-0 text-sm text-gray-700">
          <label htmlFor={LATE_PICKUP_CHECKBOX_ID} className="block cursor-pointer text-pretty break-words">
            <span className="mb-1 block font-bold text-gray-900">{getLatePickupText(locale, "title")}</span>
            {getLatePickupConsentText(cap, locale)}
          </label>
          <Link href={`/legal/cgv#${LATE_PICKUP_CLAUSE_ANCHOR}`} target="_blank" className="mt-2 block w-fit text-orange-700 underline hover:text-orange-800">
            {getLatePickupText(locale, "consentLink")}
          </Link>
        </div>
      </div>
      {missing && (
        <p id="late-pickup-error" role="alert" className="mt-3 text-sm font-bold text-red-700">
          {getLatePickupText(locale, "consentError")}
        </p>
      )}
    </div>
  );
}
