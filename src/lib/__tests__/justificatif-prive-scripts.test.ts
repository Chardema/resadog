import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  BACKFILL_CONFIRMATION_VARIABLE,
  COPY_CONFIRMATION_VARIABLE,
  getMissingConfirmation,
  isApplyRequested,
  isDeleteLegacyRequested,
  isStorageAlreadyExistsError,
  planBirthDateProofKeyBackfill,
  runBirthDateProofKeyBackfill,
  runBirthDateProofLegacyCopy,
  type LegacyCopyStore,
  type LegacyFileApi,
  type PetProofRow,
  type StorageBucketApi,
} from "@/lib/birth-date-proof-maintenance";
import { BIRTH_DATE_PROOF_MAX_BYTES } from "@/lib/pet-birth-date-proof";

// Logique des scripts de mise en production du justificatif privé (C50),
// sans base, UploadThing ni Supabase réels : les accès sont simulés.

const rows: PetProofRow[] = [
  { id: "a", ownerId: "o1", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-a" },
  { id: "b", ownerId: "o2", birthDateProofKey: "cle-b", birthDateProofUrl: "https://utfs.io/f/cle-b" },
  { id: "c", ownerId: "o3", birthDateProofKey: null, birthDateProofUrl: "https://exemple.test/carnet.pdf" },
  { id: "d", ownerId: "o4", birthDateProofKey: null, birthDateProofUrl: "https://app1.ufs.sh/f/cle-d" },
];

describe("confirmation explicite et mode à blanc", () => {
  it.each([[BACKFILL_CONFIRMATION_VARIABLE], [COPY_CONFIRMATION_VARIABLE]])("%s : refus sans « oui »", (variable) => {
    expect(getMissingConfirmation({}, variable)).toContain(`${variable}=oui`);
    expect(getMissingConfirmation({ [variable]: "1" }, variable)).not.toBeNull();
    expect(getMissingConfirmation({ [variable]: "true" }, variable)).not.toBeNull();
    expect(getMissingConfirmation({ [variable]: "oui" }, variable)).toBeNull();
  });

  it("les deux variables sont distinctes : l'une n'autorise pas l'autre", () => {
    expect(getMissingConfirmation({ [BACKFILL_CONFIRMATION_VARIABLE]: "oui" }, COPY_CONFIRMATION_VARIABLE)).not.toBeNull();
    expect(getMissingConfirmation({ [COPY_CONFIRMATION_VARIABLE]: "oui" }, BACKFILL_CONFIRMATION_VARIABLE)).not.toBeNull();
  });

  it("à blanc sauf --apply ; --delete-legacy est une option séparée", () => {
    expect(isApplyRequested([])).toBe(false);
    expect(isApplyRequested(["--dry-run"])).toBe(false);
    expect(isApplyRequested(["--apply"])).toBe(true);
    expect(isApplyRequested(["--delete-legacy"])).toBe(false);
    expect(isDeleteLegacyRequested(["--apply"])).toBe(false);
    expect(isDeleteLegacyRequested(["--apply", "--delete-legacy"])).toBe(true);
  });
});

describe("script de clés", () => {
  it("ne prévoit que les lignes sans clé dont l'adresse est un fichier UploadThing", () => {
    expect(planBirthDateProofKeyBackfill(rows)).toEqual({
      updates: [{ id: "a", key: "cle-a" }, { id: "d", key: "cle-d" }],
      unrecognized: [{ id: "c" }],
      shared: [],
      alreadyKeyed: 1,
    });
  });

  it("fichier référencé par des comptes différents : jamais écrit, listé", () => {
    const plan = planBirthDateProofKeyBackfill([
      { id: "victime", ownerId: "o1", birthDateProofKey: "cle-v", birthDateProofUrl: null },
      { id: "copie", ownerId: "o2", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-v" },
      { id: "meme-compte-1", ownerId: "o3", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-m" },
      { id: "meme-compte-2", ownerId: "o3", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-m" },
    ]);

    expect(plan.shared).toEqual([{ id: "copie", key: "cle-v" }]);
    expect(plan.updates).toEqual([{ id: "meme-compte-1", key: "cle-m" }, { id: "meme-compte-2", key: "cle-m" }]);
  });

  it("à blanc : compte, n'écrit rien", async () => {
    const setKeyIfEmpty = vi.fn();
    const summary = await runBirthDateProofKeyBackfill({
      apply: false,
      store: { findRowsWithProof: async () => rows, setKeyIfEmpty },
    });

    expect(summary).toEqual({ apply: false, toWrite: 2, written: 0, unrecognized: ["c"], shared: [], alreadyKeyed: 1 });
    expect(setKeyIfEmpty).not.toHaveBeenCalled();
  });

  it("--apply : écrit seulement là où la clé est vide", async () => {
    const setKeyIfEmpty = vi.fn().mockResolvedValue(1);
    const summary = await runBirthDateProofKeyBackfill({
      apply: true,
      store: { findRowsWithProof: async () => rows, setKeyIfEmpty },
    });

    expect(setKeyIfEmpty.mock.calls).toEqual([["a", "cle-a"], ["d", "cle-d"]]);
    expect(summary.written).toBe(2);
  });

  it("rejouable : un second passage sur des clés remplies n'écrit rien", async () => {
    const table = rows.map((row) => ({ ...row }));
    const store = {
      findRowsWithProof: async () => table.map((row) => ({ ...row })),
      setKeyIfEmpty: vi.fn(async (id: string, key: string) => {
        const row = table.find((candidate) => candidate.id === id);
        if (!row || row.birthDateProofKey) return 0;
        row.birthDateProofKey = key;
        return 1;
      }),
    };

    expect((await runBirthDateProofKeyBackfill({ apply: true, store })).written).toBe(2);
    const second = await runBirthDateProofKeyBackfill({ apply: true, store });
    expect(second).toMatchObject({ toWrite: 0, written: 0, alreadyKeyed: 3 });
    expect(table.find((row) => row.id === "b")?.birthDateProofKey).toBe("cle-b");
  });

  it("clé écrite entre la lecture et l'écriture : non comptée (écriture conditionnelle)", async () => {
    const summary = await runBirthDateProofKeyBackfill({
      apply: true,
      store: { findRowsWithProof: async () => rows, setKeyIfEmpty: vi.fn().mockResolvedValue(0) },
    });
    expect(summary.written).toBe(0);
  });
});

describe("script de copie vers le bucket privé", () => {
  const PDF = new TextEncoder().encode("%PDF-1.7\ncarnet de santé");
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const TEXT = new TextEncoder().encode("pas un justificatif");
  const UPLOADED_KEY = "o9/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.pdf";

  // Base, UploadThing et bucket en mémoire : chaque test part d'un état neuf.
  function createWorld() {
    const table: PetProofRow[] = [
      { id: "a", ownerId: "o1", birthDateProofKey: "cle-a", birthDateProofUrl: "https://utfs.io/f/cle-a" },
      { id: "b", ownerId: "o2", birthDateProofKey: null, birthDateProofUrl: "https://app1.ufs.sh/f/cle-b" },
      { id: "c", ownerId: "o3", birthDateProofKey: null, birthDateProofUrl: "https://exemple.test/carnet.pdf" },
      { id: "d", ownerId: "o4", birthDateProofKey: UPLOADED_KEY, birthDateProofUrl: null },
      { id: "e", ownerId: "o5", birthDateProofKey: "cle-e", birthDateProofUrl: null },
      { id: "f", ownerId: "o6", birthDateProofKey: "cle-f", birthDateProofUrl: null },
      { id: "g", ownerId: "o7", birthDateProofKey: "cle-g", birthDateProofUrl: null },
    ];
    const legacyFiles = new Map<string, Uint8Array>([
      ["cle-a", PDF],
      ["cle-b", PNG],
      ["cle-e", TEXT],
      ["cle-f", new Uint8Array(BIRTH_DATE_PROOF_MAX_BYTES + 1)],
    ]);
    const objects = new Map<string, Uint8Array>();

    const store: LegacyCopyStore = {
      findRowsWithProof: async () => table.map((row) => ({ ...row })),
      replaceWithStorageKey: vi.fn(async (row: PetProofRow, storageKey: string) => {
        const current = table.find((candidate) => candidate.id === row.id);
        if (!current
          || current.birthDateProofKey !== row.birthDateProofKey
          || current.birthDateProofUrl !== row.birthDateProofUrl) return 0;
        current.birthDateProofKey = storageKey;
        current.birthDateProofUrl = null;
        return 1;
      }),
      countLegacyReferences: vi.fn(async (legacyKey: string) =>
        table.filter((row) => row.birthDateProofKey === legacyKey || row.birthDateProofUrl?.endsWith(`/${legacyKey}`)).length
      ),
    };
    const legacy = {
      download: vi.fn(async (legacyKey: string) => {
        const bytes = legacyFiles.get(legacyKey);
        if (!bytes) throw new Error("introuvable");
        return bytes;
      }),
      deleteFiles: vi.fn(async (legacyKeys: string[]) => {
        for (const key of legacyKeys) legacyFiles.delete(key);
        return { success: true, deletedCount: legacyKeys.length };
      }),
    } satisfies LegacyFileApi;
    const bucket = {
      upload: vi.fn(async (path: string, bytes: Uint8Array, contentType: string) => {
        if (!contentType) throw new Error("type manquant");
        if (objects.has(path)) return "exists" as const;
        objects.set(path, new Uint8Array(bytes));
        return "created" as const;
      }),
      download: vi.fn(async (path: string) => {
        const bytes = objects.get(path);
        if (!bytes) throw new Error("introuvable");
        return bytes;
      }),
      remove: vi.fn(async (path: string) => {
        objects.delete(path);
      }),
    } satisfies StorageBucketApi;

    return { table, legacyFiles, objects, store, legacy, bucket };
  }

  it("--delete-legacy sans --apply : refusé avant toute lecture", async () => {
    const world = createWorld();
    const findRowsWithProof = vi.fn(world.store.findRowsWithProof);
    await expect(runBirthDateProofLegacyCopy({
      apply: false,
      deleteLegacy: true,
      store: { ...world.store, findRowsWithProof },
      legacy: world.legacy,
      bucket: world.bucket,
    })).rejects.toThrow("--delete-legacy demande --apply");
    expect(findRowsWithProof).not.toHaveBeenCalled();
  });

  it("à blanc : compte et liste, n'appelle ni UploadThing ni le bucket, n'écrit rien", async () => {
    const world = createWorld();
    const before = world.table.map((row) => ({ ...row }));
    const summary = await runBirthDateProofLegacyCopy({ apply: false, deleteLegacy: false, ...world });

    expect(summary).toMatchObject({
      apply: false,
      toCopy: 5,
      copied: 0,
      alreadyInStorage: 1,
      unrecognized: ["c"],
      shared: [],
      rejected: [],
      failed: [],
      legacyDeleted: 0,
    });
    expect(world.legacy.download).not.toHaveBeenCalled();
    expect(world.legacy.deleteFiles).not.toHaveBeenCalled();
    expect(world.bucket.upload).not.toHaveBeenCalled();
    expect(world.store.replaceWithStorageKey).not.toHaveBeenCalled();
    expect(world.table).toEqual(before);
  });

  it("--apply : copie, relit, enregistre la clé du bucket et efface l'adresse ; garde les anciens fichiers", async () => {
    const world = createWorld();
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: false, ...world });

    expect(summary).toMatchObject({ copied: 2, legacyDeleted: 0 });
    expect(world.bucket.upload.mock.calls.map(([path, , contentType]) => [path, contentType])).toEqual([
      ["legacy/o1/a.pdf", "application/pdf"],
      ["legacy/o2/b.png", "image/png"],
    ]);
    expect(world.objects.get("legacy/o1/a.pdf")).toEqual(PDF);
    expect(world.table.find((row) => row.id === "a")).toMatchObject({ birthDateProofKey: "legacy/o1/a.pdf", birthDateProofUrl: null });
    expect(world.table.find((row) => row.id === "b")).toMatchObject({ birthDateProofKey: "legacy/o2/b.png", birthDateProofUrl: null });
    expect(world.table.find((row) => row.id === "d")?.birthDateProofKey).toBe(UPLOADED_KEY);
    expect(world.legacy.deleteFiles).not.toHaveBeenCalled();
    expect(world.legacyFiles.has("cle-a")).toBe(true);
  });

  it("--apply : refuse un fichier trop lourd ou d'un autre type (lu sur les octets), signale un téléchargement impossible", async () => {
    const world = createWorld();
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: false, ...world });

    expect(summary.rejected.map(({ id }) => id)).toEqual(["e", "f"]);
    expect(summary.failed.map(({ id }) => id)).toEqual(["g"]);
    expect(world.objects.size).toBe(2);
    for (const id of ["e", "f", "g"]) {
      expect(world.table.find((row) => row.id === id)?.birthDateProofKey).toBe(`cle-${id}`);
    }
  });

  it("rejouable : un second passage ne recopie rien et ne réécrit rien", async () => {
    const world = createWorld();
    await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: false, ...world });
    world.bucket.upload.mockClear();
    vi.mocked(world.store.replaceWithStorageKey).mockClear();

    const second = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: false, ...world });
    expect(second).toMatchObject({ copied: 0, alreadyInStorage: 3 });
    expect(world.bucket.upload.mock.calls.map(([path]) => path)).not.toContain("legacy/o1/a.pdf");
    expect(world.store.replaceWithStorageKey).not.toHaveBeenCalled();
  });

  it("copie déjà présente (arrêt avant l'écriture) : retrouvée, comparée, puis enregistrée sans doublon", async () => {
    const world = createWorld();
    world.objects.set("legacy/o1/a.pdf", PDF);
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: false, ...world });

    expect(summary.failed.map(({ id }) => id)).not.toContain("a");
    expect(world.table.find((row) => row.id === "a")?.birthDateProofKey).toBe("legacy/o1/a.pdf");
    expect(world.bucket.remove).not.toHaveBeenCalled();
  });

  it("copie relue différente : rien n'est enregistré, la copie créée est retirée, l'ancien fichier gardé", async () => {
    const world = createWorld();
    world.bucket.download.mockResolvedValue(new Uint8Array([0]));
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: true, ...world });

    expect(summary.copied).toBe(0);
    expect(summary.failed.map(({ id }) => id)).toEqual(expect.arrayContaining(["a", "b"]));
    expect(world.objects.size).toBe(0);
    expect(world.store.replaceWithStorageKey).not.toHaveBeenCalled();
    expect(world.legacy.deleteFiles).not.toHaveBeenCalled();
    expect(world.table.find((row) => row.id === "a")?.birthDateProofKey).toBe("cle-a");
  });

  it("fiche modifiée pendant la copie : rien n'est enregistré, la copie créée est retirée", async () => {
    const world = createWorld();
    vi.mocked(world.store.replaceWithStorageKey).mockResolvedValue(0);
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: true, ...world });

    expect(summary.copied).toBe(0);
    expect(world.objects.size).toBe(0);
    expect(world.legacy.deleteFiles).not.toHaveBeenCalled();
  });

  it("--delete-legacy : supprime l'ancien fichier seulement après relecture et écriture de la nouvelle clé", async () => {
    const world = createWorld();
    const order: string[] = [];
    world.bucket.download.mockImplementation(async (path: string) => {
      order.push(`relecture ${path}`);
      return world.objects.get(path)!;
    });
    vi.mocked(world.store.replaceWithStorageKey).mockImplementation(async (row, storageKey) => {
      order.push(`écriture ${row.id}`);
      const current = world.table.find((candidate) => candidate.id === row.id)!;
      current.birthDateProofKey = storageKey;
      current.birthDateProofUrl = null;
      return 1;
    });
    world.legacy.deleteFiles.mockImplementation(async (keys: string[]) => {
      order.push(`suppression ${keys.join(",")}`);
      return { success: true, deletedCount: keys.length };
    });

    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: true, ...world });

    expect(summary).toMatchObject({ copied: 2, legacyDeleted: 2, legacyKept: 0 });
    expect(order).toEqual([
      "relecture legacy/o1/a.pdf",
      "écriture a",
      "suppression cle-a",
      "relecture legacy/o2/b.png",
      "écriture b",
      "suppression cle-b",
    ]);
  });

  it("--delete-legacy : ancien fichier encore référencé par un autre animal : gardé", async () => {
    const world = createWorld();
    world.table.push({ id: "a2", ownerId: "o1", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-a" });
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: true, ...world });

    // « a » est copié en premier : « a2 » référence encore cle-a, puis « a2 » est copié et le supprime.
    expect(summary.legacyKept).toBe(1);
    expect(world.legacy.deleteFiles.mock.calls.flat(2).filter((key) => key === "cle-a")).toHaveLength(1);
    expect(world.table.find((row) => row.id === "a2")?.birthDateProofKey).toBe("legacy/o1/a2.pdf");
  });

  it("fichier partagé entre comptes : ni copié ni supprimé, listé", async () => {
    const world = createWorld();
    world.table.push({ id: "intrus", ownerId: "o8", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-a" });
    const summary = await runBirthDateProofLegacyCopy({ apply: true, deleteLegacy: true, ...world });

    expect(summary.shared).toEqual(["a", "intrus"]);
    expect(world.bucket.upload.mock.calls.map(([path]) => path)).not.toContain("legacy/o1/a.pdf");
    expect(world.legacy.deleteFiles.mock.calls.flat(2)).not.toContain("cle-a");
    expect(world.table.find((row) => row.id === "a")?.birthDateProofKey).toBe("cle-a");
  });

  it("reconnaît l'erreur « objet déjà présent » de Supabase Storage", () => {
    expect(isStorageAlreadyExistsError({ statusCode: "409", message: "Duplicate" })).toBe(true);
    expect(isStorageAlreadyExistsError({ message: "The resource already exists" })).toBe(true);
    expect(isStorageAlreadyExistsError({ statusCode: "403", message: "Forbidden" })).toBe(false);
  });
});

describe("script de copie : références avant suppression", () => {
  // L'ancien champ acceptait toute adresse UploadThing : une photo, un avatar
  // ou une pièce jointe peut porter la même clé. Aucun de ces champs ne doit
  // être oublié avant de supprimer l'ancien fichier.
  const script = readFileSync(join(process.cwd(), "scripts/copy-pet-birth-date-proofs-to-storage.ts"), "utf8");

  it("compte aussi la photo, l'avatar et les pièces jointes", () => {
    expect(script).toContain("{ birthDateProofKey: legacyKey }");
    expect(script).toContain("{ birthDateProofUrl: urlEndsWith(legacyKey) }");
    expect(script).toContain("{ imageUrl: urlEndsWith(legacyKey) }");
    expect(script).toContain("prisma.user.count({ where: { image: urlEndsWith(legacyKey) } })");
    expect(script).toContain("prisma.message.count({ where: { mediaUrl: urlEndsWith(legacyKey) } })");
    expect(script).toContain("prisma.journalEntry.findMany(");
    expect(script).toContain("journalKeys.has(legacyKey)");
  });
});
