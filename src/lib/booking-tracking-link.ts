import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db/prisma";
import { buildTrackingView, getTrackingLinkExpiry, isTrackingLinkValid, type TrackingView } from "@/lib/booking-tracking-view";

// Lien privé de suivi d'une demande (C29, C33, C34). Le jeton (32 octets
// aléatoires) n'existe en clair que dans l'adresse envoyée au client, après le
// # : seul son sha256 est enregistré, une ligne par demande. Le jeton ne donne
// qu'une lecture de la page ; il n'ouvre jamais de session.

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function hashTrackingToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isWellFormedTrackingToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_PATTERN.test(token);
}

function siteUrl() {
  const url = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (!url) throw new Error("NEXTAUTH_URL manquante pour créer le lien de suivi.");
  return url.replace(/\/$/, "");
}

export function trackingPageUrl(token: string) {
  return `${siteUrl()}/suivi#${token}`;
}

const trackingBookingSelect = {
  status: true,
  serviceType: true,
  startDate: true,
  endDate: true,
  startTime: true,
  endTime: true,
  totalPrice: true,
  depositAmount: true,
  paymentPlan: true,
  balanceAmount: true,
  balanceDueAt: true,
  cancellationOrigin: true,
  cancelledAt: true,
  updatedAt: true,
  client: { select: { role: true, emailVerified: true } },
  pet: true,
  pets: true,
  payment: { select: { capturedAmount: true, status: true } },
} as const;

// Crée le lien d'une demande, ou le remplace : l'ancien jeton cesse aussitôt
// de marcher. À appeler pour l'envoi du lien (E8 et T31 en PR 4, E9 ici).
export async function createBookingTrackingLink(bookingId: string) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashTrackingToken(token);
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { status: true, endDate: true, endTime: true, cancelledAt: true, updatedAt: true },
  });
  if (!booking) throw new Error("Demande introuvable pour le lien de suivi.");
  await prisma.bookingTrackingLink.upsert({
    where: { bookingId },
    create: { bookingId, tokenHash },
    update: { tokenHash, createdAt: new Date(), lastUsedAt: null },
  });
  return { token, url: trackingPageUrl(token), expiresAt: getTrackingLinkExpiry(booking) };
}

// Page de suivi : la vue de la demande, ou null pour un jeton mal formé,
// inconnu ou expiré (même réponse dans les trois cas, C32).
export async function readTrackingView(token: unknown, now = new Date()): Promise<TrackingView | null> {
  if (!isWellFormedTrackingToken(token)) return null;
  const link = await prisma.bookingTrackingLink.findUnique({
    where: { tokenHash: hashTrackingToken(token) },
    select: { id: true, booking: { select: trackingBookingSelect } },
  });
  if (!link || !isTrackingLinkValid(link.booking, now)) return null;
  await prisma.bookingTrackingLink.update({ where: { id: link.id }, data: { lastUsedAt: now } });
  return buildTrackingView(link.booking);
}
