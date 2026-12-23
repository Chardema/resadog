import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("redirections des racines de langue", () => {
  it.each([
    ["en", "dog-boarding-disneyland-paris"],
    ["es", "guarderia-perros-disneyland-paris"],
    ["de", "hundebetreuung-disneyland-paris"],
    ["nl", "hondenopvang-disneyland-parijs"],
  ])("/%s mène à une page existante", async (langue, page) => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({
      source: `/${langue}`,
      destination: `/${langue}/${page}`,
      permanent: false,
    });
    expect(existsSync(`src/app/(${langue})/${langue}/${page}/page.tsx`)).toBe(true);
  });
});
