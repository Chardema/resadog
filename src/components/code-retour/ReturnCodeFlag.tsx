"use client";

import { createContext, useContext, type ReactNode } from "react";

// Réglage CODE_RETOUR_ACTIF transmis par le serveur. Sans fournisseur
// (réglage absent), le tunnel n'affiche pas le champ du code de retour.
const ReturnCodeFlagContext = createContext(false);

export function ReturnCodeFlagProvider({ children }: { children: ReactNode }) {
  return <ReturnCodeFlagContext.Provider value={true}>{children}</ReturnCodeFlagContext.Provider>;
}

export const useReturnCodeEnabled = () => useContext(ReturnCodeFlagContext);
