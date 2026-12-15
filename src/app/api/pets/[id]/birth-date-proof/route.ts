import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS, getBirthDateProofFileKey } from "@/lib/pet-birth-date-proof";
import { findBirthDateProofKeysReferencedElsewhere } from "@/lib/pet-birth-date-proof-files";
import { getUploadThingApi } from "@/lib/uploadthing-server";

const NO_STORE = { "Cache-Control": "private, no-store" };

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

    // Clé enregistrée, sinon clé tirée de l'ancienne adresse (fichier envoyé
    // avant le script de clés) : toujours une adresse signée courte, valable
    // aussi après la bascule en privé. Jamais de redirection vers une adresse
    // enregistrée qui ne serait pas un fichier UploadThing.
    const key = getBirthDateProofFileKey(pet);
    if (!key) {
      return NextResponse.json({ error: "Justificatif introuvable" }, { status: 404, headers: NO_STORE });
    }

    // Avant la clé, n'importe quelle adresse était acceptée : un client ne lit
    // jamais un fichier qu'un animal d'un autre compte référence aussi.
    if (!isAdmin) {
      const sharedKeys = await findBirthDateProofKeysReferencedElsewhere([key], { excludeOwnerId: pet.ownerId });
      if (sharedKeys.has(key)) {
        console.warn("pet_birth_date_proof_shared_key_refused", { petId: id });
        return NextResponse.json({ error: "Justificatif introuvable" }, { status: 404, headers: NO_STORE });
      }
    }

    const { ufsUrl } = await getUploadThingApi().generateSignedURL(key, {
      expiresIn: BIRTH_DATE_PROOF_SIGNED_URL_TTL_SECONDS,
    });
    return NextResponse.redirect(ufsUrl, { status: 302, headers: NO_STORE });
  } catch (error) {
    console.error("pet_birth_date_proof_read_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "Une erreur est survenue" }, { status: 500, headers: NO_STORE });
  }
}
