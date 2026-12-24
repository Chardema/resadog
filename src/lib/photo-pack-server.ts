import Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { getAuthorizationCaptureBefore, AUTHORIZATION_EXPIRING_ALERT_HOURS } from "@/lib/authorization-expiry";
import { addCalendarDays, getTodayDateKey } from "@/lib/booking-dates";
import { prisma } from "@/lib/db/prisma";
import { sendPhotoPackEmail, sendPhotoPackTeamAlertEmail } from "@/lib/email";
import type { Locale } from "@/lib/i18n-core";
import { getLegalDocumentVersion } from "@/lib/legal";
import {
  ACCEPTED_BOOKING_STATUSES,
  CLOSED_BOOKING_STATUSES,
  getDeliveryDeadline,
  getLinkExpiry,
  getPhotoPackDisplay,
  getPhotoPackIneligibility,
  getReminderDaysLeft,
  getResendDeadlineKey,
  getStayEnd,
  isPhotoPackCharged,
  isPhotoPackDownloadable,
  isPhotoPackEnabled,
  isPhotoPackMetadata,
  isPhotoPackRefundDue,
  isPhotoPackTaken,
  linkExpiryKey,
  parseDelivery,
  parseResendRequest,
  PHOTO_PACK_CHECKOUT_MINUTES,
  PHOTO_PACK_CONSENT_VERSION,
  PHOTO_PACK_NAMES,
  PHOTO_PACK_PRICE_CENTS,
  PHOTO_PACK_TERMS_VERSION,
  PHOTO_PACK_TYPE,
  photoPackPath,
  type PhotoPackDeliveryError,
  type PhotoPackDeliveryInput,
  type PhotoPackEventType,
  type PhotoPackIneligibility,
  type PhotoPackPlacement,
  type PhotoPackStatus,
  type PhotoPackTeamRefundReason,
  type PhotoPackTeamView,
  type PhotoPackView,
} from "@/lib/photo-pack";
import { buildPhotoPackEmailBlock, buildPhotoPackEmailContent, type PhotoPackEmailKind, type PhotoPackEmailOffer } from "@/lib/photo-pack-emails";
import { ensurePhotoPackInvoice } from "@/lib/photo-pack-invoice";
import { formatPackWeekday, photoPackPrice, photoPackStayLabel, photoPackText } from "@/lib/photo-pack-texts";
import { stripe } from "@/lib/stripe/config";

// Pack photos : base (Prisma), Stripe et e-mails sur les règles de
// photo-pack.ts. Un seul principe : l'état du pack se déduit du paiement relu
// dans Stripe et de l'état de la garde (settle). Le webhook, l'acceptation, les
// annulations et la tâche quotidienne appellent tous ce même règlement, donc un
// événement en retard, en double ou dans le désordre donne le même résultat.
// Rien ici ne modifie une réservation ni le paiement d'une garde.

type Db = Prisma.TransactionClient;

const HOUR_MS = 3600_000;
const dateKey = (date: Date) => date.toISOString().slice(0, 10);

const bookingSelect = {
  id: true,
  clientId: true,
  status: true,
  serviceType: true,
  startDate: true,
  endDate: true,
  startTime: true,
  endTime: true,
  totalPrice: true,
  paymentPlan: true,
  depositAmount: true,
  client: { select: { id: true, email: true, name: true } },
  payment: { select: { stripePaymentId: true, stripeCustomerId: true } },
  pets: { select: { name: true } },
  pet: { select: { name: true } },
  photoPack: true,
} satisfies Prisma.BookingSelect;

type BookingRow = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;
type PackRow = NonNullable<BookingRow["photoPack"]>;

/** Lecture par le client : dit en plus si le nouveau lien a déjà été donné. */
const viewSelect = {
  ...bookingSelect,
  photoPack: { include: { linkReplacements: { where: { afterExpiry: true }, select: { id: true }, take: 1 } } },
} satisfies Prisma.BookingSelect;
type ViewRow = Prisma.BookingGetPayload<{ select: typeof viewSelect }>;

const loadBooking = (db: Db, id: string) => db.booking.findUnique({ where: { id }, select: bookingSelect });

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/** Table absente : migration pas encore appliquée, donc aucun pack. */
const isMissingTable = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2021" || error.code === "P2022");

// Le message seulement : jamais l'objet complet, qui pourrait contenir des données.
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const photoPackPetName = (booking: { pets: { name: string }[]; pet: { name: string } | null }) =>
  (booking.pets.length ? booking.pets : booking.pet ? [booking.pet] : []).map((pet) => pet.name).join(", ") || "votre animal";

const intentId = (value: string | { id: string } | null | undefined) => (typeof value === "string" ? value : value?.id ?? null);

async function recordEvent(bookingId: string, placement: string, type: PhotoPackEventType) {
  await prisma.photoPackEvent.create({ data: { bookingId, placement, type } })
    .catch((error) => console.error("[pack-photos] mesure non enregistrée", { bookingId, type, error: errorMessage(error) }));
}

// ---------------------------------------------------------------------------
// Règlement
// ---------------------------------------------------------------------------

type Alert = "CAPTURE_PENDING" | "REFUND_FAILED";
type Settlement = { packId: string; status: PhotoPackStatus; alert?: Alert };

const withLock = <T>(bookingId: string, fn: (tx: Db) => Promise<T>) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;
    return fn(tx);
  }, { maxWait: 10_000, timeout: 30_000 });

const retrieveIntent = (id: string) => stripe.paymentIntents.retrieve(id, { expand: ["latest_charge"] });

async function cancelIntent(pack: { id: string; checkoutAttempt: number }, id: string) {
  await stripe.paymentIntents.cancel(id, {}, { idempotencyKey: `pack:${pack.id}:${pack.checkoutAttempt}:cancel` });
}

const isActiveRefund = (refund: Stripe.Refund) => refund.status !== "failed" && refund.status !== "canceled";

/** Rembourse ce qui reste d'un paiement encaissé : toujours la totalité. */
async function refundIntent(paymentIntent: Stripe.PaymentIntent, key: string, metadata: Stripe.MetadataParam) {
  const refunds = (await stripe.refunds.list({ payment_intent: paymentIntent.id, limit: 100 })).data;
  const active = refunds.filter(isActiveRefund);
  const remaining = paymentIntent.amount_received - active.reduce((sum, refund) => sum + refund.amount, 0);
  if (remaining <= 0) return active[0] ?? null;
  const refund = await stripe.refunds.create(
    { payment_intent: paymentIntent.id, amount: remaining, metadata },
    // Un remboursement échoué reste dans la liste : l'essai suivant a sa clé.
    { idempotencyKey: `${key}:refund:${refunds.length}` }
  );
  if (!isActiveRefund(refund)) throw new Error(`Remboursement ${refund.id} : ${refund.status}`);
  return refund;
}

