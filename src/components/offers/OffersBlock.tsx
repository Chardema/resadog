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
                <span>38,25 € au lieu de 45 € la période de 24 h pour un chien (chat : 29,75 €, chiot : 42,50 €).</span>{" "}
                <span>Valable pour les périodes qui commencent du lundi au jeudi, hors vacances scolaires de la zone C et jours fériés.</span>
              </li>
            )}
            {firstBookingOffer && (
              <li>
                <strong className="text-gray-950">1re réservation en ligne -10 % :</strong>{" "}
                <span>sur l’hébergement, pour un compte avec une adresse e-mail vérifiée et sans réservation antérieure. Nous le vérifions après connexion.</span>
              </li>
            )}
            {dayPackOffer && (
              <li>
                <strong className="text-gray-950">Garderie 5 jours consécutifs, chien : 150 €</strong>{" "}
                <span>au lieu de 175 € (chiot : 175 € au lieu de 200 €). Les 5 jours sont réservés en une seule fois, aux mêmes horaires, 10 h maximum par jour. Les jours en plus restent au tarif habituel.</span>
              </li>
            )}
          </ul>
          <p className="mt-3 text-xs font-semibold text-emerald-900">Une seule remise par réservation : vous payez toujours le prix le plus bas.</p>
        </div>
      </div>
    </section>
  );
}
