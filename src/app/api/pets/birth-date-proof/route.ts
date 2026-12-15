import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getBirthDateProofBucket } from "@/lib/birth-date-proof-storage";
import { signBirthDateProofUpload } from "@/lib/pet-birth-date-proof-token";
import {
  BIRTH_DATE_PROOF_MAX_BYTES,
  createBirthDateProofUploadKey,
  detectBirthDateProofFileType,
} from "@/lib/pet-birth-date-proof-upload";
import { isProductionDeployment, UPLOADS_DISABLED_MESSAGE } from "@/lib/runtime-env";

const NO_STORE = { "Cache-Control": "private, no-store" };

// Marge pour l'enveloppe multipart autour du fichier.
const MAX_REQUEST_BYTES = BIRTH_DATE_PROOF_MAX_BYTES + 64 * 1024;

function reply(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

// Envoi du justificatif de naissance (C50) dans le bucket privé Supabase.
// Mêmes règles que l'ancien envoi UploadThing : hors production refusé avant
// toute session, puis session obligatoire. Un seul fichier, 4 Mo au plus,
// image JPEG, PNG, WebP, HEIC ou PDF reconnue sur ses premiers octets. La clé
// est tirée au hasard ici, jamais du nom du fichier. Réponse : clé et jeton
// signé pour ce compte, jamais d'adresse.
export async function POST(request: Request) {
  try {
    if (!isProductionDeployment()) {
      return reply({ error: UPLOADS_DISABLED_MESSAGE }, 403);
    }
    const session = await auth();
    if (!session?.user?.id) {
      return reply({ error: "Non authentifié" }, 401);
    }
    const userId = session.user.id;

    if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
      return reply({ error: "Fichier trop volumineux" }, 413);
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return reply({ error: "Fichier manquant" }, 400);
    }
    const files = [...form.values()].filter((value): value is File => typeof value !== "string");
    if (files.length !== 1) {
      return reply({ error: "Un seul fichier est attendu" }, 400);
    }
    const [file] = files;
    if (file.size === 0) {
      return reply({ error: "Fichier vide" }, 400);
    }
    if (file.size > BIRTH_DATE_PROOF_MAX_BYTES) {
      return reply({ error: "Fichier trop volumineux" }, 413);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const fileType = detectBirthDateProofFileType(bytes);
    if (!fileType) {
      return reply({ error: "Type de fichier invalide" }, 415);
    }

    const key = createBirthDateProofUploadKey(userId, fileType.extension);
    const proofToken = signBirthDateProofUpload(userId, key);
    if (!proofToken) {
      // Sans secret serveur, aucune clé ne serait acceptée ensuite : rien n'est envoyé.
      console.error("pet_birth_date_proof_upload_unsigned");
      return reply({ error: "Une erreur est survenue" }, 500);
    }

    const { error } = await getBirthDateProofBucket().upload(key, bytes, {
      contentType: fileType.contentType,
      upsert: false,
    });
    if (error) {
      console.error("pet_birth_date_proof_upload_failed", { error: error.message });
      return reply({ error: "Une erreur est survenue" }, 502);
    }

    return reply({ key, proofToken }, 200);
  } catch (error) {
    console.error("pet_birth_date_proof_upload_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return reply({ error: "Une erreur est survenue" }, 500);
  }
}
