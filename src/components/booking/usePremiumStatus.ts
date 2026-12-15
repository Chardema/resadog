"use client";

import { useEffect, useState } from "react";
import type { useSession } from "next-auth/react";

// Abonnement Premium du compte (/api/user/subscription).
export function usePremiumStatus(session: ReturnType<typeof useSession>["data"]) {
  const [isPremium, setIsPremium] = useState(false);

  useEffect(() => {
    const fetchPremiumStatus = async () => {
      try {
        const res = await fetch("/api/user/subscription");
        if (res.ok) {
          const data = await res.json();
          setIsPremium(Boolean(data.premium?.isPremium));
        }
      } catch {}
    };
    if (session?.user) fetchPremiumStatus();
  }, [session]);
  return isPremium;
}
