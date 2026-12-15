import { beforeEach, describe, expect, it, vi } from "vitest";

// C50 : le justificatif ne se lit que par la route, propriétaire connecté ou
// administration, jamais par le lien privé de suivi. Bucket Supabase,
// UploadThing et Prisma simulés.
const { mockAuth, mockFindUnique, mockFindMany, mockGenerateSignedURL, mockCreateSignedUrl } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockFindUnique: vi.fn(),
  mockFindMany: vi.fn(),
  mockGenerateSignedURL: vi.fn(),
  mockCreateSignedUrl: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { pet: { findUnique: mockFindUnique, findMany: mockFindMany } },
}));
vi.mock("@/lib/uploadthing-server", () => ({
  getUploadThingApi: () => ({ generateSignedURL: mockGenerateSignedURL }),
}));
vi.mock("@/lib/birth-date-proof-storage", () => ({
  getBirthDateProofBucket: () => ({ createSignedUrl: mockCreateSignedUrl }),
}));

import { GET } from "@/app/api/pets/[id]/birth-date-proof/route";
import { BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS } from "@/lib/pet-birth-date-proof";

const PDF_KEY = "owner-1/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.pdf";
const IMAGE_KEY = "owner-1/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.jpg";
const STORAGE_SIGNED_URL = "https://projet.supabase.co/storage/v1/object/sign/pet-birth-date-proofs/x?token=abc";
const LEGACY_SIGNED_URL = "https://app123.ufs.sh/f/proof-key-1?expires=1&signature=abc";

const pet = {
  ownerId: "owner-1",
  birthDateProofKey: PDF_KEY as string | null,
  birthDateProofUrl: null as string | null,
};

function read(petId = "pet-1", url = `https://example.test/api/pets/${petId}/birth-date-proof`) {
  return GET(new Request(url), { params: Promise.resolve({ id: petId }) });
}

function expectNoSignedUrl() {
  expect(mockCreateSignedUrl).not.toHaveBeenCalled();
  expect(mockGenerateSignedURL).not.toHaveBeenCalled();
}

