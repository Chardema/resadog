/**
 * Offre 2 : -10 % sur la 1re réservation en ligne (hébergement seul, A1).
 *
 * L'éligibilité est calculée par le serveur uniquement : compte connecté,
 * e-mail vérifié et aucune réservation antérieure « consommante », toutes
 * prestations et toutes origines (réservations directes admin comprises).
 * Anti-abus minimal : le même test porte sur les autres comptes ayant le même
 * e-mail (en minuscules) ou le même téléphone normalisé. Ni empreinte
 * d'appareil ni adresse IP.
 */

import type { BookingStatus, CancellationOrigin, PaymentStatus, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { isDirectPayment } from "@/lib/direct-booking";
import { FIRST_BOOKING_OFFER_SERVICES, isOfferApplicable, OFFERS, type OffersConfig } from "@/lib/offers";

type Db = PrismaClient | Prisma.TransactionClient;

export type FirstBookingHistoryEntry = {
  id: string;
  createdAt: Date;
  status: BookingStatus;
  cancellationOrigin: CancellationOrigin | null;
  // Passé à true à l'acceptation d'une demande en ligne (capture Stripe).
  depositPaid: boolean;
  discountSource: string | null;
  firstBookingConflictAt: Date | null;
  payment: { status: PaymentStatus; stripePaymentId: string | null; paymentMethod: string | null } | null;
};

const HISTORY_SELECT = {
  id: true,
  createdAt: true,
  status: true,
  cancellationOrigin: true,
  depositPaid: true,
  discountSource: true,
  firstBookingConflictAt: true,
  payment: { select: { status: true, stripePaymentId: true, paymentMethod: true } },
} satisfies Prisma.BookingSelect;

/**
 * Paiement autorisé. Le Checkout passe le paiement en PROCESSING dès
 * l'ouverture de la session, sans PaymentIntent : l'autorisation n'existe
 * qu'une fois `stripePaymentId` renseigné par le webhook.
 */
export function isPaymentAuthorized(payment: FirstBookingHistoryEntry["payment"]) {
  if (!payment) return false;
  return payment.status === "SUCCEEDED" || (payment.status === "PROCESSING" && Boolean(payment.stripePaymentId));
}

/** Annulation intervenue après l'acceptation (sinon : annulation avant acceptation). */
function wasAcceptedBeforeCancellation(booking: FirstBookingHistoryEntry) {
  return booking.depositPaid
    || booking.cancellationOrigin === "PAYMENT_DEFAULT"
    // Réservation directe : enregistrée directement en CONFIRMED.
    || isDirectPayment(booking.payment?.paymentMethod);
}

/**
 * Réservation qui consomme le droit à l'offre :
 * - ACCEPTING, CONFIRMED, IN_PROGRESS, COMPLETED ;
 * - CANCELLING / CANCELLED d'origine CLIENT ou PAYMENT_DEFAULT après acceptation ;
 * - PENDING dont le paiement est déjà autorisé.
 * Non consommante : PENDING sans autorisation, EXPIRED, refus ou annulation par
 * l'équipe (TEAM), annulation avant acceptation.
 */
export function isConsumingBooking(booking: FirstBookingHistoryEntry) {
  switch (booking.status) {
    case "ACCEPTING":
    case "CONFIRMED":
    case "IN_PROGRESS":
    case "COMPLETED":
      return true;
    case "CANCELLING":
    case "CANCELLED":
      return (booking.cancellationOrigin === "CLIENT" || booking.cancellationOrigin === "PAYMENT_DEFAULT")
        && wasAcceptedBeforeCancellation(booking);
    case "PENDING":
      return isPaymentAuthorized(booking.payment);
    default:
      return false;
  }
}

/** Droit à l'offre : aucune autre réservation consommante. */
export function hasFirstBookingRight(history: FirstBookingHistoryEntry[], excludeBookingId?: string) {
  return !history.some((booking) => booking.id !== excludeBookingId && isConsumingBooking(booking));
}

function precedes(a: Pick<FirstBookingHistoryEntry, "id" | "createdAt">, b: Pick<FirstBookingHistoryEntry, "id" | "createdAt">) {
  const delta = a.createdAt.getTime() - b.createdAt.getTime();
  return delta < 0 || (delta === 0 && a.id < b.id);
}

/**
 * Deux paiements ouverts en parallèle : une seule demande remisée garde le
 * droit. Une réservation acceptée (ou annulée après acceptation) l'emporte
 * toujours ; entre deux demandes seulement autorisées, la plus ancienne
 * l'emporte. Règle déterministe, identique à l'autorisation et à l'acceptation.
 */
export function findFirstBookingConflict(
  target: Pick<FirstBookingHistoryEntry, "id" | "createdAt">,
  history: FirstBookingHistoryEntry[]
) {
  return history.find((booking) => (
    booking.id !== target.id
    && isConsumingBooking(booking)
    && (booking.status !== "PENDING" || precedes(booking, target))
  )) ?? null;
}

// --- Identité (anti-abus minimal) -------------------------------------------

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/**
 * Téléphone réduit à ses chiffres, indicatif inclus : « 06 12 34 56 78 »,
 * « +33 6 12 34 56 78 » et « 0033612345678 » donnent « 33612345678 ».
 * Un numéro trop court n'est pas comparé.
 */
export function normalizePhone(phone?: string | null) {
  if (!phone) return null;
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) {
    // Indicatif déjà présent.
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (/^0\d{9}$/.test(digits)) {
    digits = `33${digits.slice(1)}`;
  }
  // « +33 (0)6… » : zéro national conservé après l'indicatif.
  if (/^330\d{9}$/.test(digits)) digits = `33${digits.slice(3)}`;
  return digits.length >= 8 ? digits : null;
}

type IdentityUser = { id: string; email: string; phone: string | null };

/** Le compte, et les autres comptes au même e-mail (casse ignorée) ou au même téléphone. */
export async function findFirstBookingIdentityUserIds(db: Db, user: IdentityUser) {
  const ids = new Set([user.id]);
  const sameEmail = await db.user.findMany({
    where: { email: { equals: normalizeEmail(user.email), mode: "insensitive" } },
    select: { id: true },
  });
  sameEmail.forEach(({ id }) => ids.add(id));

  const phone = normalizePhone(user.phone);
  if (phone) {
    // Préfiltre SQL sur les 9 derniers chiffres, comparaison exacte ensuite.
    const suffix = `%${phone.slice(-9)}`;
    const candidates = await db.$queryRaw<{ id: string; phone: string | null }[]>`
      SELECT "id", "phone" FROM "User"
      WHERE "phone" IS NOT NULL AND regexp_replace("phone", '[^0-9]', '', 'g') LIKE ${suffix}`;
    candidates
      .filter((candidate) => normalizePhone(candidate.phone) === phone)
      .forEach(({ id }) => ids.add(id));
  }
  return [...ids];
}

/**
 * Verrou transactionnel par client : e-mail normalisé et téléphone normalisé,
 * pris dans un ordre fixe pour que deux comptes liés ne se bloquent pas
 * mutuellement. À appeler dans une transaction.
 */
export async function lockFirstBookingIdentity(tx: Prisma.TransactionClient, user: IdentityUser) {
  const phone = normalizePhone(user.phone);
  const keys = [
    `first-booking:email:${normalizeEmail(user.email)}`,
    ...(phone ? [`first-booking:phone:${phone}`] : []),
  ].sort();
  for (const key of keys) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

export async function loadFirstBookingHistory(db: Db, user: IdentityUser): Promise<FirstBookingHistoryEntry[]> {
  const clientIds = await findFirstBookingIdentityUserIds(db, user);
  return db.booking.findMany({ where: { clientId: { in: clientIds } }, select: HISTORY_SELECT });
}

// --- Éligibilité ---------------------------------------------------------------

export type FirstBookingIneligibility =
  | "OFFER_INACTIVE"
  | "SERVICE_EXCLUDED"
  | "NOT_SIGNED_IN"
  | "EMAIL_NOT_VERIFIED"
  | "PREVIOUS_BOOKING";

export type FirstBookingEligibility =
  | { eligible: true; reason: null }
  | { eligible: false; reason: FirstBookingIneligibility };

const ineligible = (reason: FirstBookingIneligibility): FirstBookingEligibility => ({ eligible: false, reason });

/**
 * Éligibilité à l'offre pour une demande créée à `requestedAt`. Interrupteur
 * coupé ou lancement à venir : jamais éligible, aucune requête en base.
 */
export async function getFirstBookingEligibility(input: {
  userId?: string | null;
  serviceType?: string;
  requestedAt?: Date;
  offers?: OffersConfig;
  db?: Db;
}): Promise<FirstBookingEligibility> {
  const db = input.db ?? prisma;
  if (!isOfferApplicable("FIRST_BOOKING", input.requestedAt ?? new Date(), input.offers ?? OFFERS)) {
    return ineligible("OFFER_INACTIVE");
  }
  if (input.serviceType !== undefined && !FIRST_BOOKING_OFFER_SERVICES.includes(input.serviceType)) {
    return ineligible("SERVICE_EXCLUDED");
  }
  if (!input.userId) return ineligible("NOT_SIGNED_IN");

  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: { id: true, email: true, phone: true, emailVerified: true },
  });
  if (!user) return ineligible("NOT_SIGNED_IN");
  if (!user.emailVerified) return ineligible("EMAIL_NOT_VERIFIED");

  const history = await loadFirstBookingHistory(db, user);
  return hasFirstBookingRight(history) ? { eligible: true, reason: null } : ineligible("PREVIOUS_BOOKING");
}

