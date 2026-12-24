import { addCalendarDays, getCalendarDayDifference, getTodayDateKey, isCompleteDateKey, parisAppointment } from "@/lib/booking-dates";

// Pack photos : règles sans accès à la base ni à Stripe (voir
// photo-pack-server.ts pour les branchements). Option à prix fixe, une par
// réservation, jamais remisée et absente de tout calcul d'offre. Son paiement
// est séparé de celui de la garde.

/** Prix unique du pack, en centimes. Copié sur le pack à sa création. */
export const PHOTO_PACK_PRICE_CENTS = 2500;

/** Nom du pack dans chaque langue : seul endroit à changer. */
export const PHOTO_PACK_NAMES = {
  fr: "Pack photos",
  en: "Photo pack",
  es: "Pack de fotos",
  de: "Fotopaket",
} as const;

/** À changer dès que le texte de la case d'accord change. */
export const PHOTO_PACK_CONSENT_VERSION = "2026-12-24";

/** Article 5 bis des CGV, enregistré à l'achat : à changer dès que son texte français change. */
export const PHOTO_PACK_TERMS_VERSION = "2026-12-24";
export const PHOTO_PACK_TERMS_PATH = "/legal/cgv#pack-photos";

export const PHOTO_PACK_TYPE = "photo_pack";
export const PHOTO_PACK_CHECKOUT_MINUTES = 31;
export const PHOTO_PACK_DELIVERY_HOURS = 72;
export const PHOTO_PACK_LINK_DAYS = 15;
export const PHOTO_PACK_REMINDER_DAYS = 3;
export const PHOTO_PACK_LINK_MAX_LENGTH = 300;
export const PHOTO_PACK_LINK_HOSTS = ["swisstransfer.com", "www.swisstransfer.com"] as const;
export const PHOTO_PACK_SERVICES = ["BOARDING", "DAY_CARE"] as const;

/**
 * Réglage serveur PACK_PHOTOS_ACTIVE : absent ou autre que "true" = aucune
 * proposition ni aucun achat nouveau. Les packs déjà pris restent suivis
 * (webhook, acceptation, remboursement, livraison) quel que soit le réglage.
 */
export function isPhotoPackEnabled(env: Record<string, string | undefined> = process.env) {
  return env.PACK_PHOTOS_ACTIVE === "true";
}

export type PhotoPackStatus =
  | "CHECKOUT_OPEN"
  | "AUTHORIZED"
  | "PAID"
  | "DELIVERED"
  | "RELEASED"
  | "REFUNDED"
  | "REMOVED";

export const PHOTO_PACK_PLACEMENTS = ["CONFIRMATION", "HISTORY", "EMAIL"] as const;
export type PhotoPackPlacement = (typeof PHOTO_PACK_PLACEMENTS)[number];
export const isPhotoPackPlacement = (value: unknown): value is PhotoPackPlacement =>
  (PHOTO_PACK_PLACEMENTS as readonly unknown[]).includes(value);

export type PhotoPackEventType = "SHOWN" | "ADD" | "DECLINED" | "PAID" | "DOWNLOAD";

export const PHOTO_PACK_REFUND_REASONS = ["MINIMUM_NOT_MET", "WITHDRAWAL", "OTHER"] as const;
export type PhotoPackTeamRefundReason = (typeof PHOTO_PACK_REFUND_REASONS)[number];
export const isPhotoPackRefundReason = (value: unknown): value is PhotoPackTeamRefundReason =>
  (PHOTO_PACK_REFUND_REASONS as readonly unknown[]).includes(value);

export const isPhotoPackMetadata = (metadata: Record<string, string> | null | undefined) =>
  metadata?.type === PHOTO_PACK_TYPE;

/** fromEmail : bouton d'un e-mail, pour compter l'emplacement. */
export const photoPackPath = (bookingId: string, fromEmail = false) =>
  `/dashboard/bookings/${encodeURIComponent(bookingId)}/pack-photos${fromEmail ? "?depuis=email" : ""}`;

export const isPhotoPackService = (serviceType: string) =>
  (PHOTO_PACK_SERVICES as readonly string[]).includes(serviceType);

/** Un nouvel ajout n'est possible que sans pack, page en cours ou pack retiré. */
export const isPhotoPackTaken = (status: string | null | undefined) =>
  Boolean(status) && status !== "CHECKOUT_OPEN" && status !== "REMOVED";

export const isPhotoPackCharged = (status: string | null | undefined) => status === "PAID" || status === "DELIVERED";

export const PENDING_BOOKING_STATUSES = ["PENDING", "ACCEPTING", "CANCELLING"];
export const ACCEPTED_BOOKING_STATUSES = ["CONFIRMED", "IN_PROGRESS", "COMPLETED"];
export const CLOSED_BOOKING_STATUSES = ["CANCELLED", "EXPIRED"];

