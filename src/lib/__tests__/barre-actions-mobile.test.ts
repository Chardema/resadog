import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STICKY_ACTIONS_BOTTOM } from "@/components/layout/sticky-actions";

const rootDir = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), "utf8");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(rootDir, dir), { withFileTypes: true }).flatMap((entry) => {
    const relPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(relPath);
    return entry.name.endsWith(".tsx") ? [relPath] : [];
  });
}

// Pages où AppNav affiche sa navigation du bas sur mobile (fixed bottom-0 z-40).
const PAGES_WITH_MOBILE_NAV = ["pets", "profile", "dashboard", "history", "subscriptions"].flatMap((dir) =>
  sourceFiles(path.join("src/app/(site)", dir)),
);

describe("barres d'actions collantes au-dessus de la navigation du bas", () => {
  it("décale les barres du mobile au-dessus de la navigation (76 px + safe-area) et du sélecteur de langue au bureau", () => {
    expect(STICKY_ACTIONS_BOTTOM).toBe("bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-[5.25rem]");
  });

  it("utilise le décalage partagé sur la création et la modification d'un animal", () => {
    for (const page of ["src/app/(site)/pets/new/page.tsx", "src/app/(site)/pets/[id]/edit/page.tsx"]) {
      const source = readSource(page);
      expect(source).toContain('"sticky z-10 grid gap-3');
      expect(source).toContain("STICKY_ACTIONS_BOTTOM)}");
    }
  });

  it("refuse un élément sticky en bas (bottom-0 à bottom-12) sans décalage mobile sur les pages à navigation du bas", () => {
    expect(PAGES_WITH_MOBILE_NAV.length).toBeGreaterThan(5);
    const offenders = PAGES_WITH_MOBILE_NAV.flatMap((file) =>
      [...readSource(file).matchAll(/className=(?:"([^"]*)"|\{[^}]*?"([^"]*)")/g)]
        .map((match) => match[1] ?? match[2])
        .filter((classes) => /(^|\s)sticky(\s|$)/.test(classes) && /(^|\s)bottom-(\d+|px)(\s|$)/.test(classes))
        .map((classes) => `${file} : ${classes}`),
    );
    expect(offenders).toEqual([]);
  });
});
