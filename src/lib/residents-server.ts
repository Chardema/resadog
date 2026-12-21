// Offre résidents de Bussy-Saint-Georges : accès à la base. Rien n'est lu ni
// écrit quand RESIDENTS_BUSSY_ACTIF est coupé (les appelants vérifient
// isResidentOfferEnabled avant tout appel).
//
// Usage unique, visite à domicile et garderie confondues :
// - clé unique en base sur l'e-mail normalisé (ResidentOfferUse.emailKey), ce
//   qui couvre un compte créé après une simulation sans compte avec le même
//   e-mail ;
// - même test sur l'historique des comptes liés (même e-mail en minuscules ou
//   même téléphone), comme l'offre 1re réservation.
// Rien n'est consommé à la simulation, ni quand la déclaration de commune
// échoue (l'offre reste disponible) : la ligne n'est écrite qu'à
// l'autorisation du paiement ou à l'acceptation.

import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  isConsumingBooking,
  loadFirstBookingHistory,
  lockFirstBookingIdentity,
  normalizeEmail,
  type FirstBookingHistoryEntry,
} from "@/lib/first-booking-offer";

type Db = PrismaClient | Prisma.TransactionClient;

export type ResidentIdentity = { id: string; email: string; phone: string | null };

export type ResidentOfferUseRecord = {
  bookingId: string;
  // Null : réservation supprimée depuis.
  booking: FirstBookingHistoryEntry | null;
};

export type CreateResidentOfferUseResult = "CREATED" | "EMAIL_TAKEN" | "BOOKING_RECORDED";

/** Accès injectable : les tests passent un dépôt en mémoire. */
export type ResidentOfferRepository = {
  findUser(userId: string): Promise<ResidentIdentity | null>;
  // Réservations du compte et des comptes liés (e-mail ou téléphone).
  loadHistory(user: ResidentIdentity): Promise<FirstBookingHistoryEntry[]>;
  findUse(emailKey: string): Promise<ResidentOfferUseRecord | null>;
  // Respecte les clés uniques emailKey et bookingId, sans lever d'erreur.
  createUse(input: { emailKey: string; userId: string; bookingId: string }): Promise<CreateResidentOfferUseResult>;
  // Reprise conditionnelle : seulement si la ligne pointe encore vers fromBookingId.
  transferUse(input: { emailKey: string; fromBookingId: string; toBookingId: string; userId: string }): Promise<boolean>;
};

const isResidentBooking = (booking: FirstBookingHistoryEntry) => booking.discountSource === "RESIDENT";

/**
 * Offre déjà utilisée : une autre réservation consommante la détient (ligne
 * unique de l'e-mail) ou une réservation consommante d'un compte lié a été
 * remisée par l'offre. excludeBookingId : la demande en cours de paiement.
 */
export async function isResidentOfferUsed(
  user: ResidentIdentity,
  repository: ResidentOfferRepository,
  excludeBookingId?: string
) {
  const use = await repository.findUse(normalizeEmail(user.email));
  if (use && use.bookingId !== excludeBookingId && use.booking && isConsumingBooking(use.booking)) return true;
  const history = await repository.loadHistory(user);
  return history.some((booking) => (
    booking.id !== excludeBookingId && isResidentBooking(booking) && isConsumingBooking(booking)
  ));
}

/** Simulation ou création de demande : rien n'est écrit. Null : compte inconnu. */
export async function getResidentOfferUsage(userId: string, repository: ResidentOfferRepository) {
  const user = await repository.findUser(userId);
  if (!user) return null;
  return (await isResidentOfferUsed(user, repository)) ? "USED" : "AVAILABLE";
}

export type ResidentOfferConsumption = "CONSUMED" | "CONFLICT";

/**
 * Consomme l'offre pour une demande remisée dont le paiement vient d'être
 * autorisé (ou qui est acceptée). Idempotent. CONFLICT : une autre demande
 * détient déjà l'offre (deux paiements ouverts en parallèle) ; rien n'est
 * écrit et la demande ne doit pas être acceptée à son prix remisé.
 */