async function refundPack(tx: Db, pack: PackRow, paymentIntent: Stripe.PaymentIntent, reason: string, now: Date): Promise<Settlement> {
  try {
    const refund = await refundIntent(paymentIntent, `pack:${pack.id}:${pack.checkoutAttempt}`, { type: PHOTO_PACK_TYPE, photoPackId: pack.id });
    await tx.photoPack.update({
      where: { id: pack.id },
      data: {
        status: "REFUNDED",
        stripePaymentIntentId: paymentIntent.id,
        capturedAt: pack.capturedAt ?? now,
        refundedAt: now,
        refundId: refund?.id ?? pack.refundId,
        refundStatus: refund?.status?.toUpperCase() ?? null,
        refundReason: reason,
        teamAcknowledgedAt: pack.teamAttentionAt ? now : null,
      },
    });
    return { packId: pack.id, status: "REFUNDED" };
  } catch (error) {
    console.error("[pack-photos] remboursement non fait", { packId: pack.id, error: errorMessage(error) });
    // Toujours débité : l'équipe est prévenue, la tâche quotidienne réessaie
    // si la garde est annulée.
    const status = pack.deliveredAt ? "DELIVERED" : "PAID";
    await tx.photoPack.update({
      where: { id: pack.id },
      data: {
        status,
        stripePaymentIntentId: paymentIntent.id,
        capturedAt: pack.capturedAt ?? now,
        refundStatus: "FAILED",
        teamAttentionAt: now,
        teamAcknowledgedAt: null,
      },
    });
    return { packId: pack.id, status, alert: "REFUND_FAILED" };
  }
}

async function removePack(tx: Db, pack: PackRow, reason: string, now: Date, attention: boolean): Promise<Settlement> {
  await tx.photoPack.update({
    where: { id: pack.id },
    data: {
      status: "REMOVED",
      removedAt: now,
      removalReason: reason,
      ...(attention ? { teamAttentionAt: now, teamAcknowledgedAt: null } : {}),
    },
  });
  return { packId: pack.id, status: "REMOVED" };
}

async function releasePack(tx: Db, pack: PackRow, now: Date): Promise<Settlement> {
  await tx.photoPack.update({ where: { id: pack.id }, data: { status: "RELEASED", releasedAt: now } });
  return { packId: pack.id, status: "RELEASED" };
}

async function markPaid(tx: Db, pack: PackRow, now: Date): Promise<Settlement> {
  const status = pack.status === "DELIVERED" ? "DELIVERED" : "PAID";
  await tx.photoPack.update({ where: { id: pack.id }, data: { status, capturedAt: pack.capturedAt ?? now } });
  return { packId: pack.id, status };
}

/** Page de paiement encore ouverte, sans paiement rattaché. */
async function settleOpenCheckout(tx: Db, pack: PackRow, closed: boolean, now: Date): Promise<PackRow | Settlement> {
  const unchanged = { packId: pack.id, status: "CHECKOUT_OPEN" as const };
  if (!pack.stripeCheckoutSessionId) {
    const stale = now.getTime() - pack.updatedAt.getTime() > HOUR_MS;
    return stale || closed ? removePack(tx, pack, "ABANDONED", now, false) : unchanged;
  }
  let session = await stripe.checkout.sessions.retrieve(pack.stripeCheckoutSessionId);
  if (session.status === "open" && closed) {
    // Garde annulée pendant que le client est sur la page : elle est fermée. Si
    // le paiement vient d'aboutir, l'appel échoue et la page relue le dit.
    session = await stripe.checkout.sessions.expire(session.id)
      .catch(() => stripe.checkout.sessions.retrieve(pack.stripeCheckoutSessionId!));
  }
  if (session.status === "expired") return removePack(tx, pack, "ABANDONED", now, false);
  const paymentIntentId = session.status === "complete" ? intentId(session.payment_intent) : null;
  if (!paymentIntentId) return unchanged;
  return tx.photoPack.update({ where: { id: pack.id }, data: { stripePaymentIntentId: paymentIntentId } });
}

async function capturePack(tx: Db, pack: PackRow, now: Date): Promise<Settlement> {
  const id = pack.stripePaymentIntentId!;
  try {
    const captured = await stripe.paymentIntents.capture(id, {}, { idempotencyKey: `pack:${pack.id}:${pack.checkoutAttempt}:capture` });
    if (captured.status !== "succeeded") throw new Error(`Capture ${id} : ${captured.status}`);
    return markPaid(tx, pack, now);
  } catch (error) {
    console.error("[pack-photos] capture non faite", { packId: pack.id, error: errorMessage(error) });
    // Une coupure peut masquer une capture réussie : Stripe fait foi.
    const current = await stripe.paymentIntents.retrieve(id).catch(() => null);
    if (current?.status === "succeeded") return markPaid(tx, pack, now);
    const refused = error instanceof Stripe.errors.StripeCardError || error instanceof Stripe.errors.StripeInvalidRequestError;
    if (current && (refused || current.status === "canceled")) {
      if (current.status === "requires_capture") {
        await cancelIntent(pack, id).catch((cancelError) =>
          console.error("[pack-photos] autorisation non libérée", { packId: pack.id, error: errorMessage(cancelError) }));
      }
      return removePack(tx, pack, "CAPTURE_FAILED", now, true);
    }
    // Panne passagère : l'autorisation tient, la tâche quotidienne réessaie.
    await tx.photoPack.update({ where: { id: pack.id }, data: { status: "AUTHORIZED", teamAttentionAt: now, teamAcknowledgedAt: null } });
    return { packId: pack.id, status: "AUTHORIZED", alert: "CAPTURE_PENDING" };
  }
}

async function settleLocked(tx: Db, bookingId: string, now: Date): Promise<Settlement | null> {
  const booking = await loadBooking(tx, bookingId);
  let pack = booking?.photoPack;
  if (!booking || !pack) return null;
  if (["RELEASED", "REFUNDED", "REMOVED"].includes(pack.status)) return { packId: pack.id, status: pack.status as PhotoPackStatus };

  const closed = CLOSED_BOOKING_STATUSES.includes(booking.status);
  const accepted = ACCEPTED_BOOKING_STATUSES.includes(booking.status);

  if (!pack.stripePaymentIntentId) {
    const opened = await settleOpenCheckout(tx, pack, closed, now);
    if ("packId" in opened) return opened;
    pack = opened;
  }

  const paymentIntent = await retrieveIntent(pack.stripePaymentIntentId!);
  switch (paymentIntent.status) {
    case "requires_capture":
      if (closed) {
        await cancelIntent(pack, paymentIntent.id);
        return releasePack(tx, pack, now);
      }
      pack = await tx.photoPack.update({
        where: { id: pack.id },
        data: {
          status: "AUTHORIZED",
          authorizedAt: pack.authorizedAt ?? now,
          authorizationExpiresAt: getAuthorizationCaptureBefore(paymentIntent) ?? pack.authorizationExpiresAt,
        },
      });
      return accepted ? capturePack(tx, pack, now) : { packId: pack.id, status: "AUTHORIZED" };
    case "succeeded":
      return closed ? refundPack(tx, pack, paymentIntent, "BOOKING_CANCELLED", now) : markPaid(tx, pack, now);
    case "canceled":
      return closed ? releasePack(tx, pack, now) : removePack(tx, pack, "AUTHORIZATION_EXPIRED", now, accepted);
    default:
      return { packId: pack.id, status: pack.status as PhotoPackStatus };
  }
}

/** Règle le pack puis envoie les e-mails dus. Lève une erreur : pour le webhook. */
async function settleOrThrow(bookingId: string, now: Date) {
  const settled = await withLock(bookingId, (tx) => settleLocked(tx, bookingId, now));
  if (settled) await notifyPhotoPack(settled.packId, now, settled.alert);
  return settled;
}

