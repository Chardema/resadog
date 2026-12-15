"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatIncompletePetProfile } from "@/lib/pet-profile-form-i18n";
import { motion } from "framer-motion";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STICKY_ACTIONS_BOTTOM } from "@/components/layout/sticky-actions";
import { cn } from "@/lib/utils";
import { safeSitePath } from "@/lib/safe-path";
import { getPetProfileCompletion, isPetBirthDateProofRequired } from "@/lib/pets";
import { PetFormLoading, SessionLostNotice } from "@/components/pets/PetFormStates";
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

function NewPetContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = safeSitePath(searchParams.get("returnTo"), "/pets");
  const { owner, sessionLost, noticeRef, readSession, showSessionLost, handleUploadError } = usePetFormSession({ formReady: true });
  const [isLoading, setIsLoading] = useState(false);
  const [proofUploading, setProofUploading] = useState(false);
  const [error, setError] = useState("");
  // Profil incomplet : message écrit dans la langue de la page.
  const [missingFields, setMissingFields] = useState<ReturnType<typeof getPetProfileCompletion>["missingFields"]>([]);
  const { locale } = useLanguage();
  const [formData, setFormData] = useState<PetFormData>(emptyPetFormData);
  // Rôle du compte au premier affichage : la règle ne change pas si la session se perd.
  const birthDateProofRequired = isPetBirthDateProofRequired(owner?.role);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // Entrée au clavier pendant l'envoi du justificatif : on attend sa fin.
    if (proofUploading) return;
    setError("");
    setMissingFields([]);
    const payload = toPetPayload(formData);
    setIsLoading(true);

    try {
      if (!owner) return;
      const outcome = await submitPetForm({
        ownerId: owner.id,
        readSessionUserId: readSession,
        missingFields: () =>
          getPetProfileCompletion(payload, { requireBirthDateProof: birthDateProofRequired }).missingFields.map((field) => field.label),
        send: () =>
          fetch("/api/pets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }),
      });
      if (outcome.kind === "session") {
        showSessionLost();
        return;
      }
      if (outcome.kind === "unknown") {
        setError("Une erreur est survenue lors de l'ajout");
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

      const data = await response.json();

      if (!response.ok) {
        // Justificatif non enregistré : on le retire pour que le bouton « Ajouter le justificatif » revienne.
        if (data.code === BIRTH_DATE_PROOF_NOT_SAVED) setFormData(withoutBirthDateProof);
        setError(data.error || "Une erreur est survenue");
        return;
      }

      router.push(returnTo);
      router.refresh();
    } catch {
      setError("Une erreur est survenue lors de l'ajout");
    } finally {
      setIsLoading(false);
    }
  };

  // Cas A et B : rien du formulaire avant la vérification de session.
  if (!owner) return <PetFormLoading />;

  return (
    <div className="min-h-screen bg-[#FDFbf7] pb-24">

      <main className="container mx-auto max-w-5xl px-4 pt-28 sm:px-6 md:pt-32">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <Link href={returnTo} className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-gray-600 hover:text-orange-700">
              <ArrowLeft className="h-4 w-4" />
              {returnTo === "/booking" ? "Retour à ma simulation" : "Retour aux animaux"}
            </Link>
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-3xl font-extrabold text-gray-950 md:text-5xl"
            >
              Nouveau compagnon
            </motion.h1>
            <p className="mt-2 max-w-2xl text-base text-gray-600 md:text-lg">
              Tous les champs marqués d’un * sont nécessaires avant de pouvoir réserver.
            </p>
          </div>

          <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900">
            <p className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-4 w-4" />
              Utile pour les réservations
            </p>
            <p className="mt-1 text-orange-800">Le profil doit être complété à 100 % pour accéder aux réservations.</p>
          </div>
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
            uploadButtonLabel="Ajouter une photo"
            birthDateProofRequired={birthDateProofRequired}
            onUploadError={handleUploadError}
            onProofUploadingChange={setProofUploading}
          />

          {sessionLost && <SessionLostNotice noticeRef={noticeRef} />}

          <div className={cn("sticky z-10 grid gap-3 rounded-lg border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:grid-cols-2", STICKY_ACTIONS_BOTTOM)}>
            <Button type="button" variant="outline" onClick={() => router.push(returnTo)} className="h-12 rounded-md border-gray-300">
              Annuler
            </Button>
            <Button type="submit" disabled={isPetProfileSaveBlocked({ saving: isLoading, proofUploading })} className="h-12 rounded-md bg-gray-950 text-white hover:bg-orange-800">
              {isLoading ? "Création..." : "Créer le profil"}
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}

export default function NewPetPage() {
  return (
    <Suspense fallback={<PetFormLoading />}>
      <NewPetContent />
    </Suspense>
  );
}
