import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// C50 : envoi dans le bucket privé Supabase par la route d'envoi, clé + jeton
// rendus (jamais d'adresse), jeton lié au compte et à la clé ; e-mail à
// l'équipe vers la route de lecture ; C51 : fichiers d'un compte supprimés
// dans le bon stockage (bucket ou ancien UploadThing). Tout est simulé.
const {
  mockAuth,
  mockSend,
  mockEmailLogCreate,
  mockPetFindMany,
  mockDeleteFiles,
  mockUpload,
  mockRemove,
  ResendMock,
} = vi.hoisted(() => {
  const mockSend = vi.fn();
  return {
    mockAuth: vi.fn(),
    mockSend,
    mockEmailLogCreate: vi.fn(),
    mockPetFindMany: vi.fn(),
    mockDeleteFiles: vi.fn(),
    mockUpload: vi.fn(),
    mockRemove: vi.fn(),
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
vi.mock("@/lib/birth-date-proof-storage", () => ({
  getBirthDateProofBucket: () => ({ upload: mockUpload, remove: mockRemove }),
}));

import { ourFileRouter } from "@/app/api/uploadthing/core";
import { POST } from "@/app/api/pets/birth-date-proof/route";
import { sendPetBirthDateProofSubmittedAdminEmail } from "@/lib/email";
import {
  BIRTH_DATE_PROOF_MAX_BYTES,
  extractUploadThingKeyFromUrl,
  getBirthDateProofFileKey,
  getBirthDateProofPath,
  getOwnerReadableBirthDateProofKey,
  hasBirthDateProof,
  isBirthDateProofUploadKey,
} from "@/lib/pet-birth-date-proof";
import {
  BIRTH_DATE_PROOF_UPLOAD_TTL_MS,
  isBirthDateProofUploadValid,
  resolveBirthDateProofInput,
  signBirthDateProofUpload,
} from "@/lib/pet-birth-date-proof-token";
import { detectBirthDateProofFileType } from "@/lib/pet-birth-date-proof-upload";
import { deleteBirthDateProofFiles, deleteUserBirthDateProofFiles } from "@/lib/pet-birth-date-proof-files";
import { getPetProfileCompletion } from "@/lib/pets";
import { UPLOADS_DISABLED_MESSAGE } from "@/lib/runtime-env";

const KEY_A = "owner-1/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.pdf";
const KEY_B = "owner-1/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.png";

const PDF = new TextEncoder().encode("%PDF-1.7\ncarnet de santé");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
const HEIC = new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]);

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "secret-de-test-justificatif-0123456789");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("routeur UploadThing", () => {
  it("le justificatif n'y passe plus ; photo de l'animal inchangée (publique)", () => {
    expect(Object.keys(ourFileRouter)).toEqual(["petImage"]);
    const imageConfig = ourFileRouter.petImage.routerConfig as Record<string, { acl?: string }>;
    expect(imageConfig.image?.acl).toBeUndefined();
  });
});