const LOCK_OPTIONS = { maxWait: 5_000, timeout: 10_000 };

/**
 * Checkout (nouvelle session ou session réutilisée) : le droit est revérifié
 * sous verrou. Faux si une autre réservation consommante existe désormais ;
 * la demande ne doit alors pas être payée au prix remisé.
 */
export async function recheckFirstBookingAtCheckout(booking: { id: string; clientId: string }, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: booking.clientId },
      select: { id: true, email: true, phone: true, emailVerified: true },
    });
    if (!user?.emailVerified) return false;
    await lockFirstBookingIdentity(tx, user);
    return hasFirstBookingRight(await loadFirstBookingHistory(tx, user), booking.id);
  }, LOCK_OPTIONS);
}

/**
 * Réception d'une autorisation : les demandes remisées encore en attente qui
 * ont perdu le droit (deux paiements en parallèle) sont signalées. Renvoie les
 * identifiants nouvellement signalés.
 */
export async function flagFirstBookingConflicts(clientId: string, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: clientId }, select: { id: true, email: true, phone: true } });
    if (!user) return [];
    await lockFirstBookingIdentity(tx, user);
    const history = await loadFirstBookingHistory(tx, user);
    const conflicted = history
      .filter((booking) => (
        booking.discountSource === "FIRST_BOOKING"
        && booking.status === "PENDING"
        && booking.firstBookingConflictAt === null
        && findFirstBookingConflict(booking, history) !== null
      ))
      .map((booking) => booking.id);
    if (conflicted.length > 0) {
      await tx.booking.updateMany({
        where: { id: { in: conflicted }, firstBookingConflictAt: null },
        data: { firstBookingConflictAt: new Date() },
      });
    }
    return conflicted;
  }, LOCK_OPTIONS);
}

/**
 * Acceptation admin d'une demande remisée : renvoie la réservation qui a déjà
 * consommé le droit, ou null. À appeler dans la transaction d'acceptation.
 */
export async function findFirstBookingConflictForAcceptance(
  tx: Prisma.TransactionClient,
  booking: { id: string; createdAt: Date; client: IdentityUser }
) {
  await lockFirstBookingIdentity(tx, booking.client);
  return findFirstBookingConflict(booking, await loadFirstBookingHistory(tx, booking.client));
}

export const FIRST_BOOKING_CONFLICT_ADMIN_MESSAGE =
  "Offre 1re réservation déjà utilisée par une autre réservation de ce client (même compte, e-mail ou téléphone). Cette demande ne peut pas être acceptée à son prix remisé : refusez-la, le client pourra refaire une demande au prix normal.";
