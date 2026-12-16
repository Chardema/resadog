import { getTodayDateKey, parisAppointment } from "@/lib/booking-dates";
import { getPetProfileCompletion, isPetBirthDateVerified, requiresPetBirthDateProof, type PetProfileData } from "@/lib/pets";

// Lien privé de suivi (lot 2a, C29 à C34) : validité du lien et contenu de la
// page, sans accès à la base. Le contenu est une liste blanche : prénom de
// l'animal, prestation, dates et heures, état, ce qui manque, montant. Jamais
// l'e-mail, le téléphone, le nom de famille, l'adresse, la carte, le
// justificatif ni la fiche elle-même (C31).

const DAY_MS = 24 * 60 * 60 * 1000;
export const TRACKING_LINK_GRACE_DAYS = 30;

export type TrackingState = "ADDRESS" | "TO_COMPLETE" | "COMPLETE" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED";
// petId : identifiant de la fiche, pour le bouton « Compléter le dossier ». Ce
// n'est pas une donnée personnelle ; la fiche reste derrière la connexion.
export type TrackingMissingItem = { kind: "profile" | "proof" | "verification"; animal: string; petId: string };

export type TrackingView = {
  state: TrackingState;
  petNames: string[];
  serviceType: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  totalPrice: number;
  // Montant réellement capturé (Payment.capturedAmount, statut encaissé) :
  // seulement si acceptée. Null si rien n'est lisible : aucun chiffre affiché.
  chargedAtAcceptance: number | null;
  // Solde et date de prélèvement : seulement si acceptée, plan acompte + solde
  // et acompte capturé égal à l'acompte prévu.
  balance: { amount: number; dueDate: string } | null;
  // Demande expirée alors que le dossier n'était pas complet.
  expiredIncomplete: boolean;
  // Adresse e-mail du client confirmée (T33 : message sur une demande en attente).
  emailConfirmed: boolean;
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
  paymentPlan: string;
  balanceAmount: number | null;
  balanceDueAt: Date | null;
  cancellationOrigin: string | null;
  cancelledAt: Date | null;
  updatedAt: Date;
  client: { role: string; emailVerified: Date | null };
  pet: TrackingPet | null;
  pets: TrackingPet[];
  payment: { capturedAmount: number; status: string } | null;
};

type TrackingPet = PetProfileData & { id: string; name: string };

const ACCEPTED_STATUSES = new Set(["CONFIRMED", "IN_PROGRESS", "COMPLETED"]);
const CAPTURED_PAYMENT_STATUSES = new Set(["SUCCEEDED", "PARTIALLY_REFUNDED"]);

const toCents = (amount: number) => Math.round(amount * 100);

// Montant réellement encaissé à l'acceptation, tel qu'enregistré (webhook :
// amount_received du paiement). Ni acompte ni total prévus : un paiement non
// encaissé ou à zéro ne donne aucun chiffre.
export function getCapturedAmount(payment: TrackingBooking["payment"]) {
  if (!payment || !CAPTURED_PAYMENT_STATUSES.has(payment.status)) return null;
  return payment.capturedAmount > 0 ? payment.capturedAmount : null;
}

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
    const petId = pet.id;
    const verified = isPetBirthDateVerified(pet);
    const { missingFields } = getPetProfileCompletion(pet, { requireBirthDateProof: proofRequired && !verified });
    const items: TrackingMissingItem[] = [];
    if (missingFields.some(({ key }) => key !== "birthDateProofUrl")) items.push({ kind: "profile", animal, petId });
    if (missingFields.some(({ key }) => key === "birthDateProofUrl")) items.push({ kind: "proof", animal, petId });
    else if (proofRequired && !verified) items.push({ kind: "verification", animal, petId });
    return items;
  });
}

// Action côté client : fiche ou justificatif. La vérification de la date de
// naissance relève de Mégane et ne compte pas comme un manque côté client.
export const isClientActionItem = (item: TrackingMissingItem): item is TrackingMissingItem & { kind: "profile" | "proof" } =>
  item.kind !== "verification";

// « Dossier complet » côté client : plus rien à faire de sa part ET adresse
// e-mail confirmée. Même règle pour la phrase d'expiration de /suivi et pour E7.
export function isClientDossierComplete(booking: Pick<TrackingBooking, "pet" | "pets" | "client">) {
  return !getTrackingMissingItems(booking).some(isClientActionItem) && Boolean(booking.client.emailVerified);
}

function trackingState(booking: TrackingBooking, missing: TrackingMissingItem[]): TrackingState {
  if (ACCEPTED_STATUSES.has(booking.status)) return "ACCEPTED";
  if (booking.status === "EXPIRED") return "EXPIRED";
  if (booking.status === "CANCELLED" || booking.status === "CANCELLING") {
    return booking.cancellationOrigin === "TEAM" ? "DECLINED" : "CANCELLED";
  }
  // PENDING et ACCEPTING : « Dossier complet » seulement si rien ne manque et
  // que l'adresse du client est confirmée (C21). Dossier complet mais adresse
  // non confirmée : « Adresse à confirmer ».
  if (missing.length > 0) return "TO_COMPLETE";
  return booking.client.emailVerified ? "COMPLETE" : "ADDRESS";
}

export function buildTrackingView(booking: TrackingBooking): TrackingView {
  const missing = getTrackingMissingItems(booking);
  const state = trackingState(booking, missing);
  const closed = state === "DECLINED" || state === "CANCELLED" || state === "EXPIRED";
  const charged = state === "ACCEPTED" ? getCapturedAmount(booking.payment) : null;
  const hasBalance =
    charged !== null &&
    booking.paymentPlan === "DEPOSIT_BALANCE" &&
    booking.depositAmount !== null &&
    toCents(charged) === toCents(booking.depositAmount) &&
    booking.balanceAmount !== null &&
    booking.balanceAmount > 0 &&
    booking.balanceDueAt !== null;
  return {
    state,
    petNames: bookingPets(booking).map((pet) => pet.name),
    serviceType: booking.serviceType,
    startDate: booking.startDate.toISOString().slice(0, 10),
    endDate: booking.endDate.toISOString().slice(0, 10),
    startTime: booking.startTime,
    endTime: booking.endTime,
    totalPrice: booking.totalPrice,
    chargedAtAcceptance: charged,
    balance: hasBalance ? { amount: booking.balanceAmount as number, dueDate: getTodayDateKey(booking.balanceDueAt as Date) } : null,
    expiredIncomplete: state === "EXPIRED" && !isClientDossierComplete(booking),
    emailConfirmed: Boolean(booking.client.emailVerified),
    nothingCharged: closed && booking.status !== "CANCELLING" && (booking.payment?.capturedAmount ?? 0) === 0,
    missing: state === "TO_COMPLETE" ? missing : [],
  };
}
