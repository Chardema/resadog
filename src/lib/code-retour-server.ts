// Code de retour en hébergement : accès à la base. Rien n'est lu ni écrit
// quand CODE_RETOUR_ACTIF est coupé (les appelants vérifient
// isReturnCodeEnabled avant tout appel, sauf l'acceptation d'une demande déjà
// remisée par le code).
//
// Une seule utilisation par client : clé unique en base sur l'e-mail
// normalisé (ReturnCodeUse.emailKey), qui couvre deux onglets et un compte
// créé après une simulation sans compte avec le même e-mail ; clés uniques
// aussi sur le code et la réservation. La ligne et le débit du crédit de
// parrainage sont écrits ensemble, à l'autorisation du paiement ou à
// l'acceptation, jamais à la simulation ni à la création de la demande. Un
// second retour de paiement pour la même demande ne débite rien.

import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  checkReturnCodeEligibility,
  getReturnCodeCandidate,
  normalizeReturnCode,
  pickReturnCodeCredit,
  type ReturnCodeCredit,
  type ReturnCodePlan,
  type ReturnCodePrice,
  type ReturnCodeRecord,
  type ReturnCodeRefusal,
  parseReturnCodePlan,
} from "@/lib/code-retour";
import {
  isConsumingBooking,
  loadFirstBookingHistory,
  lockFirstBookingIdentity,
  normalizeEmail,
  type FirstBookingHistoryEntry,
} from "@/lib/first-booking-offer";
import { getReferralExpiry, isReferralEnabled } from "@/lib/parrainage";

type Db = PrismaClient | Prisma.TransactionClient;

export type ReturnCodeIdentity = { id: string; email: string; phone: string | null };

export type ReturnCodeUseRecord = {
  bookingId: string;
  returnCodeId: string;
  creditCouponId: string | null;
  creditUsedCents: number;
  // Null : réservation supprimée depuis.
  booking: FirstBookingHistoryEntry | null;
};

export type CreateReturnCodeUseResult = "CREATED" | "TAKEN" | "BOOKING_RECORDED";

/** Accès injectable : les tests passent un dépôt en mémoire. */
export type ReturnCodeRepository = {
  findUser(userId: string): Promise<ReturnCodeIdentity | null>;
  findCode(code: string): Promise<ReturnCodeRecord | null>;
  // Réservations du compte et des comptes liés (e-mail ou téléphone).
  loadHistory(user: ReturnCodeIdentity): Promise<FirstBookingHistoryEntry[]>;
  findUse(emailKey: string): Promise<ReturnCodeUseRecord | null>;
  // Par réservation : l'e-mail du client a pu changer depuis l'utilisation.
  findUseByBooking(bookingId: string): Promise<ReturnCodeUseRecord | null>;
  // Crédits de parrainage du client, avec le montant restant.
  listCredits(userId: string): Promise<ReturnCodeCredit[]>;
  // Respecte les clés uniques (emailKey, returnCodeId, bookingId) sans lever d'erreur.
  createUse(input: {
    emailKey: string;
    userId: string;
    returnCodeId: string;
    bookingId: string;
    codeDiscountCents: number;
    creditCouponId: string | null;
    creditUsedCents: number;
  }): Promise<CreateReturnCodeUseResult>;
  // Faux si la ligne n'existait plus : son crédit a déjà été rendu.
  deleteUse(bookingId: string): Promise<boolean>;
  // Débit conditionnel : faux si le restant n'est plus au moins usedCents.
  debitCredit(input: { couponId: string; usedCents: number; now: Date }): Promise<boolean>;
  restoreCredit(input: { couponId: string; cents: number }): Promise<void>;
};

const consumingDates = (history: FirstBookingHistoryEntry[]) => history
  .filter(isConsumingBooking)
  .map(({ id, createdAt }) => ({ id, createdAt }));

/** Utilisation tenue par une autre demande qui consomme encore. */
const isHeldElsewhere = (use: ReturnCodeUseRecord | null, bookingId?: string) => Boolean(
  use && use.bookingId !== bookingId && use.booking && isConsumingBooking(use.booking)
);

/** Utilisation libérable : sa demande ne consomme plus (refus, expiration…). */
const staleUseOf = (use: ReturnCodeUseRecord | null, bookingId?: string) => (
  use && use.bookingId !== bookingId && !isHeldElsewhere(use, bookingId) ? use : null
);