describe("route d'envoi du justificatif (bucket privé)", () => {
  function send(files: { bytes: Uint8Array; name?: string; type?: string }[], headers?: Record<string, string>) {
    const form = new FormData();
    for (const { bytes, name = "carnet.pdf", type = "application/pdf" } of files) {
      form.append("file", new File([new Uint8Array(bytes)], name, { type }));
    }
    return POST(new Request("https://example.test/api/pets/birth-date-proof", { method: "POST", body: form, headers }));
  }

  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    mockAuth.mockReset().mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
    mockUpload.mockReset().mockResolvedValue({ data: { path: "x" }, error: null });
  });

  it("hors production : refusé avant toute session, rien n'est envoyé", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const response = await send([{ bytes: PDF }]);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: UPLOADS_DISABLED_MESSAGE });
    expect(mockAuth).not.toHaveBeenCalled();
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("sans session : 401, rien n'est envoyé", async () => {
    mockAuth.mockResolvedValue(null);
    const response = await send([{ bytes: PDF }]);

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("plus de 4 Mo : 413, rien n'est envoyé", async () => {
    const big = new Uint8Array(BIRTH_DATE_PROOF_MAX_BYTES + 1);
    big.set(PDF);
    const response = await send([{ bytes: big }]);

    expect(response.status).toBe(413);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("taille annoncée trop grande : 413 sans lire le corps", async () => {
    const response = await send([{ bytes: PDF }], { "content-length": String(BIRTH_DATE_PROOF_MAX_BYTES * 2) });

    expect(response.status).toBe(413);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("mauvais type lu sur les octets (nom et type annoncés trompeurs) : 415", async () => {
    const response = await send([{ bytes: new TextEncoder().encode("<html>"), name: "carnet.pdf", type: "application/pdf" }]);

    expect(response.status).toBe(415);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("deux fichiers : 400 ; aucun fichier : 400 ; fichier vide : 400", async () => {
    expect((await send([{ bytes: PDF }, { bytes: PNG }])).status).toBe(400);
    expect((await send([])).status).toBe(400);
    expect((await send([{ bytes: new Uint8Array() }])).status).toBe(400);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("succès : chemin <userId>/<uuid>.<ext> tiré au hasard, sans écrasement, type lu sur les octets, jeton valide", async () => {
    const response = await send([{ bytes: PDF, name: "../../autre-compte/secret.png", type: "image/png" }]);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as { key: string; proofToken: string };
    expect(Object.keys(body).sort()).toEqual(["key", "proofToken"]);
    expect(body.key).toMatch(/^owner-1\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/);
    expect(isBirthDateProofUploadKey(body.key, "owner-1")).toBe(true);
    expect(JSON.stringify(body)).not.toContain("https://");
    expect(isBirthDateProofUploadValid(body.proofToken, "owner-1", body.key)).toBe(true);
    expect(isBirthDateProofUploadValid(body.proofToken, "autre-client", body.key)).toBe(false);

    expect(mockUpload).toHaveBeenCalledTimes(1);
    const [path, bytes, options] = mockUpload.mock.calls[0];
    expect(path).toBe(body.key);
    expect(bytes).toEqual(PDF);
    expect(options).toEqual({ contentType: "application/pdf", upsert: false });
  });

  it("deux envois : deux chemins différents", async () => {
    const first = (await (await send([{ bytes: PDF }])).json()) as { key: string };
    const second = (await (await send([{ bytes: PDF }])).json()) as { key: string };
    expect(first.key).not.toBe(second.key);
  });

  it("erreur du bucket : 502, aucune clé rendue", async () => {
    mockUpload.mockResolvedValue({ data: null, error: { message: "refusé" } });
    const response = await send([{ bytes: PDF }]);

    expect(response.status).toBe(502);
    expect(await response.json()).not.toHaveProperty("key");
  });

  it("sans secret serveur : 500 et rien n'est envoyé (la clé ne serait jamais acceptée)", async () => {
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    const response = await send([{ bytes: PDF }]);

    expect(response.status).toBe(500);
    expect(mockUpload).not.toHaveBeenCalled();
  });
});

describe("type du fichier lu sur les premiers octets", () => {
  it.each([
    ["JPEG", JPEG, "jpg", "image/jpeg"],
    ["PNG", PNG, "png", "image/png"],
    ["WebP", WEBP, "webp", "image/webp"],
    ["HEIC", HEIC, "heic", "image/heic"],
    ["PDF", PDF, "pdf", "application/pdf"],
  ])("%s", (_label, bytes, extension, contentType) => {
    expect(detectBirthDateProofFileType(bytes)).toEqual({ extension, contentType });
  });

  it.each([
    ["texte", new TextEncoder().encode("bonjour")],
    ["GIF", new TextEncoder().encode("GIF89a")],
    ["vide", new Uint8Array()],
  ])("%s : refusé", (_label, bytes) => {
    expect(detectBirthDateProofFileType(bytes)).toBeNull();
  });
});

describe("jeton d'envoi", () => {
  const now = Date.UTC(2026, 11, 15, 10, 0, 0);

  it("lié au compte, à la clé et limité dans le temps", () => {
    const token = signBirthDateProofUpload("owner-1", KEY_A, now);
    expect(isBirthDateProofUploadValid(token, "owner-1", KEY_A, now)).toBe(true);
    expect(isBirthDateProofUploadValid(token, "owner-2", KEY_A, now)).toBe(false);
    expect(isBirthDateProofUploadValid(token, "owner-1", KEY_B, now)).toBe(false);
    expect(isBirthDateProofUploadValid(token, "owner-1", KEY_A, now + BIRTH_DATE_PROOF_UPLOAD_TTL_MS + 1)).toBe(false);
    expect(isBirthDateProofUploadValid("123.faux", "owner-1", KEY_A, now)).toBe(false);
    expect(isBirthDateProofUploadValid(undefined, "owner-1", KEY_A, now)).toBe(false);
  });

  it("sans secret serveur : aucun jeton, aucune clé acceptée", () => {
    const token = signBirthDateProofUpload("owner-1", KEY_A, now);
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(signBirthDateProofUpload("owner-1", KEY_A, now)).toBeNull();
    expect(isBirthDateProofUploadValid(token, "owner-1", KEY_A, now)).toBe(false);
  });

  it.each([
    ["adresse", "https://utfs.io/f/cle"],
    ["ancienne clé UploadThing", "cle-uploadthing"],
    ["clé d'un autre compte", "owner-2/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.pdf"],
    ["copie du script de reprise", "legacy/owner-1/pet-1.pdf"],
    ["remontée de dossier", "owner-1/../owner-2/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.pdf"],
    ["extension non acceptée", "owner-1/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.html"],
  ])("%s : jamais une clé acceptable", (_label, key) => {
    expect(signBirthDateProofUpload("owner-1", key)).toBeNull();
    expect(resolveBirthDateProofInput({ key, token: "x", userId: "owner-1" })).toEqual({ kind: "invalid" });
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

  it("clé enregistrée prioritaire (bucket ou ancienne clé), sinon clé de l'adresse", () => {
    expect(getBirthDateProofFileKey({ birthDateProofKey: "cle", birthDateProofUrl: "https://utfs.io/f/autre" })).toBe("cle");
    expect(getBirthDateProofFileKey({ birthDateProofKey: KEY_A, birthDateProofUrl: null })).toBe(KEY_A);
    expect(getBirthDateProofFileKey({ birthDateProofKey: "legacy/o1/p1.pdf", birthDateProofUrl: null })).toBe("legacy/o1/p1.pdf");
    expect(getBirthDateProofFileKey({ birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/autre" })).toBe("autre");
    expect(hasBirthDateProof({ birthDateProofKey: null, birthDateProofUrl: null })).toBe(false);
    expect(getBirthDateProofPath("pet-1")).toBe("/api/pets/pet-1/birth-date-proof");
  });

  it("lisible par le propriétaire : seulement une clé d'envoi de son compte, sans ancienne adresse", () => {
    expect(getOwnerReadableBirthDateProofKey({ ownerId: "owner-1", birthDateProofKey: KEY_A, birthDateProofUrl: null })).toBe(KEY_A);
    expect(getOwnerReadableBirthDateProofKey({ ownerId: "owner-2", birthDateProofKey: KEY_A, birthDateProofUrl: null })).toBeNull();
    expect(getOwnerReadableBirthDateProofKey({ ownerId: "owner-1", birthDateProofKey: KEY_A, birthDateProofUrl: "https://utfs.io/f/cle" })).toBeNull();
    expect(getOwnerReadableBirthDateProofKey({ ownerId: "o1", birthDateProofKey: "legacy/o1/p1.pdf", birthDateProofUrl: null })).toBeNull();
    expect(getOwnerReadableBirthDateProofKey({ ownerId: "owner-1", birthDateProofKey: "cle", birthDateProofUrl: null })).toBeNull();
    expect(getOwnerReadableBirthDateProofKey({ ownerId: "owner-1", birthDateProofKey: null, birthDateProofUrl: "https://utfs.io/f/cle" })).toBeNull();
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
    expect(getPetProfileCompletion({ ...base, birthDateProofKey: KEY_A }, options).isComplete).toBe(true);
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
      proofReference: KEY_A,
      userName: "Camille",
      userEmail: "client@example.com",
    });

    expect(mockSend).toHaveBeenCalledTimes(1);
    const payload = mockSend.mock.calls[0][0] as { text: string; html: string };
    for (const body of [payload.text, payload.html]) {
      expect(body).toContain("/api/pets/pet-1/birth-date-proof");
      expect(body).not.toContain(KEY_A);
      expect(body).not.toMatch(/utfs\.io|ufs\.sh|uploadthing\.com|supabase/);
    }
  });
});

describe("suppression des justificatifs (C51)", () => {
  beforeEach(() => {
    mockDeleteFiles.mockReset().mockResolvedValue({ success: true, deletedCount: 2 });
    mockRemove.mockReset().mockResolvedValue({ data: [{ name: "x" }], error: null });
    mockPetFindMany.mockReset();
  });

  it("compte supprimé : anciennes clés chez UploadThing, sans doublon ; bucket non appelé", async () => {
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
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it("chaque clé vers son stockage : bucket (envoi et copie du script) par remove(), ancienne clé chez UploadThing", async () => {
    mockRemove.mockResolvedValue({ data: [{ name: "a" }, { name: "b" }], error: null });
    mockDeleteFiles.mockResolvedValue({ success: true, deletedCount: 1 });
    mockPetFindMany.mockResolvedValueOnce([]);

    await expect(deleteBirthDateProofFiles([
      { birthDateProofKey: KEY_A, birthDateProofUrl: null },
      { birthDateProofKey: "legacy/o1/p1.png", birthDateProofUrl: null },
      { birthDateProofKey: "cle-ancienne", birthDateProofUrl: null },
    ])).resolves.toEqual({ keys: [KEY_A, "legacy/o1/p1.png", "cle-ancienne"], kept: [], deletedCount: 3 });
    expect(mockRemove).toHaveBeenCalledWith([KEY_A, "legacy/o1/p1.png"]);
    expect(mockDeleteFiles).toHaveBeenCalledWith(["cle-ancienne"]);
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

  it("clé du bucket encore référencée par un autre compte : gardée, remove() non appelé", async () => {
    mockPetFindMany
      .mockResolvedValueOnce([{ birthDateProofKey: KEY_A, birthDateProofUrl: null }])
      .mockResolvedValueOnce([{ birthDateProofKey: KEY_A, birthDateProofUrl: null }]);

    await expect(deleteUserBirthDateProofFiles("owner-1")).resolves.toEqual({ keys: [], kept: [KEY_A], deletedCount: 0 });
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it("aucun justificatif : aucun appel au stockage", async () => {
    await expect(deleteBirthDateProofFiles([{ birthDateProofKey: null, birthDateProofUrl: null }]))
      .resolves.toEqual({ keys: [], kept: [], deletedCount: 0 });
    expect(mockDeleteFiles).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockPetFindMany).not.toHaveBeenCalled();
  });

  it("erreur UploadThing propagée : le compte ne doit pas être supprimé tant qu'elle n'est pas résolue", async () => {
    mockPetFindMany
      .mockResolvedValueOnce([{ birthDateProofKey: "cle-1", birthDateProofUrl: null }])
      .mockResolvedValueOnce([]);
    mockDeleteFiles.mockRejectedValue(new Error("UploadThing indisponible"));

    await expect(deleteUserBirthDateProofFiles("owner-1")).rejects.toThrow("UploadThing indisponible");
  });

  it("erreur du bucket propagée", async () => {
    mockPetFindMany
      .mockResolvedValueOnce([{ birthDateProofKey: KEY_A, birthDateProofUrl: null }])
      .mockResolvedValueOnce([]);
    mockRemove.mockResolvedValue({ data: null, error: { message: "bucket indisponible" } });

    await expect(deleteUserBirthDateProofFiles("owner-1")).rejects.toThrow("bucket indisponible");
  });
});
