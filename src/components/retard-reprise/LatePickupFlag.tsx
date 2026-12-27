"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage RETARD_REPRISE_ACTIF transmis par le serveur. Sans fournisseur
// (réglage absent), ni case dans le tunnel, ni action dans l'administration.
const LatePickupFlagContext = createContext(false);

export function LatePickupFlagProvider({ children }: { children: ReactNode }) {
  return <LatePickupFlagContext.Provider value={true}>{children}</LatePickupFlagContext.Provider>;
}

export const useLatePickupEnabled = () => useContext(LatePickupFlagContext);
