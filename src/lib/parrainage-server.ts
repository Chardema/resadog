// Parrainage : accès à la base. Rien n'est lu ni écrit quand PARRAINAGE_ACTIF
// est coupé (les appelants vérifient isReferralEnabled avant tout appel).

import { Prisma, type PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  findFirstBookingIdentityUserIds,
  hasFirstBookingRight,
  loadFirstBookingHistory,
  recheckFirstBookingAtCheckout,
} from "@/lib/first-booking-offer";
import {
  checkReferralAttachment,
  generateReferralCode,
  generateReferralCreditCode,
  getReferralCreditValidUntil,
  getReferralExpiry,
  getReferrerStatus,
  isReferralEnabled,
  isReferralExpired,
  normalizeReferralCode,
  REFERRAL_AMOUNT,
  shouldCreditReferrer,
  type ReferralRefusal,
  type ReferrerStatus,
} from "@/lib/parrainage";

type Db = PrismaClient | Prisma.TransactionClient;

const isUniqueViolation = (error: unknown) => (
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
);

/** Code à partager du client, créé à la première demande. */
export async function getOrCreateReferralCode(userId: string, db: PrismaClient = prisma) {
  const existing = await db.referralCode.findUnique({ where: { userId }, select: { code: true } });
  if (existing) return existing.code;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const created = await db.referralCode.create({ data: { userId, code: generateReferralCode() } });
      return created.code;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Requête concurrente du même client, ou code déjà pris : on relit.
      const raced = await db.referralCode.findUnique({ where: { userId }, select: { code: true } });
      if (raced) return raced.code;
    }
  }
  throw new Error("Code de parrainage non créé");
}

export type ReferralAttachment =
  | { ok: true; expiresAt: Date }
  | { ok: false; reason: ReferralRefusal };

/** Rattache le client (filleul) au code saisi. Une seule attribution par filleul. */
export async function attachReferralCode(
  input: { userId: string; code: string; now: Date },
  db: PrismaClient = prisma
): Promise<ReferralAttachment> {
  const code = normalizeReferralCode(input.code);
  const [owner, referee, existing] = await Promise.all([
    code ? db.referralCode.findUnique({ where: { code }, select: { userId: true } }) : null,
    db.user.findUnique({ where: { id: input.userId }, select: { id: true, email: true, phone: true } }),
    db.referral.findUnique({ where: { refereeId: input.userId }, select: { id: true } }),
  ]);
  if (!referee) return { ok: false, reason: "INVALID" };

  const refusal = checkReferralAttachment({
    codeOwnerId: owner?.userId ?? null,
    refereeIdentityIds: owner ? await findFirstBookingIdentityUserIds(db, referee) : [],
    refereeAlreadyReferred: Boolean(existing),
    refereeHasFirstRight: owner ? hasFirstBookingRight(await loadFirstBookingHistory(db, referee)) : true,
  });
  if (refusal) return { ok: false, reason: refusal };

  const expiresAt = getReferralExpiry(input.now);
  try {
    await db.referral.create({
      data: { code, referrerId: owner!.userId, refereeId: referee.id, createdAt: input.now, expiresAt },
    });
  } catch (error) {
    // Deux saisies simultanées : refereeId unique, la seconde est refusée.
    if (isUniqueViolation(error)) return { ok: false, reason: "ALREADY_REFERRED" };
    throw error;
  }
  return { ok: true, expiresAt };
}

export type RefereeOffer =
  | { referralId: string; active: true; expiresAt: Date; reason: null }
  | { referralId: string; active: false; expiresAt: Date; reason: "EXPIRED" | "NOT_FIRST" };

/** Avantage du filleul pour une nouvelle demande. Null : client non parrainé. */
export async function getRefereeOffer(
  userId: string,
  now: Date,
  db: Db = prisma
): Promise<RefereeOffer | null> {
  const referral = await db.referral.findUnique({
    where: { refereeId: userId },
    select: { id: true, expiresAt: true, creditedAt: true },
  });
  if (!referral) return null;
  const base = { referralId: referral.id, expiresAt: referral.expiresAt };
  if (isReferralExpired(referral.expiresAt, now)) return { ...base, active: false, reason: "EXPIRED" };
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, phone: true } });
  if (!user || referral.creditedAt || !hasFirstBookingRight(await loadFirstBookingHistory(db, user))) {
    return { ...base, active: false, reason: "NOT_FIRST" };
  }
  return { ...base, active: true, reason: null };
}