/**
 * À appeler après toute écriture de l'état d'une garde (acceptation, refus,
 * annulation, non-présentation, expiration). Ne lève jamais d'erreur : la garde
 * suit son cours, et la tâche quotidienne reprend un règlement manqué.
 */
export async function settlePhotoPackForBooking(bookingId: string, now = new Date()) {
  try {
    const pack = await prisma.photoPack.findUnique({ where: { bookingId }, select: { id: true } });
    return pack ? await settleOrThrow(bookingId, now) : null;
  } catch (error) {
    if (!isMissingTable(error)) console.error("[pack-photos] règlement à reprendre", { bookingId, error: errorMessage(error) });
    return null;
  }
}

// ---------------------------------------------------------------------------
// E-mails
// ---------------------------------------------------------------------------

type Marker = "paidNotifiedAt" | "deliveryNotifiedAt" | "reminderSentAt" | "removalNotifiedAt" | "refundNotifiedAt";

/** Un seul envoi par marqueur, même avec deux traitements en même temps. */
async function sendOnce(packId: string, marker: Marker, now: Date, send: () => Promise<unknown>) {
  const claimed = await prisma.photoPack.updateMany({ where: { id: packId, [marker]: null }, data: { [marker]: now } });
  if (claimed.count !== 1) return false;
  try {
    await send();
    return true;
  } catch (error) {
    await prisma.photoPack.updateMany({ where: { id: packId, [marker]: now }, data: { [marker]: null } });
    console.error("[pack-photos] e-mail non envoyé", { packId, marker, error: errorMessage(error) });
    return false;
  }
}

const loadPack = (packId: string) => prisma.photoPack.findUnique({
  where: { id: packId },
  include: { booking: { select: { ...bookingSelect, photoPack: false } } },
});
type LoadedPack = NonNullable<Awaited<ReturnType<typeof loadPack>>>;

async function sendEmail(pack: LoadedPack, kind: PhotoPackEmailKind, keySuffix: string, now: Date, daysLeft?: number) {
  const { booking } = pack;
  const content = buildPhotoPackEmailContent(kind, {
    petName: photoPackPetName(booking),
    amountCents: pack.amountCents,
    serviceType: booking.serviceType,
    startDate: dateKey(booking.startDate),
    endDate: dateKey(booking.endDate),
    linkExpiresOn: pack.linkExpiresAt ? linkExpiryKey(pack.linkExpiresAt) : null,
    downloadable: isPhotoPackDownloadable(pack, now),
    daysLeft,
  });
  return sendPhotoPackEmail(booking.client.email, booking.client.name || "Client", content, photoPackPath(booking.id), {
    idempotencyKey: `pack:${pack.id}:${pack.checkoutAttempt}:${keySuffix}`,
  });
}

/** Facture du pack : une panne ne bloque pas l'e-mail, la tâche réessaie. */
async function ensureInvoice(pack: LoadedPack) {
  if (pack.stripeInvoiceId || !pack.stripePaymentIntentId) return;
  try {
    const invoice = await ensurePhotoPackInvoice(await stripe.paymentIntents.retrieve(pack.stripePaymentIntentId), pack.booking);
    if (invoice) await prisma.photoPack.updateMany({ where: { id: pack.id }, data: { stripeInvoiceId: invoice.id, invoiceUrl: invoice.url } });
  } catch (error) {
    console.error("[pack-photos] facture non créée", { packId: pack.id, error: errorMessage(error) });
  }
}

type TeamAlert = Alert | "EXPIRING" | "DELIVERY_DUE" | "REFUND_DUE";

const ALERTS: Record<TeamAlert, { title: string; lines: string[] }> = {
  CAPTURE_PENDING: { title: "Pack photos pas encore débité", lines: ["La garde est acceptée, mais Stripe n'a pas répondu pour le pack photos. Le site réessaie chaque jour."] },
  REFUND_FAILED: { title: "Remboursement du pack photos échoué", lines: ["Le remboursement du pack photos n'est pas passé. Vérifiez le paiement dans Stripe."] },
  EXPIRING: { title: "Pack photos : autorisation bientôt expirée", lines: ["L'autorisation du pack photos expire dans moins de 48 h. Acceptez ou refusez la demande de garde avant."] },
  DELIVERY_DUE: {
    title: "Pack photos à livrer",
    lines: ["Au moins 8 photos nettes sont à livrer avant le {limite}.", "Si vous n'avez pas 8 photos nettes, remboursez le pack sans attendre la demande du client : réservations, « Packs photos »."],
  },
  REFUND_DUE: {
    title: "Pack photos à rembourser",
    lines: [
      "Le délai de 72 h était le {limite} : 8 photos nettes n'ont pas été livrées à temps. Les conditions prévoient un remboursement total, sans que le client ait à le demander.",
      "Remboursez {prix} depuis les réservations, « Packs photos ». Le site ne rembourse pas tout seul. Ce message revient chaque jour jusqu'au remboursement.",
    ],
  },
};

/** « jeudi 24 décembre à 17 h 00 ». */
const deadlineText = (deadline: Date) =>
  `${formatPackWeekday(getTodayDateKey(deadline), "fr")} à ${deadline.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).replace(":", " h ")}`;

/** Au plus un e-mail par jour et par sujet. false : non parti, à compter comme erreur. */
async function alertTeam(pack: LoadedPack, alert: TeamAlert, now: Date) {
  const { title, lines } = ALERTS[alert];
  const fill = (line: string) => line
    .replace("{limite}", () => deadlineText(getDeliveryDeadline(pack.booking)))
    .replace("{prix}", () => photoPackPrice(pack.amountCents, "fr"));
  try {
    await sendPhotoPackTeamAlertEmail(
      { bookingId: pack.bookingId, petName: photoPackPetName(pack.booking), title, lines: lines.map(fill) },
      { idempotencyKey: `pack:${pack.id}:${pack.checkoutAttempt}:team:${alert}:${getTodayDateKey(now)}` }
    );
    return true;
  } catch (error) {
    console.error("[pack-photos] alerte équipe non envoyée", { packId: pack.id, alert, error: errorMessage(error) });
    return false;
  }
}

/** Envoie ce qui reste dû. Ne lève jamais : le règlement est déjà enregistré. */
async function notifyPhotoPack(packId: string, now: Date, alert?: Alert) {
  try {
    const pack = await loadPack(packId);
    if (!pack) return;
    if (alert) await alertTeam(pack, alert, now);
    if (isPhotoPackCharged(pack.status) && !pack.paidNotifiedAt) {
      await sendOnce(pack.id, "paidNotifiedAt", now, async () => {
        await ensureInvoice(pack);
        await sendEmail(pack, "PAID", "paid", now);
      });
    }
    if (pack.status === "DELIVERED" && !pack.deliveryNotifiedAt) {
      await sendOnce(pack.id, "deliveryNotifiedAt", now, () => sendEmail(pack, "DELIVERED", "delivered", now));
    }
    if (
      pack.status === "REMOVED" && pack.removalReason !== "ABANDONED" && !pack.removalNotifiedAt
      && ACCEPTED_BOOKING_STATUSES.includes(pack.booking.status)
    ) {
      await sendOnce(pack.id, "removalNotifiedAt", now, () => sendEmail(pack, "REMOVED", "removed", now));
    }
    if (pack.status === "REFUNDED" && !pack.refundNotifiedAt) {
      const kind = pack.refundReason === "BOOKING_CANCELLED"
        ? "REFUNDED_CANCELLED"
        : pack.refundReason === "MINIMUM_NOT_MET" ? "REFUNDED_MINIMUM" : "REFUNDED_OTHER";
      await sendOnce(pack.id, "refundNotifiedAt", now, () => sendEmail(pack, kind, "refunded", now));
    }
  } catch (error) {
    console.error("[pack-photos] suivi e-mail à reprendre", { packId, error: errorMessage(error) });
  }
}