describe("route de lecture du justificatif", () => {
  beforeEach(() => {
    mockAuth.mockReset();
    mockFindUnique.mockReset().mockResolvedValue({ ...pet });
    mockFindMany.mockReset().mockResolvedValue([]);
    mockGenerateSignedURL.mockReset().mockResolvedValue({ ufsUrl: LEGACY_SIGNED_URL });
    mockCreateSignedUrl.mockReset().mockResolvedValue({ data: { signedUrl: STORAGE_SIGNED_URL }, error: null });
  });

  it("propriétaire connecté : adresse signée du bucket, durée courte, sans cache, PDF en téléchargement", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });

    const response = await read();

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(STORAGE_SIGNED_URL);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mockCreateSignedUrl).toHaveBeenCalledWith(PDF_KEY, BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS, { download: true });
    expect(BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS).toBeLessThanOrEqual(5 * 60);
    expect(mockGenerateSignedURL).not.toHaveBeenCalled();
  });

  it("image : affichée, pas de téléchargement forcé", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
    mockFindUnique.mockResolvedValue({ ...pet, birthDateProofKey: IMAGE_KEY });

    expect((await read()).status).toBe(302);
    expect(mockCreateSignedUrl).toHaveBeenCalledWith(IMAGE_KEY, BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS, undefined);
  });

  it("administration : adresse signée du bucket", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });

    const response = await read();

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(STORAGE_SIGNED_URL);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("autre client connecté : 404, aucune adresse signée", async () => {
    mockAuth.mockResolvedValue({ user: { id: "other-client", role: "CLIENT" } });

    const response = await read();

    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expectNoSignedUrl();
  });

  it("propriétaire dont la fiche porte la clé d'envoi d'un autre compte : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-2", role: "CLIENT" } });
    mockFindUnique.mockResolvedValue({ ...pet, ownerId: "owner-2" });

    expect((await read()).status).toBe(404);
    expectNoSignedUrl();
  });

  it("non connecté : 401, ni lecture de la fiche ni adresse signée", async () => {
    mockAuth.mockResolvedValue(null);

    const response = await read();

    expect(response.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
    expectNoSignedUrl();
  });

  it("lien privé de suivi (jeton dans l'adresse, sans session) : 401", async () => {
    mockAuth.mockResolvedValue(null);

    const response = await read(
      "pet-1",
      "https://example.test/api/pets/pet-1/birth-date-proof?token=jeton-du-lien-prive&t=jeton-du-lien-prive"
    );

    expect(response.status).toBe(401);
    expectNoSignedUrl();
  });

  it("lien privé de suivi avec la session d'un autre client : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "other-client", role: "CLIENT" } });

    const response = await read("pet-1", "https://example.test/api/pets/pet-1/birth-date-proof?token=jeton-du-lien-prive");

    expect(response.status).toBe(404);
    expectNoSignedUrl();
  });

  it("animal inexistant : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
    mockFindUnique.mockResolvedValue(null);

    expect((await read("absent")).status).toBe(404);
  });

  it("aucun justificatif : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
    mockFindUnique.mockResolvedValue({ ...pet, birthDateProofKey: null, birthDateProofUrl: null });

    expect((await read()).status).toBe(404);
    expectNoSignedUrl();
  });

  it("erreur du bucket : 500, jamais de redirection", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
    mockCreateSignedUrl.mockResolvedValue({ data: null, error: { message: "indisponible" } });

    const response = await read();

    expect(response.status).toBe(500);
    expect(response.headers.get("location")).toBeNull();
  });

  describe("anciens fichiers", () => {
    it("ancienne clé UploadThing, administration : ancienne voie (adresse signée UploadThing)", async () => {
      mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
      mockFindUnique.mockResolvedValue({ ...pet, birthDateProofKey: "proof-key-1" });

      const response = await read();

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(LEGACY_SIGNED_URL);
      expect(mockGenerateSignedURL).toHaveBeenCalledWith("proof-key-1", {
        expiresIn: BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
      });
      expect(mockCreateSignedUrl).not.toHaveBeenCalled();
    });

    it("ancien fichier sans clé, administration : adresse signée à partir de la clé tirée de l'adresse", async () => {
      mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
      mockFindUnique.mockResolvedValue({
        ...pet,
        birthDateProofKey: null,
        birthDateProofUrl: "https://utfs.io/f/ancienne-cle_carnet.pdf",
      });

      const response = await read();

      expect(response.status).toBe(302);
      expect(mockGenerateSignedURL).toHaveBeenCalledWith("ancienne-cle_carnet.pdf", expect.any(Object));
    });

    it("copie du script de reprise (legacy/...), administration : adresse signée du bucket", async () => {
      mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
      mockFindUnique.mockResolvedValue({ ...pet, birthDateProofKey: "legacy/owner-1/pet-1.pdf" });

      expect((await read()).status).toBe(302);
      expect(mockCreateSignedUrl).toHaveBeenCalledWith(
        "legacy/owner-1/pet-1.pdf",
        BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
        { download: true }
      );
    });

    it.each([
      ["ancienne clé UploadThing", "proof-key-1", null],
      ["sans clé", null, "https://utfs.io/f/cle-de-la-victime"],
      ["clé recopiée par le script de clés", "cle-de-la-victime", "https://utfs.io/f/cle-de-la-victime"],
      ["copie du script de reprise", "legacy/owner-1/pet-1.pdf", null],
    ])(
      "%s, client propriétaire : 404, le fichier venu d'une adresse a pu être celui d'un autre client",
      async (_label, birthDateProofKey, birthDateProofUrl) => {
        mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
        mockFindUnique.mockResolvedValue({ ...pet, birthDateProofKey, birthDateProofUrl });

        const response = await read();

        expect(response.status).toBe(404);
        expectNoSignedUrl();
      }
    );

    it("ancienne adresse qui n'est pas un fichier UploadThing : 404, jamais de redirection", async () => {
      mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
      mockFindUnique.mockResolvedValue({
        ...pet,
        birthDateProofKey: null,
        birthDateProofUrl: "https://exemple-malveillant.test/f/proof",
      });

      const response = await read();

      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
      expectNoSignedUrl();
    });
  });
});
