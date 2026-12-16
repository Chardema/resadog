"use client";

import { useEffect, useState } from "react";
import {
  calculateSameDayDurationMinutes,
  calculateServiceDurationMinutes,
  isValidDayCareSchedule,
} from "@/lib/pricing";
import { isOvernightServiceType } from "@/lib/services";
import { getCalendarDayDifference, getInclusiveCalendarDayCount } from "@/lib/booking-dates";
import { getUniqueVisitDates, getValidVisitSlots, isHourlyService } from "./bookingShared";
import type { BookingFormData, DateConfig, VisitSlot } from "./types";

export function useAvailability({
  formData,
  visitSlots,
  petConfigs,
  useSameDates,
  activePetIds,
}: {
  formData: BookingFormData;
  visitSlots: VisitSlot[];
  petConfigs: Record<string, DateConfig>;
  useSameDates: boolean;
  activePetIds: string[];
}) {
  // Disponibilités (Global status)
  const [availabilityStatus, setAvailabilityStatus] = useState<{
    checking: boolean;
    available: boolean;
    message: string;
    unavailableDates: string[];
  }>({
    checking: false,
    available: true,
    message: "",
    unavailableDates: [],
  });

  // Check Availability
  useEffect(() => {
    const check = async () => {
      const configsToCheck: {petIds: string[], config: DateConfig}[] = [];

      if (useSameDates) {
          configsToCheck.push({
              petIds: activePetIds,
              config: {
                  startDate: formData.startDate,
                  endDate: formData.endDate,
                  startTime: formData.startTime,
                  endTime: formData.endTime,
                  visitSlots
              }
          });
      } else {
          activePetIds.forEach(id => {
              if (petConfigs[id]) {
                  configsToCheck.push({ petIds: [id], config: petConfigs[id] });
              }
          });
      }

      // resetAvailability est déclarée après l'effet, comme dans la page : l'effet
      // ne s'exécute qu'après le rendu.
      // eslint-disable-next-line react-hooks/immutability
      if (configsToCheck.length === 0) { resetAvailability(); return; }

      const selectionIsComplete = configsToCheck.every(({ config }) => {
        if (isHourlyService(formData.serviceType)) return getValidVisitSlots(config.visitSlots).length > 0;
        if (!config.startDate || !config.endDate) return false;
        if (formData.serviceType === "HOUSE_SITTING") {
          return getInclusiveCalendarDayCount(config.startDate, config.endDate) > 0
            && calculateSameDayDurationMinutes(config) > 0;
        }
        if (formData.serviceType === "DAY_CARE") {
          return isValidDayCareSchedule(config);
        }
        const durationMinutes = calculateServiceDurationMinutes(config);
        if (isOvernightServiceType(formData.serviceType)) {
          return getCalendarDayDifference(config.startDate, config.endDate) > 0 && durationMinutes > 0;
        }
        return durationMinutes > 0;
      });
      if (!selectionIsComplete) { resetAvailability(); return; }

      setAvailabilityStatus(p => ({ ...p, checking: true }));
      let allAvailable = true;
      let globalMessage = "";
      const allUnavailableDates: string[] = [];

      for (const item of configsToCheck) {
          const { config } = item;

          try {
             let datesToCheck: string[] = [];
             if (isHourlyService(formData.serviceType)) {
                 datesToCheck = getUniqueVisitDates(config.visitSlots);
             } else {
                 datesToCheck = [config.startDate, config.endDate];
             }

             if (datesToCheck.length === 0) continue;

             const start = isHourlyService(formData.serviceType) ? datesToCheck[0] : config.startDate;
             const end = isHourlyService(formData.serviceType) ? datesToCheck[datesToCheck.length-1] : config.endDate;
             const params = new URLSearchParams({
               startDate: start,
               endDate: end,
               serviceType: formData.serviceType,
             });
             if (isHourlyService(formData.serviceType)) {
               params.set("dates", datesToCheck.join(","));
               params.set("slots", JSON.stringify(getValidVisitSlots(config.visitSlots)));
             }

             const res = await fetch(`/api/availability/check?${params.toString()}`);
             if (res.ok) {
                 const data = await res.json();
                 if (!data.available) {
                     allAvailable = false;
                     allUnavailableDates.push(...data.unavailableDates);
                     globalMessage = "Certaines dates sont indisponibles";
                 }
             } else {
                 allAvailable = false;
                 globalMessage = "Erreur vérification";
             }
          } catch { allAvailable = false; globalMessage = "Erreur connexion"; }
      }

      if (allAvailable && globalMessage === "") {
          setAvailabilityStatus({ checking: false, available: true, message: "Créneau disponible", unavailableDates: [] });
      } else {
          setAvailabilityStatus({ checking: false, available: false, message: globalMessage || "Créneau indisponible", unavailableDates: allUnavailableDates });
      }
    };

    const timer = setTimeout(check, 800);
    return () => clearTimeout(timer);
  }, [formData, visitSlots, petConfigs, useSameDates, activePetIds]);

  const resetAvailability = () => setAvailabilityStatus({ checking: false, available: true, message: "", unavailableDates: [] });
  return availabilityStatus;
}
