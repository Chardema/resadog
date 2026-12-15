import { BreakableText } from "@/components/ui/BreakableText";
import type { Locale } from "@/lib/i18n-core";
import { LAST_MINUTE_DESCRIPTION } from "@/lib/pricing";
import { GERMAN_REPLY_NOTE } from "@/lib/booking-legal-de";
// En-tête statique, rendu côté serveur et visible dès le premier paint : il
// contient l'élément LCP mobile (paragraphe du supplément de dernière minute).
// Pas d'animation d'opacité ici, sinon le LCP attend l'hydratation complète.
export function BookingHeader({ t, locale }: { t: (value: string) => string; locale: Locale }) {
  return (
    <div className="text-center mb-8 sm:mb-10">
      <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-bold text-orange-800 mb-3">
        <span>✨</span>
        <span>Simulation &amp; disponibilités en accès libre</span>
      </div>
      <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 mb-2"><BreakableText>Nouvelle Réservation ✨</BreakableText></h1>
      <p className="text-gray-500">Quelques étapes pour des vacances de rêve.</p>
      <p data-no-translate className="mt-3 text-sm leading-6 text-gray-600">{t(LAST_MINUTE_DESCRIPTION)}</p>
      {locale === "de" && (
        <p data-no-translate lang="de" className="mt-2 text-sm font-semibold text-gray-700">{GERMAN_REPLY_NOTE}</p>
      )}
    </div>
  );
}