export type ReturnCodeCheck =
  | {
      ok: true;
      code: ReturnCodeRecord;
      credit: (ReturnCodeCredit & { remainingCents: number }) | null;
    }
  | { ok: false; reason: ReturnCodeRefusal };

/**
 * Validation sans écriture (simulation, création de la demande, paiement).
 * serviceType et petCount : contrôles de la demande, absents en simulation.
 * withCredit : crédit de parrainage lu seulement si PARRAINAGE_ACTIF.
 */
export async function checkReturnCode(
  input: {
    userId: string;
    code: string;
    now: Date;
    serviceType?: string;
    petCount?: number;
    excludeBookingId?: string;
    withCredit: boolean;
  },
  repository: ReturnCodeRepository
): Promise<ReturnCodeCheck> {
  const user = await repository.findUser(input.userId);
  if (!user) return { ok: false, reason: "UNKNOWN" };
  const code = await repository.findCode(normalizeReturnCode(input.code));
  const emailKey = normalizeEmail(user.email);
  const use = await repository.findUse(emailKey);
  const history = await repository.loadHistory(user);
  const eligibility = checkReturnCodeEligibility({
    code,
    ownsCode: Boolean(code && (code.userId === user.id || code.emailKey === emailKey)),
    consumingBookings: consumingDates(history),
    used: isHeldElsewhere(use, input.excludeBookingId),
    now: input.now,
    serviceType: input.serviceType,
    petCount: input.petCount,
    excludeBookingId: input.excludeBookingId,
  });
  if (!eligibility.ok || !code) return { ok: false, reason: eligibility.ok ? "UNKNOWN" : eligibility.reason };
  const credit = input.withCredit
    ? pickReturnCodeCredit(await repository.listCredits(user.id), input.now, staleUseOf(use, input.excludeBookingId))
    : null;
  return { ok: true, code, credit };
}

/**
 * Création de la demande : candidat du non-cumul et calcul à enregistrer.
 * Rien n'est écrit. Refus : raison interne, le client voit C3.
 */
export async function quoteReturnCode(
  input: {
    userId: string;
    code: string;
    now: Date;
    serviceType: string;
    pets: { species: string }[];
    price: ReturnCodePrice;
    withCredit: boolean;
  },
  repository: ReturnCodeRepository
) {
  const check = await checkReturnCode({
    userId: input.userId,
    code: input.code,
    now: input.now,
    serviceType: input.serviceType,
    petCount: input.pets.length,
    withCredit: input.withCredit,
  }, repository);
  if (!check.ok) return check;
  const candidate = getReturnCodeCandidate({
    price: input.price,
    species: input.pets[0].species,
    creditCents: check.credit?.remainingCents ?? 0,
  });
  const { night } = candidate;
  const plan: ReturnCodePlan = {
    returnCodeId: check.code.id,
    code: check.code.code,
    codeExpiresAt: check.code.expiresAt.toISOString(),
    nightCents: night.nightCents,
    initialDiscountCents: night.initialDiscountCents,
    codeDiscountCents: night.codeDiscountCents,
    creditCouponId: night.creditUsedCents > 0 && check.credit ? check.credit.couponId : null,
    creditUsedCents: night.creditUsedCents,
    creditRemainingCents: night.creditRemainingCents,
    creditExpiresAt: check.credit ? check.credit.expiresAt.toISOString() : null,
    codeDiscountLostCents: night.codeDiscountLostCents,
  };
  return {
    ok: true as const,
    plan,
    candidate: { finalAmount: candidate.finalAmount, creditUsedCents: candidate.creditUsedCents },
  };
}

/**
 * Paiement : le code et le crédit prévus sont-ils encore disponibles pour
 * cette demande ? Rien n'est écrit.
 */
export async function isReturnCodePlanAvailable(
  booking: { id: string; clientId: string; plan: ReturnCodePlan },
  now: Date,
  repository: ReturnCodeRepository
) {
  const user = await repository.findUser(booking.clientId);
  if (!user) return false;
  if (await repository.findUseByBooking(booking.id)) return true;
  const use = await repository.findUse(normalizeEmail(user.email));
  if (isHeldElsewhere(use, booking.id)) return false;
  if (booking.plan.creditUsedCents === 0 || !booking.plan.creditCouponId) return true;
  const credit = pickReturnCodeCredit(
    (await repository.listCredits(user.id)).filter((entry) => entry.couponId === booking.plan.creditCouponId),
    now,
    staleUseOf(use, booking.id)
  );
  return Boolean(credit && credit.remainingCents >= booking.plan.creditUsedCents);
}

