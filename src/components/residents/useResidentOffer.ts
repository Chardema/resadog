"use client";

import { useEffect, useState } from "react";
import type { useSession } from "next-auth/react";
import { useResidentOfferEnabled } from "@/components/residents/ResidentFlag";

export type ResidentOfferUsage = "AVAILABLE" | "USED";

// Usage unique décidé par le serveur. Réglage absent : aucune requête. Visiteur
// sans compte : usage inconnu, l'offre reste une estimation jusqu'à la demande.
export function useResidentOffer(status: ReturnType<typeof useSession>["status"]) {
  const enabled = useResidentOfferEnabled();
  const [usage, setUsage] = useState<ResidentOfferUsage | null>(null);
  useEffect(() => {
    if (!enabled || status !== "authenticated") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUsage(null);
      return;
    }
    let cancelled = false;
    fetch("/api/residents")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { usage: ResidentOfferUsage | null } | null) => { if (!cancelled) setUsage(data?.usage ?? null); })
      .catch(() => { if (!cancelled) setUsage(null); });
    return () => { cancelled = true; };
  }, [enabled, status]);
  return { residentEnabled: enabled, residentUsage: usage, setResidentUsage: setUsage };
}
