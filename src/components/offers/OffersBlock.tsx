import { CalendarCheck } from "lucide-react";

/**
 * Bloc « Offres » de l'accueil et de /tarifs. Affiché seulement quand une offre
 * est active : sans offre, rien ne change visuellement. Le prix de base reste
 * le prix principal des pages ; ce bloc n'en est qu'un complément.
 */
export function OffersBlock({
  weekdayOffer = false,
  firstBookingOffer = false,
  dayPackOffer = false,
  className = "",
}: {
  weekdayOffer?: boolean;
  firstBookingOffer?: boolean;
  dayPackOffer?: boolean;
  className?: string;
}) {
  if (!weekdayOffer && !firstBookingOffer && !dayPackOffer) return null;

  return (
    <section className={`rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 sm:p-6 ${className}`}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
          <CalendarCheck className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-gray-950">Offres</h2>
          <ul className="mt-2 space-y-2 text-sm leading-6 text-gray-700">
            {weekdayOffer && (
              <li>
                <strong className="text-gray-950">Hébergement en semaine -15 % :</strong>{" "}
                <span>38,25 € du lundi au jeudi, hors vacances scolaires zone C et jours fériés</span>{" "}
                <span>Par période de 24 h commençant du lundi au jeudi, au lieu de 45 € pour un chien (chat 29,75 €, chiot 42,50 €).</span>
              </li>
            )}
            {firstBookingOffer && (
              <li>
                <strong className="text-gray-950">1re réservation en ligne -10 % :</strong>{" "}
                <span>sur l’hébergement, pour un compte à l’e-mail vérifié sans réservation antérieure. Vérifié après connexion.</span>
              </li>
            )}
            {dayPackOffer && (
              <li>
                <strong className="text-gray-950">Forfait 5 jours consécutifs, chien : 150 €</strong>{" "}
                <span>Garderie jusqu’à 10 h par jour, mêmes horaires, réservée en une fois, au lieu de 175 € (chiot 175 € au lieu de 200 €). Jours restants au tarif habituel.</span>
              </li>
            )}
          </ul>
          <p className="mt-3 text-xs font-semibold text-emerald-900">Offres non cumulables : la plus avantageuse est appliquée.</p>
        </div>
      </div>
    </section>
  );
}
