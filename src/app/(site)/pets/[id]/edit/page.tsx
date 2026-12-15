"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatIncompletePetProfile, formatPetEditTitle } from "@/lib/pet-profile-form-i18n";
import { motion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STICKY_ACTIONS_BOTTOM } from "@/components/layout/sticky-actions";
import { cn } from "@/lib/utils";
import { getPetProfileCompletion, isPetBirthDateProofRequired } from "@/lib/pets";
import { PetFormLoading, PetProfileUnavailable, SessionLostNotice } from "@/components/pets/PetFormStates";
import { usePetFormSession } from "@/components/pets/usePetFormSession";
import { submitPetForm } from "@/lib/pet-form-session";
import {
  emptyPetFormData,
  PetProfileForm,
  isPetProfileSaveBlocked,
  toPetPayload,
  type PetFormData,
  BIRTH_DATE_PROOF_NOT_SAVED,
  withoutBirthDateProof,
} from "@/components/pets/PetProfileForm";

export default function EditPetPage() {
  const router = useRouter();
  const params = useParams();
  const petId = params.id as string;

  const [petLoaded, setPetLoaded] = useState(false);
  // Cas D : 403, 404, 500 ou réseau au chargement de la fiche.
  const [unavailable, setUnavailable] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [proofUploading, setProofUploading] = useState(false);
  const [error, setError] = useState("");
  // Profil incomplet : message écrit dans la langue de la page.
  const [missingFields, setMissingFields] = useState<ReturnType<typeof getPetProfileCompletion>["missingFields"]>([]);
  const { locale } = useLanguage();
  const [birthDateVerified, setBirthDateVerified] = useState(false);
  const [formData, setFormData] = useState<PetFormData>(emptyPetFormData);
  const { owner, status, sessionLost, noticeRef, redirectToSignIn, readSession, showSessionLost, handleUploadError } =
    usePetFormSession({ formReady: petLoaded });
  // Rôle du compte au premier affichage : la règle ne change pas si la session se perd.
  const birthDateProofRequired = isPetBirthDateProofRequired(owner?.role);
  const fetchStarted = useRef(false);

  useEffect(() => {
    // Lecture unique, une fois la session confirmée : une revérification de
    // session ne recharge jamais la fiche par-dessus la saisie.
    if (status !== "authenticated" || fetchStarted.current) return;
    fetchStarted.current = true;
    const fetchPet = async () => {
      try {
        const response = await fetch(`/api/pets/${petId}`);
        // 401 : pas le cas D, connexion avec retour sur cette fiche (cas B).
        if (response.status === 401) {
          redirectToSignIn();
          return;
        }
        if (!response.ok) {
          setUnavailable(true);
          return;
        }

        const data = await response.json();
        const pet = data.pet;

        setBirthDateVerified(Boolean(pet.birthDateVerifiedAt));
        setFormData({
          ...emptyPetFormData,
          name: pet.name || "",
          species: pet.species || "DOG",
          breed: pet.breed || "",
          birthDate: pet.birthDate ? pet.birthDate.split("T")[0] : "",
          birthDateProofUrl: pet.birthDateProofUrl || "",
          birthDateProofKey: pet.birthDateProofKey || "",
          weight: pet.weight?.toString() || "",
          gender: pet.gender || "UNKNOWN",
          spayedNeutered: pet.spayedNeutered ?? null,
          imageUrl: pet.imageUrl || "",
          medicalInfo: pet.medicalInfo || "",
          behaviorNotes: pet.behaviorNotes || "",
          feedingSchedule: pet.feedingSchedule || "",
          medications: pet.medications || "",
          vetInfo: pet.vetInfo || "",
          emergencyContact: pet.emergencyContact || "",
        });
        setPetLoaded(true);
      } catch {
        setUnavailable(true);
      }
    };

    void fetchPet();
  }, [petId, status, redirectToSignIn]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // Entrée au clavier pendant l'envoi du justificatif : on attend sa fin.
    if (proofUploading) return;
    setError("");
    setMissingFields([]);
    const payload = toPetPayload(formData);
    setIsSaving(true);

    try {
      if (!owner) return;
      const outcome = await submitPetForm({
        ownerId: owner.id,
        readSessionUserId: readSession,
        missingFields: () =>
          getPetProfileCompletion(payload, { requireBirthDateProof: birthDateProofRequired }).missingFields.map((field) => field.label),
        send: () =>
          fetch(`/api/pets/${petId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }),
      });
      if (outcome.kind === "session") {
        showSessionLost();
        return;
      }
      if (outcome.kind === "unknown") {
        setError("Erreur sauvegarde");
        return;
      }
      if (outcome.kind === "incomplete") {
        // Profil incomplet (après la session) : message écrit dans la langue de la page.
        const completion = getPetProfileCompletion(payload, { requireBirthDateProof: birthDateProofRequired });
        setMissingFields(completion.missingFields);
        return;
      }

      const response = outcome.result;
      // Session refusée par le serveur (révoquée entre-temps) : T2, pas « Non authentifié ».
      if (response.status === 401) {
        showSessionLost();
        return;
      }

      if (!response.ok) {
        const data = await response.json();
        // Justificatif non enregistré : on le retire pour que le bouton « Ajouter le justificatif » revienne.
        if (data.code === BIRTH_DATE_PROOF_NOT_SAVED) setFormData(withoutBirthDateProof);
        setError(data.error || "Erreur sauvegarde");
        return;
      }

      router.push("/pets");
      router.refresh();
    } catch {
      setError("Erreur sauvegarde");
    } finally {
      setIsSaving(false);
    }
  };

  if (unavailable) return <PetProfileUnavailable />;
  // Cas A et B : rien du formulaire avant la session et la fiche.
  if (!owner) return <PetFormLoading />;

  return (
    <div className="min-h-screen bg-[#FDFbf7] pb-24">

      <main className="container mx-auto max-w-5xl px-4 pt-28 sm:px-6 md:pt-32">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <Link href="/pets" className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-gray-600 hover:text-orange-700">
              <ArrowLeft className="h-4 w-4" />
              Retour aux animaux
            </Link>
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-3xl font-extrabold text-gray-950 md:text-5xl"
              data-no-translate
            >
              {formatPetEditTitle(formData.name, locale)}
            </motion.h1>
            <p className="mt-2 max-w-2xl text-base text-gray-600 md:text-lg">
              Complétez tous les champs marqués d’un * pour pouvoir effectuer une réservation.
            </p>
          </div>

          <Link
            href={`/pets/${petId}/health`}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-800 shadow-sm hover:border-orange-200 hover:text-orange-700"
          >
            Carnet santé
          </Link>
        </div>

        {(error || missingFields.length > 0) && (
          <div role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
            {missingFields.length > 0 ? <span data-no-translate>{formatIncompletePetProfile(missingFields, locale)}</span> : error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <PetProfileForm
            formData={formData}
            setFormData={setFormData}
            uploadButtonLabel="Modifier la photo"
            birthDateVerified={birthDateVerified}
            birthDateProofRequired={birthDateProofRequired}
            petId={petId}
            onUploadError={handleUploadError}
            onProofUploadingChange={setProofUploading}
          />

          {sessionLost && <SessionLostNotice noticeRef={noticeRef} />}

          <div className={cn("sticky z-10 grid gap-3 rounded-lg border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:grid-cols-2", STICKY_ACTIONS_BOTTOM)}>
            <Button type="button" variant="outline" onClick={() => router.push("/pets")} className="h-12 rounded-md border-gray-300">
              Annuler
            </Button>
            <Button type="submit" disabled={isPetProfileSaveBlocked({ saving: isSaving, proofUploading })} className="h-12 rounded-md bg-gray-950 text-white hover:bg-orange-800">
              {isSaving ? "Sauvegarde..." : "Enregistrer"}
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
