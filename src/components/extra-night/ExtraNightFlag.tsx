"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage NUIT_SUPPLEMENTAIRE_ACTIVE transmis par le serveur. Sans
// fournisseur (réglage absent), l'option du tunnel n'existe pas.
const ExtraNightFlagContext = createContext(false);

export function ExtraNightFlagProvider({ children }: { children: ReactNode }) {
  return <ExtraNightFlagContext.Provider value={true}>{children}</ExtraNightFlagContext.Provider>;
}

export const useExtraNightEnabled = () => useContext(ExtraNightFlagContext);