// ---------------------------------------------------------------------------
// Ajout par le client
// ---------------------------------------------------------------------------

export type PhotoPackStartError = "DISABLED" | "CONSENT" | "BUSY" | PhotoPackIneligibility;

export async function startPhotoPackCheckout(input: {
  bookingId: string;
  userId: string;
  consent: boolean;
  placement: PhotoPackPlacement;
  locale: Locale;
  baseUrl: string;
  now?: Date;
}): Promise<{ ok: true; url: string } | { ok: false; error: PhotoPackStartError }> {
  const now = input.now ?? new Date();
  if (!isPhotoPackEnabled()) return { ok: false, error: "DISABLED" };
  let booking = await loadBooking(prisma, input.bookingId);
  const refusal = getPhotoPackIneligibility(booking, input.userId, now);
  if (refusal) return { ok: false, error: refusal };
  if (!input.consent) return { ok: false, error: "CONSENT" };

  // Page précédente : fermée avant d'en ouvrir une autre. Déjà payée, le
  // règlement l'enregistre et l'ajout est refusé : jamais deux paiements.
  const previous = booking!.photoPack;
  if (previous?.status === "CHECKOUT_OPEN") {
    if (previous.stripePaymentIntentId) {
      await settleOrThrow(input.bookingId, now);
    } else if (previous.stripeCheckoutSessionId) {
      await stripe.checkout.sessions.expire(previous.stripeCheckoutSessionId).catch(() => undefined);
      const session = await stripe.checkout.sessions.retrieve(previous.stripeCheckoutSessionId);
      if (session.status === "open") return { ok: false, error: "BUSY" };
      await settleOrThrow(input.bookingId, now);
    } else if (now.getTime() - previous.updatedAt.getTime() < 60_000) {
      // Double clic : l'autre appel est en train d'ouvrir la page.
      return { ok: false, error: "BUSY" };
    }
    booking = await loadBooking(prisma, input.bookingId);
    const changed = getPhotoPackIneligibility(booking, input.userId, now);
    if (changed) return { ok: false, error: changed };
  }
  const row = booking!;

  const expiresAt = new Date(now.getTime() + PHOTO_PACK_CHECKOUT_MINUTES * 60_000);
  const opened = {
    status: "CHECKOUT_OPEN",
    amountCents: PHOTO_PACK_PRICE_CENTS,
    source: input.placement,
    checkoutExpiresAt: expiresAt,
    consentAt: now,
    consentVersion: PHOTO_PACK_CONSENT_VERSION,
    // Conditions publiées au moment de l'achat, à un lien de la case.
    cgvVersion: getLegalDocumentVersion(),
    termsVersion: PHOTO_PACK_TERMS_VERSION,
    stripeCheckoutSessionId: null,
    stripePaymentIntentId: null,
    authorizedAt: null,
    authorizationExpiresAt: null,
    removedAt: null,
    removalReason: null,
    removalNotifiedAt: null,
    teamAttentionAt: null,
    teamAcknowledgedAt: null,
  };
  let pack: PackRow | null;
  if (row.photoPack) {
    const updated = await prisma.photoPack.updateMany({
      where: { id: row.photoPack.id, checkoutAttempt: row.photoPack.checkoutAttempt, status: { in: ["CHECKOUT_OPEN", "REMOVED"] } },
      data: { ...opened, checkoutAttempt: { increment: 1 } },
    });
    if (updated.count !== 1) return { ok: false, error: "BUSY" };
    pack = await prisma.photoPack.findUnique({ where: { id: row.photoPack.id } });
  } else {
    try {
      pack = await prisma.photoPack.create({ data: { ...opened, bookingId: row.id, checkoutAttempt: 1 } });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return { ok: false, error: "BUSY" };
    }
  }
  if (!pack) return { ok: false, error: "BUSY" };

  const authorizeOnly = row.status === "PENDING";
  const { locale } = input;
  const name = photoPackText(locale, "stripeLine", {
    nom: PHOTO_PACK_NAMES[locale],
    animal: photoPackPetName(row),
    garde: photoPackStayLabel(locale, { serviceType: row.serviceType, startDate: dateKey(row.startDate), endDate: dateKey(row.endDate) }),
  });
  // Aucun identifiant de réservation : les branches de la garde ne doivent
  // jamais reconnaître ce paiement.
  const metadata = { type: PHOTO_PACK_TYPE, photoPackId: pack.id, attempt: String(pack.checkoutAttempt) };
  const returnUrl = `${input.baseUrl}${photoPackPath(row.id)}`;
  const customerId = row.payment?.stripeCustomerId;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    ...(customerId ? { customer: customerId } : { customer_email: row.client.email, customer_creation: "always" as const }),
    payment_method_types: ["card"],
    locale,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "eur",
        // Prix du serveur, jamais lu depuis le navigateur.
        unit_amount: pack.amountCents,
        product_data: { name, description: photoPackText(locale, authorizeOnly ? "stripeAuthorize" : "stripePay") },
      },
    }],
    payment_intent_data: {
      ...(authorizeOnly ? { capture_method: "manual" as const } : {}),
      description: `${PHOTO_PACK_NAMES.fr} #${row.id.slice(-8).toUpperCase()}`,
      metadata,
    },
    metadata,
    success_url: `${returnUrl}?etat=retour`,
    cancel_url: `${returnUrl}?etat=annule`,
    expires_at: Math.floor(expiresAt.getTime() / 1000),
  }, { idempotencyKey: `pack:${pack.id}:${pack.checkoutAttempt}:checkout` });

  const saved = await prisma.photoPack.updateMany({
    where: { id: pack.id, checkoutAttempt: pack.checkoutAttempt, status: "CHECKOUT_OPEN" },
    data: { stripeCheckoutSessionId: session.id },
  });
  if (saved.count !== 1 || !session.url) {
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    return { ok: false, error: "BUSY" };
  }
  await recordEvent(row.id, input.placement, "ADD");
  return { ok: true, url: session.url };
}

/** « Non merci » : masque l'encadré et les e-mails, pas l'historique. */
export async function declinePhotoPack(bookingId: string, userId: string, placement: PhotoPackPlacement) {
  const booking = await prisma.booking.findFirst({ where: { id: bookingId, clientId: userId }, select: { id: true } });
  if (!booking) return false;
  await recordEvent(bookingId, placement, "DECLINED");
  return true;
}

