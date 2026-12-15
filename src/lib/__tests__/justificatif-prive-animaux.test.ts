import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// C50 (clé du justificatif, e-mails à l'équipe), C19 (validation retirée ou
// refusée après changement) et C51 (fichier supprimé avec la fiche).
// Prisma, e-mails, UploadThing et bucket Supabase simulés.
const { mockAuth, mockPet, mockBookingCount, mockSendProofEmail, mockDeleteFiles, mockRemove } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPet: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  mockBookingCount: vi.fn(),
  mockSendProofEmail: vi.fn(),
  mockDeleteFiles: vi.fn(),
  mockRemove: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: { pet: mockPet, booking: { count: mockBookingCount } },
}));
vi.mock("@/lib/email", () => ({ sendPetBirthDateProofSubmittedAdminEmail: mockSendProofEmail }));
vi.mock("@/lib/uploadthing-server", () => ({
  getUploadThingApi: () => ({ deleteFiles: mockDeleteFiles }),
}));
vi.mock("@/lib/birth-date-proof-storage", () => ({
  getBirthDateProofBucket: () => ({ remove: mockRemove }),
}));

import { POST } from "@/app/api/pets/route";
import { DELETE, PUT } from "@/app/api/pets/[id]/route";
import { signBirthDateProofUpload } from "@/lib/pet-birth-date-proof-token";

const CLIENT = { user: { id: "owner-1", role: "CLIENT" } };

// Clés d'envoi du bucket (« <userId>/<uuid>.<ext> »).
const NEW_KEY = "owner-1/0f8e1c2a-3b4d-4e5f-8a6b-7c8d9e0f1a2b.pdf";
const MY_OTHER_KEY = "owner-1/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.jpg";
const OTHER_KEY = "autre-client/2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e.pdf";

const petFields = {
  name: "Sasha",
  species: "DOG",
  breed: "Labrador",
  birthDate: "2020-01-01",
  weight: 24,
  gender: "FEMALE",
  spayedNeutered: true,
  medicalInfo: "Aucune connue",
  behaviorNotes: "Sociable",
  feedingSchedule: "Deux repas",
  medications: "Aucun",
  vetInfo: "Clinique",
  emergencyContact: "06 00 00 00 00",
};

const storedPet = {
  id: "pet-1",
  ownerId: "owner-1",
  name: "Sasha",
  species: "DOG",
  birthDate: new Date("2020-01-01T00:00:00.000Z"),
  birthDateProofKey: "cle-enregistree",
  birthDateProofUrl: null as string | null,
  birthDateVerifiedAt: null as Date | null,
  owner: { email: "client@example.com", name: "Camille" },
};

