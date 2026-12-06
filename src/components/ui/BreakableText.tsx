"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { withWordBreaks } from "@/lib/word-breaks";

/**
 * Texte traduit ici (et non par le traducteur du DOM) pour y placer les traits
 * d'union conditionnels des mots longs (src/lib/word-breaks.ts). Utilisable
 * depuis une page serveur : le HTML serveur garde le texte français.
 */
export function BreakableText({ children }: { children: string }) {
  const { t } = useLanguage();
  return <span data-no-translate>{withWordBreaks(t(children))}</span>;
}
