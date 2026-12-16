import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { getBirthDateProofBucket } from "@/lib/birth-date-proof-storage";
import {
  BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
  getBirthDateProofFileKey,
  getOwnerReadableBirthDateProofKey,
  isBirthDateProofStorageKey,
  isPdfBirthDateProofKey,
} from "@/lib/pet-birth-date-proof";
import { getUploadThingApi } from "@/lib/uploadthing-server";

const NO_STORE = { "Cache-Control": "private, no-store" };

// Adresse signée courte du fichier. Bucket privé : PDF en téléchargement,
// comme l'ancien envoi. Ancienne clé UploadThing pas encore copiée : ancienne
// voie, atteinte seulement par l'administration (voir plus bas).
async function createSignedUrl(key: string) {
  if (isBirthDateProofStorageKey(key)) {
    const { data, error } = await getBirthDateProofBucket().createSignedUrl(
      key,
      BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
      isPdfBirthDateProofKey(key) ? { download: true } : undefined
    );
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }
  const { ufsUrl } = await getUploadThingApi().generateSignedURL(key, {
    expiresIn: BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
  });
  return ufsUrl;
}

// Lecture du justificatif de naissance (C50) : propriétaire connecté ou
// administration seulement. Jamais par le lien privé de suivi : seule la
// session compte, aucun jeton de l'adresse n'est lu.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Non authentifié" }, { status: 401, headers: NO_STORE });
    }

    const { id } = await params;
    const pet = await prisma.pet.findUnique({
      where: { id },
      select: { ownerId: true, birthDateProofKey: true, birthDateProofUrl: true },
    });

    const isAdmin = session.user.role === "ADMIN";
    if (!pet || (!isAdmin && pet.ownerId !== session.user.id)) {
      // Même réponse qu'un animal inexistant : rien n'indique qu'il existe.
      return NextResponse.json({ error: "Animal non trouvé" }, { status: 404, headers: NO_STORE });
    }

    // Administration : clé enregistrée (bucket ou ancienne clé UploadThing),
    // sinon clé tirée de l'ancienne adresse. Client : seulement une clé du
    // bucket envoyée par son compte (jeton vérifié, ancienne adresse effacée).
    // Avant la clé, n'importe quelle adresse était acceptée : un fichier venu
    // d'une adresse, même copié dans le bucket par le script de reprise, peut
    // être celui d'un autre client. Toujours une adresse signée courte, jamais
    // de redirection vers une adresse enregistrée.
    const key = isAdmin ? getBirthDateProofFileKey(pet) : getOwnerReadableBirthDateProofKey(pet);
    if (!key) {
      return NextResponse.json({ error: "Justificatif introuvable" }, { status: 404, headers: NO_STORE });
    }

    return NextResponse.redirect(await createSignedUrl(key), { status: 302, headers: NO_STORE });
  } catch (error) {
    console.error("pet_birth_date_proof_read_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "Une erreur est survenue" }, { status: 500, headers: NO_STORE });
  }
}