function jsonRequest(method: string, body: unknown) {
  return new Request("https://example.test/api/pets", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const params = { params: Promise.resolve({ id: "pet-1" }) };

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("AUTH_SECRET", "secret-de-test-justificatif-0123456789");
  mockAuth.mockReset().mockResolvedValue(CLIENT);
  Object.values(mockPet).forEach((fn) => fn.mockReset());
  mockPet.findMany.mockResolvedValue([]);
  mockBookingCount.mockReset().mockResolvedValue(0);
  mockSendProofEmail.mockReset().mockResolvedValue(undefined);
  mockDeleteFiles.mockReset().mockResolvedValue({ success: true, deletedCount: 1 });
  mockRemove.mockReset().mockResolvedValue({ data: [], error: null });
  mockPet.create.mockImplementation(async ({ data }) => ({
    id: "pet-new",
    ...data,
    owner: { email: "client@example.com", name: "Camille" },
  }));
  mockPet.update.mockImplementation(async ({ data }) => ({ ...storedPet, ...data }));
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("création : le justificatif est une clé envoyée par ce compte", () => {
  it("clé avec le jeton rendu à ce compte : acceptée, seule la clé est enregistrée", async () => {
    const token = signBirthDateProofUpload("owner-1", NEW_KEY);
    const response = await POST(jsonRequest("POST", {
      ...petFields,
      birthDateProofKey: NEW_KEY,
      birthDateProofToken: token,
      birthDateProofUrl: "https://exemple.test/n-importe-quoi.pdf",
    }));

    expect(response.status).toBe(201);
    const data = mockPet.create.mock.calls[0][0].data;
    expect(data.birthDateProofKey).toBe(NEW_KEY);
    expect(data).not.toHaveProperty("birthDateProofUrl");
    expect(data).not.toHaveProperty("birthDateProofToken");
  });

  it("clé sans jeton : refusée, rien n'est créé", async () => {
    const response = await POST(jsonRequest("POST", { ...petFields, birthDateProofKey: OTHER_KEY }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Le justificatif n’a pas pu être enregistré. Ajoutez-le à nouveau.", code: "BIRTH_DATE_PROOF_NOT_SAVED" });
    expect(mockPet.create).not.toHaveBeenCalled();
  });

  it("clé envoyée par un autre compte (jeton signé pour lui) : refusée", async () => {
    const token = signBirthDateProofUpload("autre-client", OTHER_KEY);
    const response = await POST(jsonRequest("POST", {
      ...petFields,
      birthDateProofKey: OTHER_KEY,
      birthDateProofToken: token,
    }));

    expect(response.status).toBe(400);
    expect(mockPet.create).not.toHaveBeenCalled();
  });

  it("jeton d'une autre clé : refusé", async () => {
    const token = signBirthDateProofUpload("owner-1", MY_OTHER_KEY);
    const response = await POST(jsonRequest("POST", {
      ...petFields,
      birthDateProofKey: OTHER_KEY,
      birthDateProofToken: token,
    }));

    expect(response.status).toBe(400);
    expect(mockPet.create).not.toHaveBeenCalled();
  });

  it("une adresse seule n'est plus acceptée comme justificatif", async () => {
    const response = await POST(jsonRequest("POST", {
      ...petFields,
      birthDateProofUrl: "https://utfs.io/f/cle-quelconque",
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Le justificatif de naissance est requis");
    expect(mockPet.create).not.toHaveBeenCalled();
  });

  it("e-mail à l'équipe : identifiant de l'animal et clé, aucune adresse de fichier", async () => {
    const token = signBirthDateProofUpload("owner-1", NEW_KEY);
    await POST(jsonRequest("POST", { ...petFields, birthDateProofKey: NEW_KEY, birthDateProofToken: token }));

    expect(mockSendProofEmail).toHaveBeenCalledTimes(1);
    const args = mockSendProofEmail.mock.calls[0][0];
    expect(args).toMatchObject({ petId: "pet-new", proofReference: NEW_KEY });
    expect(args).not.toHaveProperty("proofUrl");
    expect(JSON.stringify(args)).not.toMatch(/https?:\/\//);
  });
});

describe("modification : clé et validation (C19)", () => {
  it("clé déjà enregistrée renvoyée telle quelle : inchangée, sans jeton, sans e-mail", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet });

    const response = await PUT(jsonRequest("PUT", { ...petFields, birthDateProofKey: "cle-enregistree" }), params);

    expect(response.status).toBe(200);
    const data = mockPet.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("birthDateProofKey");
    expect(data).not.toHaveProperty("birthDateProofUrl");
    expect(mockSendProofEmail).not.toHaveBeenCalled();
  });

  it("clé d'un autre compte : refusée, rien n'est modifié", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet });
    const token = signBirthDateProofUpload("autre-client", OTHER_KEY);

    const response = await PUT(jsonRequest("PUT", {
      ...petFields,
      birthDateProofKey: OTHER_KEY,
      birthDateProofToken: token,
    }), params);

    expect(response.status).toBe(400);
    expect(mockPet.update).not.toHaveBeenCalled();
  });

  it("nouveau justificatif avant validation : clé enregistrée, ancienne adresse effacée, validation vide, e-mail vers la route", async () => {
    mockPet.findUnique.mockResolvedValue({
      ...storedPet,
      birthDateProofKey: null,
      birthDateProofUrl: "https://utfs.io/f/ancienne-cle",
    });
    const token = signBirthDateProofUpload("owner-1", NEW_KEY);

    const response = await PUT(jsonRequest("PUT", {
      ...petFields,
      birthDateProofKey: NEW_KEY,
      birthDateProofToken: token,
    }), params);

    expect(response.status).toBe(200);
    const data = mockPet.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ birthDateProofKey: NEW_KEY, birthDateProofUrl: null, birthDateVerifiedAt: null });
    expect(mockSendProofEmail).toHaveBeenCalledWith(expect.objectContaining({
      petId: "pet-1",
      proofReference: NEW_KEY,
    }));
    expect(mockSendProofEmail.mock.calls[0][0]).not.toHaveProperty("proofUrl");
  });

  it("ancien justificatif sans clé, date changée : e-mail sans l'adresse du fichier comme lien", async () => {
    mockPet.findUnique.mockResolvedValue({
      ...storedPet,
      birthDateProofKey: null,
      birthDateProofUrl: "https://utfs.io/f/ancienne-cle",
    });

    await PUT(jsonRequest("PUT", { ...petFields, birthDate: "2021-02-03" }), params);

    expect(mockSendProofEmail).toHaveBeenCalledTimes(1);
    const args = mockSendProofEmail.mock.calls[0][0];
    expect(args).not.toHaveProperty("proofUrl");
    expect(args.petId).toBe("pet-1");
  });

  it("C19 : date de naissance changée après validation (client) : refusée, la validation reste", async () => {
    const verifiedAt = new Date("2026-11-01T10:00:00.000Z");
    mockPet.findUnique.mockResolvedValue({ ...storedPet, birthDateVerifiedAt: verifiedAt });

    const response = await PUT(jsonRequest("PUT", { ...petFields, birthDate: "2021-02-03" }), params);

    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe(
      "La date de naissance a été vérifiée. Contactez l'équipe pour la faire corriger."
    );
    expect(mockPet.update).not.toHaveBeenCalled();
    expect(mockSendProofEmail).not.toHaveBeenCalled();
  });

  it("C19 : nouveau justificatif après validation (client) : refusé, la validation reste", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet, birthDateVerifiedAt: new Date("2026-11-01T10:00:00.000Z") });
    const token = signBirthDateProofUpload("owner-1", NEW_KEY);

    const response = await PUT(jsonRequest("PUT", {
      ...petFields,
      birthDateProofKey: NEW_KEY,
      birthDateProofToken: token,
    }), params);

    expect(response.status).toBe(409);
    expect(mockPet.update).not.toHaveBeenCalled();
  });

  it("C19 : justificatif retiré après validation (client) : refusé", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet, birthDateVerifiedAt: new Date("2026-11-01T10:00:00.000Z") });

    const response = await PUT(jsonRequest("PUT", { ...petFields, birthDateProofKey: "" }), params);

    expect(response.status).toBe(400);
    expect(mockPet.update).not.toHaveBeenCalled();
  });

  it("C19 : date changée avant validation (client) : la validation reste vide (retirée)", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet });

    const response = await PUT(jsonRequest("PUT", { ...petFields, birthDate: "2021-02-03" }), params);

    expect(response.status).toBe(200);
    expect(mockPet.update.mock.calls[0][0].data.birthDateVerifiedAt).toBeNull();
  });

  it("C19 : sans changement de date ni de justificatif, la validation n'est pas touchée", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet, birthDateVerifiedAt: new Date("2026-11-01T10:00:00.000Z") });

    const response = await PUT(jsonRequest("PUT", { ...petFields, name: "Sasha II" }), params);

    expect(response.status).toBe(200);
    expect(mockPet.update.mock.calls[0][0].data).not.toHaveProperty("birthDateVerifiedAt");
  });
});

