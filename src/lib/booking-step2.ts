import { isHourlyServiceType } from "@/lib/services";

// Adresse d'une visite ou d'une promenade : au moins 8 caractères saisis.
export const SERVICE_ADDRESS_MIN_LENGTH = 8;

export type Step2State = {
  overPetLimit: boolean;
  available: boolean;
  total: number;
  serviceType: string;
  serviceAddress: string;
  dayCarePickupMissing: boolean;
};

export type Step2Blocker = "petLimit" | "unavailable" | "noTotal" | "address" | "dayCarePickup";

/** Ce qui grise « Voir le récapitulatif » à l'étape 2 (« Quand ? ») ; vide = on peut continuer. */
export function getStep2Blockers({
  overPetLimit,
  available,
  total,
  serviceType,
  serviceAddress,
  dayCarePickupMissing,
}: Step2State): Step2Blocker[] {
  const blockers: Step2Blocker[] = [];
  if (overPetLimit) blockers.push("petLimit");
  if (!available) blockers.push("unavailable");
  if (!(total > 0)) blockers.push("noTotal");
  if (isHourlyServiceType(serviceType) && serviceAddress.trim().length < SERVICE_ADDRESS_MIN_LENGTH) blockers.push("address");
  if (dayCarePickupMissing) blockers.push("dayCarePickup");
  return blockers;
}

export function canContinueStep2(state: Step2State) {
  return getStep2Blockers(state).length === 0;
}

/**
 * Bouton grisé par la seule adresse (moins de 8 caractères) : le texte « Saisissez
 * l'adresse de la prestation pour continuer. » s'affiche sous le bouton.
 */
export function isAddressOnlyStep2Blocker(state: Step2State) {
  const blockers = getStep2Blockers(state);
  return blockers.length === 1 && blockers[0] === "address";
}
