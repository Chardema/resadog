"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage NUIT_ISOLEE_ACTIVE transmis par le serveur. Sans fournisseur
// (réglage absent), le tunnel n'affiche ni repère ni récapitulatif.
const IsolatedNightFlagContext = createContext(false);

export function IsolatedNightFlagProvider({ children }: { children: ReactNode }) {
  return <IsolatedNightFlagContext.Provider value={true}>{children}</IsolatedNightFlagContext.Provider>;
}

export const useIsolatedNightEnabled = () => useContext(IsolatedNightFlagContext);
