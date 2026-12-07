/**
 * Lignes du récapitulatif du tunnel, par animal, à partir du détail rendu par
 * calculateBookingPrice (aucun recalcul de prix ici).
 *
 * Visites et promenades de même durée : une seule ligne « n × prix unitaire ».
 * Le prix unitaire vient des seuls tarifs de base et du supplément de durée :
 * la dernière minute (ligne à part, une fois par réservation) et les remises
 * (dans le total) n'y entrent pas.
 */

export type RecapPriceLine = {
  amount: number;
  type: "base" | "surcharge" | "discount" | "info";
  total?: number;
};

export type RecapPetDetail = {
  // Total de l'animal : remises déduites, dernière minute comprise.
  total: number;
  // Dernière minute portée par cet animal.
  surchargeTotal: number;
  // Remises déduites de cet animal.
  discountTotal: number;
  priceLines: RecapPriceLine[];
};

const roundCents = (amount: number) => Math.round(amount * 100) / 100;

/** Sous-total de l'animal avant remises et hors dernière minute. */
export function getPetSubtotalBeforeDiscounts(detail: RecapPetDetail) {
  return roundCents(detail.total - detail.surchargeTotal + detail.discountTotal);
}

/**
 * Ligne unique des passages de même durée, ou null si les durées diffèrent
 * (une ligne par tarif et le supplément de durée à part).
 */
export function getMergedVisitLine(input: {
  priceLines: RecapPriceLine[];
  durationExtraTotal: number;
  slotDurations: number[];
}) {
  const { slotDurations } = input;
  if (slotDurations.length === 0 || slotDurations.some((duration) => duration !== slotDurations[0])) {
    return null;
  }
  const baseTotal = input.priceLines
    .filter((line) => line.type === "base")
    .reduce((sum, line) => sum + (line.total ?? line.amount), 0);
  const total = roundCents(baseTotal + input.durationExtraTotal);
  return {
    quantity: slotDurations.length,
    unitPrice: roundCents(total / slotDurations.length),
    total,
  };
}
