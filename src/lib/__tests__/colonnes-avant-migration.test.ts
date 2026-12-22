import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Mise en ligne avant migration : Booking.returnCodePlan n'existe pas encore en
// base. Elle n'est lue que par un select explicite, sur des demandes remisées.
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sources(path);
  return /\.tsx?$/.test(entry.name) ? [path] : [];
});

describe("colonnes lues avant migration", () => {
  it("le client Prisma écarte la colonne par défaut", () => {
    expect(readFileSync("src/lib/db/prisma.ts", "utf8")).toContain("booking: { returnCodePlan: true }");
  });

  it("chaque fichier qui lit la colonne la demande explicitement", () => {
    const code = (path: string) => readFileSync(path, "utf8").replace(/^\s*\/\/.*$/gm, "");
    const readers = sources("src").filter((path) => /\.returnCodePlan\b/.test(code(path)));
    expect(readers.length).toBeGreaterThan(0);
    for (const path of readers) {
      expect(readFileSync(path, "utf8"), path).toContain("returnCodePlan: true");
    }
  });
});
