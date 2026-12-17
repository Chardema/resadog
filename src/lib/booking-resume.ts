import { getCalendarDayDifference } from "@/lib/booking-dates";
import { getPetProfileCompletion, isPetBirthDateVerified, type PetProfileData } from "@/lib/pets";
import { isPublicCalendarServiceType } from "@/lib/public-calendar";
import { SERVICE_TYPES, type AppServiceType } from "@/lib/services";

/**
 * « Reprendre la même garde » (spec 09, R3, C16 à C23). Seule une garde
 * terminée se reprend : annulée (absence comprise), refusée, expirée ou pas
 * encore finie, aucun bouton (C21).
 */
export function canResumeBooking(booking: { status: string }) {
  return booking.status === "COMPLETED";
}

type ResumePet = PetProfileData & { id: string; ownerId: string };

export type ResumeBookingSource = {
  clientId: string;
  status: string;
  serviceType: string;
  startDate: Date;
  endDate: Date;
  startTime: string | null;
  endTime: string | null;
  pets: ResumePet[];
  /** Ancien champ, lu quand `pets` est vide (comme l'historique). */
  pet: ResumePet | null;
};

/** Ce que la page de réservation reprend. Ni prix, ni notes, ni code promo (C17, C18). */
export type BookingResume = {
  serviceType: AppServiceType;
  petIds: string[];
  /** Nuits (hébergement) ou jours (garderie, garde à domicile) ; null pour visites et promenades. */
  duration: number | null;
  startTime: string | null;
  endTime: string | null;
};

const dateKeyOf = (date: Date) => date.toISOString().slice(0, 10);

export function getResumeDuration(serviceType: AppServiceType, startDate: Date, endDate: Date) {
  if (!isPublicCalendarServiceType(serviceType)) return null;
  const days = getCalendarDayDifference(dateKeyOf(startDate), dateKeyOf(endDate));
  const duration = serviceType === "BOARDING" ? days : days + 1;
  return Number.isInteger(duration) && duration >= 1 ? duration : null;
}

/**
 * Relue côté serveur (C19, C20). `null` : garde d'un autre client, pas
 * terminée, prestation inconnue, animal supprimé, fiche incomplète ou date
 * de naissance non vérifiée. La page s'ouvre alors vide, avec T14.
 */
export function buildBookingResume(booking: ResumeBookingSource | null, userId: string): BookingResume | null {
  if (!booking || booking.clientId !== userId || !canResumeBooking(booking)) return null;
  if (!SERVICE_TYPES.includes(booking.serviceType as AppServiceType)) return null;
  const serviceType = booking.serviceType as AppServiceType;
  const pets = booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [];
  if (pets.length === 0) return null;
  const petsValid = pets.every(
    (pet) => pet.ownerId === userId && getPetProfileCompletion(pet).isComplete && isPetBirthDateVerified(pet)
  );
  if (!petsValid) return null;
  return {
    serviceType,
    petIds: pets.map((pet) => pet.id),
    duration: getResumeDuration(serviceType, booking.startDate, booking.endDate),
    startTime: booking.startTime || null,
    endTime: booking.endTime || null,
  };
}
