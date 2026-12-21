import { createHash, timingSafeEqual } from "crypto";
import { NextResponse, after } from "next/server";
import { getClientIp, normalizeEmail } from "@/lib/auth/password";
import { distributedRateLimit } from "@/lib/rate-limit";
import {
  availabilityAlertSubscriptionSchema,
  confirmAvailabilityAlert,
  isAvailabilityAlertEnabled,
  isValidAlertSearch,
  processAvailabilityAlerts,
  readAvailabilityAlertLink,
  subscribeToAvailabilityAlert,
  unsubscribeAvailabilityAlert,
} from "@/lib/availability-alert";
import { availabilityAlertDeps } from "@/lib/availability-alert-server";

// Routes de l'alerte de disponibilité. Réglage absent : 404, comme si elles
// n'existaient pas. Réponses sans cache ; les jetons arrivent dans le corps
// (POST), jamais dans l'adresse.

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
const tooMany = () => NextResponse.json({ error: "rate_limited" }, { status: 429, headers: NO_STORE });
const badRequest = () => NextResponse.json({ error: "invalid" }, { status: 400, headers: NO_STORE });

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function limitByIp(request: Request, scope: string, maxRequests: number) {
  const ip = getClientIp(request);
  const result = await distributedRateLimit(`alerte-dispo-${scope}:${ip}`, { maxRequests, windowSeconds: 3600 });
  return result.success;
}

/**
 * Inscription : réponse identique que l'adresse soit nouvelle, déjà inscrite
 * ou en attente ; création et envoi après la réponse (sa durée ne dit rien).
 */
export async function handleAlertSubscribe(request: Request) {
  if (!isAvailabilityAlertEnabled()) return notFound();
  const body = await readJson(request);
  const parsed = availabilityAlertSubscriptionSchema.safeParse(body ?? {});
  if (!parsed.success || !isValidAlertSearch(parsed.data)) return badRequest();
  const input = parsed.data;
  const email = normalizeEmail(input.email);
  const ip = getClientIp(request);
  // Par IP et adresse, par IP (essai d'adresses en série) et par adresse
  // quelle que soit l'IP (pas d'inondation d'une boîte).
  const [ipAndEmail, ipOnly, emailOnly] = await Promise.all([
    distributedRateLimit(`alerte-dispo:${ip}:${email}`, { maxRequests: 3, windowSeconds: 3600 }),
    distributedRateLimit(`alerte-dispo-ip:${ip}`, { maxRequests: 10, windowSeconds: 3600 }),
    distributedRateLimit(`alerte-dispo-dest:${email}`, { maxRequests: 5, windowSeconds: 3600 }),
  ]);
  if (!ipAndEmail.success || !ipOnly.success || !emailOnly.success) return tooMany();

  after(async () => {
    try {
      await subscribeToAvailabilityAlert({ ...input, email }, availabilityAlertDeps());
    } catch (error) {
      console.error("[alertes-disponibilite]", error instanceof Error ? error.message : error);
    }
  });
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function handleAlertConfirm(request: Request) {
  if (!isAvailabilityAlertEnabled()) return notFound();
  if (!(await limitByIp(request, "confirmer", 30))) return tooMany();
  const body = await readJson(request);
  const confirmed = await confirmAvailabilityAlert(body?.token, availabilityAlertDeps());
  return NextResponse.json({ confirmed }, { headers: NO_STORE });
}

export async function handleAlertUnsubscribe(request: Request) {
  if (!isAvailabilityAlertEnabled()) return notFound();
  if (!(await limitByIp(request, "desinscription", 30))) return tooMany();
  const body = await readJson(request);
  const deleted = await unsubscribeAvailabilityAlert(body?.token, availabilityAlertDeps());
  return NextResponse.json({ deleted }, { headers: NO_STORE });
}

export async function handleAlertLink(request: Request) {
  if (!isAvailabilityAlertEnabled()) return notFound();
  if (!(await limitByIp(request, "lien", 60))) return tooMany();
  const body = await readJson(request);
  const view = await readAvailabilityAlertLink(body?.token, availabilityAlertDeps());
  return NextResponse.json(view, { headers: NO_STORE });
}

// Comparaison en temps constant (empreintes de même longueur).
const sameSecret = (received: string, expected: string) =>
  timingSafeEqual(createHash("sha256").update(received).digest(), createHash("sha256").update(expected).digest());

/** Traitement appelable à la main ou par une tâche à configurer : aucune n'est ajoutée. */
export async function handleAlertProcessing(request: Request) {
  if (!isAvailabilityAlertEnabled()) return notFound();
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !sameSecret(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const result = await processAvailabilityAlerts(availabilityAlertDeps());
  return NextResponse.json(result, { headers: NO_STORE });
}
