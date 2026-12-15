import { describe, expect, it, vi } from "vitest";
import {
  ACL_CONFIRMATION_VARIABLE,
  BACKFILL_CONFIRMATION_VARIABLE,
  getMissingConfirmation,
  isApplyRequested,
  planBirthDateProofKeyBackfill,
  runBirthDateProofAclSwitch,
  runBirthDateProofKeyBackfill,
  type PetProofRow,
} from "@/lib/birth-date-proof-maintenance";

// Logique des scripts de mise en production du justificatif privé (C50),
// sans base ni UploadThing réels : les accès sont simulés.

const rows: PetProofRow[] = [
  { id: "a", ownerId: "o1", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-a" },
  { id: "b", ownerId: "o2", birthDateProofKey: "cle-b", birthDateProofUrl: "https://utfs.io/f/cle-b" },
  { id: "c", ownerId: "o3", birthDateProofKey: null, birthDateProofUrl: "https://exemple.test/carnet.pdf" },
  { id: "d", ownerId: "o4", birthDateProofKey: null, birthDateProofUrl: "https://app1.ufs.sh/f/cle-d" },
];

describe("confirmation explicite et mode à blanc", () => {
  it.each([[BACKFILL_CONFIRMATION_VARIABLE], [ACL_CONFIRMATION_VARIABLE]])("%s : refus sans « oui »", (variable) => {
    expect(getMissingConfirmation({}, variable)).toContain(`${variable}=oui`);
    expect(getMissingConfirmation({ [variable]: "1" }, variable)).not.toBeNull();
    expect(getMissingConfirmation({ [variable]: "true" }, variable)).not.toBeNull();
    expect(getMissingConfirmation({ [variable]: "oui" }, variable)).toBeNull();
  });

  it("les deux variables sont distinctes : l'une n'autorise pas l'autre", () => {
    expect(getMissingConfirmation({ [BACKFILL_CONFIRMATION_VARIABLE]: "oui" }, ACL_CONFIRMATION_VARIABLE)).not.toBeNull();
    expect(getMissingConfirmation({ [ACL_CONFIRMATION_VARIABLE]: "oui" }, BACKFILL_CONFIRMATION_VARIABLE)).not.toBeNull();
  });

  it("à blanc sauf --apply", () => {
    expect(isApplyRequested([])).toBe(false);
    expect(isApplyRequested(["--dry-run"])).toBe(false);
    expect(isApplyRequested(["--apply"])).toBe(true);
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

describe("script de bascule en privé", () => {
  const keyedRows: PetProofRow[] = [
    { id: "a", ownerId: "o1", birthDateProofKey: "cle-a", birthDateProofUrl: "https://utfs.io/f/cle-a" },
    { id: "b", ownerId: "o2", birthDateProofKey: "cle-b", birthDateProofUrl: null },
    { id: "c", ownerId: "o3", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-c" },
    { id: "d", ownerId: "o1", birthDateProofKey: "cle-a", birthDateProofUrl: null },
  ];

  it("à blanc : compte les clés, n'appelle pas UploadThing, liste les animaux sans clé", async () => {
    const updateACL = vi.fn();
    const summary = await runBirthDateProofAclSwitch({
      apply: false,
      store: { findRowsWithProof: async () => keyedRows },
      api: { updateACL },
    });

    expect(summary).toEqual({ apply: false, toSwitch: 2, switched: 0, failedKeys: [], withoutKey: ["c"] });
    expect(updateACL).not.toHaveBeenCalled();
  });

  it("--apply : updateACL en « private », par lots, clés sans doublon", async () => {
    const updateACL = vi.fn().mockResolvedValue({ success: true });
    const summary = await runBirthDateProofAclSwitch({
      apply: true,
      batchSize: 1,
      store: { findRowsWithProof: async () => keyedRows },
      api: { updateACL },
    });

    expect(updateACL.mock.calls).toEqual([[["cle-a"], "private"], [["cle-b"], "private"]]);
    expect(summary).toMatchObject({ switched: 2, failedKeys: [] });
  });

  it("échec d'un lot : signalé, les autres lots continuent", async () => {
    const updateACL = vi.fn()
      .mockRejectedValueOnce(new Error("réseau"))
      .mockResolvedValueOnce({ success: true });
    const summary = await runBirthDateProofAclSwitch({
      apply: true,
      batchSize: 1,
      store: { findRowsWithProof: async () => keyedRows },
      api: { updateACL },
    });

    expect(summary).toMatchObject({ switched: 1, failedKeys: ["cle-a"] });
  });

  it("réponse sans succès : clés du lot en échec", async () => {
    const summary = await runBirthDateProofAclSwitch({
      apply: true,
      store: { findRowsWithProof: async () => keyedRows },
      api: { updateACL: vi.fn().mockResolvedValue({ success: false }) },
    });

    expect(summary).toMatchObject({ switched: 0, failedKeys: ["cle-a", "cle-b"] });
  });
});
