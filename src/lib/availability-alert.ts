import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { normalizeEmail } from "@/lib/auth/password";
import { getTodayDateKey, isCompleteDateKey, parisAppointment } from "@/lib/booking-dates";
import { supportedLocales, type Locale } from "@/lib/i18n-core";
import { PUBLIC_CALENDAR_SERVICE_TYPES, getPublicCalendarBounds, type PublicCalendarServiceType } from "@/lib/public-calendar";

// Alerte de disponibilité (planche 17, textes A1 à A10). Une recherche
// complète (service, espèce, dates) et une adresse confirmée : un seul e-mail
// quand toute la période redevient libre, sans bloquer de place.
//
// Logique pure : la base (repository), la disponibilité et l'envoi des
// e-mails sont injectés, voir availability-alert-server.ts.

/** Réglage serveur, désactivé s'il est absent : sans lui, rien ne change sur le site. */
export function isAvailabilityAlertEnabled(env: Record<string, string | undefined> = process.env) {
  return env.ALERTE_DISPONIBILITE_ACTIVE === "true";
}

// --- Jetons ---------------------------------------------------------------
// 32 octets aléatoires, en clair seulement dans l'adresse envoyée (après le #) ;
// seul le sha256 est enregistré.

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function createAlertToken() {
  return randomBytes(32).toString("base64url");
}

export function hashAlertToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isWellFormedAlertToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_PATTERN.test(token);
}

// --- Recherche --------------------------------------------------------------

export const ALERT_SPECIES = ["DOG", "CAT", "DOG_CAT"] as const;
export type AlertSpecies = (typeof ALERT_SPECIES)[number];

export type AlertSearch = {
  serviceType: PublicCalendarServiceType;
  species: AlertSpecies;
  startDate: string;
  endDate: string;
};

export const availabilityAlertSubscriptionSchema = z.object({
  email: z.string().trim().max(254).email(),
  serviceType: z.enum(PUBLIC_CALENDAR_SERVICE_TYPES),
  species: z.enum(ALERT_SPECIES),
  startDate: z.string(),
  endDate: z.string(),
  locale: z.enum(supportedLocales).catch("fr"),
  // Case vide par défaut : sans accord explicite, aucune alerte.
  consent: z.literal(true),
});

export type AvailabilityAlertSubscription = z.infer<typeof availabilityAlertSubscriptionSchema>;

/**
 * Recherche acceptée : dates réelles, début après aujourd'hui (heure de Paris,
 * l'alerte s'arrête au début demandé), fin dans l'horizon du calendrier. Une
 * nuit au moins pour l'hébergement.
 */
export function isValidAlertSearch(search: Pick<AlertSearch, "serviceType" | "startDate" | "endDate">, today = getTodayDateKey()) {
  const { startDate, endDate, serviceType } = search;
  if (!isCompleteDateKey(startDate) || !isCompleteDateKey(endDate)) return false;
  const { to } = getPublicCalendarBounds(today);
  if (startDate <= today || endDate > to) return false;
  return serviceType === "BOARDING" ? endDate > startDate : endDate >= startDate;
}

/** Une seule alerte vivante par adresse et recherche identiques. */
export function alertActiveKey(email: string, search: AlertSearch) {
  const value = [normalizeEmail(email), search.serviceType, search.species, search.startDate, search.endDate].join("|");
  return createHash("sha256").update(value).digest("hex");
}

/** Début demandé, minuit heure de Paris : coordonnées et lien n'existent plus au-delà. */
export function getAlertPurgeAt(startDate: string) {
  const purgeAt = parisAppointment(startDate, "00:00");
  if (!purgeAt) throw new Error("Date de début invalide.");
  return purgeAt;
}

export const ALERT_LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Envoi réservé pendant ce temps : un traitement interrompu est repris ensuite. */
export const ALERT_SEND_LOCK_MS = 10 * 60 * 1000;

/** Lien « Voir les disponibilités » : 24 h, au plus tard jusqu'au début demandé. */
export function getAlertLinkExpiry(now: Date, purgeAt: Date) {
  return new Date(Math.min(now.getTime() + ALERT_LINK_LIFETIME_MS, purgeAt.getTime()));
}

