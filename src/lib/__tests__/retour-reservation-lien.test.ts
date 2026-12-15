import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RETURN_PATH, safeSitePath } from "@/lib/safe-path";
import {
  RETURN_PATHS,
  parseReturnKey,
  readReturnKey,
  returnKeyFromCallbackUrl,
} from "@/lib/auth/return-key";

// Règle A de inscription-retour-reservation.md : clé de retour en liste
// fermée, contrôlée à la création du lien et à son ouverture ; jamais de
// sortie du site.

const { mockConsume, mockRateLimit, mockTransaction, mockSendVerification } = vi.hoisted(() => ({
  mockConsume: vi.fn(),
  mockRateLimit: vi.fn(),
  mockTransaction: vi.fn(),
  mockSendVerification: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: mockRateLimit }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: mockTransaction,
    verificationToken: { deleteMany: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/email", () => ({ sendEmailVerificationEmail: mockSendVerification }));

const readSource = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

describe("clé de retour : liste fermée", () => {
  it("garde seulement reservation, abonnement, animal et dossier", () => {
    expect(parseReturnKey("reservation")).toBe("reservation");
    expect(parseReturnKey("abonnement")).toBe("abonnement");
    expect(parseReturnKey("animal")).toBe("animal");
    expect(parseReturnKey("dossier")).toBe("dossier");
    for (const value of ["", "Reservation", "reservation ", "dashboard", "/booking", "https://exemple.com", "//exemple.com", "/\\exemple.com", null, undefined, 1, ["reservation"], { retour: "reservation" }]) {
      expect(parseReturnKey(value)).toBeNull();
    }
  });

  it("ignore une clé répétée ou inconnue dans le lien (test 4)", () => {
    expect(readReturnKey(new URLSearchParams("retour=reservation"))).toBe("reservation");
    expect(readReturnKey(new URLSearchParams("retour=reservation&retour=reservation"))).toBeNull();
    expect(readReturnKey(new URLSearchParams("retour=reservation&retour=animal"))).toBeNull();
    expect(readReturnKey(new URLSearchParams("retour=inconnue"))).toBeNull();
    expect(readReturnKey(new URLSearchParams("retour=https%3A%2F%2Fexemple.com"))).toBeNull();
    expect(readReturnKey(new URLSearchParams(""))).toBeNull();
  });

  it("déduit la clé du callbackUrl, jamais d'une adresse hors du site", () => {
    expect(returnKeyFromCallbackUrl("/booking")).toBe("reservation");
    expect(returnKeyFromCallbackUrl("/booking?reprise=1")).toBe("reservation");
    expect(returnKeyFromCallbackUrl("/subscriptions")).toBe("abonnement");
    expect(returnKeyFromCallbackUrl("/pets/new")).toBe("animal");
    expect(returnKeyFromCallbackUrl("/pets")).toBe("dossier");
    for (const value of ["/dashboard", "/booking/success", "/bookingx", "https://exemple.com/booking", "//exemple.com/booking", "/\\exemple.com/booking", "", null, undefined]) {
      expect(returnKeyFromCallbackUrl(value)).toBeNull();
    }
  });

  it("chemins d'arrivée fixés par le serveur", () => {
    expect(RETURN_PATHS).toEqual({ reservation: "/booking?reprise=1", abonnement: "/subscriptions", animal: "/pets/new", dossier: "/pets" });
    for (const target of Object.values(RETURN_PATHS)) expect(safeSitePath(target)).toBe(target);
  });
});

describe("filtre de chemin (callbackUrl) : « /\\ » refusé (point de vigilance)", () => {
  it.each(["https://exemple.com", "//exemple.com", "/\\exemple.com", "/\t/exemple.com", "%2F%2Fexemple.com"])("refuse %j", (value) => {
    expect(safeSitePath(value)).toBe(DEFAULT_RETURN_PATH);
  });

  it("est utilisé par la connexion, l'inscription et « Vérifiez votre boîte mail »", () => {
    for (const file of [
      "src/app/(site)/auth/signin/page.tsx",
      "src/app/(site)/auth/signup/page.tsx",
      "src/app/(site)/auth/verify-email/sent/page.tsx",
      "src/app/(site)/auth/two-factor/page.tsx",
      "src/components/auth/SocialAuthButtons.tsx",
    ]) {
      const source = readSource(file);
      expect(source, file).toContain("safeSitePath(");
      expect(source, file).not.toMatch(/startsWith\("\/\/"\)/);
    }
  });
});

describe("verify-email : callbackUrl ajouté pour tous les résultats", () => {
  beforeEach(() => {
    vi.resetModules();
    mockConsume.mockReset();
    mockRateLimit.mockReset().mockResolvedValue({ success: true, remaining: 9, resetIn: 3600 });
  });

  async function open(query: string, verified: boolean | Error = true) {
    vi.resetModules();
    vi.doMock("@/lib/auth/email-verification", () => ({
      consumeEmailVerification: verified instanceof Error ? vi.fn().mockRejectedValue(verified) : vi.fn().mockResolvedValue(verified),
    }));
    const { GET } = await import("@/app/api/auth/verify-email/route");
    const response = await GET(new NextRequest(`http://localhost:3101/api/auth/verify-email?${query}`));
    const location = new URL(response.headers.get("location") ?? "");
    return { location, status: response.status };
  }

  const token = "a".repeat(43);

  it("succès, retour réservation : /auth/signin?verification=success&callbackUrl=/booking?reprise=1", async () => {
    const { location } = await open(`email=client%40example.test&token=${token}&retour=reservation`);
    expect(location.origin).toBe("http://localhost:3101");
    expect(location.pathname).toBe("/auth/signin");
    expect(location.searchParams.get("verification")).toBe("success");
    expect(location.searchParams.get("callbackUrl")).toBe("/booking?reprise=1");
  });

  it("lien invalide, déjà utilisé, limité ou en erreur : même callbackUrl (tests 14, 15, 20)", async () => {
    expect((await open(`email=client%40example.test&token=${token}&retour=abonnement`, false)).location.searchParams.get("callbackUrl")).toBe("/subscriptions");
    expect((await open(`email=client%40example.test&token=court&retour=animal`)).location.searchParams.get("callbackUrl")).toBe("/pets/new");
    expect((await open(`email=client%40example.test&token=court&retour=dossier`)).location.searchParams.get("callbackUrl")).toBe("/pets");
    expect((await open(`email=client%40example.test&token=${token}&retour=reservation`, new Error("base"))).location.searchParams.get("verification")).toBe("error");
    mockRateLimit.mockResolvedValue({ success: false, remaining: 0, resetIn: 3600 });
    const limited = await open(`email=client%40example.test&token=${token}&retour=reservation`);
    expect(limited.location.searchParams.get("verification")).toBe("rate-limited");
    expect(limited.location.searchParams.get("callbackUrl")).toBe("/booking?reprise=1");
  });

  it.each([
    "retour=inconnue",
    "retour=https%3A%2F%2Fexemple.com",
    "retour=%2F%2Fexemple.com",
    "retour=%2F%5Cexemple.com",
    "retour=reservation&retour=animal",
    "callbackUrl=https%3A%2F%2Fexemple.com",
    "",
  ])("%j : aucun callbackUrl, aucune sortie du site (tests 4 et 5)", async (extra) => {
    const { location } = await open(`email=client%40example.test&token=${token}&${extra}`);
    expect(location.origin).toBe("http://localhost:3101");
    expect(location.pathname).toBe("/auth/signin");
    expect(location.searchParams.has("callbackUrl")).toBe(false);
  });
});

describe("création du lien : la clé seule, jamais une adresse", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock("@/lib/auth/email-verification");
    mockTransaction.mockReset().mockResolvedValue([]);
    mockSendVerification.mockReset().mockResolvedValue(undefined);
    process.env.NEXTAUTH_URL = "http://localhost:3101";
  });

  async function issue(returnKey: unknown) {
    const { issueEmailVerification } = await import("@/lib/auth/email-verification");
    await issueEmailVerification({ userId: "u1", email: "Client@Example.test", name: "Client", returnKey: returnKey as never });
    const [, , url, options] = mockSendVerification.mock.calls[0];
    return { url: new URL(url), options };
  }

  it("ajoute retour=reservation et le transmet à l'e-mail (E1)", async () => {
    const { url, options } = await issue("reservation");
    expect(url.pathname).toBe("/api/auth/verify-email");
    expect(url.searchParams.get("retour")).toBe("reservation");
    expect(options.returnKey).toBe("reservation");
    expect([...url.searchParams.keys()].sort()).toEqual(["email", "retour", "token"]);
  });

  it.each([null, "dashboard", "https://exemple.com", "/booking"])("ignore %j sans erreur", async (value) => {
    const { url, options } = await issue(value);
    expect(url.searchParams.has("retour")).toBe(false);
    expect(options.returnKey).toBeNull();
  });

  it("l'inscription ne passe que la clé de la liste à issueEmailVerification", () => {
    const register = readSource("src/app/api/auth/register/route.ts");
    expect(register).toContain("parseReturnKey(body?.retour)");
    const signup = readSource("src/app/(site)/auth/signup/page.tsx");
    expect(signup).toContain("retour: returnKeyFromCallbackUrl(callbackUrl)");
  });
});
