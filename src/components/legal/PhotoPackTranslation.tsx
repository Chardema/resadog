"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { PHOTO_PACK_LEGAL, type LegalItem, type PhotoPackLegalContent } from "@/lib/photo-pack-legal";

type Pick = (content: PhotoPackLegalContent) => LegalItem[];

// Traduction affichée sous le texte français des conditions, qui fait foi.
function Translation({ items, titled = false }: { items: Pick; titled?: boolean }) {
  const { locale } = useLanguage();
  if (locale === "fr") return null;
  const content = PHOTO_PACK_LEGAL[locale];
  return (
    <div data-no-translate lang={locale} className="mt-2 space-y-2 border-l-2 border-orange-200 pl-3 text-gray-600">
      {titled && <p className="font-bold">{content.title}</p>}
      {items(content).map(({ label, text }) => (
        <p key={label}><strong>{label}</strong> {text}</p>
      ))}
      <p className="text-sm">{content.prevails}</p>
    </div>
  );
}

export const PhotoPackTariffTranslation = () => <Translation items={(content) => content.tariff} />;
export const PhotoPackConditionsTranslation = () => <Translation items={(content) => content.conditions} titled />;
export const PhotoPackLoyaltyTranslation = () => <Translation items={(content) => content.loyalty} />;
export const PhotoPackRecipientTranslation = () => <Translation items={(content) => content.recipient} />;
export const PhotoPackRetentionTranslation = () => <Translation items={(content) => content.retention} />;
