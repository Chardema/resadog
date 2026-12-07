"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatEuroAmount } from "@/lib/booking-locale-format";

// Montant de /tarifs dans la langue de la page, comme le reste du site
// (formatEuroAmount) : « 9,99 € » en français et en allemand, « 9.99 € » en
// anglais, es-ES en espagnol ; entiers sans décimales (« 35 € »). Hors
// traduction du DOM (data-no-translate) : le montant est déjà écrit dans la
// langue choisie.
export function Price({ amount }: { amount: number }) {
  const { locale } = useLanguage();
  return <span data-no-translate>{formatEuroAmount(amount, locale)}</span>;
}
