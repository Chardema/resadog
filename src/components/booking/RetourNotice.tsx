import type { ReactNode } from "react";

// Textes du retour vers la réservation après inscription
// (inscription-retour-reservation.md, section 6), traduits par les
// catalogues EN, ES et DE comme le reste du site.
export const RETOUR_TEXTS = {
  T1: "Ouvrez le lien sur cet appareil, avec ce navigateur, pour retrouver votre simulation.",
  T2: "Connectez-vous pour reprendre votre réservation.",
  T3: "Les dates de votre simulation sont passées. Choisissez-en de nouvelles.",
  T4: "Votre simulation est enregistrée 7 jours sur cet appareil. Gardez le même navigateur pour la retrouver.",
  T5: "Nous n'avons pas retrouvé votre simulation. Elle n'est gardée que 7 jours, sur l'appareil et le navigateur où vous l'avez faite. Vous pouvez la refaire ici.",
  T6a: "Votre adresse n'a pas été conservée. Saisissez-la à nouveau.",
  T6b: "Vos instructions spéciales n'ont pas été conservées. Saisissez-les à nouveau si besoin.",
  T7: "Connectez-vous. Si votre adresse n'est pas encore confirmée, vous pourrez recevoir un nouvel e-mail.",
  T9: "Seul le dernier lien reçu fonctionne. Il expire dans 24 heures. Pensez aux courriers indésirables.",
} as const;

/** Encadré commun : informatif, sans bouton ni icône. */
export function RetourNotice({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div role="status" className={`rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900 ${className}`.trim()}>
      {children}
    </div>
  );
}
