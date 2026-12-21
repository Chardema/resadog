"use client";

import { useCallback, useState } from "react";
import type { useSession } from "next-auth/react";
import { useReturnCodeEnabled } from "@/components/code-retour/ReturnCodeFlag";

export type ReturnCodeValidation = {
  code: string;
  codeExpiresAt: string;
  credit: { cents: number; expiresAt: string } | null;
};

export type ReturnCodeStatus =
  | { kind: "IDLE" }
  | { kind: "LOADING" }
  | { kind: "VALID"; validation: ReturnCodeValidation }
  | { kind: "REFUSED" };

// Validation par le serveur (compte connecté), sans rien consommer. Réglage
// absent ou visiteur sans compte : aucune requête, aucun champ.
export function useReturnCode(status: ReturnType<typeof useSession>["status"]) {
  const enabled = useReturnCodeEnabled() && status === "authenticated";
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<ReturnCodeStatus>({ kind: "IDLE" });

  const apply = useCallback(async () => {
    const code = draft.trim();
    if (!enabled || !code) return;
    setState({ kind: "LOADING" });
    try {
      const res = await fetch(`/api/code-retour?code=${encodeURIComponent(code)}`);
      const data = res.ok ? await res.json() as { status: string; codeExpiresAt?: string; credit?: ReturnCodeValidation["credit"] } : null;
      setState(data?.status === "VALID" && data.codeExpiresAt
        ? { kind: "VALID", validation: { code, codeExpiresAt: data.codeExpiresAt, credit: data.credit ?? null } }
        : { kind: "REFUSED" });
    } catch {
      setState({ kind: "REFUSED" });
    }
  }, [draft, enabled]);

  // « Continuer sans code » : le code est retiré de la demande.
  const clear = useCallback(() => {
    setDraft("");
    setState({ kind: "IDLE" });
  }, []);

  return {
    returnCodeEnabled: enabled,
    returnCodeDraft: draft,
    setReturnCodeDraft: setDraft,
    returnCodeState: state,
    applyReturnCode: apply,
    clearReturnCode: clear,
    markReturnCodeLost: useCallback(() => setState({ kind: "REFUSED" }), []),
  };
}
