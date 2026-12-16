"use client";

import { useEffect, useState } from "react";
import type { useSession } from "next-auth/react";
import { isOfferLive } from "@/lib/offers";

export function useFirstBookingOffer(status: ReturnType<typeof useSession>["status"]) {
  // Offre 1re réservation : éligibilité décidée par le serveur (compte, e-mail
  // vérifié, aucune réservation consommante). Le calculateur ne fait qu'afficher.
  const [firstBookingEligible, setFirstBookingEligible] = useState(false);
  useEffect(() => {
    if (status !== "authenticated" || !isOfferLive("FIRST_BOOKING")) {
      // Repris tel quel de la page, où cette règle ne signalait rien.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFirstBookingEligible(false);
      return;
    }
    let cancelled = false;
    fetch("/api/user/first-booking-offer")
      .then((res) => (res.ok ? res.json() : { eligible: false }))
      .then((data) => { if (!cancelled) setFirstBookingEligible(data.eligible === true); })
      .catch(() => { if (!cancelled) setFirstBookingEligible(false); });
    return () => { cancelled = true; };
  }, [status]);
  return { firstBookingEligible, setFirstBookingEligible };
}