/** Affichage compté une fois par réservation et par emplacement. */
export async function recordPhotoPackShown(bookingId: string, userId: string, placement: PhotoPackPlacement) {
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, clientId: userId },
    select: { id: true, photoPackEvents: { where: { placement, type: "SHOWN" }, select: { id: true }, take: 1 } },
  });
  if (!booking) return false;
  if (booking.photoPackEvents.length === 0) await recordEvent(bookingId, placement, "SHOWN");
  return true;
}

// ---------------------------------------------------------------------------
// Lecture par le client
// ---------------------------------------------------------------------------

function toView(booking: ViewRow, declined: boolean, now: Date): PhotoPackView {
  const pack = booking.photoPack;
  const linkExpiresOn = pack?.linkExpiresAt ? linkExpiryKey(pack.linkExpiresAt) : null;
  const refusal = isPhotoPackEnabled() ? getPhotoPackIneligibility(booking, booking.clientId, now) : "SERVICE";
  return {
    bookingId: booking.id,
    display: getPhotoPackDisplay(pack, booking, now),
    canAdd: refusal === null,
    notReady: refusal === "NOT_READY",
    checking: false,
    declined,
    accepted: ACCEPTED_BOOKING_STATUSES.includes(booking.status),
    priceCents: pack && isPhotoPackTaken(pack.status) ? pack.amountCents : PHOTO_PACK_PRICE_CENTS,
    petName: photoPackPetName(booking),
    serviceType: booking.serviceType,
    startDate: dateKey(booking.startDate),
    endDate: dateKey(booking.endDate),
    careCents: Math.round((booking.paymentPlan === "DEPOSIT_BALANCE" ? booking.depositAmount ?? booking.totalPrice : booking.totalPrice) * 100),
    deliveryBefore: getDeliveryDeadline(booking).toISOString(),
    linkExpiresOn,
    canDownload: isPhotoPackDownloadable(pack, now),
    resend: pack?.linkReplacements.length
      ? "USED"
      : linkExpiresOn && getTodayDateKey(now) > getResendDeadlineKey(linkExpiresOn) ? "TOO_LATE" : "POSSIBLE",
    hasPassword: pack?.linkHasPassword ?? false,
    refundReason: pack?.refundReason ?? null,
    invoiceUrl: pack && (isPhotoPackCharged(pack.status) || pack.status === "REFUNDED") ? pack.invoiceUrl : null,
  };
}

/** Rien à montrer : ni pack, ni proposition possible ou imminente. */
const isRelevant = (view: PhotoPackView) => view.display !== "NONE" || view.canAdd || view.notReady;

/**
 * État du pack pour son propriétaire, null sinon. sync : retour de la page de
 * paiement, dont le résultat peut précéder le webhook.
 */
export async function getPhotoPackView(
  bookingId: string,
  userId: string,
  { sync = false, now = new Date() }: { sync?: boolean; now?: Date } = {}
): Promise<PhotoPackView | null> {
  try {
    const load = () => prisma.booking.findFirst({
      where: { id: bookingId, clientId: userId },
      select: { ...viewSelect, photoPackEvents: { where: { type: "DECLINED" }, select: { id: true }, take: 1 } },
    });
    let booking = await load();
    let checking = false;
    if (sync && booking?.photoPack?.status === "CHECKOUT_OPEN") {
      const settled = await settlePhotoPackForBooking(bookingId, now);
      checking = !settled || settled.status === "CHECKOUT_OPEN";
      booking = await load();
    }
    return booking ? { ...toView(booking, booking.photoPackEvents.length > 0, now), checking } : null;
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

/** Historique : une vue par réservation concernée. Une panne ne le bloque pas. */
export async function listPhotoPackViews(userId: string, now = new Date()): Promise<Map<string, PhotoPackView>> {
  try {
    const bookings = await prisma.booking.findMany({
      where: isPhotoPackEnabled()
        ? { clientId: userId, OR: [{ photoPack: { isNot: null } }, { status: { in: ["PENDING", "ACCEPTING", "CONFIRMED", "IN_PROGRESS"] } }] }
        : { clientId: userId, photoPack: { isNot: null } },
      select: viewSelect,
    });
    return new Map(bookings.map((booking) => [booking.id, toView(booking, false, now)] as const).filter(([, view]) => isRelevant(view)));
  } catch (error) {
    if (!isMissingTable(error)) console.error("[pack-photos] historique sans pack", { error: errorMessage(error) });
    return new Map();
  }
}

export type PhotoPackDownload = { ok: true; url: string } | { ok: false; reason: "NOT_FOUND" | "EXPIRED" };

/** Seul endroit qui rend l'adresse du transfert, au propriétaire connecté. */
export async function openPhotoPackDownload(bookingId: string, userId: string, now = new Date()): Promise<PhotoPackDownload> {
  const pack = await prisma.photoPack.findFirst({
    where: { bookingId, booking: { clientId: userId } },
    select: { status: true, deliveredAt: true, linkUrl: true, linkExpiresAt: true },
  });
  // Remboursé après la livraison : le lien reste ouvert jusqu'à sa date.
  if (!pack?.linkUrl || !["DELIVERED", "REFUNDED"].includes(pack.status)) return { ok: false, reason: "NOT_FOUND" };
  if (!isPhotoPackDownloadable(pack, now)) return { ok: false, reason: "EXPIRED" };
  await recordEvent(bookingId, "HISTORY", "DOWNLOAD");
  return { ok: true, url: pack.linkUrl };
}

/** Garde éligible, pack ni pris ni refusé ; sinon null, comme en cas d'erreur. */
async function findOfferableBooking(bookingId: string, now: Date) {
  if (!isPhotoPackEnabled()) return null;
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { ...bookingSelect, photoPackEvents: { where: { type: "DECLINED" }, select: { id: true }, take: 1 } },
    });
    if (!booking || booking.photoPackEvents.length > 0 || getPhotoPackIneligibility(booking, booking.clientId, now)) return null;
    // Pack tenté puis retiré : M7 le dit déjà, pas de proposition en plus.
    if (booking.photoPack?.status === "REMOVED" && booking.photoPack.removalReason !== "ABANDONED") return null;
    return booking;
  } catch (error) {
    if (!isMissingTable(error)) console.error("[pack-photos] proposition non calculée", { bookingId, error: errorMessage(error) });
    return null;
  }
}

/** Bloc de l'e-mail de confirmation, ou null : l'e-mail part sans. */
export async function getPhotoPackEmailOffer(bookingId: string, now = new Date()): Promise<PhotoPackEmailOffer | null> {
  const booking = await findOfferableBooking(bookingId, now);
  if (!booking) return null;
  await recordEvent(bookingId, "EMAIL", "SHOWN");
  const block = (locale: "fr" | "en" | "es") => buildPhotoPackEmailBlock(locale, photoPackPetName(booking), PHOTO_PACK_PRICE_CENTS);
  return { path: photoPackPath(bookingId, true), fr: block("fr"), en: block("en"), es: block("es") };
}

