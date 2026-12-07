import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Règle C de inscription-retour-reservation.md : renvoi limité, réponse et
// durée identiques compte ou pas, envoi après la réponse (after()).

const { mockFindFirst, mockIssue, afterCallbacks, counters, mockEmailLogCreate } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockIssue: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  counters: new Map<string, number>(),
  mockEmailLogCreate: vi.fn(),
}));

// Compteurs en mémoire, même sémantique que distributedRateLimit (fenêtre ignorée).
vi.mock("@/lib/rate-limit", () => ({
  distributedRateLimit: vi.fn(async (key: string, options: { maxRequests: number }) => {
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    return { success: count <= options.maxRequests, remaining: Math.max(0, options.maxRequests - count), resetIn: 3600 };
  }),
}));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { user: { findFirst: mockFindFirst }, emailLog: { create: mockEmailLogCreate } },
}));
vi.mock("@/lib/auth/email-verification", () => ({ issueEmailVerification: mockIssue }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (callback: () => unknown) => afterCallbacks.push(callback) };
});

const ACCOUNTS: Record<string, { id: string; email: string; name: string; emailVerified: Date | null }> = {
  "non-confirme@example.test": { id: "u1", email: "non-confirme@example.test", name: "Client", emailVerified: null },
  "confirme@example.test": { id: "u2", email: "confirme@example.test", name: "Client", emailVerified: new Date() },
};

async function resend(email: string, { ip = "203.0.113.1", retour }: { ip?: string; retour?: unknown } = {}) {
  const { POST } = await import("@/app/api/auth/resend-verification/route");
  const response = await POST(
    new Request("http://localhost:3101/api/auth/resend-verification", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ email, retour }),
    })
  );
  return { status: response.status, body: await response.json() };
}

async function runAfter() {
  while (afterCallbacks.length) await afterCallbacks.shift()?.();
}

beforeEach(() => {
  counters.clear();
  afterCallbacks.length = 0;
  mockIssue.mockReset().mockResolvedValue(undefined);
  mockFindFirst.mockReset().mockImplementation(async ({ where }) => ACCOUNTS[where.email.equals] ?? null);
});

