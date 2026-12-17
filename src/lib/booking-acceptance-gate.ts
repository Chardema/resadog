import {
  getPetProfileCompletion,
  isPetBirthDateVerified,
  isPetUnderOneYearOn,
  requiresPetBirthDateProof,
  type PetProfileData,
} from "@/lib/pets";
import { calculateBookingPrice, type Species } from "@/lib/pricing";
import type { Prisma } from "@prisma/client";

// Champs de la fiche lus par la porte d'acceptation (jamais renvoyés tels quels).
export const ACCEPTANCE_PET_SELECT = {
  id: true, name: true, breed: true, imageUrl: true, species: true, age: true, birthDate: true,
  birthDateProofUrl: true, birthDateVerifiedAt: true, weight: true, gender: true, spayedNeutered: true,
  medicalInfo: true, behaviorNotes: true, feedingSchedule: true, medications: true, vetInfo: true, emergencyContact: true,
} satisfies Prisma.PetSelect;

/**
 * Porte d'acceptation d'une demande en ligne (spec 07, C21 à C27).
 *
 * Même règle pour le serveur (`claimBookingForConfirmation`, avant tout appel
 * Stripe) et pour le bloc « Avant d'accepter » de l'écran de l'équipe, qui
 * n'est qu'un confort. La réservation directe n'y passe pas (C25).
 */

// Textes de la spec (T17 à T19, T21, T28), traduits dans les catalogues
// i18n.*.generated.ts. `{animal}` est remplacé après traduction.
export const ACCEPTANCE_GATE_TEXTS = {
  title: "Avant d’accepter",
  emailConfirmed: "Adresse e-mail confirmée",
  profileComplete: "Fiche complète",
  birthDateVerified: "Date de naissance vérifiée",
  cardAuthorization: "Carte réservée environ 7 jours à partir de la demande",
  profileIncomplete: "Impossible d’accepter : la fiche de {animal} n’est pas complète.",
  birthDateUnverified: "Impossible d’accepter : la date de naissance de {animal} n’est pas vérifiée.",
  emailUnconfirmed: "Impossible d’accepter : l’adresse e-mail du client n’est pas confirmée.",
  blockedHint: "Impossible d’accepter : voir les points en rouge ci-dessus.",
  puppySurchargeDue: "la date de naissance vérifiée ne correspond pas à ce que le client a indiqué : le supplément chiot est dû. Le montant réservé sur la carte ne change pas.",
  puppySurchargeNotDue: "la date de naissance vérifiée ne correspond pas à ce que le client a indiqué : le supplément chiot n’est pas dû. Le montant réservé sur la carte ne change pas.",
} as const;

// Identifiant du bloc des raisons, unique par demande : le bouton Accepter
// désactivé le référence avec aria-describedby.
export function getAcceptanceGateReasonsId(bookingId: string) {
  return `acceptance-gate-reasons-${bookingId}`;
}

export function getAcceptButtonDescribedBy(bookingId: string, failureCount: number) {
  return failureCount > 0 ? getAcceptanceGateReasonsId(bookingId) : undefined;
}

export function formatAcceptanceGateText(text: string, petName: string) {
  return text.replace(/\{animal\}/g, petName);
}

export type AcceptanceGateCode =
  | "PET_PROFILE_INCOMPLETE"
  | "PET_BIRTH_DATE_UNVERIFIED"
  | "CLIENT_EMAIL_UNCONFIRMED";

export type AcceptanceGatePet = PetProfileData & { name: string };

export type AcceptanceGateBooking = {
  client: { role?: string | null; emailVerified?: Date | string | null };
  pets: AcceptanceGatePet[];
  pet?: AcceptanceGatePet | null;
};

export type AcceptanceGateFailure = { code: AcceptanceGateCode; message: string };

export type AcceptanceGate = {
  emailConfirmed: boolean;
  // Faux pour un client administrateur : exemption de `requiresPetBirthDateProof`.
  birthDateProofRequired: boolean;
  incompletePetNames: string[];
  unverifiedPetNames: string[];
  // Dans l'ordre : fiches, dates de naissance, adresse e-mail.
  failures: AcceptanceGateFailure[];
};

export function getBookingPets<T>(booking: { pets: T[]; pet?: T | null }): T[] {
  if (booking.pets.length > 0) return booking.pets;
  return booking.pet ? [booking.pet] : [];
}