/** Lignes du rappel de la veille, ou null : le rappel reste inchangé. */
export async function getPhotoPackReminderOffer(bookingId: string, now = new Date()) {
  const booking = await findOfferableBooking(bookingId, now);
  if (!booking) return null;
  const line = (locale: "fr" | "en") => ({
    text: photoPackText(locale, "eveOffer", { animal: photoPackPetName(booking), prix: photoPackPrice(PHOTO_PACK_PRICE_CENTS, locale) }),
    label: photoPackText(locale, "viewPack"),
  });
  return { path: photoPackPath(bookingId, true), fr: line("fr"), en: line("en") };
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

/** Paiement sans pack à qui le rattacher : jamais gardé. */
async function returnStrayIntent(id: string) {
  const paymentIntent = await stripe.paymentIntents.retrieve(id);
  if (paymentIntent.status === "requires_capture") {
    await stripe.paymentIntents.cancel(id, {}, { idempotencyKey: `pack-stray:${id}:cancel` });
  } else if (paymentIntent.status === "succeeded") {
    await refundIntent(paymentIntent, `pack-stray:${id}`, { type: PHOTO_PACK_TYPE });
  }
}

/** Rattache le paiement à la tentative qui l'a ouvert, puis règle le pack. */
async function attachAndSettle(metadata: Stripe.Metadata | null, paymentIntentId: string, now: Date) {
  const packId = metadata?.photoPackId;
  const attempt = Number(metadata?.attempt);
  const pack = packId ? await prisma.photoPack.findUnique({ where: { id: packId } }) : null;
  if (!pack) return returnStrayIntent(paymentIntentId);
  if (pack.stripePaymentIntentId !== paymentIntentId) {
    const attached = await prisma.photoPack.updateMany({
      where: {
        id: pack.id,
        checkoutAttempt: Number.isInteger(attempt) ? attempt : -1,
        stripePaymentIntentId: null,
        OR: [{ status: "CHECKOUT_OPEN" }, { status: "REMOVED", removalReason: "ABANDONED" }],
      },
      data: { status: "CHECKOUT_OPEN", removedAt: null, removalReason: null, stripePaymentIntentId: paymentIntentId },
    });
    if (attached.count !== 1) {
      // Rattaché entre-temps par le retour du client, ou tentative périmée.
      const current = await prisma.photoPack.findUnique({ where: { id: pack.id }, select: { stripePaymentIntentId: true } });
      if (current?.stripePaymentIntentId !== paymentIntentId) return returnStrayIntent(paymentIntentId);
    }
  }
  await settleOrThrow(pack.bookingId, now);
}

export async function handlePhotoPackCheckoutCompleted(session: Stripe.Checkout.Session, now = new Date()) {
  const paymentIntentId = intentId(session.payment_intent);
  if (!paymentIntentId) return;
  await attachAndSettle(session.metadata, paymentIntentId, now);
  const pack = session.metadata?.photoPackId
    ? await prisma.photoPack.findUnique({ where: { id: session.metadata.photoPackId } })
    : null;
  if (pack?.stripePaymentIntentId === paymentIntentId) await recordEvent(pack.bookingId, pack.source, "PAID");
}

export async function handlePhotoPackCheckoutExpired(session: Stripe.Checkout.Session, now = new Date()) {
  await prisma.photoPack.updateMany({
    where: {
      id: session.metadata?.photoPackId ?? "",
      checkoutAttempt: Number(session.metadata?.attempt) || -1,
      status: "CHECKOUT_OPEN",
      stripePaymentIntentId: null,
    },
    data: { status: "REMOVED", removedAt: now, removalReason: "ABANDONED" },
  });
}

/** payment_intent.succeeded et payment_intent.canceled. */
export async function handlePhotoPackIntentChanged(paymentIntent: Stripe.PaymentIntent, now = new Date()) {
  if (paymentIntent.status === "canceled") {
    const pack = await prisma.photoPack.findUnique({ where: { stripePaymentIntentId: paymentIntent.id }, select: { bookingId: true } });
    if (pack) await settleOrThrow(pack.bookingId, now);
    return;
  }
  await attachAndSettle(paymentIntent.metadata, paymentIntent.id, now);
}

/** true : la charge est celle d'un pack, la garde n'est pas concernée. */
export async function handlePhotoPackChargeExpired(charge: Stripe.Charge, now = new Date()) {
  const own = isPhotoPackMetadata(charge.metadata);
  const id = intentId(charge.payment_intent);
  if (!id) return own;
  const pack = await findPackByIntent(id);
  if (!pack) return own;
  await settleOrThrow(pack.bookingId, now);
  return true;
}

async function findPackByIntent(paymentIntentId: string) {
  try {
    return await prisma.photoPack.findUnique({ where: { stripePaymentIntentId: paymentIntentId } });
  } catch (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
}

/**
 * Remboursement créé par le site ou depuis Stripe. true : c'est celui d'un
 * pack. Un remboursement partiel fait dans Stripe est signalé à l'équipe.
 */
export async function handlePhotoPackRefundChanged(refund: Stripe.Refund, now = new Date()) {
  const own = isPhotoPackMetadata(refund.metadata);
  const paymentIntentId = intentId(refund.payment_intent);
  const found = paymentIntentId ? await findPackByIntent(paymentIntentId) : null;
  if (!found || !paymentIntentId) return own;

  const alert = await withLock(found.bookingId, async (tx): Promise<Alert | undefined> => {
    const pack = await tx.photoPack.findUnique({ where: { id: found.id } });
    if (!pack || pack.stripePaymentIntentId !== paymentIntentId) return;
    const [paymentIntent, refunds] = await Promise.all([
      stripe.paymentIntents.retrieve(paymentIntentId),
      stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 }),
    ]);
    const active = refunds.data.filter(isActiveRefund);
    const refunded = active.reduce((sum, item) => sum + item.amount, 0);
    if (paymentIntent.amount_received > 0 && refunded >= paymentIntent.amount_received) {
      await tx.photoPack.update({
        where: { id: pack.id },
        data: {
          status: "REFUNDED",
          refundedAt: pack.refundedAt ?? now,
          refundId: active[0].id,
          refundStatus: active.every((item) => item.status === "succeeded") ? "SUCCEEDED" : "PENDING",
          refundReason: pack.refundReason ?? "OTHER",
        },
      });
      return;
    }
    if (isActiveRefund(refund)) {
      await tx.photoPack.update({ where: { id: pack.id }, data: { teamAttentionAt: now, teamAcknowledgedAt: null } });
      return;
    }
    // Remboursement rejeté après coup : le pack est de nouveau débité.
    if (pack.status === "REFUNDED") {
      await tx.photoPack.update({
        where: { id: pack.id },
        data: {
          status: pack.deliveredAt ? "DELIVERED" : "PAID",
          refundedAt: null,
          refundStatus: "FAILED",
          teamAttentionAt: now,
          teamAcknowledgedAt: null,
        },
      });
    }
    return "REFUND_FAILED";
  });
  await notifyPhotoPack(found.id, now, alert);
  return true;
}

// ---------------------------------------------------------------------------
// Équipe
// ---------------------------------------------------------------------------

export type PhotoPackTeamError = PhotoPackDeliveryError | "NOT_FOUND" | "NOT_PAID" | "NOT_DELIVERED" | "RESEND_USED" | "RESEND_REQUEST" | "BOOKING_CLOSED" | "REFUND_FAILED" | "EMAIL_FAILED";
type TeamResult = { ok: true } | { ok: false; error: PhotoPackTeamError };

