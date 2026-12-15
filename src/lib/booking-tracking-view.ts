import { parisAppointment } from "@/lib/booking-dates";
import { getPetProfileCompletion, isPetBirthDateVerified, requiresPetBirthDateProof, type PetProfileData } from "@/lib/pets";

// Lien privé de suivi (lot 2a, C29 à C34) : validité du lien et contenu de la
// page, sans accès à la base. Le contenu est une liste blanche : prénom de
// l'animal, prestation, dates et heures, état, ce qui manque, montant. Jamais
// l'e-mail, le téléphone, le nom de famille, l'adresse, la carte, le
// justificatif ni la fiche elle-même (C31).

const DAY_MS = 24 * 60 * 60 * 1000;
export const TRACKING_LINK_GRACE_DAYS = 30;

export type TrackingState = "TO_COMPLETE" | "COMPLETE" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED";
export type TrackingMissingItem = { kind: "profile" | "proof" | "verification"; animal: string };

export type TrackingView = {
  state: TrackingState;
  petNames: string[];
  serviceType: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  totalPrice: number;
  // Montant débité à l'acceptation (acompte ou total) : seulement si acceptée.
  chargedAtAcceptance: number | null;
  // « Rien n'a été débité. » : seulement si la demande est close sans débit.
  nothingCharged: boolean;
  missing: TrackingMissingItem[];
};

export type TrackingBooking = {
  status: string;
  serviceType: string;
  startDate: Date;
  endDate: Date;
  startTime: string | null;
  endTime: string | null;
  totalPrice: number;
  depositAmount: number | null;
  cancellationOrigin: string | null;
  cancelledAt: Date | null;
  updatedAt: Date;
  client: { role: string; emailVerified: Date | null };
  pet: TrackingPet | null;
  pets: TrackingPet[];
  payment: { capturedAmount: number } | null;
};

type TrackingPet = PetProfileData & { id: string; name: string };

const ACCEPTED_STATUSES = new Set(["CONFIRMED", "IN_PROGRESS", "COMPLETED"]);

// Fin de validité du lien. Demande close (refusée, annulée, expirée) : 30 jours
// après la clôture. Sinon : 30 jours après la fin de la garde, que la demande
// soit acceptée ou encore en attente. EXPIRED n'a pas de date dédiée : la
// dernière mise à jour de la demande sert de date de clôture.
export function getTrackingLinkExpiry(booking: Pick<TrackingBooking, "status" | "endDate" | "endTime" | "cancelledAt" | "updatedAt">) {
  let closedAt: Date | null = null;
  if (booking.status === "CANCELLED") closedAt = booking.cancelledAt ?? booking.updatedAt;
  if (booking.status === "EXPIRED") closedAt = booking.updatedAt;
  const reference = closedAt ?? parisAppointment(booking.endDate, booking.endTime ?? "23:59") ?? booking.endDate;
  return new Date(reference.getTime() + TRACKING_LINK_GRACE_DAYS * DAY_MS);
}

export function isTrackingLinkValid(booking: Parameters<typeof getTrackingLinkExpiry>[0], now = new Date()) {
  return getTrackingLinkExpiry(booking).getTime() > now.getTime();
}

function bookingPets(booking: Pick<TrackingBooking, "pet" | "pets">) {
  const pets = booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [];
  return pets.filter((pet, index) => pets.findIndex((other) => other.id === pet.id) === index);
}

// Ce qui manque avant que Mégane puisse accepter (T24) : fiche, justificatif,
// puis vérification de la date de naissance, animal par animal.
export function getTrackingMissingItems(booking: Pick<TrackingBooking, "pet" | "pets" | "client">): TrackingMissingItem[] {
  const proofRequired = requiresPetBirthDateProof(booking.client.role);
  return bookingPets(booking).flatMap((pet) => {
    const animal = pet.name;
    const verified = isPetBirthDateVerified(pet);
    const { missingFields } = getPetProfileCompletion(pet, { requireBirthDateProof: proofRequired && !verified });
    const items: TrackingMissingItem[] = [];
    if (missingFields.some(({ key }) => key !== "birthDateProofUrl")) items.push({ kind: "profile", animal });
    if (missingFields.some(({ key }) => key === "birthDateProofUrl")) items.push({ kind: "proof", animal });
    else if (proofRequired && !verified) items.push({ kind: "verification", animal });
    return items;
  });
}

function trackingState(booking: TrackingBooking, missing: TrackingMissingItem[]): TrackingState {
  if (ACCEPTED_STATUSES.has(booking.status)) return "ACCEPTED";
  if (booking.status === "EXPIRED") return "EXPIRED";
  if (booking.status === "CANCELLED" || booking.status === "CANCELLING") {
    return booking.cancellationOrigin === "TEAM" ? "DECLINED" : "CANCELLED";
  }
  // PENDING et ACCEPTING : « Dossier complet » seulement si rien ne manque et
  // que l'adresse du client est confirmée (C21).
  return missing.length === 0 && booking.client.emailVerified ? "COMPLETE" : "TO_COMPLETE";
}

export function buildTrackingView(booking: TrackingBooking): TrackingView {
  const missing = getTrackingMissingItems(booking);
  const state = trackingState(booking, missing);
  const closed = state === "DECLINED" || state === "CANCELLED" || state === "EXPIRED";
  return {
    state,
    petNames: bookingPets(booking).map((pet) => pet.name),
    serviceType: booking.serviceType,
    startDate: booking.startDate.toISOString().slice(0, 10),
    endDate: booking.endDate.toISOString().slice(0, 10),
    startTime: booking.startTime,
    endTime: booking.endTime,
    totalPrice: booking.totalPrice,
    chargedAtAcceptance: state === "ACCEPTED" ? booking.depositAmount ?? booking.totalPrice : null,
    nothingCharged: closed && booking.status !== "CANCELLING" && (booking.payment?.capturedAmount ?? 0) === 0,
    missing: state === "TO_COMPLETE" ? missing : [],
  };
}