/** Clé de cache d'une recherche : l'espèce ne change pas la disponibilité. */
const availabilityKey = (search: Pick<AlertSearch, "serviceType" | "startDate" | "endDate">) =>
  `${search.serviceType}|${search.startDate}|${search.endDate}`;

// --- Stockage --------------------------------------------------------------

export type AvailabilityAlertStatus = "PENDING" | "ACTIVE" | "SENDING" | "NOTIFIED";

export type AvailabilityAlertRecord = AlertSearch & {
  id: string;
  status: AvailabilityAlertStatus;
  email: string | null;
  locale: Locale;
  purgeAt: Date;
  linkExpiresAt: Date | null;
};

export type NewAvailabilityAlert = AlertSearch & {
  email: string;
  activeKey: string;
  locale: Locale;
  confirmTokenHash: string;
  unsubscribeTokenHash: string;
  purgeAt: Date;
};

/**
 * Chaque écriture qui change un statut est conditionnelle et atomique (une
 * seule ligne mise à jour ou aucune) : deux traitements simultanés ne peuvent
 * pas réserver le même envoi.
 */
export interface AvailabilityAlertRepository {
  findByActiveKey(activeKey: string): Promise<AvailabilityAlertRecord | null>;
  /** `null` si une alerte identique vient d'être créée (clé unique). */
  create(data: NewAvailabilityAlert): Promise<AvailabilityAlertRecord | null>;
  /** Nouveaux jetons pour une alerte encore à confirmer ; faux si elle ne l'est plus. */
  refreshPending(id: string, data: { confirmTokenHash: string; unsubscribeTokenHash: string; locale: Locale }): Promise<boolean>;
  /** PENDING → ACTIVE si le début n'est pas passé. Vrai aussi si l'alerte était déjà confirmée. */
  confirm(confirmTokenHash: string, now: Date): Promise<boolean>;
  /** Supprime l'alerte du jeton de désinscription ou du lien de l'alerte envoyée. */
  deleteByUnsubscribeTokenHash(tokenHash: string): Promise<number>;
  /** Supprime tout ce dont le début demandé est atteint. */
  deleteExpired(now: Date): Promise<number>;
  /** ACTIVE, ou SENDING dont la réservation a expiré ; début non atteint, adresse présente. */
  listDue(now: Date, limit: number): Promise<AvailabilityAlertRecord[]>;
  /** Réserve l'envoi (→ SENDING). `null` si un autre traitement l'a déjà pris. */
  claim(id: string, now: Date, data: { lockedUntil: Date; searchTokenHash: string; linkExpiresAt: Date }): Promise<AvailabilityAlertRecord | null>;
  /** SENDING → ACTIVE, lien retiré : l'alerte reste en attente. */
  release(id: string): Promise<void>;
  /** SENDING → NOTIFIED ; adresse, clé et jetons du premier e-mail effacés. */
  markNotified(id: string, now: Date): Promise<void>;
  findBySearchTokenHash(searchTokenHash: string): Promise<AvailabilityAlertRecord | null>;
}

export type AlertMailer = {
  sendConfirmation(input: { to: string; locale: Locale; search: AlertSearch; confirmUrl: string; unsubscribeUrl: string }): Promise<void>;
  sendAlert(input: {
    to: string;
    locale: Locale;
    search: AlertSearch;
    searchUrl: string;
    unsubscribeUrl: string;
    linkExpiresAt: Date;
    idempotencyKey: string;
  }): Promise<void>;
};

/** Vrai seulement si toute la période est libre (aucune date refusée). */
export type FullAvailabilityChecker = (search: Pick<AlertSearch, "serviceType" | "startDate" | "endDate">) => Promise<boolean>;

export type AlertUrls = {
  confirm(token: string): string;
  unsubscribe(token: string): string;
  search(token: string): string;
};

// --- Inscription -------------------------------------------------------------

export type SubscribeResult = "CREATED" | "RESENT" | "ALREADY_ACTIVE" | "INVALID";

