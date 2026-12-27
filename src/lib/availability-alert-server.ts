import { createHmac } from "crypto";
import { Prisma, type AvailabilityAlert, type PrismaClient } from "@prisma/client";
import { getAvailabilityRequest, parseUTCDate } from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { prisma } from "@/lib/db/prisma";
import { sendAvailabilityAlertConfirmationEmail, sendAvailabilityAlertEmail } from "@/lib/email";
import { isLocale } from "@/lib/i18n-core";
import { isPublicCalendarServiceType } from "@/lib/public-calendar";
import {
  ALERT_SPECIES,
  type AlertMailer,
  type AlertSpecies,
  type AlertUrls,
  type AvailabilityAlertRecord,
  type AvailabilityAlertRepository,
  type AvailabilityAlertStatus,
  type FullAvailabilityChecker,
} from "@/lib/availability-alert";

// Branchements réels de l'alerte de disponibilité : Prisma, règle de
// disponibilité partagée (findUnavailableDatesInDb) et e-mails.

const STATUSES: AvailabilityAlertStatus[] = ["PENDING", "ACTIVE", "SENDING", "NOTIFIED"];

function toRecord(row: AvailabilityAlert): AvailabilityAlertRecord | null {
  if (!isPublicCalendarServiceType(row.serviceType)) return null;
  if (!ALERT_SPECIES.includes(row.species as AlertSpecies)) return null;
  if (!STATUSES.includes(row.status as AvailabilityAlertStatus)) return null;
  return {
    id: row.id,
    status: row.status as AvailabilityAlertStatus,
    email: row.email,
    serviceType: row.serviceType,
    species: row.species as AlertSpecies,
    startDate: row.startDate,
    endDate: row.endDate,
    locale: isLocale(row.locale) ? row.locale : "fr",
    purgeAt: row.purgeAt,
    linkExpiresAt: row.linkExpiresAt,
  };
}

const isUniqueConflict = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export function createPrismaAlertRepository(db: PrismaClient = prisma): AvailabilityAlertRepository {
  const dueWhere = (now: Date) => ({
    purgeAt: { gt: now },
    email: { not: null },
    OR: [{ status: "ACTIVE" }, { status: "SENDING", lockedUntil: { lte: now } }],
  });

  return {
    async findByActiveKey(activeKey) {
      const row = await db.availabilityAlert.findUnique({ where: { activeKey } });
      return row ? toRecord(row) : null;
    },
    async create(data) {
      try {
        return toRecord(await db.availabilityAlert.create({ data: { ...data, status: "PENDING" } }));
      } catch (error) {
        if (isUniqueConflict(error)) return null;
        throw error;
      }
    },
    async refreshPending(id, data) {
      const { count } = await db.availabilityAlert.updateMany({ where: { id, status: "PENDING" }, data });
      return count === 1;
    },
    async confirm(confirmTokenHash, now) {
      const { count } = await db.availabilityAlert.updateMany({
        where: { confirmTokenHash, status: "PENDING", purgeAt: { gt: now } },
        data: { status: "ACTIVE", confirmedAt: now },
      });
      if (count === 1) return true;
      // Deuxième clic sur le même lien : l'alerte reste confirmée.
      const row = await db.availabilityAlert.findUnique({ where: { confirmTokenHash }, select: { status: true, purgeAt: true } });
      return Boolean(row && row.status !== "PENDING" && row.purgeAt > now);
    },
    async deleteByUnsubscribeTokenHash(tokenHash) {
      const { count } = await db.availabilityAlert.deleteMany({
        where: { OR: [{ unsubscribeTokenHash: tokenHash }, { searchTokenHash: tokenHash }] },
      });
      return count;
    },
    async deleteExpired(now) {
      const { count } = await db.availabilityAlert.deleteMany({ where: { purgeAt: { lte: now } } });
      return count;
    },
    async listDue(now, limit) {
      const rows = await db.availabilityAlert.findMany({ where: dueWhere(now), orderBy: { confirmedAt: "asc" }, take: limit });
      return rows.flatMap((row) => toRecord(row) ?? []);
    },
    async claim(id, now, data) {
      // Mise à jour conditionnelle : une seule ligne, un seul traitement gagnant.
      const { count } = await db.availabilityAlert.updateMany({
        where: { id, ...dueWhere(now) },
        data: { status: "SENDING", ...data },
      });
      if (count !== 1) return null;
      const row = await db.availabilityAlert.findUnique({ where: { id } });
      return row ? toRecord(row) : null;
    },
    async release(id) {
      await db.availabilityAlert.updateMany({
        where: { id, status: "SENDING" },
        data: { status: "ACTIVE", lockedUntil: null, searchTokenHash: null, linkExpiresAt: null },
      });
    },
    async markNotified(id, now) {
      await db.availabilityAlert.updateMany({
        where: { id, status: "SENDING" },
        data: { status: "NOTIFIED", notifiedAt: now, email: null, activeKey: null, confirmTokenHash: null, unsubscribeTokenHash: null, lockedUntil: null },
      });
    },
    async findBySearchTokenHash(searchTokenHash) {
      const row = await db.availabilityAlert.findUnique({ where: { searchTokenHash } });
      return row ? toRecord(row) : null;
    },
  };
}

/** Sans la table (migration pas encore appliquée), il n'y a rien à purger. */
export async function purgeExpiredAvailabilityAlerts(now: Date, db: PrismaClient = prisma) {
  try {
    return await createPrismaAlertRepository(db).deleteExpired(now);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") return 0;
    throw error;
  }
}

/** Même règle que la vérification du tunnel : aucune date refusée sur toute la période. */
export function createAvailabilityChecker(db: PrismaClient = prisma): FullAvailabilityChecker {
  return async ({ serviceType, startDate, endDate }) => {
    const request = getAvailabilityRequest({
      id: "",
      serviceType,
      startDate: parseUTCDate(startDate),
      endDate: parseUTCDate(endDate),
    });
    const unavailable = await findUnavailableDatesInDb(db, request);
    return unavailable.length === 0;
  };
}

export const availabilityAlertMailer: AlertMailer = {
  sendConfirmation: (input) => sendAvailabilityAlertConfirmationEmail(input),
  sendAlert: (input) => sendAvailabilityAlertEmail(input),
};

function siteUrl() {
  const url = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (!url) throw new Error("NEXTAUTH_URL manquante pour les liens de l'alerte.");
  return url.replace(/\/$/, "");
}

// Jeton après le # : jamais envoyé au serveur dans l'adresse, jamais dans les journaux.
export const availabilityAlertUrls: AlertUrls = {
  confirm: (token) => `${siteUrl()}/alerte/confirmer#${token}`,
  unsubscribe: (token) => `${siteUrl()}/alerte/desinscription#${token}`,
  search: (token) => `${siteUrl()}/alerte/disponibilites#${token}`,
};

export function createUnsubscribeToken(activeKey: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET manquant pour la désinscription de l'alerte.");
  return createHmac("sha256", secret).update(`alerte-desinscription|${activeKey}`).digest("base64url");
}

export function availabilityAlertDeps() {
  return {
    repo: createPrismaAlertRepository(),
    mailer: availabilityAlertMailer,
    isFullyAvailable: createAvailabilityChecker(),
    urls: availabilityAlertUrls,
    unsubscribeToken: createUnsubscribeToken,
  };
}
