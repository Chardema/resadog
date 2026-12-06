// Pastilles des modifications d'horaires avec écart (maquette H2-D3). Le rouge
// est réservé aux erreurs : une modification refusée n'en est pas une.
export type HoursProposalPillKind = "AWAITING_PAYMENT" | "PAID" | "REFUSED" | "EXPIRED" | "CANCELLED" | "TO_HANDLE";

const PILLS: Record<HoursProposalPillKind, { label: string; className: string }> = {
  AWAITING_PAYMENT: { label: "En attente", className: "bg-amber-100 text-amber-900" },
  PAID: { label: "Payée", className: "bg-emerald-50 text-emerald-800" },
  REFUSED: { label: "Refusée", className: "bg-stone-200 text-stone-800" },
  EXPIRED: { label: "Expirée", className: "bg-stone-200 text-stone-800" },
  CANCELLED: { label: "Annulée", className: "bg-stone-200 text-stone-800" },
  TO_HANDLE: { label: "À traiter", className: "bg-amber-100 text-amber-900" },
};

export function HoursProposalPill({ kind }: { kind: string }) {
  const pill = PILLS[kind as HoursProposalPillKind] ?? { label: kind, className: "bg-stone-200 text-stone-800" };
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-sm font-semibold ${pill.className}`}>
      {pill.label}
    </span>
  );
}
