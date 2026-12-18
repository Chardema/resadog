import { LEGAL_INFORMATION } from "@/lib/legal";
import { extractServiceDetails } from "@/lib/booking-details";
import { isDropOffService } from "@/lib/booking-attendance";
import { getServiceLabel } from "@/lib/services";
import { formatLetterDate } from "@/lib/booking-locale-format";
import { getStoredPricingSummary } from "@/lib/booking-pricing-summary";
import type { DiscountSource } from "@/lib/offers";

type BookingForEmail = {
  id: string;
  startDate: Date;
  endDate: Date;
  startTime?: string | null;
  endTime?: string | null;
  specialRequests?: string | null;
  totalPrice: number;
  serviceType: string;
  notes?: string | null;
  priceBeforeDiscounts?: number | null;
  discountSource?: DiscountSource | null;
  discountAmount?: number | null;
  pets?: { name: string }[];
  pet?: { name: string | null } | null;
};

const formatDate = (date: Date) =>
  formatLetterDate(date, "fr-FR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

// Même date en anglais pour le bloc anglais des e-mails : « 19 December 2026 ».
const formatDateEn = (date: Date) =>
  formatLetterDate(date, "en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

const formatShortDate = (date: Date) => date.toLocaleDateString("fr-FR", { timeZone: "UTC" });

type ServicePeriodInput = Pick<BookingForEmail, "startDate" | "endDate" | "startTime" | "endTime">;

// Période de la prestation pour les factures et le Checkout Stripe, avec une
// seule mention du fuseau : « du 4 janvier 2027 à 18:00 au 7 janvier 2027
// à 10:00 (heure de Paris) », ou « le 4 janvier 2027 de 09:00 à 18:00
// (heure de Paris) » pour une prestation sur un seul jour.
export function formatServicePeriod(booking: ServicePeriodInput, dateStyle: "long" | "short" = "long") {
  const format = dateStyle === "long" ? formatDate : formatShortDate;
  const start = format(new Date(booking.startDate));
  const end = format(new Date(booking.endDate));
  const startTime = booking.startTime?.trim() || null;
  const endTime = booking.endTime?.trim() || null;
  const timeZoneNote = startTime || endTime ? " (heure de Paris)" : "";

  if (start === end) {
    if (startTime && endTime && startTime !== endTime) return `le ${start} de ${startTime} à ${endTime}${timeZoneNote}`;
    const time = startTime || endTime;
    return `le ${start}${time ? ` à ${time}` : ""}${timeZoneNote}`;
  }

  return `du ${start}${startTime ? ` à ${startTime}` : ""} au ${end}${endTime ? ` à ${endTime}` : ""}${timeZoneNote}`;
}

function getBookingPetNames(booking: BookingForEmail) {
  if (booking.pets && booking.pets.length > 0) {
    return booking.pets.map((pet) => pet.name).join(", ");
  }

  return booking.pet?.name || "Votre compagnon";
}

export function getBookingEmailDetails(booking: BookingForEmail) {
  return {
    bookingId: booking.id,
    petName: getBookingPetNames(booking),
    serviceLabel: getServiceLabel(booking.serviceType),
    startDate: `${formatDate(booking.startDate)}${booking.startTime ? ` à ${booking.startTime} (Paris)` : ""}`,
    endDate: `${formatDate(booking.endDate)}${booking.endTime ? ` à ${booking.endTime} (Paris)` : ""}`,
    startDateEn: `${formatDateEn(booking.startDate)}${booking.startTime ? ` at ${booking.startTime} (Paris)` : ""}`,
    endDateEn: `${formatDateEn(booking.endDate)}${booking.endTime ? ` at ${booking.endTime} (Paris)` : ""}`,
    // Période complète pour la facture : une seule mention du fuseau.
    period: formatServicePeriod(booking),
    serviceAddress: isDropOffService(booking.serviceType) ? LEGAL_INFORMATION.address : extractServiceDetails(booking.specialRequests)?.serviceAddress || "Adresse à convenir avec notre équipe",
    totalPrice: booking.totalPrice,
    // Remise enregistrée à la création (null pour les anciennes réservations).
    pricingSummary: getStoredPricingSummary(booking),
  };
}
