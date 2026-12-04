"use client";

import { LEGAL_INFORMATION } from "@/lib/legal";

// Si la page de réservation rencontre une erreur, le visiteur garde un message clair et le contact public,
// au lieu d'une page vide.
export default function BookingError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <h1 className="text-2xl font-bold text-gray-950">La réservation n’a pas pu s’afficher</h1>
      <p className="text-gray-600">
        Rechargez la page pour recommencer. Si le problème revient, contactez-nous et nous réserverons avec vous.
      </p>
      <p className="text-gray-800">
        <a className="font-semibold text-orange-800 underline" href={`tel:${LEGAL_INFORMATION.phoneE164}`}>{LEGAL_INFORMATION.phone}</a>
        {" · "}
        <a className="font-semibold text-orange-800 underline" href={`mailto:${LEGAL_INFORMATION.contactEmail}`}>{LEGAL_INFORMATION.contactEmail}</a>
      </p>
      <button
        type="button"
        onClick={reset}
        className="h-12 rounded-xl bg-gray-900 px-6 font-bold text-white hover:bg-orange-800"
      >
        Recharger la réservation
      </button>
    </main>
  );
}
