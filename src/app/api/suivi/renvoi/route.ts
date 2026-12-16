import { NextResponse, after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { distributedRateLimit } from "@/lib/rate-limit";
import { getClientIp, normalizeEmail } from "@/lib/auth/password";
import { createBookingTrackingLink } from "@/lib/booking-tracking-link";
import { isTrackingLinkValid } from "@/lib/booking-tracking-view";
import { sendTrackingLinkEmail } from "@/lib/email";

// « Recevoir un nouveau lien » (T16, C32) : réponse identique que l'adresse
// ait des demandes ou non, limites comptées avant toute recherche, recherche
// et envoi de E9 après la réponse (sa durée ne dit rien de l'adresse).

const schema = z.object({ email: z.string().email() });
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const HOURLY_LIMIT_MESSAGE = "Trop de demandes. Réessayez dans une heure.";
const DAY_MS = 24 * 60 * 60 * 1000;
// Au plus 3 e-mails par renvoi, demandes les plus récentes d'abord.
const MAX_LINKS_PER_RESEND = 3;

async function resendTrackingLinks(email: string, now = new Date()) {
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true },
  });
  if (!user) return;
  // Un lien vit au plus 30 jours après la fin de la garde ou la clôture.
  const horizon = new Date(now.getTime() - 31 * DAY_MS);
  const bookings = await prisma.booking.findMany({
    where: { clientId: user.id, OR: [{ endDate: { gte: horizon } }, { updatedAt: { gte: horizon } }] },
    select: { id: true, status: true, endDate: true, endTime: true, cancelledAt: true, updatedAt: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const active = bookings.filter((booking) => isTrackingLinkValid(booking, now)).slice(0, MAX_LINKS_PER_RESEND);
  for (const booking of active) {
    const link = await createBookingTrackingLink(booking.id);
    await sendTrackingLinkEmail(user.email, link.url, link.expiresAt);
  }
}

export async function POST(request: Request) {
  let email: string;
  try {
    email = normalizeEmail(schema.parse(await request.json()).email);
  } catch {
    return NextResponse.json({ error: "Adresse email invalide." }, { status: 400, headers: NO_STORE });
  }
  const ip = getClientIp(request);
  // 3 par heure pour une même IP et une même adresse (C32), un plafond par IP
  // contre l'essai d'adresses en série, et un plafond par adresse, quelle que
  // soit l'IP : chaque renvoi remplace le lien, un tiers qui change d'IP ne
  // peut ni inonder la boîte ni invalider le lien en boucle. Comptées avant
  // toute recherche.
  const [ipAndEmail, ipOnly, emailOnly] = await Promise.all([
    distributedRateLimit(`suivi-renvoi:${ip}:${email}`, { maxRequests: 3, windowSeconds: 3600 }),
    distributedRateLimit(`suivi-renvoi-ip:${ip}`, { maxRequests: 10, windowSeconds: 3600 }),
    distributedRateLimit(`suivi-renvoi-dest:${email}`, { maxRequests: 6, windowSeconds: 3600 }),
  ]);
  if (!ipAndEmail.success || !ipOnly.success || !emailOnly.success) {
    return NextResponse.json({ error: HOURLY_LIMIT_MESSAGE }, { status: 429, headers: NO_STORE });
  }

  after(async () => {
    try {
      await resendTrackingLinks(email);
    } catch (error) {
      // La réponse est déjà partie, identique pour tous.
      console.error("[suivi/renvoi]", error instanceof Error ? error.message : error);
    }
  });

  return NextResponse.json({ success: true }, { headers: NO_STORE });
}
