"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { getPricingSentence, type PricingSentenceName } from "@/lib/tarifs-sentences";

// Phrase entière de /tarifs dans la langue de la page (src/lib/tarifs-sentences.ts).
// L'élément parent porte data-no-translate : le traducteur du DOM n'y touche
// pas. Le HTML serveur est en français, comme le reste de la page.
export function PricingSentence({ name }: { name: PricingSentenceName }) {
  const { locale } = useLanguage();
  const { lead, text } = getPricingSentence(name, locale);
  return lead ? <><strong>{lead}</strong>{text}</> : <>{text}</>;
}