/**
 * Garde du filleul retenue pour le crédit du parrain : la dernière demande
 * créée pendant que l'avantage était actif et le seuil atteint, quel que soit
 * l'avantage finalement retenu (une seule remise par garde).
 */
export async function linkReferralBooking(referralId: string, bookingId: string, db: Db = prisma) {
  await db.referral.updateMany({
    where: { id: referralId, creditedAt: null },
    data: { bookingId },
  });
}

/**
 * Paiement d'une demande remisée par le parrainage : avantage encore valable
 * et première garde toujours libre (sous verrou). Faux : aucune session.
 */
export async function recheckReferralAtCheckout(
  booking: { id: string; clientId: string },
  now: Date,
  db: PrismaClient = prisma
): Promise<"OK" | "EXPIRED" | "NOT_FIRST"> {
  const referral = await db.referral.findUnique({
    where: { refereeId: booking.clientId },
    select: { id: true, expiresAt: true, creditedAt: true },
  });
  if (!referral || referral.creditedAt) return "NOT_FIRST";
  if (isReferralExpired(referral.expiresAt, now)) return "EXPIRED";
  if (!(await recheckFirstBookingAtCheckout(booking, db))) return "NOT_FIRST";
  await linkReferralBooking(referral.id, booking.id, db);
  return "OK";
}

export const REFERRAL_CONFLICT_ADMIN_MESSAGE =
  "Parrainage réservé à la première garde : ce client a déjà une autre réservation (même compte, e-mail ou téléphone). Cette demande ne peut pas être acceptée à son prix remisé : refusez-la, le client pourra refaire une demande au prix normal.";

// --- Crédit du parrain -----------------------------------------------------------

export type ReferralCreditCandidate = {
  referralId: string;
  referrerId: string;
  referrerEmail: string;
  creditedAt: Date | null;
  booking: {
    status: string;
    payment: { status: string } | null;
    installments: { status: string }[];
  };
};

export type ReferralCreditInput = {
  referralId: string;
  referrerId: string;
  referrerEmail: string;
  bookingId: string;
  code: string;
  issuedAt: Date;
  validUntil: Date;
  amount: number;
};

/** Accès injectable : les tests passent un dépôt en mémoire. */
export type ReferralCreditRepository = {
  findCandidate(bookingId: string): Promise<ReferralCreditCandidate | null>;
  hasCredit(bookingId: string): Promise<boolean>;
  // Faux si la clé unique (bookingId, REFERRAL_CREDIT) existe déjà.
  createCredit(input: ReferralCreditInput): Promise<boolean>;
};

/**
 * Crédite le parrain une seule fois pour la garde du filleul, quand elle est
 * réalisée et payée. Appelé à chaque événement (fin de garde, paiement, solde),
 * dans n'importe quel ordre et autant de fois que nécessaire : la ligne
 * REFERRAL_CREDIT du registre de fidélité est unique par garde.
 */
export async function creditReferralForBooking(
  bookingId: string,
  repository: ReferralCreditRepository,
  now: Date = new Date(),
  random: () => number = Math.random
) {
  const candidate = await repository.findCandidate(bookingId);
  if (!candidate || candidate.creditedAt) return false;
  if (!shouldCreditReferrer(candidate.booking)) return false;
  if (await repository.hasCredit(bookingId)) return false;
  return repository.createCredit({
    referralId: candidate.referralId,
    referrerId: candidate.referrerId,
    referrerEmail: candidate.referrerEmail,
    bookingId,
    code: generateReferralCreditCode(random),
    issuedAt: now,
    validUntil: getReferralCreditValidUntil(now),
    amount: REFERRAL_AMOUNT,
  });
}

