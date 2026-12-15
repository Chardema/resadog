import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// C50 : envoi en accès privé, clé + jeton rendus (jamais d'adresse), jeton
// lié au compte et à la clé ; e-mail à l'équipe vers la route de lecture ;
// C51 : fichiers d'un compte supprimés chez UploadThing. Tout est simulé.
const { mockAuth, mockSend, mockEmailLogCreate, mockPetFindMany, mockDeleteFiles, ResendMock } = vi.hoisted(() => {
  const mockSend = vi.fn();
  return {
    mockAuth: vi.fn(),
    mockSend,
    mockEmailLogCreate: vi.fn(),
    mockPetFindMany: vi.fn(),
    mockDeleteFiles: vi.fn(),
    ResendMock: vi.fn(function ResendMock() {
      return { emails: { send: mockSend } };
    }),
  };
});

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("resend", () => ({ Resend: ResendMock }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { emailLog: { create: mockEmailLogCreate }, pet: { findMany: mockPetFindMany } },
}));
vi.mock("@/lib/uploadthing-server", () => ({
  getUploadThingApi: () => ({ deleteFiles: mockDeleteFiles }),
}));

import { ourFileRouter } from "@/app/api/uploadthing/core";
import { sendPetBirthDateProofSubmittedAdminEmail } from "@/lib/email";
import {
  extractUploadThingKeyFromUrl,
  getBirthDateProofFileKey,
  getBirthDateProofPath,
  getOwnerReadableBirthDateProofKey,
  hasBirthDateProof,
} from "@/lib/pet-birth-date-proof";
import {
  BIRTH_DATE_PROOF_UPLOAD_TTL_MS,
  isBirthDateProofUploadValid,
  resolveBirthDateProofInput,
  signBirthDateProofUpload,
} from "@/lib/pet-birth-date-proof-token";
import { deleteBirthDateProofFiles, deleteUserBirthDateProofFiles } from "@/lib/pet-birth-date-proof-files";
import { getPetProfileCompletion } from "@/lib/pets";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "secret-de-test-justificatif-0123456789");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("routeur UploadThing", () => {
  it("justificatif : image et PDF en accès privé ; photo de l'animal inchangée (publique)", () => {
    const proofConfig = ourFileRouter.petAgeProof.routerConfig as Record<string, { acl?: string }>;
    expect(proofConfig.image?.acl).toBe("private");
    expect(proofConfig.pdf?.acl).toBe("private");
    const imageConfig = ourFileRouter.petImage.routerConfig as Record<string, { acl?: string }>;
    expect(imageConfig.image?.acl).toBeUndefined();
  });

  it("fin d'envoi du justificatif : clé et jeton valable pour ce compte, aucune adresse", async () => {
    const result = await ourFileRouter.petAgeProof.onUploadComplete({
      metadata: { userId: "owner-1" },
      file: { key: "cle-privee", url: "https://app.ufs.sh/f/cle-privee", ufsUrl: "https://app.ufs.sh/f/cle-privee" },
    } as never);

    expect(result).toEqual({ uploadedBy: "owner-1", key: "cle-privee", proofToken: expect.any(String) });
    expect(JSON.stringify(result)).not.toContain("https://");
    expect(isBirthDateProofUploadValid(result.proofToken, "owner-1", "cle-privee")).toBe(true);
    expect(isBirthDateProofUploadValid(result.proofToken, "autre-client", "cle-privee")).toBe(false);
  });
});

