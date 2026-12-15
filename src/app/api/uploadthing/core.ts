import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { auth } from "@/lib/auth";
import { isProductionDeployment } from "@/lib/runtime-env";
import { signBirthDateProofUpload } from "@/lib/pet-birth-date-proof-token";

const f = createUploadthing();

export const UPLOADS_DISABLED_MESSAGE = "Téléversement désactivé sur les environnements de test";

// Le middleware s'exécute avant tout envoi vers UploadThing : hors production
// (aperçus, local), aucun fichier n'atteint le compte UploadThing réel.
export async function authorizeUpload() {
  if (!isProductionDeployment()) {
    throw new UploadThingError({ code: "FORBIDDEN", message: UPLOADS_DISABLED_MESSAGE });
  }
  const session = await auth();
  if (!session?.user?.id) throw new Error("Non authentifié");
  return { userId: session.user.id };
}

export const ourFileRouter = {
  petImage: f({ image: { maxFileSize: "4MB", maxFileCount: 1 } })
    .middleware(authorizeUpload)
    .onUploadComplete(async ({ metadata, file }) => {
      return { uploadedBy: metadata.userId, url: file.url };
    }),
  // Justificatif de naissance (C50) : fichier privé, lisible seulement par la
  // route /api/pets/[id]/birth-date-proof. On rend la clé et un jeton signé qui
  // prouve que la clé vient d'un envoi de ce compte, jamais une adresse.
  petAgeProof: f({
    image: { maxFileSize: "4MB", maxFileCount: 1, acl: "private" },
    pdf: { maxFileSize: "4MB", maxFileCount: 1, contentDisposition: "attachment", acl: "private" },
  })
    .middleware(authorizeUpload)
    .onUploadComplete(async ({ metadata, file }) => {
      return {
        uploadedBy: metadata.userId,
        key: file.key,
        proofToken: signBirthDateProofUpload(metadata.userId, file.key),
      };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