export function getAcceptanceGate(booking: AcceptanceGateBooking): AcceptanceGate {
  const birthDateProofRequired = requiresPetBirthDateProof(booking.client.role);
  const pets = getBookingPets(booking);
  // Règle de la fiche inchangée (C16) ; sans justificatif exigé, comme à
  // l'enregistrement de la fiche par un administrateur.
  const incompletePetNames = pets
    .filter((pet) => !getPetProfileCompletion(pet, birthDateProofRequired ? {} : { requireBirthDateProof: false }).isComplete)
    .map((pet) => pet.name);
  const unverifiedPetNames = birthDateProofRequired
    ? pets.filter((pet) => !isPetBirthDateVerified(pet)).map((pet) => pet.name)
    : [];
  const emailConfirmed = Boolean(booking.client.emailVerified);

  const failures: AcceptanceGateFailure[] = [
    ...incompletePetNames.map((name) => ({
      code: "PET_PROFILE_INCOMPLETE" as const,
      message: formatAcceptanceGateText(ACCEPTANCE_GATE_TEXTS.profileIncomplete, name),
    })),
    ...unverifiedPetNames.map((name) => ({
      code: "PET_BIRTH_DATE_UNVERIFIED" as const,
      message: formatAcceptanceGateText(ACCEPTANCE_GATE_TEXTS.birthDateUnverified, name),
    })),
    ...(emailConfirmed
      ? []
      : [{ code: "CLIENT_EMAIL_UNCONFIRMED" as const, message: ACCEPTANCE_GATE_TEXTS.emailUnconfirmed }]),
  ];

  return { emailConfirmed, birthDateProofRequired, incompletePetNames, unverifiedPetNames, failures };
}

type PuppyCheckPet = {
  id: string;
  name: string;
  species: Species;
  age?: number | null;
  birthDate?: Date | null;
  birthDateVerifiedAt?: Date | string | null;
};

export type PuppySurchargeMismatch = { petName: string; surchargeDue: boolean };

/**
 * Alerte T21 (C27) : la date de naissance vérifiée contredit le supplément
 * chiot compté dans le prix enregistré de la demande. Lecture seule : le prix
 * n'est jamais modifié et rien n'est bloqué.
 *
 * Le prix avant remises enregistré à la création est comparé au prix de grille
 * recalculé avec la date vérifiée, puis avec le statut chiot inverse. L'alerte
 * ne part que si seul le statut inverse explique le prix enregistré.
 */
export function getPuppySurchargeMismatches(input: {
  serviceType: string;
  requestedAt: Date;
  startDate: Date;
  endDate: Date;
  startTime?: string | null;
  endTime?: string | null;
  priceBeforeDiscounts?: number | null;
  visitSlots?: { date: string; startTime: string; duration: number }[];
  pets: PuppyCheckPet[];
}): PuppySurchargeMismatch[] {
  const storedPrice = input.priceBeforeDiscounts;
  if (storedPrice == null || input.pets.length === 0) return [];

  const startDate = input.startDate.toISOString().slice(0, 10);
  const grossPrice = (pets: PuppyCheckPet[]) => calculateBookingPrice({
    requestedAt: input.requestedAt,
    serviceType: input.serviceType,
    pets,
    startDate,
    endDate: input.endDate.toISOString().slice(0, 10),
    startTime: input.startTime || undefined,
    endTime: input.endTime || undefined,
    visitSlots: input.visitSlots,
  }).priceBeforeDiscounts;
  const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.005;

  const verifiedPrice = grossPrice(input.pets);
  if (sameAmount(verifiedPrice, storedPrice)) return [];

  return input.pets.flatMap((pet) => {
    if (!pet.birthDate || !isPetBirthDateVerified(pet)) return [];
    const surchargeDue = isPetUnderOneYearOn(pet.birthDate, `${startDate}T12:00:00.000Z`);
    const declaredPets = input.pets.map((candidate) => candidate.id === pet.id
      ? { ...candidate, birthDate: null, age: surchargeDue ? 2 : 0.5 }
      : candidate);
    const declaredPrice = grossPrice(declaredPets);
    if (sameAmount(declaredPrice, verifiedPrice)) return [];
    return sameAmount(declaredPrice, storedPrice) ? [{ petName: pet.name, surchargeDue }] : [];
  });
}
