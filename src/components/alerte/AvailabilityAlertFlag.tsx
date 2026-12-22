"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage ALERTE_DISPONIBILITE_ACTIVE transmis par le serveur. Sans
// fournisseur (réglage absent), l'offre d'alerte n'existe pas.
const AvailabilityAlertFlagContext = createContext(false);

export function AvailabilityAlertFlagProvider({ children }: { children: ReactNode }) {
  return <AvailabilityAlertFlagContext.Provider value={true}>{children}</AvailabilityAlertFlagContext.Provider>;
}

export const useAvailabilityAlertEnabled = () => useContext(AvailabilityAlertFlagContext);
