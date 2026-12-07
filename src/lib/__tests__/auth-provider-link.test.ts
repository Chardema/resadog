/**
 * Liaison d'un fournisseur de connexion (Google, Apple) à un compte existant.
 *
 * Test d'intégration sur une vraie base PostgreSQL migrée : il ne s'exécute
 * que si AUTH_DB_TESTS=1 (la CI applique les migrations avant les tests).
 * Les comptes sont fictifs (domaine example.test) et supprimés à la fin.
 * Aucune requête vers Google ou Apple : le profil du fournisseur est simulé
 * et passe par le même enchaînement que le callback OAuth d'Auth.js
 * (callbacks.signIn, handleLoginOrRegister avec l'adaptateur Prisma,
 * callbacks.jwt, puis events.signIn).
 */
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuthUnverified,
  mockSendEmailVerificationEmail,
  mockSendPasswordResetEmail,
  mockSendWelcomeEmail,
} = vi.hoisted(() => {
  // Identifiants factices : ils activent seulement les fournisseurs dans la config.
  process.env.AUTH_GOOGLE_ID = "google-client-id-factice";
  process.env.AUTH_GOOGLE_SECRET = "google-client-secret-factice";
  process.env.AUTH_APPLE_ID = "apple-client-id-factice";
  process.env.AUTH_APPLE_SECRET = "apple-client-secret-factice";
  process.env.NEXTAUTH_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";
  return {
    mockAuthUnverified: vi.fn(),
    mockSendEmailVerificationEmail: vi.fn().mockResolvedValue(undefined),
    mockSendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
    mockSendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock("next-auth", () => ({
  default: () => ({
    handlers: {},
    auth: mockAuthUnverified,
    unstable_update: vi.fn(),
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  distributedRateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/lib/email", () => ({
  sendEmailVerificationEmail: mockSendEmailVerificationEmail,
  sendPasswordResetEmail: mockSendPasswordResetEmail,
  sendWelcomeEmail: mockSendWelcomeEmail,
}));

import bcrypt from "bcryptjs";
import type { Adapter } from "@auth/core/adapters";
import { handleLoginOrRegister } from "../../../node_modules/@auth/core/lib/actions/callback/handle-login.js";
import { prisma } from "@/lib/db/prisma";
import { authConfig } from "@/lib/auth/config";
import { auth } from "@/lib/auth";
import { consumeEmailVerification } from "@/lib/auth/email-verification";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as preflight } from "@/app/api/auth/preflight/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";

const DOMAIN = "comptes-liaison.example.test";
const ORIGINAL_PASSWORD = "MotDePasseInitial2026";
const NEW_PASSWORD = "NouveauMotDePasse2026";

type ProviderId = "google" | "apple";
type ProviderConfig = {
  id: string;
  options?: { allowDangerousEmailAccountLinking?: boolean };
};

function jsonRequest(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "127.0.0.1" },
    body: JSON.stringify(body),
  });
}

function tokenFromUrl(url: unknown) {
  const token = new URL(String(url)).searchParams.get("token");
  if (!token) throw new Error("Lien sans jeton");
  return token;
}

async function registerWithPassword(email: string) {
  mockSendEmailVerificationEmail.mockClear();
  const response = await register(
    jsonRequest("/api/auth/register", {
      name: "Compte inscrit",
      email,
      password: ORIGINAL_PASSWORD,
      phone: "0600000000",
    })
  );
  expect(response.status).toBe(201);
  const verificationUrl = mockSendEmailVerificationEmail.mock.calls.at(-1)?.[2];
  return { verificationToken: tokenFromUrl(verificationUrl) };
}

async function requestPasswordReset(email: string) {
  mockSendPasswordResetEmail.mockClear();
  const response = await forgotPassword(jsonRequest("/api/auth/forgot-password", { email }));
  expect(response.status).toBe(200);
  return tokenFromUrl(mockSendPasswordResetEmail.mock.calls.at(-1)?.[2]);
}

async function preflightStatus(email: string, password: string) {
  const response = await preflight(jsonRequest("/api/auth/preflight", { email, password }));
  return response.status;
}

async function credentialsAuthorize(email: string, password: string) {
  const provider = authConfig.providers[0] as unknown as {
    options: { authorize: (credentials: unknown, request: Request) => Promise<unknown> };
  };
  return provider.options.authorize(
    { email, password },
    jsonRequest("/api/auth/callback/credentials", {})
  );
}

/** Même enchaînement que le callback OAuth d'Auth.js, profil simulé. */
async function signInWithProvider(providerId: ProviderId, email: string, providerAccountId: string) {
  const configured = authConfig.providers.find(
    (provider) => (provider as unknown as ProviderConfig).id === providerId
  ) as unknown as ProviderConfig;
  expect(configured).toBeDefined();

  const profile = {
    id: providerAccountId,
    name: "Titulaire de l'adresse",
    email,
    image: null,
  };
  const oauthProfile = { sub: providerAccountId, email, email_verified: true };
  const account = {
    provider: providerId,
    type: "oidc" as const,
    providerAccountId,
    access_token: "jeton-acces-factice",
    token_type: "bearer" as const,
  };

  const allowed = await authConfig.callbacks.signIn({
    user: profile,
    account,
    profile: oauthProfile,
  } as never);
  expect(allowed).toBe(true);

  const { user, isNewUser } = await handleLoginOrRegister(
    "",
    profile as never,
    account as never,
    {
      adapter: authConfig.adapter as Required<Adapter>,
      events: authConfig.events,
      session: { strategy: "jwt" },
      jwt: {},
      provider: {
        ...configured,
        ...configured.options,
        account: (tokens: Record<string, unknown>) => ({
          access_token: tokens.access_token,
          token_type: tokens.token_type,
        }),
      },
    } as never
  );

  const token = await authConfig.callbacks.jwt({
    token: { sub: user.id, email: user.email },
    user,
    account,
    profile: oauthProfile,
    isNewUser,
    trigger: isNewUser ? "signUp" : "signIn",
  } as never);
  await authConfig.events.signIn({ user, account, profile: oauthProfile, isNewUser } as never);

  return { userId: user.id as string, token: token as { sessionVersion?: number } };
}

/** auth() de l'application avec une session JWT portant cette version. */
async function authWithSessionVersion(userId: string, sessionVersion: number | undefined) {
  mockAuthUnverified.mockResolvedValueOnce({
    user: { id: userId, twoFactorVerified: true, sessionVersion },
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
  return auth();
}

async function findUser(email: string) {
  return prisma.user.findUniqueOrThrow({
    where: { email },
    include: { accounts: true, pets: true, bookings: true },
  });
}

async function addPetAndBooking(userId: string) {
  await prisma.pet.create({ data: { name: "Filou", ownerId: userId } });
  await prisma.booking.create({
    data: {
      clientId: userId,
      serviceType: "BOARDING",
      startDate: new Date("2027-03-01T09:00:00Z"),
      endDate: new Date("2027-03-04T18:00:00Z"),
      totalPrice: 120,
    },
  });
}

async function cleanup() {
  const users = await prisma.user.findMany({
    where: { email: { endsWith: `@${DOMAIN}` } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  await prisma.booking.deleteMany({ where: { clientId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.verificationToken.deleteMany({ where: { identifier: { endsWith: `@${DOMAIN}` } } });
}

describe.skipIf(process.env.AUTH_DB_TESTS !== "1")(
  "Comptes : liaison d'un fournisseur de connexion",
  () => {
    beforeEach(async () => {
      await cleanup();
      vi.clearAllMocks();
    });

    afterAll(async () => {
      await cleanup();
    });

    it.each(["google", "apple"] as const)(
      "compte non confirmé lié par %s : mot de passe effacé, autres sessions fermées, accès du titulaire conservé",
      async (providerId) => {
        const email = `non-confirme-${providerId}@${DOMAIN}`;
        await registerWithPassword(email);

        const before = await findUser(email);
        expect(before.emailVerified).toBeNull();
        expect(before.passwordHash).not.toBeNull();
        expect(await preflightStatus(email, ORIGINAL_PASSWORD)).toBe(403);
        expect(await credentialsAuthorize(email, ORIGINAL_PASSWORD)).toBeNull();

        const { userId, token } = await signInWithProvider(providerId, email, `${providerId}-sub-1`);

        const after = await findUser(email);
        expect(userId).toBe(before.id);
        expect(after.accounts.map((account) => account.provider)).toEqual([providerId]);
        expect(after.emailVerified).not.toBeNull();

        // Le mot de passe choisi à l'inscription ne permet plus de se connecter.
        expect(after.passwordHash).toBeNull();
        expect(await preflightStatus(email, ORIGINAL_PASSWORD)).toBe(401);
        expect(await credentialsAuthorize(email, ORIGINAL_PASSWORD)).toBeNull();

        // Toute session antérieure à la liaison est refusée ; celle du titulaire reste valide.
        expect(after.sessionVersion).toBe(before.sessionVersion + 1);
        expect(await authWithSessionVersion(userId, before.sessionVersion)).toBeNull();
        expect(token.sessionVersion).toBe(after.sessionVersion);
        expect(await authWithSessionVersion(userId, token.sessionVersion)).not.toBeNull();

        // Le titulaire garde ses animaux et réservations.
        await addPetAndBooking(userId);
        const withData = await findUser(email);
        expect(withData.pets).toHaveLength(1);
        expect(withData.bookings).toHaveLength(1);
      }
    );

    it("jetons de vérification d'adresse et de réinitialisation invalidés à la liaison", async () => {
      const email = `jetons@${DOMAIN}`;
      const { verificationToken } = await registerWithPassword(email);
      const resetToken = await requestPasswordReset(email);

      await signInWithProvider("google", email, "google-sub-jetons");

      expect(await consumeEmailVerification(email, verificationToken)).toBe(false);
      const reset = await resetPassword(
        jsonRequest("/api/auth/reset-password", { email, token: resetToken, password: NEW_PASSWORD })
      );
      expect(reset.status).toBe(400);
      expect(
        await prisma.verificationToken.count({ where: { identifier: { endsWith: email } } })
      ).toBe(0);
    });

    it("mot de passe oublié après la liaison : le titulaire redéfinit un mot de passe", async () => {
      const email = `oubli@${DOMAIN}`;
      await registerWithPassword(email);
      await signInWithProvider("google", email, "google-sub-oubli");

      const resetToken = await requestPasswordReset(email);
      const reset = await resetPassword(
        jsonRequest("/api/auth/reset-password", { email, token: resetToken, password: NEW_PASSWORD })
      );
      expect(reset.status).toBe(200);
      expect(await preflightStatus(email, NEW_PASSWORD)).toBe(200);
      expect(await preflightStatus(email, ORIGINAL_PASSWORD)).toBe(401);
      expect(await credentialsAuthorize(email, NEW_PASSWORD)).not.toBeNull();
    });

    it("compte déjà confirmé : mot de passe, sessions et jetons inchangés", async () => {
      const email = `confirme@${DOMAIN}`;
      const verifiedAt = new Date("2026-01-15T10:00:00Z");
      const user = await prisma.user.create({
        data: {
          email,
          name: "Client confirmé",
          passwordHash: await bcrypt.hash(ORIGINAL_PASSWORD, 4),
          emailVerified: verifiedAt,
          sessionVersion: 3,
        },
      });
      await addPetAndBooking(user.id);
      await requestPasswordReset(email);

      const { userId, token } = await signInWithProvider("google", email, "google-sub-confirme");

      const after = await findUser(email);
      expect(userId).toBe(user.id);
      expect(after.accounts).toHaveLength(1);
      expect(after.passwordHash).toBe(user.passwordHash);
      expect(after.sessionVersion).toBe(3);
      expect(token.sessionVersion).toBe(3);
      expect(after.emailVerified).not.toBeNull();
      expect(after.pets).toHaveLength(1);
      expect(after.bookings).toHaveLength(1);
      expect(await preflightStatus(email, ORIGINAL_PASSWORD)).toBe(200);
      expect(await authWithSessionVersion(userId, 3)).not.toBeNull();
      expect(
        await prisma.verificationToken.count({ where: { identifier: `password-reset:${email}` } })
      ).toBe(1);
    });

    it("compte créé directement par Google : confirmé, sans mot de passe, version de session inchangée", async () => {
      const email = `nouveau-google@${DOMAIN}`;

      const { userId, token } = await signInWithProvider("google", email, "google-sub-nouveau");

      const created = await findUser(email);
      expect(created.id).toBe(userId);
      expect(created.accounts.map((account) => account.provider)).toEqual(["google"]);
      expect(created.emailVerified).not.toBeNull();
      expect(created.passwordHash).toBeNull();
      expect(created.sessionVersion).toBe(0);
      expect(token.sessionVersion).toBe(0);
      expect(mockSendWelcomeEmail).toHaveBeenCalledTimes(1);
      expect(await authWithSessionVersion(userId, 0)).not.toBeNull();
    });

    it("compte sans mot de passe non confirmé (réservation directe) : seulement confirmé", async () => {
      const email = `reservation-directe@${DOMAIN}`;
      const user = await prisma.user.create({ data: { email, name: "Client direct" } });
      await addPetAndBooking(user.id);

      const { userId, token } = await signInWithProvider("google", email, "google-sub-direct");

      const after = await findUser(email);
      expect(userId).toBe(user.id);
      expect(after.emailVerified).not.toBeNull();
      expect(after.sessionVersion).toBe(0);
      expect(token.sessionVersion).toBe(0);
      expect(after.pets).toHaveLength(1);
      expect(after.bookings).toHaveLength(1);
      expect(await authWithSessionVersion(userId, 0)).not.toBeNull();
    });

    it("deuxième connexion Google : aucun effet supplémentaire", async () => {
      const email = `idempotence@${DOMAIN}`;
      await registerWithPassword(email);
      const first = await signInWithProvider("google", email, "google-sub-idem");
      const afterFirst = await findUser(email);
      await addPetAndBooking(first.userId);
      const resetToken = await requestPasswordReset(email);

      const second = await signInWithProvider("google", email, "google-sub-idem");

      const afterSecond = await findUser(email);
      expect(second.userId).toBe(first.userId);
      expect(afterSecond.accounts).toHaveLength(1);
      expect(afterSecond.sessionVersion).toBe(afterFirst.sessionVersion);
      expect(afterSecond.emailVerified?.getTime()).toBe(afterFirst.emailVerified?.getTime());
      expect(second.token.sessionVersion).toBe(first.token.sessionVersion);
      expect(await authWithSessionVersion(first.userId, first.token.sessionVersion)).not.toBeNull();
      expect(afterSecond.pets).toHaveLength(1);
      expect(afterSecond.bookings).toHaveLength(1);
      // Une demande faite après la liaison par le titulaire reste utilisable.
      expect(
        await prisma.verificationToken.count({ where: { identifier: `password-reset:${email}` } })
      ).toBe(1);
      const reset = await resetPassword(
        jsonRequest("/api/auth/reset-password", { email, token: resetToken, password: NEW_PASSWORD })
      );
      expect(reset.status).toBe(200);
    });
  }
);