/**
 * Première livraison (deux vérifications obligatoires) ou remplacement du lien.
 * Avant l'expiration, un remplacement corrige le lien sans changer la date.
 * Après, c'est le nouveau lien prévu par les conditions : une seule fois, sur
 * demande faite dans le mois suivant l'expiration, pour 15 jours.
 */
export async function savePhotoPackLink(
  bookingId: string,
  input: PhotoPackDeliveryInput & { replace: boolean; requestedOn?: unknown },
  author: string,
  now = new Date()
): Promise<TeamResult> {
  const parsed = parseDelivery(input, !input.replace);
  if (!parsed.ok) return parsed;
  const link = {
    linkUrl: parsed.link,
    linkHasPassword: parsed.hasPassword,
    linkSavedAt: now,
    linkSavedBy: author,
  };
  const validity = { linkExpiresAt: getLinkExpiry(now), reminderSentAt: null };
  const result = await withLock(bookingId, async (tx): Promise<TeamResult & { packId?: string }> => {
    const booking = await loadBooking(tx, bookingId);
    const pack = booking?.photoPack;
    if (!booking || !pack) return { ok: false, error: "NOT_FOUND" };
    if (CLOSED_BOOKING_STATUSES.includes(booking.status)) return { ok: false, error: "BOOKING_CLOSED" };
    if (input.replace) {
      if (pack.status !== "DELIVERED" || !pack.linkExpiresAt) return { ok: false, error: "NOT_DELIVERED" };
      const afterExpiry = pack.linkExpiresAt <= now;
      let requestedOn: string | null = null;
      if (afterExpiry) {
        const used = await tx.photoPackLinkReplacement.count({ where: { packId: pack.id, afterExpiry: true } });
        if (used > 0) return { ok: false, error: "RESEND_USED" };
        requestedOn = parseResendRequest(input.requestedOn, pack.linkExpiresAt, now);
        if (!requestedOn) return { ok: false, error: "RESEND_REQUEST" };
      }
      await tx.photoPack.update({ where: { id: pack.id }, data: { ...link, ...(afterExpiry ? validity : {}) } });
      await tx.photoPackLinkReplacement.create({
        data: {
          packId: pack.id,
          afterExpiry,
          previousExpiresAt: pack.linkExpiresAt,
          requestedOn: requestedOn ? new Date(`${requestedOn}T00:00:00.000Z`) : null,
          author,
        },
      });
      return { ok: true };
    }
    if (pack.status !== "PAID") return { ok: false, error: "NOT_PAID" };
    await tx.photoPack.update({
      where: { id: pack.id },
      data: {
        ...link,
        ...validity,
        status: "DELIVERED",
        deliveredAt: now,
        sharpPhotosConfirmedAt: now,
        sharpPhotosConfirmedBy: author,
        noGpsConfirmedAt: now,
        noGpsConfirmedBy: author,
      },
    });
    return { ok: true, packId: pack.id };
  });
  if (!result.ok) return { ok: false, error: result.error };
  if (result.packId) await notifyPhotoPack(result.packId, now);
  return { ok: true };
}

/** Renvoi voulu par l'équipe, après confirmation à l'écran. */
export async function resendPhotoPackDelivery(bookingId: string, now = new Date()): Promise<TeamResult> {
  const found = await prisma.photoPack.findUnique({ where: { bookingId }, select: { id: true } });
  const pack = found ? await loadPack(found.id) : null;
  if (!pack) return { ok: false, error: "NOT_FOUND" };
  if (pack.status !== "DELIVERED" || !pack.linkExpiresAt || pack.linkExpiresAt <= now) return { ok: false, error: "NOT_DELIVERED" };
  try {
    // À la minute près : un double clic n'envoie qu'un e-mail.
    await sendEmail(pack, "DELIVERED", `delivered:${now.toISOString().slice(0, 16)}`, now);
  } catch (error) {
    console.error("[pack-photos] renvoi non fait", { packId: pack.id, error: errorMessage(error) });
    return { ok: false, error: "EMAIL_FAILED" };
  }
  await prisma.photoPack.update({ where: { id: pack.id }, data: { deliveryNotifiedAt: now } });
  return { ok: true };
}

/** Toujours la totalité, avant ou après la livraison. */
export async function refundPhotoPack(bookingId: string, reason: PhotoPackTeamRefundReason, now = new Date()): Promise<TeamResult> {
  const settled = await withLock(bookingId, async (tx) => {
    const pack = await tx.photoPack.findUnique({ where: { bookingId } });
    if (!pack || !isPhotoPackCharged(pack.status) || !pack.stripePaymentIntentId) return null;
    return refundPack(tx, pack, await retrieveIntent(pack.stripePaymentIntentId), reason, now);
  });
  if (!settled) return { ok: false, error: "NOT_PAID" };
  await notifyPhotoPack(settled.packId, now, settled.alert);
  return settled.alert ? { ok: false, error: "REFUND_FAILED" } : { ok: true };
}

export async function acknowledgePhotoPack(bookingId: string, now = new Date()) {
  const updated = await prisma.photoPack.updateMany({
    where: { bookingId, teamAttentionAt: { not: null }, teamAcknowledgedAt: null },
    data: { teamAcknowledgedAt: now },
  });
  return updated.count === 1;
}

/** Packs de la liste de l'équipe, sans l'adresse du transfert. */
export async function listPhotoPackTeamViews(bookingIds: string[], now = new Date()): Promise<Map<string, PhotoPackTeamView>> {
  if (bookingIds.length === 0) return new Map();
  try {
    const packs = await prisma.photoPack.findMany({
      where: {
        bookingId: { in: bookingIds },
        // Page quittée sans payer : rien à montrer à l'équipe.
        NOT: { OR: [{ status: "CHECKOUT_OPEN" }, { status: "REMOVED", removalReason: "ABANDONED" }] },
      },
      omit: { linkUrl: true },
      include: {
        booking: { select: { endDate: true, endTime: true } },
        linkReplacements: { where: { afterExpiry: true }, orderBy: { createdAt: "desc" }, select: { createdAt: true } },
      },
    });
    return new Map(packs.map((pack) => [pack.bookingId, {
      status: pack.status as PhotoPackStatus,
      amountCents: pack.amountCents,
      removalReason: pack.removalReason,
      refundReason: pack.refundReason,
      refundFailed: pack.refundStatus === "FAILED",
      refundDue: isPhotoPackRefundDue(pack, pack.booking, now),
      stayEndsAt: getStayEnd(pack.booking).toISOString(),
      deliverBefore: getDeliveryDeadline(pack.booking).toISOString(),
      deliveredAt: pack.deliveredAt?.toISOString() ?? null,
      linkExpiresOn: pack.linkExpiresAt ? linkExpiryKey(pack.linkExpiresAt) : null,
      linkExpired: Boolean(pack.linkExpiresAt && pack.linkExpiresAt <= now),
      linkHasPassword: pack.linkHasPassword,
      deliveryNotifiedAt: pack.deliveryNotifiedAt?.toISOString() ?? null,
      lastResentOn: pack.linkReplacements[0] ? getTodayDateKey(pack.linkReplacements[0].createdAt) : null,
      resentAfterExpiry: pack.linkReplacements.length,
      attention: Boolean(pack.teamAttentionAt && !pack.teamAcknowledgedAt),
    }]));
  } catch (error) {
    if (!isMissingTable(error)) console.error("[pack-photos] liste équipe sans pack", { error: errorMessage(error) });
    return new Map();
  }
}

