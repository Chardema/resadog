import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PrivacyPolicyPage from "@/app/(site)/legal/confidentialite/page";
import { createPrismaAlertRepository, createUnsubscribeToken, purgeExpiredAvailabilityAlerts } from "@/lib/availability-alert-server";
import { isWellFormedAlertToken } from "@/lib/availability-alert";

// Politique de confidentialité, jeton de désinscription et purge. Base simulée.

afterEach(() => vi.unstubAllEnvs());

const page = () => renderToStaticMarkup(createElement(PrivacyPolicyPage));

describe("politique de confidentialité", () => {
  it("réglage absent : aucune mention de l'alerte", () => {
    vi.stubEnv("ALERTE_DISPONIBILITE_ACTIVE", "");
    expect(page()).not.toContain("Alerte de date libre");
  });

  it("réglage actif : données, consentement, désinscription et suppression", () => {
    vi.stubEnv("ALERTE_DISPONIBILITE_ACTIVE", "true");
    const html = page();
    for (const text of ["Alerte de date libre", "service, animal, dates", "consentement", "désinscription en un clic", "Après l’envoi de l’alerte", "Au début de la période demandée"]) {
      expect(html).toContain(text);
    }
  });
});

describe("jeton de désinscription", () => {
  it("stable pour une même recherche, lié au secret", () => {
    vi.stubEnv("AUTH_SECRET", "secret-fictif-1");
    const token = createUnsubscribeToken("cle-fictive");
    expect(isWellFormedAlertToken(token)).toBe(true);
    expect(createUnsubscribeToken("cle-fictive")).toBe(token);
    expect(createUnsubscribeToken("autre-cle")).not.toBe(token);
    vi.stubEnv("AUTH_SECRET", "secret-fictif-2");
    expect(createUnsubscribeToken("cle-fictive")).not.toBe(token);
  });

  it("alerte envoyée : le jeton est libéré pour une nouvelle alerte identique", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const db = { availabilityAlert: { updateMany } } as unknown as PrismaClient;
    await createPrismaAlertRepository(db).markNotified("alerte-fictive", new Date());
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: null, unsubscribeTokenHash: null }) }));
  });
});

describe("purge au début demandé", () => {
  const dbWith = (deleteMany: () => Promise<{ count: number }>) => ({ availabilityAlert: { deleteMany } }) as unknown as PrismaClient;
  const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError("fictif", { code, clientVersion: "fictif" });

  it("supprime les alertes dont le début est atteint", async () => {
    const now = new Date("2027-02-01T04:00:00.000Z");
    const deleteMany = vi.fn(async () => ({ count: 2 }));
    expect(await purgeExpiredAvailabilityAlerts(now, dbWith(deleteMany))).toBe(2);
    expect(deleteMany).toHaveBeenCalledWith({ where: { purgeAt: { lte: now } } });
  });

  it("table absente : rien à purger ; autre erreur : signalée", async () => {
    await expect(purgeExpiredAvailabilityAlerts(new Date(), dbWith(async () => { throw prismaError("P2021"); }))).resolves.toBe(0);
    await expect(purgeExpiredAvailabilityAlerts(new Date(), dbWith(async () => { throw prismaError("P1001"); }))).rejects.toThrow();
  });
});