/** Fin de la garde, à l'heure de Paris (fin de journée sans heure connue). */
export function getStayEnd(booking: { endDate: Date | string; endTime?: string | null }) {
  const end = parisAppointment(booking.endDate, booking.endTime) ?? parisAppointment(booking.endDate, "23:59");
  if (!end) throw new Error("Date de fin de garde invalide");
  return end;
}

export const getDeliveryDeadline = (booking: { endDate: Date | string; endTime?: string | null }) =>
  new Date(getStayEnd(booking).getTime() + PHOTO_PACK_DELIVERY_HOURS * 3600_000);

/**
 * Moins de 8 photos dans le délai : remboursement dû, sans demande du client.
 * Une livraison faite après le délai ne l'efface pas. Jamais automatique :
 * l'équipe est prévenue chaque jour jusqu'au remboursement.
 */
export function isPhotoPackRefundDue(
  pack: { status: string; deliveredAt?: Date | null },
  booking: { endDate: Date | string; endTime?: string | null },
  now: Date
) {
  const deadline = getDeliveryDeadline(booking);
  if (pack.status === "PAID") return deadline <= now;
  return pack.status === "DELIVERED" && Boolean(pack.deliveredAt && pack.deliveredAt > deadline);
}

/** Lien encore ouvert au client. Un remboursement après la livraison ne le retire pas. */
export const isPhotoPackDownloadable = (
  pack: { status: string; deliveredAt?: Date | null; linkExpiresAt?: Date | null } | null | undefined,
  now: Date
) => Boolean(
  pack && (pack.status === "DELIVERED" || (pack.status === "REFUNDED" && pack.deliveredAt))
  && pack.linkExpiresAt && pack.linkExpiresAt > now
);

export type PhotoPackIneligibility =
  | "NOT_FOUND"
  | "SERVICE"
  | "BOOKING_STATUS"
  | "STAY_ENDED"
  | "ALREADY_TAKEN"
  // Autorisation de la garde pas encore enregistrée : réessayer, sans erreur.
  | "NOT_READY";

export type PhotoPackEligibilityInput = {
  clientId: string;
  status: string;
  serviceType: string;
  endDate: Date | string;
  endTime?: string | null;
  payment?: { stripePaymentId?: string | null } | null;
  photoPack?: { status: string } | null;
};

/** null : le pack peut être ajouté. Vérifié à chaque appel, côté serveur. */
export function getPhotoPackIneligibility(
  booking: PhotoPackEligibilityInput | null,
  userId: string,
  now: Date
): PhotoPackIneligibility | null {
  if (!booking || booking.clientId !== userId) return "NOT_FOUND";
  if (!isPhotoPackService(booking.serviceType)) return "SERVICE";
  if (isPhotoPackTaken(booking.photoPack?.status)) return "ALREADY_TAKEN";
  if (getStayEnd(booking) <= now) return "STAY_ENDED";
  if (booking.status === "CONFIRMED" || booking.status === "IN_PROGRESS") return null;
  if (booking.status === "ACCEPTING") return "NOT_READY";
  if (booking.status !== "PENDING") return "BOOKING_STATUS";
  return booking.payment?.stripePaymentId ? null : "NOT_READY";
}

export type PhotoPackDisplay =
  | "NONE"
  | "REQUESTED"
  | "PAID"
  | "PREPARING"
  | "DELIVERED"
  | "LINK_EXPIRED"
  | "RELEASED"
  | "REFUNDED"
  | "REMOVED";

/** « En préparation » et « lien expiré » sont calculés, jamais enregistrés. */
export function getPhotoPackDisplay(
  pack: { status: string; removalReason?: string | null; linkExpiresAt?: Date | null } | null | undefined,
  booking: { endDate: Date | string; endTime?: string | null },
  now: Date
): PhotoPackDisplay {
  switch (pack?.status) {
    case "AUTHORIZED": return "REQUESTED";
    case "PAID": return getStayEnd(booking) <= now ? "PREPARING" : "PAID";
    case "DELIVERED": return pack.linkExpiresAt && pack.linkExpiresAt <= now ? "LINK_EXPIRED" : "DELIVERED";
    case "RELEASED": return "RELEASED";
    case "REFUNDED": return "REFUNDED";
    // Page de paiement quittée : la proposition revient, sans message d'échec.
    case "REMOVED": return pack.removalReason === "ABANDONED" ? "NONE" : "REMOVED";
    default: return "NONE";
  }
}