export function prismaReferralCreditRepository(db: PrismaClient = prisma): ReferralCreditRepository {
  return {
    async findCandidate(bookingId) {
      const referral = await db.referral.findUnique({
        where: { bookingId },
        select: {
          id: true,
          referrerId: true,
          creditedAt: true,
          referrer: { select: { email: true } },
          booking: {
            select: {
              status: true,
              payment: { select: { status: true } },
              installments: { select: { status: true } },
            },
          },
        },
      });
      if (!referral?.booking) return null;
      return {
        referralId: referral.id,
        referrerId: referral.referrerId,
        referrerEmail: referral.referrer.email,
        creditedAt: referral.creditedAt,
        booking: referral.booking,
      };
    },
    async hasCredit(bookingId) {
      const existing = await db.loyaltyTransaction.findFirst({
        where: { bookingId, type: "REFERRAL_CREDIT" },
        select: { id: true },
      });
      return Boolean(existing);
    },
    async createCredit(input) {
      try {
        await db.$transaction(async (tx) => {
          const coupon = await tx.coupon.create({
            data: {
              code: input.code,
              description: "Crédit parrainage",
              discountType: "FIXED_AMOUNT",
              discountValue: input.amount,
              maxUses: 1,
              validUntil: input.validUntil,
              restrictedTo: [input.referrerEmail],
              applicableServices: [],
            },
          });
          // Clé unique (bookingId, type) : un second appel concurrent échoue
          // ici et annule aussi le code créé juste avant.
          await tx.loyaltyTransaction.create({
            data: {
              type: "REFERRAL_CREDIT",
              paws: 0,
              amount: input.amount,
              multiplier: 1,
              description: "Crédit parrainage",
              createdAt: input.issuedAt,
              userId: input.referrerId,
              bookingId: input.bookingId,
              couponId: coupon.id,
            },
          });
          await tx.referral.update({ where: { id: input.referralId }, data: { creditedAt: input.issuedAt } });
        });
        return true;
      } catch (error) {
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },
  };
}

/**
 * Point d'appel des événements de fin de garde et de paiement. Réglage coupé :
 * aucune requête. Une erreur est journalisée sans interrompre l'appelant.
 */
export async function creditReferralAfterEvent(bookingId: string, db: PrismaClient = prisma) {
  if (!isReferralEnabled()) return false;
  try {
    return await creditReferralForBooking(bookingId, prismaReferralCreditRepository(db));
  } catch (error) {
    console.error("Crédit parrainage non attribué:", error);
    return false;
  }
}

// --- Page « Mes parrainages » ---------------------------------------------------

export type ReferrerRow = {
  id: string;
  status: ReferrerStatus;
  credit: { code: string; amount: number; issuedAt: Date; expiresAt: Date } | null;
};

/**
 * Parrainages du client, du plus récent au plus ancien. Seuls le statut et le
 * crédit sont exposés : ni nom, ni dates, ni détail de la garde du filleul.
 */
export async function listReferrals(userId: string, now: Date, db: PrismaClient = prisma): Promise<ReferrerRow[]> {
  const referrals = await db.referral.findMany({
    where: { referrerId: userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      expiresAt: true,
      bookingId: true,
      booking: { select: { status: true } },
    },
  });
  const bookingIds = referrals.map((referral) => referral.bookingId).filter((id): id is string => Boolean(id));
  const credits = bookingIds.length > 0
    ? await db.loyaltyTransaction.findMany({
        where: { userId, type: "REFERRAL_CREDIT", bookingId: { in: bookingIds } },
        select: {
          bookingId: true,
          amount: true,
          createdAt: true,
          coupon: { select: { code: true, validUntil: true, currentUses: true, maxUses: true } },
        },
      })
    : [];

  return referrals.map((referral) => {
    const transaction = credits.find((credit) => credit.bookingId === referral.bookingId);
    const credit = transaction?.coupon
      ? {
          code: transaction.coupon.code,
          amount: transaction.amount ?? REFERRAL_AMOUNT,
          issuedAt: transaction.createdAt,
          expiresAt: getReferralExpiry(transaction.createdAt),
        }
      : null;
    return {
      id: referral.id,
      status: getReferrerStatus({
        referralExpiresAt: referral.expiresAt,
        bookingStatus: referral.booking?.status ?? null,
        credit: credit && transaction?.coupon
          ? { expiresAt: credit.expiresAt, used: transaction.coupon.currentUses >= (transaction.coupon.maxUses ?? 1) }
          : null,
        now,
      }),
      credit,
    };
  });
}