/**
 * Inscription (après la réponse, identique pour tous) : une alerte en attente
 * reçoit de nouveaux jetons et un nouvel e-mail de confirmation ; une alerte
 * déjà confirmée ne reçoit rien.
 */
export async function subscribeToAvailabilityAlert(
  input: AvailabilityAlertSubscription,
  deps: {
    repo: AvailabilityAlertRepository;
    mailer: AlertMailer;
    urls: AlertUrls;
    /** Même jeton à chaque renvoi : le lien des e-mails précédents reste valable. */
    unsubscribeToken: (activeKey: string) => string;
    now?: Date;
    createToken?: () => string;
  }
): Promise<SubscribeResult> {
  const now = deps.now ?? new Date();
  const createToken = deps.createToken ?? createAlertToken;
  const search: AlertSearch = {
    serviceType: input.serviceType,
    species: input.species,
    startDate: input.startDate,
    endDate: input.endDate,
  };
  if (!isValidAlertSearch(search, getTodayDateKey(now))) return "INVALID";
  const email = normalizeEmail(input.email);
  const activeKey = alertActiveKey(email, search);
  const confirmToken = createToken();
  const unsubscribeToken = deps.unsubscribeToken(activeKey);
  const tokens = { confirmTokenHash: hashAlertToken(confirmToken), unsubscribeTokenHash: hashAlertToken(unsubscribeToken) };

  const existing = await deps.repo.findByActiveKey(activeKey);
  let result: SubscribeResult;
  if (existing) {
    if (existing.status !== "PENDING") return "ALREADY_ACTIVE";
    if (!(await deps.repo.refreshPending(existing.id, { ...tokens, locale: input.locale }))) return "ALREADY_ACTIVE";
    result = "RESENT";
  } else {
    const created = await deps.repo.create({
      ...search,
      ...tokens,
      email,
      activeKey,
      locale: input.locale,
      purgeAt: getAlertPurgeAt(search.startDate),
    });
    if (!created) return "ALREADY_ACTIVE";
    result = "CREATED";
  }

  await deps.mailer.sendConfirmation({
    to: email,
    locale: input.locale,
    search,
    confirmUrl: deps.urls.confirm(confirmToken),
    unsubscribeUrl: deps.urls.unsubscribe(unsubscribeToken),
  });
  return result;
}

export async function confirmAvailabilityAlert(token: unknown, deps: { repo: AvailabilityAlertRepository; now?: Date }) {
  if (!isWellFormedAlertToken(token)) return false;
  return deps.repo.confirm(hashAlertToken(token), deps.now ?? new Date());
}

/** Désinscription sans connexion : la ligne (adresse comprise) est supprimée. */
export async function unsubscribeAvailabilityAlert(token: unknown, deps: { repo: AvailabilityAlertRepository }) {
  if (!isWellFormedAlertToken(token)) return false;
  await deps.repo.deleteByUnsubscribeTokenHash(hashAlertToken(token));
  // Même réponse qu'une alerte déjà supprimée : rien n'est dit sur le jeton.
  return true;
}

// --- Lien « Voir les disponibilités » ----------------------------------------

export type AlertLinkView =
  | { state: "AVAILABLE"; search: AlertSearch }
  // A8 : lien expiré (ou inconnu). A9 : place reprise entre-temps.
  | { state: "EXPIRED"; search: AlertSearch | null; canCreateAlert: boolean }
  | { state: "TAKEN"; search: AlertSearch; canCreateAlert: boolean };

const searchOf = (record: AvailabilityAlertRecord): AlertSearch => ({
  serviceType: record.serviceType,
  species: record.species,
  startDate: record.startDate,
  endDate: record.endDate,
});

