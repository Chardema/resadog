"use client";

import { useEffect, useState } from "react";
import type { useSession } from "next-auth/react";
import { useReferralEnabled } from "@/components/parrainage/ReferralFlag";

export type ReferralOfferPreview = { active: boolean; expiresAt: string; reason: "EXPIRED" | "NOT_FIRST" | null };

// Avantage du filleul décidé par le serveur (code rattaché, échéance, première
// garde). Réglage absent ou visiteur : aucune requête, aucun avantage.
export function useReferralOffer(status: ReturnType<typeof useSession>["status"]) {
  const enabled = useReferralEnabled();
  const [offer, setOffer] = useState<ReferralOfferPreview | null>(null);
  useEffect(() => {
    if (!enabled || status !== "authenticated") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOffer(null);
      return;
    }
    let cancelled = false;
    fetch("/api/parrainage")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ReferralOfferPreview | null) => { if (!cancelled) setOffer(data); })
      .catch(() => { if (!cancelled) setOffer(null); });
    return () => { cancelled = true; };
  }, [enabled, status]);
  return { referralOffer: offer, setReferralOffer: setOffer };
}
