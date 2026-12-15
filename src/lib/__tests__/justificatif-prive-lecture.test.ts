import { beforeEach, describe, expect, it, vi } from "vitest";

// C50 : le justificatif ne se lit que par la route, propriétaire connecté ou
// administration, jamais par le lien privé de suivi. UploadThing et Prisma simulés.
const { mockAuth, mockFindUnique, mockFindMany, mockGenerateSignedURL } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockFindUnique: vi.fn(),
  mockFindMany: vi.fn(),
  mockGenerateSignedURL: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { pet: { findUnique: mockFindUnique, findMany: mockFindMany } },
}));
vi.mock("@/lib/uploadthing-server", () => ({
  getUploadThingApi: () => ({ generateSignedURL: mockGenerateSignedURL }),
}));

import { GET } from "@/app/api/pets/[id]/birth-date-proof/route";
import { BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS } from "@/lib/pet-birth-date-proof";

const SIGNED_URL = "https://app123.ufs.sh/f/proof-key-1?expires=1&signature=abc";

const pet = {
  ownerId: "owner-1",
  birthDateProofKey: "proof-key-1",
  birthDateProofUrl: null as string | null,
};

function read(petId = "pet-1", url = `https://example.test/api/pets/${petId}/birth-date-proof`) {
  return GET(new Request(url), { params: Promise.resolve({ id: petId }) });
}

describe("route de lecture du justificatif", () => {
  beforeEach(() => {
    mockAuth.mockReset();
    mockFindUnique.mockReset();
    mockFindMany.mockReset().mockResolvedValue([]);
    mockGenerateSignedURL.mockReset();
    mockFindUnique.mockResolvedValue({ ...pet });
    mockGenerateSignedURL.mockResolvedValue({ ufsUrl: SIGNED_URL });
  });

  it("propriétaire connecté : redirection vers une adresse signée courte, sans cache", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });

    const response = await read();

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGNED_URL);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mockGenerateSignedURL).toHaveBeenCalledWith("proof-key-1", {
      expiresIn: BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
    });
    expect(BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS).toBeLessThanOrEqual(5 * 60);
  });

  it("administration : redirection vers l'adresse signée", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });

    const response = await read();

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(SIGNED_URL);
  });

  it("autre client connecté : 404, aucune adresse signée", async () => {
    mockAuth.mockResolvedValue({ user: { id: "other-client", role: "CLIENT" } });

    const response = await read();

    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expect(mockGenerateSignedURL).not.toHaveBeenCalled();
  });

  it("non connecté : 401, ni lecture de la fiche ni adresse signée", async () => {
    mockAuth.mockResolvedValue(null);

    const response = await read();

    expect(response.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockGenerateSignedURL).not.toHaveBeenCalled();
  });

  it("lien privé de suivi (jeton dans l'adresse, sans session) : 401", async () => {
    mockAuth.mockResolvedValue(null);

    const response = await read(
      "pet-1",
      "https://example.test/api/pets/pet-1/birth-date-proof?token=jeton-du-lien-prive&t=jeton-du-lien-prive"
    );

    expect(response.status).toBe(401);
    expect(mockGenerateSignedURL).not.toHaveBeenCalled();
  });

  it("lien privé de suivi avec la session d'un autre client : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "other-client", role: "CLIENT" } });

    const response = await read("pet-1", "https://example.test/api/pets/pet-1/birth-date-proof?token=jeton-du-lien-prive");

    expect(response.status).toBe(404);
    expect(mockGenerateSignedURL).not.toHaveBeenCalled();
  });

  it("animal inexistant : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
    mockFindUnique.mockResolvedValue(null);

    expect((await read("absent")).status).toBe(404);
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

  it.each([
    ["sans clé", null],
    ["clé recopiée par le script de clés", "cle-de-la-victime"],
  ])(
    "ancien fichier (%s), client : 404, l'adresse a pu viser le fichier d'un autre client",
    async (_label, birthDateProofKey) => {
      // Avant la clé, n'importe quelle adresse était acceptée.
      mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
      mockFindUnique.mockResolvedValue({
        ...pet,
        birthDateProofKey,
        birthDateProofUrl: "https://utfs.io/f/cle-de-la-victime",
      });

      const response = await read();

      expect(response.status).toBe(404);
      expect(mockGenerateSignedURL).not.toHaveBeenCalled();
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
    expect(mockGenerateSignedURL).not.toHaveBeenCalled();
  });

  it("clé recopiée par le script de clés : l'administration la lit", async () => {
    mockAuth.mockResolvedValue({ user: { id: "admin-1", role: "ADMIN" } });
    mockFindUnique.mockResolvedValue({
      ...pet,
      birthDateProofKey: "cle-recopiee",
      birthDateProofUrl: "https://utfs.io/f/cle-recopiee",
    });

    expect((await read()).status).toBe(302);
    expect(mockGenerateSignedURL).toHaveBeenCalledWith("cle-recopiee", expect.any(Object));
  });

  it("aucun justificatif : 404", async () => {
    mockAuth.mockResolvedValue({ user: { id: "owner-1", role: "CLIENT" } });
    mockFindUnique.mockResolvedValue({ ...pet, birthDateProofKey: null, birthDateProofUrl: null });

    expect((await read()).status).toBe(404);
  });
});