describe("suppression de la fiche : le justificatif part avec elle, dans son stockage (C51)", () => {
  it("clé du bucket : remove() dans le bucket privé après la fiche, UploadThing non appelé", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet, birthDateProofKey: NEW_KEY });
    mockRemove.mockResolvedValue({ data: [{ name: NEW_KEY }], error: null });

    const response = await DELETE(new Request("https://example.test/api/pets/pet-1", { method: "DELETE" }), params);

    expect(response.status).toBe(200);
    expect(mockPet.delete).toHaveBeenCalledWith({ where: { id: "pet-1" } });
    expect(mockRemove).toHaveBeenCalledWith([NEW_KEY]);
    expect(mockDeleteFiles).not.toHaveBeenCalled();
  });

  it("ancienne clé UploadThing : fichier supprimé chez UploadThing après la fiche, bucket non appelé", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet });

    const response = await DELETE(new Request("https://example.test/api/pets/pet-1", { method: "DELETE" }), params);

    expect(response.status).toBe(200);
    expect(mockPet.delete).toHaveBeenCalledWith({ where: { id: "pet-1" } });
    expect(mockDeleteFiles).toHaveBeenCalledWith(["cle-enregistree"]);
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it("ancien fichier sans clé : clé tirée de l'adresse", async () => {
    mockPet.findUnique.mockResolvedValue({
      ...storedPet,
      birthDateProofKey: null,
      birthDateProofUrl: "https://app123.ufs.sh/f/ancienne-cle",
    });

    await DELETE(new Request("https://example.test/api/pets/pet-1", { method: "DELETE" }), params);

    expect(mockDeleteFiles).toHaveBeenCalledWith(["ancienne-cle"]);
  });

  it("fichier encore référencé par un autre animal (ancienne adresse copiée) : jamais supprimé", async () => {
    mockPet.findUnique.mockResolvedValue({
      ...storedPet,
      birthDateProofKey: null,
      birthDateProofUrl: "https://utfs.io/f/cle-de-la-victime",
    });
    mockPet.findMany.mockResolvedValue([{ birthDateProofKey: "cle-de-la-victime", birthDateProofUrl: null }]);

    const response = await DELETE(new Request("https://example.test/api/pets/pet-1", { method: "DELETE" }), params);

    expect(response.status).toBe(200);
    expect(mockDeleteFiles).not.toHaveBeenCalled();
  });

  it("échec UploadThing : journalisé, la suppression de la fiche reste confirmée", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet });
    mockDeleteFiles.mockRejectedValue(new Error("UploadThing indisponible"));

    const response = await DELETE(new Request("https://example.test/api/pets/pet-1", { method: "DELETE" }), params);

    expect(response.status).toBe(200);
    expect(console.error).toHaveBeenCalledWith("pet_birth_date_proof_file_delete_failed", {
      petId: "pet-1",
      error: "UploadThing indisponible",
    });
  });

  it("fiche liée à une réservation : refusée, aucun fichier supprimé", async () => {
    mockPet.findUnique.mockResolvedValue({ ...storedPet });
    mockBookingCount.mockResolvedValue(1);

    const response = await DELETE(new Request("https://example.test/api/pets/pet-1", { method: "DELETE" }), params);

    expect(response.status).toBe(409);
    expect(mockDeleteFiles).not.toHaveBeenCalled();
  });
});
