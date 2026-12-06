"use client";

import Link from "next/link";
import { ChevronRight, Clock3 } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { hoursProposalFormatters } from "@/components/booking/HoursProposalView";

// Bandeau de l’accueil de l’espace client : modifications d’horaires de
// garderie dont l’écart reste à payer (maquette H5). Un bandeau, une ligne par
// garde, la limite la plus proche en premier. Pas de paiement ici : chaque
// ligne ouvre la fiche, où la règle des horaires d’origine est écrite avant
// le bouton. Il ne se ferme pas : il disparaît quand l’écart est payé,
// refusé, expiré ou annulé (l’expiration est constatée au chargement).

export type HoursProposalBannerItem = {
  bookingId: string;
  petNames: string;
  startDate: string;
  gapCents: number;
  deadlineAt: string;
};

const Value = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span data-no-translate className={className}>{children}</span>
);

export const hoursProposalHref = (bookingId: string) => `/dashboard/bookings/${encodeURIComponent(bookingId)}/hours`;

export function HoursProposalBanner({ items }: { items: HoursProposalBannerItem[] }) {
  const { locale } = useLanguage();
  if (items.length === 0) return null;
  const { shortDay, amount, deadline, shortDeadline } = hoursProposalFormatters(locale);
  const sorted = [...items].sort((a, b) => a.deadlineAt.localeCompare(b.deadlineAt));
  const [first] = sorted;

  return (
    <section role="status" aria-live="polite" className="mb-6 rounded-2xl border-2 border-amber-400/70 bg-white p-4 shadow-sm md:max-w-xl">
      <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">
        <Clock3 className="h-4 w-4" />
        {sorted.length === 1 ? "Modification à payer" : <><Value>{sorted.length}</Value> modifications à payer</>}
      </p>
      {sorted.length === 1 ? (
        <>
          <h2 className="mt-3 text-lg font-bold leading-snug text-gray-950">
            <Value>{first.petNames}</Value> · garderie du <Value>{shortDay(first.startDate)}</Value>
          </h2>
          <div className="mt-2 flex items-baseline justify-between gap-4">
            <p className="text-base text-gray-600">Écart à payer</p>
            <p className="text-2xl font-bold text-orange-800"><Value>{amount(first.gapCents)}</Value></p>
          </div>
          <p className="mt-1 text-base text-gray-700">À payer avant le <Value>{deadline(first.deadlineAt)}</Value>.</p>
          <Link href={hoursProposalHref(first.bookingId)} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl bg-orange-800 px-4 text-base font-bold text-white hover:bg-orange-900">
            Voir la modification
          </Link>
        </>
      ) : (
        <ul className="mt-2 divide-y divide-gray-200">
          {sorted.map((item) => (
            <li key={item.bookingId}>
              <Link href={hoursProposalHref(item.bookingId)} className="flex min-h-14 items-center justify-between gap-3 py-3">
                <span>
                  <span className="block font-bold text-gray-950"><Value>{item.petNames} · {shortDay(item.startDate)}</Value></span>
                  <span className="block text-sm text-gray-600">
                    <Value>{amount(item.gapCents)}</Value> avant <Value>{shortDeadline(item.deadlineAt)}</Value>
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-orange-800">
                  Voir
                  <ChevronRight className="h-4 w-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
