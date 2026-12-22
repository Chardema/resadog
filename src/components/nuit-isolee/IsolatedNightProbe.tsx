"use client";

import { useEffect } from "react";
import { usePublicAvailability } from "@/components/booking/usePublicAvailability";
import { isInIsolatedNightWindow, isIsolatedNightDay, isSingleNightStay } from "@/lib/nuit-isolee";

// Lit le calendrier public (en cache) et dit à la page si la nuit choisie
// semble isolée. Rendu seulement quand le réglage est actif : réglage absent,
// aucune requête de plus. Le serveur décide seul de la remise réelle.
export function IsolatedNightProbe({
  serviceType,
  petCount,
  startDate,
  endDate,
  startTime,
  now,
  onChange,
}: {
  serviceType: string;
  petCount: number;
  startDate: string;
  endDate: string;
  startTime: string;
  now: Date;
  onChange: (eligible: boolean) => void;
}) {
  const availability = usePublicAvailability("BOARDING");
  const eligible = availability.status === "ready"
    && Boolean(startDate && endDate)
    && isSingleNightStay({ serviceType, petCount, startDate, endDate, quantity: 1 })
    && isInIsolatedNightWindow({ startDate, startTime, now })
    && isIsolatedNightDay(startDate, availability.unavailable, availability.noDeparture);

  useEffect(() => {
    onChange(eligible);
  }, [eligible, onChange]);

  return null;
}