/**
 * Demande définitivement terminée sans consommer le code (refus, expiration,
 * annulation avant acceptation) : la ligne est libérée et le crédit débité est
 * rendu tout de suite, sans attendre une nouvelle demande avec un code (le code
 * peut avoir expiré d'ici là). deleting : l'équipe supprime une demande en
 * attente, dont la ligne disparaîtrait avec elle.
 */
export async function releaseReturnCodeUse(
  booking: { id: string; clientId: string },
  repository: ReturnCodeRepository,
  { deleting = false }: { deleting?: boolean } = {}
) {
  const use = await repository.findUseByBooking(booking.id);
  if (!use?.booking) return false;
  const { status } = use.booking;
  const ended = (status === "CANCELLED" || status === "EXPIRED") && !isConsumingBooking(use.booking);
  if (!ended && !(deleting && status === "PENDING")) return false;
  // Ligne retirée d'abord : deux libérations simultanées ne rendent qu'une fois.
  if (!(await repository.deleteUse(booking.id))) return false;
  if (use.creditCouponId && use.creditUsedCents > 0) {
    await repository.restoreCredit({ couponId: use.creditCouponId, cents: use.creditUsedCents });
  }
  return true;
}

export type ReturnCodeConsumption = "CONSUMED" | "CONFLICT";

/**
 * Consomme le code et débite le crédit prévu pour une demande dont le paiement
 * vient d'être autorisé (ou qui est acceptée). Idempotent : la même demande
 * ne débite qu'une fois. CONFLICT : une autre demande détient le code, ou le
 * crédit prévu n'est plus disponible ; rien n'est écrit pour cette demande.
 */
