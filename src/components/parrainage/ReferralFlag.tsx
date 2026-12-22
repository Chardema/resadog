"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage PARRAINAGE_ACTIF transmis par le serveur. Sans fournisseur (réglage
// absent), ni le tableau de bord ni le tunnel n'affichent le parrainage.
const ReferralFlagContext = createContext(false);

export function ReferralFlagProvider({ children }: { children: ReactNode }) {
  return <ReferralFlagContext.Provider value={true}>{children}</ReferralFlagContext.Provider>;
}

export const useReferralEnabled = () => useContext(ReferralFlagContext);