describe("renvoi : aucune révélation (test 18)", () => {
  it("même statut et même texte pour une adresse inconnue, confirmée ou non confirmée", async () => {
    const responses = [];
    for (const email of ["inconnue@example.test", "confirme@example.test", "non-confirme@example.test"]) {
      responses.push(await resend(email));
      // Aucune recherche du compte avant la réponse.
      expect(mockFindFirst).not.toHaveBeenCalled();
    }
    expect(new Set(responses.map((response) => JSON.stringify(response))).size).toBe(1);
    expect(responses[0]).toEqual({
      status: 200,
      body: { success: true, message: "Si cette adresse correspond à un compte non vérifié, un nouvel email vient d'être envoyé." },
    });
    await runAfter();
    expect(mockFindFirst).toHaveBeenCalledTimes(3);
    expect(mockIssue).toHaveBeenCalledTimes(1);
    expect(mockIssue.mock.calls[0][0]).toMatchObject({ userId: "u1", returnKey: null });
  });

  it("transmet la clé de retour de la liste, ignore le reste (E1 au renvoi)", async () => {
    await resend("non-confirme@example.test", { retour: "reservation" });
    await resend("non-confirme@example.test", { ip: "203.0.113.2", retour: "https://exemple.com" });
    await runAfter();
    expect(mockIssue.mock.calls.map((call) => call[0].returnKey)).toEqual(["reservation", null]);
  });

  it("une erreur d'envoi après la réponse ne change rien à la réponse", async () => {
    mockIssue.mockRejectedValueOnce(new Error("panne"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await resend("non-confirme@example.test");
    await runAfter();
    expect(response.status).toBe(200);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("renvoi : limites comptées avant de chercher le compte (test 19)", () => {
  it("4e demande en une heure (même IP, même adresse) : refus, identique avec ou sans compte", async () => {
    for (const email of ["non-confirme@example.test", "inconnue@example.test"]) {
      for (let i = 0; i < 3; i += 1) expect((await resend(email)).status).toBe(200);
      expect(await resend(email)).toEqual({ status: 429, body: { error: "Trop de demandes. Réessayez dans une heure." } });
    }
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("6e demande en 24 h depuis des IP différentes : refus, identique avec ou sans compte", async () => {
    for (const email of ["non-confirme@example.test", "inconnue@example.test"]) {
      for (let i = 0; i < 5; i += 1) expect((await resend(email, { ip: `198.51.100.${i + 1}` })).status).toBe(200);
      expect(await resend(email, { ip: "198.51.100.99" })).toEqual({ status: 429, body: { error: "Trop de tentatives. Réessayez plus tard." } });
    }
  });

  it("11e demande depuis la même IP (adresses différentes) : refus, identique avec ou sans compte", async () => {
    const emails = ["non-confirme@example.test", "confirme@example.test", ...Array.from({ length: 8 }, (_, i) => `inconnue-${i}@example.test`)];
    for (const email of emails) expect((await resend(email, { ip: "192.0.2.7" })).status).toBe(200);
    const refused = [await resend("non-confirme@example.test", { ip: "192.0.2.7" }), await resend("autre@example.test", { ip: "192.0.2.7" })];
    for (const response of refused) {
      expect(response).toEqual({ status: 429, body: { error: "Trop de demandes. Réessayez dans une heure." } });
    }
  });

  it("les trois clés de limite sont celles du brief", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/app/api/auth/resend-verification/route.ts"), "utf8");
    expect(source).toContain("{ maxRequests: 3, windowSeconds: 3600 }");
    expect(source).toContain("{ maxRequests: 5, windowSeconds: 86400 }");
    expect(source).toContain("{ maxRequests: 10, windowSeconds: 3600 }");
    // Le compte n'est cherché que dans after().
    expect(source.indexOf("after(")).toBeLessThan(source.indexOf("prisma.user.findFirst"));
  });
});

describe("connexion : bouton de renvoi seulement pour une adresse non confirmée (tests 16, 17)", () => {
  const signin = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/auth/signin/page.tsx"), "utf8");

  it("le bouton dépend de emailUnverified (mot de passe correct) et de l'adresse saisie", () => {
    expect(signin).toContain('setUnverifiedEmail(!result.ok && result.data?.emailUnverified === true ? formData.email : null);');
    expect(signin).toContain("unverifiedEmail === formData.email");
    expect(signin).toContain("disabled={resendLoading || resendSent}");
    expect(signin).toContain("retour: returnKeyFromCallbackUrl(callbackUrl)");
  });

  it("la pré-vérification ne signale emailUnverified qu'après un mot de passe correct", () => {
    const preflight = fs.readFileSync(path.join(process.cwd(), "src/app/api/auth/preflight/route.ts"), "utf8");
    expect(preflight.indexOf('"Identifiants incorrects."')).toBeLessThan(preflight.indexOf("emailUnverified: true"));
  });
});

describe("e-mails E1 et E2 (copie locale, aucun envoi)", () => {
  let outbox: string;

  beforeEach(() => {
    outbox = fs.mkdtempSync(path.join(os.tmpdir(), "retour-resa-"));
    vi.stubEnv("LOCAL_EMAIL_OUTBOX_DIR", outbox);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(outbox, { recursive: true, force: true });
  });

  const readOutbox = () =>
    fs.readdirSync(outbox).map((file) => JSON.parse(fs.readFileSync(path.join(outbox, file), "utf8")));

  const E1_FR = "Pour retrouver votre simulation, ouvrez ce lien sur l'appareil et dans le navigateur où vous l'avez faite.";
  const E1_EN = "To find your quote again, open this link on the device and in the browser where you made it.";
  const E2_FR = "Vous avez fait une simulation ces 7 derniers jours ? Ouvrez ce lien sur le même appareil et dans le même navigateur pour la retrouver.";
  const E2_EN = "Made a quote in the last 7 days? Open this link on the same device, in the same browser, to find it again.";
  const escape = (text: string) => text.replaceAll("'", "&#039;");

  it("E1 seulement avec retour=reservation, dans le HTML et la version texte", async () => {
    const { sendEmailVerificationEmail } = await import("@/lib/email");
    await sendEmailVerificationEmail("a@example.test", "Client", "http://localhost:3101/api/auth/verify-email?retour=reservation", { returnKey: "reservation" });
    await sendEmailVerificationEmail("b@example.test", "Client", "http://localhost:3101/api/auth/verify-email", { returnKey: null });
    const [withKey, withoutKey] = readOutbox().sort((x, y) => String(x.to).localeCompare(String(y.to)));
    expect(withKey.html).toContain(escape(E1_FR));
    expect(withKey.html).toContain(escape(E1_EN));
    expect(withKey.html).toContain("color:#667085; font-size:14px; line-height:1.7;");
    expect(withKey.text).toContain(`verify-email?retour=reservation\n${E1_FR}`);
    expect(withKey.text).toContain(E1_EN);
    expect(withKey.subject).toBe("Bienvenue : activez votre compte / Welcome: activate your account");
    expect(withoutKey.html).not.toContain(escape(E1_FR));
    expect(withoutKey.text).not.toContain(E1_EN);
  });

  it("E2 dans « Profil validé », pour tous", async () => {
    const { sendPetBirthDateVerifiedEmail } = await import("@/lib/email");
    await sendPetBirthDateVerifiedEmail("c@example.test", "Client", "Rex");
    const [mail] = readOutbox();
    expect(mail.html).toContain(escape(E2_FR));
    expect(mail.html).toContain(escape(E2_EN));
    expect(mail.text).toMatch(new RegExp(`/booking\\n${E2_FR.replace(/[?]/g, "\\?")}`));
    expect(mail.text).toContain(E2_EN);
    expect(mail.subject).toBe("Profil validé : vous pouvez réserver / Profile approved: you can book");
  });

  it("aucune copie sans LOCAL_EMAIL_OUTBOX_DIR (appelée seulement hors production)", async () => {
    vi.stubEnv("LOCAL_EMAIL_OUTBOX_DIR", "");
    const { sendPetBirthDateVerifiedEmail } = await import("@/lib/email");
    await sendPetBirthDateVerifiedEmail("d@example.test", "Client", "Rex");
    expect(readOutbox()).toHaveLength(0);
  });
});