export async function consumeReturnCode(
  booking: { id: string; clientId: string; plan: ReturnCodePlan },
  now: Date,
  repository: ReturnCodeRepository
): Promise<ReturnCodeConsumption> {
  const user = await repository.findUser(booking.clientId);
  if (!user) return "CONFLICT";
  const emailKey = normalizeEmail(user.email);
  const { plan } = booking;

  if (await repository.findUseByBooking(booking.id)) return "CONSUMED";
  const existing = await repository.findUse(emailKey);
  if (isHeldElsewhere(existing, booking.id)) return "CONFLICT";
  // Demande précédente refusée, expirée ou annulée avant acceptation : la
  // ligne est libérée et son crédit rendu (même échéance).
  if (existing && await repository.deleteUse(existing.bookingId) && existing.creditCouponId && existing.creditUsedCents > 0) {
    await repository.restoreCredit({ couponId: existing.creditCouponId, cents: existing.creditUsedCents });
  }

  const created = await repository.createUse({
    emailKey,
    userId: user.id,
    returnCodeId: plan.returnCodeId,
    bookingId: booking.id,
    codeDiscountCents: plan.codeDiscountCents,
    creditCouponId: plan.creditUsedCents > 0 ? plan.creditCouponId : null,
    creditUsedCents: plan.creditUsedCents,
  });
  if (created === "BOOKING_RECORDED") return "CONSUMED";
  if (created === "TAKEN") return "CONFLICT";

  if (plan.creditUsedCents > 0) {
    const debited = plan.creditCouponId
      ? await repository.debitCredit({ couponId: plan.creditCouponId, usedCents: plan.creditUsedCents, now })
      : false;
    if (!debited) {
      // Code et crédit vont ensemble : sans le crédit, le code n'est pas pris.
      await repository.deleteUse(booking.id);
      return "CONFLICT";
    }
  }
  return "CONSUMED";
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

const toCents = (amount: number) => Math.round(amount * 100);

type CouponState = { discountValue: number; currentUses: number; maxUses: number | null; isActive: boolean };

/** Restant d'un crédit (0 si utilisé en entier ou désactivé). */
const remainingOf = (coupon: CouponState) => (
  coupon.isActive && coupon.currentUses < (coupon.maxUses ?? 1) ? Math.max(0, toCents(coupon.discountValue)) : 0
);

const USE_SELECT = {
  bookingId: true,
  returnCodeId: true,
  creditCouponId: true,
  creditUsedCents: true,
  booking: { select: HISTORY_SELECT },
} satisfies Prisma.ReturnCodeUseSelect;

export function createPrismaReturnCodeRepository(db: Db = prisma): ReturnCodeRepository {
  return {
    findUser: (userId) => db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, phone: true } }),
    findCode: (code) => db.returnCode.findUnique({
      where: { code },
      select: { id: true, code: true, userId: true, emailKey: true, sentAt: true, expiresAt: true },
    }),
    loadHistory: (user) => loadFirstBookingHistory(db, user),
    findUse: (emailKey) => db.returnCodeUse.findUnique({ where: { emailKey }, select: USE_SELECT }),
    findUseByBooking: (bookingId) => db.returnCodeUse.findUnique({ where: { bookingId }, select: USE_SELECT }),
    async listCredits(userId) {
      const transactions = await db.loyaltyTransaction.findMany({
        where: { userId, type: "REFERRAL_CREDIT", couponId: { not: null } },
        select: {
          createdAt: true,
          couponId: true,
          coupon: { select: { discountValue: true, currentUses: true, maxUses: true, isActive: true } },
        },
      });
      return transactions.flatMap((transaction) => (
        transaction.couponId && transaction.coupon
          ? [{
              couponId: transaction.couponId,
              remainingCents: remainingOf(transaction.coupon),
              expiresAt: getReferralExpiry(transaction.createdAt),
            }]
          : []
      ));
    },
    async createUse(input) {
      const recorded = await db.returnCodeUse.findUnique({ where: { bookingId: input.bookingId }, select: { id: true } });
      if (recorded) return "BOOKING_RECORDED";
      // ON CONFLICT DO NOTHING : n'interrompt pas la transaction appelante.
      const { count } = await db.returnCodeUse.createMany({ data: [input], skipDuplicates: true });
      return count === 1 ? "CREATED" : "TAKEN";
    },
    async deleteUse(bookingId) {
      const { count } = await db.returnCodeUse.deleteMany({ where: { bookingId } });
      return count > 0;
    },
    async debitCredit({ couponId, usedCents, now }) {
      const coupon = await db.coupon.findUnique({
        where: { id: couponId },
        select: { discountValue: true, currentUses: true, maxUses: true, isActive: true, validUntil: true },
      });
      if (!coupon || (coupon.validUntil && now > coupon.validUntil)) return false;
      const available = remainingOf(coupon);
      if (available < usedCents) return false;
      const remaining = available - usedCents;
      // Mise à jour conditionnelle : un autre usage du même crédit entre la
      // lecture et l'écriture fait échouer le débit. Échéance inchangée.
      const { count } = await db.coupon.updateMany({
        where: { id: couponId, currentUses: coupon.currentUses, discountValue: coupon.discountValue },
        data: remaining === 0 ? { currentUses: { increment: 1 } } : { discountValue: remaining / 100 },
      });
      return count === 1;
    },
    async restoreCredit({ couponId, cents }) {
      const coupon = await db.coupon.findUnique({
        where: { id: couponId },
        select: { discountValue: true, currentUses: true, maxUses: true, isActive: true },
      });
      if (!coupon) return;
      const exhausted = coupon.currentUses >= (coupon.maxUses ?? 1);
      await db.coupon.update({
        where: { id: couponId },
        data: exhausted
          ? { discountValue: cents / 100, currentUses: { decrement: 1 } }
          : { discountValue: (remainingOf(coupon) + cents) / 100 },
      });
    },
  };
}

const LOCK_OPTIONS = { maxWait: 5_000, timeout: 10_000 };

/** Simulation (route /api/code-retour) : rien n'est écrit. */
export async function checkReturnCodeForUser(userId: string, code: string, now: Date, db: Db = prisma) {
  return checkReturnCode({ userId, code, now, withCredit: isReferralEnabled() }, createPrismaReturnCodeRepository(db));
}

/** Création de la demande : rien n'est écrit. */
export async function quoteReturnCodeForUser(input: Omit<Parameters<typeof quoteReturnCode>[0], "withCredit">, db: Db = prisma) {
  return quoteReturnCode({ ...input, withCredit: isReferralEnabled() }, createPrismaReturnCodeRepository(db));
}