/** Adresse du transfert : hôte comparé à l'identique, jamais « contient ». */
export function parseTransferLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > PHOTO_PACK_LINK_MAX_LENGTH || /[\s\\\u0000-\u001f\u007f]/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  // « https://site:443 » et « https://@site » disparaissent à l'analyse.
  const authority = text.slice("https://".length).split(/[/?#]/, 1)[0];
  if (authority.includes(":") || authority.includes("@")) return null;
  if (!(PHOTO_PACK_LINK_HOSTS as readonly string[]).includes(url.hostname)) return null;
  return url.href.length <= PHOTO_PACK_LINK_MAX_LENGTH ? url.href : null;
}

export const getLinkExpiryKey = (now: Date) => addCalendarDays(getTodayDateKey(now), PHOTO_PACK_LINK_DAYS);

/** Toujours 15 jours, jusqu'à la fin du jour (Paris) : jamais une date saisie. */
export function getLinkExpiry(now: Date): Date {
  const expiry = parisAppointment(getLinkExpiryKey(now), "23:59");
  if (!expiry) throw new Error("Date d'expiration invalide");
  return expiry;
}

export const linkExpiryKey = (expiresAt: Date) => getTodayDateKey(expiresAt);

/** Dernier jour pour demander un nouveau lien : même jour du mois suivant, ou sa fin. */
export function getResendDeadlineKey(expiryKey: string) {
  const [year, month, day] = expiryKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Date de la demande du client, notée par l'équipe : dans le mois suivant l'expiration. */
export function parseResendRequest(value: unknown, expiresAt: Date, now: Date): string | null {
  if (typeof value !== "string" || !isCompleteDateKey(value)) return null;
  const expiryKey = linkExpiryKey(expiresAt);
  return value >= expiryKey && value <= getResendDeadlineKey(expiryKey) && value <= getTodayDateKey(now) ? value : null;
}

/**
 * Jours restants si le rappel d'expiration est à envoyer aujourd'hui, sinon
 * null. Une tâche manquée est rattrapée jusqu'à la veille, avec le bon nombre
 * de jours.
 */
export function getReminderDaysLeft(
  pack: { status: string; deliveredAt: Date | null; linkExpiresAt: Date | null; reminderSentAt: Date | null },
  now: Date
): number | null {
  if (pack.reminderSentAt || !isPhotoPackDownloadable(pack, now)) return null;
  const left = getCalendarDayDifference(getTodayDateKey(now), linkExpiryKey(pack.linkExpiresAt!));
  return left >= 1 && left <= PHOTO_PACK_REMINDER_DAYS ? left : null;
}

export type PhotoPackDeliveryInput = {
  link: unknown;
  hasPassword: unknown;
  sharpPhotosConfirmed?: unknown;
  noGpsConfirmed?: unknown;
};

export type PhotoPackDeliveryError = "LINK" | "CHECKS";

export function parseDelivery(input: PhotoPackDeliveryInput, requireChecks: boolean) {
  const link = parseTransferLink(input.link);
  if (!link) return { ok: false as const, error: "LINK" as PhotoPackDeliveryError };
  if (requireChecks && (input.sharpPhotosConfirmed !== true || input.noGpsConfirmed !== true)) {
    return { ok: false as const, error: "CHECKS" as PhotoPackDeliveryError };
  }
  return { ok: true as const, link, hasPassword: input.hasPassword === true };
}

/** État affiché au client. Ne contient jamais l'adresse du transfert. */
export type PhotoPackView = {
  bookingId: string;
  display: PhotoPackDisplay;
  /** Ajout possible maintenant (réglage actif, garde éligible). */
  canAdd: boolean;
  /** Demande de garde pas encore enregistrée : réessayer dans un instant. */
  notReady: boolean;
  /** Page de paiement terminée, règlement pas encore enregistré. */
  checking: boolean;
  declined: boolean;
  /** Garde acceptée : le pack est payé tout de suite ; sinon autorisé. */
  accepted: boolean;
  priceCents: number;
  petName: string;
  serviceType: string;
  startDate: string;
  endDate: string;
  careCents: number;
  deliveryBefore: string;
  linkExpiresOn: string | null;
  /** Lien encore ouvert, même après un remboursement. */
  canDownload: boolean;
  /** Lien expiré : nouveau lien encore possible, déjà donné, ou demandé trop tard. */
  resend: "POSSIBLE" | "USED" | "TOO_LATE";
  hasPassword: boolean;
  refundReason: string | null;
  invoiceUrl: string | null;
};

/** Pack vu par l'équipe, sans l'adresse du transfert. */
export type PhotoPackTeamView = {
  status: PhotoPackStatus;
  amountCents: number;
  removalReason: string | null;
  refundReason: string | null;
  refundFailed: boolean;
  /** Délai de 72 h dépassé sans 8 photos livrées : à rembourser. */
  refundDue: boolean;
  stayEndsAt: string;
  deliverBefore: string;
  deliveredAt: string | null;
  linkExpiresOn: string | null;
  linkExpired: boolean;
  linkHasPassword: boolean;
  deliveryNotifiedAt: string | null;
  /** Date du dernier renvoi fait après expiration : « Déjà renvoyé le jj/mm ». */
  lastResentOn: string | null;
  resentAfterExpiry: number;
  attention: boolean;
};