export async function readAvailabilityAlertLink(
  token: unknown,
  deps: { repo: AvailabilityAlertRepository; isFullyAvailable: FullAvailabilityChecker; now?: Date }
): Promise<AlertLinkView> {
  const now = deps.now ?? new Date();
  const record = isWellFormedAlertToken(token) ? await deps.repo.findBySearchTokenHash(hashAlertToken(token)) : null;
  // Lien inconnu ou supprimé (début atteint, désinscription) : expiré, sans recherche à proposer.
  if (!record || record.status !== "NOTIFIED" || !record.linkExpiresAt) {
    return { state: "EXPIRED", search: null, canCreateAlert: false };
  }
  const search = searchOf(record);
  const free = await deps.isFullyAvailable(search);
  // Une nouvelle alerte n'a de sens que si la recherche est encore complète et à venir.
  const canCreateAlert = !free && isValidAlertSearch(search, getTodayDateKey(now));
  if (record.linkExpiresAt.getTime() <= now.getTime()) return { state: "EXPIRED", search, canCreateAlert };
  if (free) return { state: "AVAILABLE", search };
  return { state: "TAKEN", search, canCreateAlert };
}

// --- Traitement ----------------------------------------------------------------

export type ProcessAlertsResult = { purged: number; notified: number; skipped: number; failed: number };

const PROCESS_BATCH_SIZE = 100;

/**
 * Traitement appelable (aucune tâche planifiée ajoutée) :
 * 1. supprime les alertes dont le début est atteint ;
 * 2. pour chaque alerte confirmée dont toute la période est libre, réserve
 *    l'envoi (mise à jour conditionnelle : un seul traitement l'obtient),
 *    recontrôle la disponibilité juste avant l'envoi, envoie, puis efface
 *    l'adresse. Disponibilité partielle ou adresse non confirmée : rien.
 */
export async function processAvailabilityAlerts(deps: {
  repo: AvailabilityAlertRepository;
  mailer: AlertMailer;
  isFullyAvailable: FullAvailabilityChecker;
  urls: AlertUrls;
  now?: () => Date;
  createToken?: () => string;
  batchSize?: number;
}): Promise<ProcessAlertsResult> {
  const clock = deps.now ?? (() => new Date());
  const createToken = deps.createToken ?? createAlertToken;
  const result: ProcessAlertsResult = { purged: 0, notified: 0, skipped: 0, failed: 0 };

  result.purged = await deps.repo.deleteExpired(clock());
  const due = await deps.repo.listDue(clock(), deps.batchSize ?? PROCESS_BATCH_SIZE);
  // Première lecture partagée entre les alertes d'une même recherche.
  const firstCheck = new Map<string, Promise<boolean>>();

  for (const alert of due) {
    const key = availabilityKey(alert);
    if (!firstCheck.has(key)) firstCheck.set(key, deps.isFullyAvailable(alert));
    if (!(await firstCheck.get(key))) {
      result.skipped += 1;
      continue;
    }

    const now = clock();
    const searchToken = createToken();
    const linkExpiresAt = getAlertLinkExpiry(now, alert.purgeAt);
    const claimed = await deps.repo.claim(alert.id, now, {
      lockedUntil: new Date(now.getTime() + ALERT_SEND_LOCK_MS),
      searchTokenHash: hashAlertToken(searchToken),
      linkExpiresAt,
    });
    if (!claimed || !claimed.email) {
      result.skipped += 1;
      continue;
    }

    try {
      // Recontrôle juste avant l'envoi : une réservation a pu reprendre une date.
      if (!(await deps.isFullyAvailable(claimed))) {
        await deps.repo.release(claimed.id);
        result.skipped += 1;
        continue;
      }
      await deps.mailer.sendAlert({
        to: claimed.email,
        locale: claimed.locale,
        search: searchOf(claimed),
        searchUrl: deps.urls.search(searchToken),
        // Le jeton de désinscription n'existe qu'en clair dans le premier e-mail :
        // celui-ci en reçoit un nouveau, lié au lien de recherche.
        unsubscribeUrl: deps.urls.unsubscribe(searchToken),
        linkExpiresAt,
        idempotencyKey: `availability-alert:${claimed.id}`,
      });
    } catch (error) {
      await deps.repo.release(claimed.id).catch(() => undefined);
      result.failed += 1;
      console.error("[availability-alert]", error instanceof Error ? error.message : error);
      continue;
    }
    await deps.repo.markNotified(claimed.id, clock());
    result.notified += 1;
  }

  return result;
}
