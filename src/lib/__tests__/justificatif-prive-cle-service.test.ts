import { readdirSync, readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

// C50 : la clé de service Supabase (accès complet au stockage) reste côté
// serveur. Lecture du code source seulement, jamais d'un fichier .env.

const ROOT = path.resolve(__dirname, "../../..");
const SOURCE_EXTENSIONS = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".next", ".git", "coverage", "__tests__"]);

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".env")) return [];
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : listSourceFiles(fullPath);
    return SOURCE_EXTENSIONS.test(entry.name) ? [fullPath] : [];
  });
}

const files = ["src", "scripts"].flatMap((directory) => listSourceFiles(path.join(ROOT, directory)));
const sources = files.map((file) => ({ file: path.relative(ROOT, file), text: readFileSync(file, "utf8") }));

function isClientFile(text: string) {
  return /^\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(text);
}

describe("clé de service Supabase : serveur seulement", () => {
  it("le code source est bien parcouru", () => {
    expect(sources.some(({ file }) => file.endsWith("birth-date-proof-storage.ts"))).toBe(true);
    expect(sources.some(({ text }) => isClientFile(text))).toBe(true);
  });

  it("absente de tout fichier « use client »", () => {
    const leaks = sources.filter(({ text }) => isClientFile(text) && text.includes("SUPABASE_SERVICE_ROLE_KEY"));
    expect(leaks.map(({ file }) => file)).toEqual([]);
  });

  it("jamais sous un nom NEXT_PUBLIC_ (aucune variable Supabase publique)", () => {
    const leaks = sources.filter(({ text }) => /NEXT_PUBLIC_[A-Z0-9_]*SUPABASE|NEXT_PUBLIC_[A-Z0-9_]*SERVICE_ROLE/.test(text));
    expect(leaks.map(({ file }) => file)).toEqual([]);
  });

  it("module du bucket : « server-only », session jamais conservée, variables serveur sans repli public", () => {
    const storage = sources.find(({ file }) => file.endsWith(path.join("lib", "birth-date-proof-storage.ts")))!.text;
    expect(storage).toMatch(/^import "server-only";/m);
    expect(storage).toContain("persistSession: false");
    expect(storage).toContain("process.env.SUPABASE_URL");
    expect(storage).toContain("process.env.SUPABASE_SERVICE_ROLE_KEY");
    expect(storage).not.toMatch(/process\.env\.NEXT_PUBLIC_|process\.env\[/);
  });

  it("aucun fichier « use client » n'importe le module du bucket", () => {
    const leaks = sources.filter(({ text }) => isClientFile(text) && text.includes("birth-date-proof-storage"));
    expect(leaks.map(({ file }) => file)).toEqual([]);
  });
});