export async function consumeResidentOffer(
  booking: { id: string; clientId: string },
  repository: ResidentOfferRepository
): Promise<ResidentOfferConsumption> {
  const user = await repository.findUser(booking.clientId);
  if (!user) return "CONFLICT";
  const emailKey = normalizeEmail(user.email);

  // Compte lié (même téléphone, autre e-mail) : une demande remisée déjà
  // acceptée l'emporte. Entre deux demandes seulement autorisées, la ligne
  // unique de l'e-mail tranche (première autorisation reçue).
  const history = await repository.loadHistory(user);
  if (history.some((entry) => (
    entry.id !== booking.id && isResidentBooking(entry) && entry.status !== "PENDING" && isConsumingBooking(entry)
  ))) return "CONFLICT";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const created = await repository.createUse({ emailKey, userId: user.id, bookingId: booking.id });
    if (created !== "EMAIL_TAKEN") return "CONSUMED";
    const existing = await repository.findUse(emailKey);
    if (!existing) continue;
    if (existing.bookingId === booking.id) return "CONSUMED";
    if (existing.booking && isConsumingBooking(existing.booking)) return "CONFLICT";
    // Demande précédente refusée, expirée ou annulée avant acceptation : la
    // ligne est reprise.
    if (await repository.transferUse({ emailKey, fromBookingId: existing.bookingId, toBookingId: booking.id, userId: user.id })) {
      return "CONSUMED";
    }
  }
  return "CONFLICT";
}

// --- Accès Prisma ---------------------------------------------------------------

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

export function createPrismaResidentRepository(db: Db = prisma): ResidentOfferRepository {
  return {
    findUser: (userId) => db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, phone: true } }),
    loadHistory: (user) => loadFirstBookingHistory(db, user),
    async findUse(emailKey) {
      const use = await db.residentOfferUse.findUnique({
        where: { emailKey },
        select: { bookingId: true, booking: { select: HISTORY_SELECT } },
      });
      return use ? { bookingId: use.bookingId, booking: use.booking } : null;
    },
    async createUse(input) {
      const recorded = await db.residentOfferUse.findUnique({ where: { bookingId: input.bookingId }, select: { id: true } });
      if (recorded) return "BOOKING_RECORDED";
      // ON CONFLICT DO NOTHING : n'interrompt pas la transaction appelante.
      const { count } = await db.residentOfferUse.createMany({ data: [input], skipDuplicates: true });
      return count === 1 ? "CREATED" : "EMAIL_TAKEN";
    },
    async transferUse(input) {
      const { count } = await db.residentOfferUse.updateMany({
        where: { emailKey: input.emailKey, bookingId: input.fromBookingId },
        data: { bookingId: input.toBookingId, userId: input.userId },
      });
      return count === 1;
    },
  };
}

const LOCK_OPTIONS = { maxWait: 5_000, timeout: 10_000 };

/** Simulation (route /api/residents) et création de demande. */
export async function getResidentOfferUsageForUser(userId: string, db: Db = prisma) {
  return getResidentOfferUsage(userId, createPrismaResidentRepository(db));
}

/**
 * Checkout : l'offre est revérifiée sous verrou. Faux si une autre réservation
 * l'a consommée depuis la demande ; aucune session n'est alors ouverte.
 */
export async function recheckResidentOfferAtCheckout(booking: { id: string; clientId: string }, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => {
    const repository = createPrismaResidentRepository(tx);
    const user = await repository.findUser(booking.clientId);
    if (!user) return false;
    await lockFirstBookingIdentity(tx, user);
    return !(await isResidentOfferUsed(user, repository, booking.id));
  }, LOCK_OPTIONS);
}

/** Autorisation du paiement (webhook) : consommation sous verrou. */
export async function consumeResidentOfferAfterAuthorization(booking: { id: string; clientId: string }, db: PrismaClient = prisma) {
  return db.$transaction(async (tx) => {
    const repository = createPrismaResidentRepository(tx);
    const user = await repository.findUser(booking.clientId);
    if (user) await lockFirstBookingIdentity(tx, user);
    const result = await consumeResidentOffer(booking, repository);
    if (result === "CONFLICT") {
      await tx.booking.updateMany({
        where: { id: booking.id, firstBookingConflictAt: null },
        data: { firstBookingConflictAt: new Date() },
      });
    }
    return result;
  }, LOCK_OPTIONS);
}

/** Acceptation admin : à appeler dans la transaction d'acceptation. */
export async function consumeResidentOfferForAcceptance(
  tx: Prisma.TransactionClient,
  booking: { id: string; clientId: string; client: ResidentIdentity }
) {
  await lockFirstBookingIdentity(tx, booking.client);
  return consumeResidentOffer(booking, createPrismaResidentRepository(tx));
}

export const RESIDENT_CONFLICT_ADMIN_MESSAGE =
  "Offre résidents déjà utilisée par une autre réservation de ce client (même e-mail, compte ou téléphone). Cette demande ne peut pas être acceptée à son prix remisé : refusez-la, le client pourra refaire une demande au prix normal.";
