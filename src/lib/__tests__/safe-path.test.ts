import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_RETURN_PATH, safeSitePath } from "@/lib/safe-path";

const readSource = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

describe("safeSitePath : callbackUrl, returnTo et next limités aux chemins du site", () => {
  it.each([
    "/booking",
    "/dashboard",
    "/pets/new?returnTo=/booking",
    "/pets/new?returnTo=%2Fbooking",
    "/pets/abc/edit",
    "/dashboard/bookings/abc/hours",
    "/",
    // Toujours acceptés avec le contrôle du chemin normalisé.
    "/booking?reprise=1",
    "/pets/new?returnTo=//exemple.com",
    "/booking#adresse",
    "/a/../booking",
    "/./booking",
    "/booking//etape",
  ])("garde le chemin du site %s", (value) => {
    expect(safeSitePath(value)).toBe(value);
  });

  it.each([
    // Critère 9 de la règle.
    "https://exemple.com",
    "https://exemple.com/pets/new",
    "http://exemple.com",
    "//exemple.com",
    "//exemple.com/pets/new",
    "/\\exemple.com",
    // Variantes demandées.
    "/\\\\exemple.com",
    "\\\\exemple.com",
    "\\/exemple.com",
    "%2F%2Fexemple.com",
    "%2F%5Cexemple.com",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<p>",
    "mailto:a@exemple.com",
    // Schémas sans barre, chemins relatifs, espaces et caractères de contrôle.
    "exemple.com",
    "pets/new",
    "./pets",
    "../pets",
    " /booking",
    "/\t/exemple.com",
    "/\n/exemple.com",
    "/\r\n/exemple.com",
    "///exemple.com",
    "",
    // Chemins qui deviennent « //… » une fois normalisés.
    "/..//exemple.com",
    "/../..//exemple.com",
    "/.//exemple.com",
    "/a/..//exemple.com",
    "/a/b/../..//exemple.com",
    "/%2e%2e//exemple.com",
    "/%2E%2E//exemple.com",
    "/..\\/exemple.com",
    "/.\\\\exemple.com",
  ])("refuse %j et renvoie /dashboard", (value) => {
    expect(safeSitePath(value)).toBe(DEFAULT_RETURN_PATH);
  });

  it("renvoie le repli demandé pour une valeur absente ou refusée", () => {
    expect(safeSitePath(null)).toBe("/dashboard");
    expect(safeSitePath(undefined)).toBe("/dashboard");
    expect(safeSitePath("//exemple.com", "/pets")).toBe("/pets");
    expect(safeSitePath("/booking", "/pets")).toBe("/booking");
  });

  it("refuse aussi la valeur décodée une fois par URLSearchParams (%2F%2F → //)", () => {
    for (const query of ["callbackUrl=%2F%2Fexemple.com", "callbackUrl=%2F%5Cexemple.com", "callbackUrl=https%3A%2F%2Fexemple.com"]) {
      expect(safeSitePath(new URLSearchParams(query).get("callbackUrl"))).toBe("/dashboard");
    }
  });

  it("est le seul filtre utilisé là où callbackUrl, returnTo ou next sont lus", () => {
    const readers = [
      "src/app/(site)/auth/signin/page.tsx",
      "src/app/(site)/auth/signup/page.tsx",
      "src/app/(site)/auth/verify-email/sent/page.tsx",
      "src/app/(site)/auth/two-factor/page.tsx",
      "src/components/auth/SocialAuthButtons.tsx",
      "src/app/(site)/pets/new/page.tsx",
    ];
    for (const file of readers) {
      const source = readSource(file);
      expect(source, file).toContain("safeSitePath(");
      expect(source, file).not.toMatch(/startsWith\("\/\/"\)/);
    }
  });
});