/**
 * Checkout : code et crédit revérifiés sous verrou. Faux si une autre demande
 * les a pris depuis ; aucune session n'est alors ouverte.
 */
export async function recheckReturnCodeAtCheckout(
  booking: { id: string; clientId: string; plan: ReturnCodePlan },
  db: PrismaClient = prisma
) {
  return db.$transaction(async (tx) => {
    const repository = createPrismaReturnCodeRepository(tx);
    const user = await repository.findUser(booking.clientId);
    if (!user) return false;
    await lockFirstBookingIdentity(tx, user);
    return isReturnCodePlanAvailable(booking, new Date(), repository);
  }, LOCK_OPTIONS);
}

/** Autorisation du paiement (webhook) : code et crédit pris sous verrou, ensemble. */
export async function consumeReturnCodeAfterAuthorization(
  booking: { id: string; clientId: string; plan: ReturnCodePlan },
  db: PrismaClient = prisma
) {
  return db.$transaction(async (tx) => {
    const repository = createPrismaReturnCodeRepository(tx);
    const user = await repository.findUser(booking.clientId);
    if (user) await lockFirstBookingIdentity(tx, user);
    const result = await consumeReturnCode(booking, new Date(), repository);
    if (result === "CONFLICT") {
      await tx.booking.updateMany({
        where: { id: booking.id, firstBookingConflictAt: null },
        data: { firstBookingConflictAt: new Date() },
      });
    }
    return result;
  }, LOCK_OPTIONS);
}

/** Calcul retenu à la demande : colonne écartée des lectures par défaut. */
export async function readReturnCodePlan(bookingId: string, db: Db = prisma) {
  const row = await db.booking.findUnique({ where: { id: bookingId }, select: { returnCodePlan: true } });
  return parseReturnCodePlan(row?.returnCodePlan);
}

/** Libération d'une demande sous verrou (voir releaseReturnCodeUse). */
export async function releaseReturnCodeForBooking(
  bookingId: string,
  options: { deleting?: boolean } = {},
  db: PrismaClient = prisma
) {
  const use = await db.returnCodeUse.findUnique({
    where: { bookingId },
    select: { booking: { select: { clientId: true } } },
  }).catch((error) => {
    // Table pas encore créée (migration non appliquée) : rien à rendre. Toute
    // autre erreur remonte, pour ne pas supprimer une demande sans rendre son crédit.
    if ((error as { code?: string }).code === "P2021") return null;
    throw error;
  });
  if (!use) return false;
  const { clientId } = use.booking;
  return db.$transaction(async (tx) => {
    const repository = createPrismaReturnCodeRepository(tx);
    const user = await repository.findUser(clientId);
    if (!user) return false;
    await lockFirstBookingIdentity(tx, user);
    return releaseReturnCodeUse({ id: bookingId, clientId }, repository, options);
  }, LOCK_OPTIONS);
}

/** Passage quotidien : filet pour toutes les fins de demande. N'échoue jamais. */
export async function releaseEndedReturnCodes(db: PrismaClient = prisma) {
  let released = 0;
  try {
    const uses = await db.returnCodeUse.findMany({
      where: { booking: { status: { in: ["CANCELLED", "EXPIRED"] } } },
      select: { bookingId: true },
    });
    for (const { bookingId } of uses) {
      if (await releaseReturnCodeForBooking(bookingId, {}, db)) released += 1;
    }
  } catch (error) {
    // Avant la migration, la table n'existe pas : rien à rendre, rien à signaler.
    if ((error as { code?: string }).code !== "P2021") console.error("[code de retour] passage quotidien en échec :", error);
  }
  return released;
}

/** Acceptation admin : à appeler dans la transaction d'acceptation. */
export async function consumeReturnCodeForAcceptance(
  tx: Prisma.TransactionClient,
  booking: { id: string; clientId: string; client: ReturnCodeIdentity; plan: ReturnCodePlan }
) {
  await lockFirstBookingIdentity(tx, booking.client);
  return consumeReturnCode(booking, new Date(), createPrismaReturnCodeRepository(tx));
}

export const RETURN_CODE_CONFLICT_ADMIN_MESSAGE =
  "Code Bon retour déjà utilisé par une autre réservation de ce client (même e-mail, compte ou téléphone), ou crédit de parrainage prévu plus disponible. Cette demande ne peut pas être acceptée à son prix remisé : refusez-la, le client pourra refaire une demande.";
