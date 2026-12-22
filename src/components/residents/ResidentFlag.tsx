"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage RESIDENTS_BUSSY_ACTIF transmis par le serveur. Sans fournisseur
// (réglage absent), le tunnel n'affiche pas l'offre résidents.
const ResidentFlagContext = createContext(false);

export function ResidentFlagProvider({ children }: { children: ReactNode }) {
  return <ResidentFlagContext.Provider value={true}>{children}</ResidentFlagContext.Provider>;
}

export const useResidentOfferEnabled = () => useContext(ResidentFlagContext);