describe("jeton d'envoi", () => {
  const now = Date.UTC(2026, 11, 15, 10, 0, 0);

  it("lié au compte, à la clé et limité dans le temps", () => {
    const token = signBirthDateProofUpload("owner-1", "cle-a", now);
    expect(isBirthDateProofUploadValid(token, "owner-1", "cle-a", now)).toBe(true);
    expect(isBirthDateProofUploadValid(token, "owner-2", "cle-a", now)).toBe(false);
    expect(isBirthDateProofUploadValid(token, "owner-1", "cle-b", now)).toBe(false);
    expect(isBirthDateProofUploadValid(token, "owner-1", "cle-a", now + BIRTH_DATE_PROOF_UPLOAD_TTL_MS + 1)).toBe(false);
    expect(isBirthDateProofUploadValid("123.faux", "owner-1", "cle-a", now)).toBe(false);
    expect(isBirthDateProofUploadValid(undefined, "owner-1", "cle-a", now)).toBe(false);
  });

  it("sans secret serveur : aucun jeton, aucune clé acceptée", () => {
    const token = signBirthDateProofUpload("owner-1", "cle-a", now);
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(signBirthDateProofUpload("owner-1", "cle-a", now)).toBeNull();
    expect(isBirthDateProofUploadValid(token, "owner-1", "cle-a", now)).toBe(false);
  });

  it("une adresse n'est jamais une clé acceptable", () => {
    expect(signBirthDateProofUpload("owner-1", "https://utfs.io/f/cle")).toBeNull();
    expect(resolveBirthDateProofInput({
      key: "https://utfs.io/f/cle",
      token: "x",
      userId: "owner-1",
    })).toEqual({ kind: "invalid" });
  });

  it("champ absent : inchangé ; vide : retiré ; même clé : inchangé", () => {
    expect(resolveBirthDateProofInput({ key: undefined, token: undefined, userId: "u" })).toEqual({ kind: "unchanged" });
    expect(resolveBirthDateProofInput({ key: "", token: undefined, userId: "u" })).toEqual({ kind: "removed" });
    expect(resolveBirthDateProofInput({ key: "k", token: undefined, userId: "u", currentKey: "k" })).toEqual({ kind: "unchanged" });
  });
});

