"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { LATE_PICKUP_CLAUSE } from "@/lib/legal-late-pickup";
import { getLatePickupText } from "@/lib/retard-reprise-texts";

const TRANSLATION_CLASS = "mt-2 border-l-2 border-orange-200 pl-3 text-gray-600";

/** Article 3 bis ou phrases des autres suppléments et du solde dans la langue du visiteur, sous le français des CGV. */
export function LatePickupClauseTranslation({ balance = false }: { balance?: boolean }) {
  const { locale } = useLanguage();
  if (locale === "fr") return null;
  const clause = LATE_PICKUP_CLAUSE[locale];
  if (balance) return <p data-no-translate lang={locale} className={TRANSLATION_CLASS}>{clause.otherFees} {clause.balance}</p>;
  return (
    <div data-no-translate lang={locale} className={TRANSLATION_CLASS}>
      <p className="font-bold">{clause.heading}</p>
      {clause.paragraphs.map((paragraph) => <p key={paragraph} className="mt-2">{paragraph}</p>)}
    </div>
  );
}

/** Encadré des tarifs. */
export function LatePickupPricing() {
  const { locale } = useLanguage();
  return (
    <div data-no-translate lang={locale} className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
      <p className="font-bold">{getLatePickupText(locale, "title")}</p>
      <p className="mt-1 text-pretty">{getLatePickupText(locale, "pricing")}</p>
    </div>
  );
}