/**
 * Suppression d'une réservation par l'équipe. BLOCKED : pack encore débité.
 * Sinon l'autorisation ou la page ouverte est libérée avant la suppression.
 */
export async function preparePhotoPackForBookingDeletion(bookingId: string): Promise<"READY" | "BLOCKED"> {
  try {
    return await withLock(bookingId, async (tx) => {
      const pack = await tx.photoPack.findUnique({ where: { bookingId } });
      if (!pack || ["RELEASED", "REFUNDED", "REMOVED"].includes(pack.status)) return "READY";
      if (isPhotoPackCharged(pack.status)) return "BLOCKED";
      const now = new Date();
      let current = pack;
      if (!pack.stripePaymentIntentId) {
        const opened = await settleOpenCheckout(tx, pack, true, now);
        // Page impossible à fermer : elle peut encore encaisser.
        if ("packId" in opened) return opened.status === "CHECKOUT_OPEN" ? "BLOCKED" : "READY";
        current = opened;
      }
      const paymentIntent = await stripe.paymentIntents.retrieve(current.stripePaymentIntentId!);
      if (paymentIntent.status === "requires_capture") await cancelIntent(current, paymentIntent.id);
      else if (paymentIntent.status !== "canceled") return "BLOCKED";
      await releasePack(tx, current, now);
      return "READY";
    });
  } catch (error) {
    if (isMissingTable(error)) return "READY";
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Tâche quotidienne (dans le nettoyage existant)
// ---------------------------------------------------------------------------

const SCAN_LIMIT = 100;

/** Reprend tout ce qu'un appel interrompu a pu laisser. Chaque pack est isolé. */
export async function runPhotoPackMaintenance(now = new Date()) {
  const report = { settled: 0, expiring: 0, notified: 0, deliveryDue: 0, refundDue: 0, reminders: 0, errors: 0 };
  const each = async <T extends { id: string }>(items: T[], run: (item: T) => Promise<void>) => {
    for (const item of items) {
      try {
        await run(item);
      } catch (error) {
        report.errors += 1;
        console.error("[pack-photos] reprise quotidienne", { packId: item.id, error: errorMessage(error) });
      }
    }
  };

  try {
    const stale = new Date(now.getTime() - HOUR_MS);
    const open = await prisma.photoPack.findMany({
      where: {
        OR: [
          { status: "CHECKOUT_OPEN", updatedAt: { lte: stale } },
          { status: "AUTHORIZED" },
          // Garde annulée, pack encore débité : remboursement à refaire.
          { status: { in: ["PAID", "DELIVERED"] }, booking: { status: { in: ["CANCELLED", "EXPIRED"] } } },
        ],
      },
      select: { id: true, bookingId: true },
      orderBy: { updatedAt: "asc" },
      take: SCAN_LIMIT,
    });
    await each(open, async ({ id, bookingId }) => {
      const settled = await settleOrThrow(bookingId, now);
      report.settled += 1;
      if (settled?.status !== "AUTHORIZED") return;
      const pack = await loadPack(id);
      const limit = now.getTime() + AUTHORIZATION_EXPIRING_ALERT_HOURS * HOUR_MS;
      if (pack?.authorizationExpiresAt && pack.authorizationExpiresAt.getTime() < limit) {
        if (await alertTeam(pack, "EXPIRING", now)) report.expiring += 1;
        else report.errors += 1;
      }
    });

    const due = await prisma.photoPack.findMany({
      where: {
        OR: [
          { status: { in: ["PAID", "DELIVERED"] }, paidNotifiedAt: null },
          { status: "DELIVERED", deliveryNotifiedAt: null },
          { status: "REFUNDED", refundNotifiedAt: null },
          { status: "REMOVED", removalNotifiedAt: null, removalReason: { not: "ABANDONED" }, booking: { status: { in: ["CONFIRMED", "IN_PROGRESS", "COMPLETED"] } } },
        ],
      },
      select: { id: true },
      take: SCAN_LIMIT,
    });
    await each(due, async ({ id }) => {
      await notifyPhotoPack(id, now);
      report.notified += 1;
    });

    const withoutInvoice = await prisma.photoPack.findMany({
      where: { status: { in: ["PAID", "DELIVERED"] }, stripeInvoiceId: null, paidNotifiedAt: { not: null } },
      select: { id: true },
      take: SCAN_LIMIT,
    });
    await each(withoutInvoice, async ({ id }) => {
      const pack = await loadPack(id);
      if (pack) await ensureInvoice(pack);
    });

    // Délai de 72 h : prévenir la veille, puis chaque jour tant que le
    // remboursement dû n'est pas fait. Aucun remboursement automatique.
    const undelivered = await prisma.photoPack.findMany({
      where: { status: { in: ["PAID", "DELIVERED"] }, booking: { endDate: { lte: now }, status: { notIn: ["CANCELLED", "EXPIRED"] } } },
      select: { id: true, status: true, deliveredAt: true, booking: { select: { endDate: true, endTime: true } } },
      orderBy: { booking: { endDate: "asc" } },
    });
    const tomorrow = new Date(now.getTime() + 24 * HOUR_MS);
    const toAlert = undelivered.flatMap<{ id: string; alert: "REFUND_DUE" | "DELIVERY_DUE" }>(({ id, booking, ...pack }) => {
      if (isPhotoPackRefundDue(pack, booking, now)) return [{ id, alert: "REFUND_DUE" }];
      return pack.status === "PAID" && getDeliveryDeadline(booking) <= tomorrow ? [{ id, alert: "DELIVERY_DUE" }] : [];
    });
    await each(toAlert, async ({ id, alert }) => {
      const pack = await loadPack(id);
      if (!pack) return;
      if (!(await alertTeam(pack, alert, now))) report.errors += 1;
      else if (alert === "REFUND_DUE") report.refundDue += 1;
      else report.deliveryDue += 1;
    });

    // Rappel : liens encore ouverts qui expirent dans 3 jours au plus.
    const expiring = await prisma.photoPack.findMany({
      where: {
        status: { in: ["DELIVERED", "REFUNDED"] },
        reminderSentAt: null,
        linkExpiresAt: { gt: now, lte: new Date(`${addCalendarDays(getTodayDateKey(now), 4)}T00:00:00.000Z`) },
      },
      select: { id: true },
      take: SCAN_LIMIT,
    });
    await each(expiring, async ({ id }) => {
      const pack = await loadPack(id);
      const daysLeft = pack ? getReminderDaysLeft(pack, now) : null;
      if (!pack || daysLeft === null) return;
      const expiry = linkExpiryKey(pack.linkExpiresAt!);
      if (await sendOnce(id, "reminderSentAt", now, () => sendEmail(pack, "REMINDER", `reminder:${expiry}`, now, daysLeft))) report.reminders += 1;
    });
  } catch (error) {
    if (!isMissingTable(error)) {
      report.errors += 1;
      console.error("[pack-photos] reprise quotidienne interrompue", { error: errorMessage(error) });
    }
  }
  return report;
}