describe("clé tirée d'une ancienne adresse", () => {
  it.each([
    ["https://utfs.io/f/abc123-carnet.pdf", "abc123-carnet.pdf"],
    ["https://app123.ufs.sh/f/Xyz_987", "Xyz_987"],
    ["https://utfs.io/a/app123/Xyz_987", "Xyz_987"],
    ["https://uploadthing.com/f/2e0fdb64-9957_image.jpg", "2e0fdb64-9957_image.jpg"],
  ])("%s → %s", (url, key) => {
    expect(extractUploadThingKeyFromUrl(url)).toBe(key);
  });

  it.each([
    ["http://utfs.io/f/abc"],
    ["https://exemple.test/f/abc"],
    ["https://utfs.io.exemple.test/f/abc"],
    ["https://utfs.io/f/a/b"],
    ["https://utfs.io/f/..%2Fsecret"],
    ["pas une adresse"],
    [""],
  ])("%s → refusée", (url) => {
    expect(extractUploadThingKeyFromUrl(url)).toBeNull();
  });

  it("clé enregistrée prioritaire, sinon clé de l'adresse", () => {
    expect(getBirthDateProofFileKey({ birthDateProofKey: "cle", birthDateProofUrl: "https://utfs.io/f/autre" })).toBe("cle");
    expect(getBirthDateProofFileKey({ birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/autre" })).toBe("autre");
    expect(hasBirthDateProof({ birthDateProofKey: null, birthDateProofUrl: null })).toBe(false);
    expect(getBirthDateProofPath("pet-1")).toBe("/api/pets/pet-1/birth-date-proof");
  });

  it("lisible par le propriétaire : seulement une clé sans ancienne adresse (envoi à jeton)", () => {
    expect(getOwnerReadableBirthDateProofKey({ birthDateProofKey: "cle", birthDateProofUrl: null })).toBe("cle");
    expect(getOwnerReadableBirthDateProofKey({ birthDateProofKey: "cle", birthDateProofUrl: "https://utfs.io/f/cle" })).toBeNull();
    expect(getOwnerReadableBirthDateProofKey({ birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle" })).toBeNull();
  });

  it("profil complet avec une clé seule (nouveaux fichiers) ou une adresse seule (anciens)", () => {
    const base = {
      name: "Sasha",
      breed: "Labrador",
      birthDate: "2020-01-01",
      weight: 24,
      gender: "FEMALE",
      spayedNeutered: true,
      medicalInfo: "Aucune connue",
      medications: "Aucun",
      behaviorNotes: "Sociable",
      feedingSchedule: "Deux repas",
      vetInfo: "Clinique",
      emergencyContact: "06",
    };
    const options = { requireBirthDateProof: true };
    expect(getPetProfileCompletion({ ...base, birthDateProofKey: "cle" }, options).isComplete).toBe(true);
    expect(getPetProfileCompletion({ ...base, birthDateProofUrl: "https://utfs.io/f/cle" }, options).isComplete).toBe(true);
    expect(getPetProfileCompletion({ ...base }, options).missingFields.map(({ key }) => key)).toEqual(["birthDateProofUrl"]);
  });
});

describe("e-mail à l'équipe : lien vers la route, jamais vers le fichier", () => {
  it("texte et HTML pointent vers /api/pets/<id>/birth-date-proof, sans clé ni adresse de fichier", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    mockSend.mockReset().mockResolvedValue({ data: { id: "re_1" }, error: null });

    await sendPetBirthDateProofSubmittedAdminEmail({
      petId: "pet-1",
      petName: "Sasha",
      species: "DOG",
      birthDate: new Date("2020-01-01T00:00:00.000Z"),
      proofReference: "cle-tres-privee",
      userName: "Camille",
      userEmail: "client@example.com",
    });

    expect(mockSend).toHaveBeenCalledTimes(1);
    const payload = mockSend.mock.calls[0][0] as { text: string; html: string };
    for (const body of [payload.text, payload.html]) {
      expect(body).toContain("/api/pets/pet-1/birth-date-proof");
      expect(body).not.toContain("cle-tres-privee");
      expect(body).not.toMatch(/utfs\.io|ufs\.sh|uploadthing\.com/);
    }
  });
});

describe("suppression des justificatifs (C51)", () => {
  beforeEach(() => {
    mockDeleteFiles.mockReset().mockResolvedValue({ success: true, deletedCount: 2 });
    mockPetFindMany.mockReset();
  });

  it("compte supprimé : toutes les clés de ses animaux (dont anciennes adresses), sans doublon", async () => {
    mockPetFindMany
      .mockResolvedValueOnce([
        { birthDateProofKey: "cle-1", birthDateProofUrl: null },
        { birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-2" },
        { birthDateProofKey: "cle-1", birthDateProofUrl: null },
        { birthDateProofKey: null, birthDateProofUrl: null },
      ])
      .mockResolvedValueOnce([]);

    await expect(deleteUserBirthDateProofFiles("owner-1"))
      .resolves.toEqual({ keys: ["cle-1", "cle-2"], kept: [], deletedCount: 2 });
    expect(mockPetFindMany).toHaveBeenNthCalledWith(1, {
      where: { ownerId: "owner-1" },
      select: { birthDateProofKey: true, birthDateProofUrl: true },
    });
    // Contrôle des autres comptes avant suppression.
    expect(mockPetFindMany.mock.calls[1][0].where.ownerId).toEqual({ not: "owner-1" });
    expect(mockDeleteFiles).toHaveBeenCalledWith(["cle-1", "cle-2"]);
  });

  it("fichier aussi référencé par un autre compte (ancienne adresse copiée) : gardé", async () => {
    mockPetFindMany
      .mockResolvedValueOnce([
        { birthDateProofKey: "cle-1", birthDateProofUrl: null },
        { birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle-victime" },
      ])
      .mockResolvedValueOnce([{ birthDateProofKey: null, birthDateProofUrl: "https://app1.ufs.sh/f/cle-victime" }]);

    await expect(deleteUserBirthDateProofFiles("owner-1"))
      .resolves.toMatchObject({ keys: ["cle-1"], kept: ["cle-victime"] });
    expect(mockDeleteFiles).toHaveBeenCalledWith(["cle-1"]);
  });

  it("aucun justificatif : aucun appel à UploadThing", async () => {
    await expect(deleteBirthDateProofFiles([{ birthDateProofKey: null, birthDateProofUrl: null }]))
      .resolves.toEqual({ keys: [], kept: [], deletedCount: 0 });
    expect(mockDeleteFiles).not.toHaveBeenCalled();
    expect(mockPetFindMany).not.toHaveBeenCalled();
  });

  it("erreur UploadThing propagée : le compte ne doit pas être supprimé tant qu'elle n'est pas résolue", async () => {
    mockPetFindMany
      .mockResolvedValueOnce([{ birthDateProofKey: "cle-1", birthDateProofUrl: null }])
      .mockResolvedValueOnce([]);
    mockDeleteFiles.mockRejectedValue(new Error("UploadThing indisponible"));

    await expect(deleteUserBirthDateProofFiles("owner-1")).rejects.toThrow("UploadThing indisponible");
  });
});
