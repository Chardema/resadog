"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { CGV_HOURS_GAP_CLAUSE } from "@/lib/legal-hours-gap";

// Clause de l’écart dans la langue du visiteur, sous la clause française des
// CGV (à faire relire par un juriste avant fusion, voir legal-hours-gap.ts).
export function HoursGapClauseTranslation() {
  const { locale } = useLanguage();
  if (locale === "fr") return null;
  const clause = CGV_HOURS_GAP_CLAUSE[locale];
  return (
    <p data-no-translate lang={locale} className="mt-2 border-l-2 border-orange-200 pl-3 text-gray-600">
      <strong>{clause.label}</strong> {clause.text}
    </p>
  );
}
