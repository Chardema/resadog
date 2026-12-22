import type { BookingDraft, DraftSimCounts } from "@/lib/booking-draft";
import type { AlertSearch, AlertSpecies } from "@/lib/availability-alert";

// Lien de l'alerte, dates libres : la recherche est reprise dans la simulation
// de l'onglet (service et dates), étape des dates. Rien n'est réservé ni bloqué :
// le tunnel recalcule disponibilité et prix comme pour toute demande.

const DEFAULT_TIMES: Record<AlertSearch["serviceType"], { startTime: string; endTime: string }> = {
  BOARDING: { startTime: "18:00", endTime: "18:00" },
  HOUSE_SITTING: { startTime: "09:30", endTime: "19:30" },
  DAY_CARE: { startTime: "09:00", endTime: "18:00" },
};

const SIM_COUNTS: Record<AlertSpecies, DraftSimCounts> = {
  DOG: { adultDog: 1, puppy: 0, adultCat: 0, kitten: 0 },
  CAT: { adultDog: 0, puppy: 0, adultCat: 1, kitten: 0 },
  DOG_CAT: { adultDog: 1, puppy: 0, adultCat: 1, kitten: 0 },
};

export function draftForAlertSearch(existing: Partial<BookingDraft> | null, search: AlertSearch): BookingDraft {
  const sameService = existing?.serviceType === search.serviceType;
  const times = DEFAULT_TIMES[search.serviceType];
  return {
    simCounts: existing?.simCounts ?? SIM_COUNTS[search.species],
    isSimulationManual: existing?.isSimulationManual ?? false,
    serviceType: search.serviceType,
    startDate: search.startDate,
    endDate: search.endDate,
    startTime: sameService && existing?.startTime ? existing.startTime : times.startTime,
    endTime: sameService && existing?.endTime ? existing.endTime : times.endTime,
    visitSlots: [],
    dayCarePickup: {},
    serviceAddress: existing?.serviceAddress ?? "",
    promoCode: existing?.promoCode ?? "",
    notes: existing?.notes ?? "",
    step: 2,
    addressEntered: existing?.addressEntered ?? false,
    notesEntered: existing?.notesEntered ?? false,
  };
}
