"use client";

import { useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import Image from "next/image";
import { UploadButton } from "@uploadthing/react";
import {
  BadgeCheck,
  CalendarDays,
  Camera,
  Cat,
  CheckCircle2,
  Dog,
  FileText,
  HeartPulse,
  Loader2,
  Mars,
  PawPrint,
  Phone,
  Scale,
  ShieldCheck,
  Stethoscope,
  Syringe,
  Venus,
  X,
  type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OurFileRouter } from "@/app/api/uploadthing/core";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { isProductionDeployment } from "@/lib/runtime-env";
import {
  BIRTH_DATE_PROOF_MAX_BYTES,
  BIRTH_DATE_PROOF_UPLOAD_PATH,
  getBirthDateProofPath,
  getOwnerReadableBirthDateProofKey,
} from "@/lib/pet-birth-date-proof";

// Filtre du sélecteur de fichiers seulement : la route revérifie taille et octets.
const BIRTH_DATE_PROOF_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf";
// Texte validé de l'ancien bouton UploadThing, inchangé. Traduit à l'affichage
// par les catalogues écrits à la main (i18n.en.ts, i18n.es.ts, i18n.de.ts).
const BIRTH_DATE_PROOF_HINT = "Image ou PDF · 4 Mo maximum";

export type PetFormData = {
  name: string;
  species: "DOG" | "CAT";
  breed: string;
  birthDate: string;
  // Ancienne adresse du justificatif (fichiers envoyés avant la clé) : lue
  // seulement pour savoir qu'un justificatif existe et d'où vient la clé,
  // jamais affichée.
  birthDateProofUrl: string;
  // Clé du justificatif privé (enregistrée ou nouvel envoi) et jeton rendu
  // par le serveur à la fin d'un nouvel envoi.
  birthDateProofKey: string;
  birthDateProofToken: string;
  weight: string;
  gender: "MALE" | "FEMALE" | "UNKNOWN";
  spayedNeutered: boolean | null;
  imageUrl: string;
  medicalInfo: string;
  behaviorNotes: string;
  feedingSchedule: string;
  medications: string;
  vetInfo: string;
  emergencyContact: string;
};

/** Code renvoyé par l’API quand le justificatif n’a pas pu être enregistré : le formulaire le retire pour qu’il soit ajouté à nouveau. */
export const BIRTH_DATE_PROOF_NOT_SAVED = "BIRTH_DATE_PROOF_NOT_SAVED";

export function withoutBirthDateProof(formData: PetFormData): PetFormData {
  return { ...formData, birthDateProofUrl: "", birthDateProofKey: "", birthDateProofToken: "" };
}

export const emptyPetFormData: PetFormData = {
  name: "",
  species: "DOG",
  breed: "",
  birthDate: "",
  birthDateProofUrl: "",
  birthDateProofKey: "",
  birthDateProofToken: "",
  weight: "",
  gender: "UNKNOWN",
  spayedNeutered: null,
  imageUrl: "",
  medicalInfo: "",
  behaviorNotes: "",
  feedingSchedule: "",
  medications: "",
  vetInfo: "",
  emergencyContact: "",
};

export function toPetPayload(formData: PetFormData) {
  const parsedWeight = Number.parseFloat(formData.weight);
  const weight = Number.isNaN(parsedWeight) ? undefined : parsedWeight;
  const { birthDateProofKey, birthDateProofToken, ...rest } = formData;
  // Clé (avec le jeton si nouvel envoi) ; ancien justificatif sans clé gardé :
  // rien envoyé ; aucun justificatif : clé vide. birthDateProofUrl reste dans
  // l'objet pour le calcul de complétude, le serveur l'ignore.
  const proof = birthDateProofKey
    ? { birthDateProofKey, ...(birthDateProofToken ? { birthDateProofToken } : {}) }
    : formData.birthDateProofUrl
      ? {}
      : { birthDateProofKey: "" };

  return {
    ...rest,
    ...proof,
    weight,
  };
}

type PetProfileFormProps = {
  formData: PetFormData;
  setFormData: Dispatch<SetStateAction<PetFormData>>;
  uploadButtonLabel: string;
  birthDateVerified?: boolean;
  birthDateProofRequired?: boolean;
  /** Animal déjà enregistré : le justificatif se lit par sa route. */
  petId?: string;
  /** Envoi de fichier raté (message de l'alerte habituelle). Par défaut : alert(). */
  onUploadError?: (message: string) => void;
  /** Envoi du justificatif en cours : la page bloque « Enregistrer » jusqu'à la fin. */
  onProofUploadingChange?: (uploading: boolean) => void;
};

/**
 * « Enregistrer » reste bloqué pendant la sauvegarde et tant que le
 * justificatif part : sinon la fiche s'enregistre sans lui.
 */
export function isPetProfileSaveBlocked({ saving, proofUploading }: { saving: boolean; proofUploading: boolean }): boolean {
  return saving || proofUploading;
}

export function PetProfileForm({
  formData,
  setFormData,
  uploadButtonLabel,
  birthDateVerified = false,
  birthDateProofRequired = true,
  petId,
  onUploadError = (message) => alert(message),
  onProofUploadingChange,
}: PetProfileFormProps) {
  const birthDateLocked = birthDateVerified && birthDateProofRequired;
  const hasProof = Boolean(formData.birthDateProofKey || formData.birthDateProofUrl);
  // Lien vers la route de lecture seulement pour une clé enregistrée par
  // l'envoi privé (pas un envoi en cours, pas un ancien fichier : celui-ci
  // n'est lisible que par l'équipe, voir getOwnerReadableBirthDateProofKey).
  const savedProofHref = petId && !formData.birthDateProofToken && getOwnerReadableBirthDateProofKey(formData)
    ? getBirthDateProofPath(petId)
    : null;
  // alert() : boîte du navigateur, hors de portée du traducteur de la page.
  const { t } = useLanguage();
  // Hors production, le middleware UploadThing refuse tout envoi : on masque
  // les boutons, le profil s'enregistre sans photo ni justificatif.
  const uploadsEnabled = isProductionDeployment();
  const proofInputRef = useRef<HTMLInputElement>(null);
  const [proofUploading, setProofUploadingState] = useState(false);
  const setProofUploading = (uploading: boolean) => {
    setProofUploadingState(uploading);
    onProofUploadingChange?.(uploading);
  };
  // Justificatif : envoi au bucket privé par la route serveur, qui vérifie
  // session, taille et type. Clé et jeton seulement en retour : le fichier
  // est privé, aucune adresse.
  const uploadBirthDateProof = async (file: File) => {
    const fail = () => onUploadError(t("Erreur lors de l’envoi du justificatif"));
    if (file.size > BIRTH_DATE_PROOF_MAX_BYTES) {
      fail();
      return;
    }
    setProofUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(BIRTH_DATE_PROOF_UPLOAD_PATH, { method: "POST", body });
      const uploaded = response.ok ? ((await response.json()) as { key?: unknown; proofToken?: unknown }) : null;
      if (typeof uploaded?.key !== "string" || typeof uploaded.proofToken !== "string") {
        fail();
        return;
      }
      const { key, proofToken } = uploaded;
      setFormData((prev) => ({
        ...prev,
        birthDateProofUrl: "",
        birthDateProofKey: key,
        birthDateProofToken: proofToken,
      }));
    } catch {
      fail();
    } finally {
      setProofUploading(false);
    }
  };
  const updateField = <K extends keyof PetFormData>(field: K, value: PetFormData[K]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
        <StepTitle number="1" title="Type d'animal" />
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <SpeciesButton
            active={formData.species === "DOG"}
            label="Chien"
            icon={Dog}
            onClick={() => updateField("species", "DOG")}
          />
          <SpeciesButton
            active={formData.species === "CAT"}
            label="Chat"
            icon={Cat}
            onClick={() => updateField("species", "CAT")}
          />
        </div>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
        <StepTitle number="2" title="Identité" />

        <div className="mt-5 grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <div className="rounded-lg border border-gray-100 bg-gray-50 p-4">
            <div className="relative mx-auto flex h-36 w-36 items-center justify-center overflow-hidden rounded-full border border-dashed border-gray-300 bg-white text-gray-300">
              {formData.imageUrl ? (
                <Image src={formData.imageUrl} alt="" fill sizes="144px" className="object-cover" />
              ) : (
                <Camera className="h-10 w-10" />
              )}
            </div>

            <div className="mt-4 space-y-2">
              {uploadsEnabled ? (
                <UploadButton<OurFileRouter, "petImage">
                  endpoint="petImage"
                  onClientUploadComplete={(res) => res?.[0] && updateField("imageUrl", res[0].url)}
                  onUploadError={() => onUploadError(t("Erreur upload"))}
                  appearance={{
                    container: "w-full",
                    button: "w-full rounded-md bg-gray-950 px-4 py-2 text-sm font-bold text-white after:bg-orange-800 hover:bg-orange-800",
                    allowedContent: "text-xs text-gray-500",
                  }}
                  content={{
                    button: uploadButtonLabel,
                    allowedContent: "Image JPG, PNG ou WebP",
                  }}
                />
              ) : (
                <UploadsDisabledNotice />
              )}
              {formData.imageUrl && (
                <button
                  type="button"
                  onClick={() => updateField("imageUrl", "")}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-bold text-gray-700 hover:border-red-200 hover:text-red-700"
                >
                  <X className="h-4 w-4" />
                  Retirer la photo
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field className="md:col-span-2" label="Son petit nom" required>
              <Input
                placeholder="Ex : Rex, Luna..."
                className="h-12 rounded-md border-gray-200 bg-gray-50 text-base focus:border-orange-500 focus:ring-orange-500"
                value={formData.name}
                onChange={(event) => updateField("name", event.target.value)}
                required
              />
            </Field>

            <Field label="Race" required>
              <Input
                placeholder={formData.species === "DOG" ? "Golden Retriever" : "Siamois"}
                className="h-12 rounded-md border-gray-200 bg-gray-50 text-base"
                value={formData.breed}
                onChange={(event) => updateField("breed", event.target.value)}
                required
              />
            </Field>

            <Field label="Sexe" required>
              <div className="grid grid-cols-2 gap-2">
                <GenderButton
                  active={formData.gender === "MALE"}
                  label="Mâle"
                  icon={Mars}
                  onClick={() => updateField("gender", "MALE")}
                />
                <GenderButton
                  active={formData.gender === "FEMALE"}
                  label="Femelle"
                  icon={Venus}
                  onClick={() => updateField("gender", "FEMALE")}
                />
              </div>
              {formData.gender === "UNKNOWN" && (
                <p className="mt-2 text-xs font-semibold text-amber-700">Choisissez mâle ou femelle.</p>
              )}
            </Field>

            <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
              <div className="mb-3 flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-orange-600" />
                <Label className="font-bold text-gray-800">Date de naissance <span className="text-orange-600">*</span></Label>
              </div>
              <Input
                type="date"
                min={`${new Date().getFullYear() - 30}-01-01`}
                max={new Date().toISOString().split("T")[0]}
                className="h-12 rounded-md border-gray-200 bg-white text-base"
                value={formData.birthDate}
                onChange={(event) => updateField("birthDate", event.target.value)}
                disabled={birthDateLocked}
                required
              />
              <p className={`mt-2 text-xs ${birthDateLocked ? "font-semibold text-emerald-700" : "text-gray-500"}`}>
                {birthDateLocked
                  ? "Date vérifiée par l’équipe et désormais verrouillée."
                  : "L’âge sera calculé automatiquement. Pour un chien de moins d’un an, le supplément chiot concerne uniquement la garderie et l’hébergement."}
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
              <div className="mb-3 flex items-center gap-2">
                <Scale className="h-4 w-4 text-orange-600" />
                <Label className="font-bold text-gray-800">Poids <span className="text-orange-600">*</span></Label>
              </div>
              <div className="relative">
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0.1"
                  placeholder="Ex : 12.5"
                  step="0.1"
                  className="h-12 rounded-md border-gray-200 bg-white pr-12 text-base"
                  value={formData.weight}
                  onChange={(event) => updateField("weight", event.target.value)}
                  required
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-gray-400">
                  kg
                </span>
              </div>
              <p className="mt-2 text-xs text-gray-500">Même une estimation aide à adapter la prestation.</p>
            </div>

            <div className="md:col-span-2 flex min-h-14 flex-col gap-4 rounded-lg border border-gray-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-md bg-orange-100 text-orange-700">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-bold text-gray-900">Stérilisé / castré <span className="text-orange-600">*</span></span>
                  <span className="block text-xs text-gray-500">Choisissez une réponse, même si la réponse est non.</span>
                </span>
              </span>
              <div className="grid min-w-40 grid-cols-2 gap-2">
                <ChoiceButton
                  active={formData.spayedNeutered === true}
                  label="Oui"
                  onClick={() => updateField("spayedNeutered", true)}
                />
                <ChoiceButton
                  active={formData.spayedNeutered === false}
                  label="Non"
                  onClick={() => updateField("spayedNeutered", false)}
                />
              </div>
            </div>

            {birthDateProofRequired ? (
              <div className="md:col-span-2 rounded-lg border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-amber-700">
                    {birthDateVerified ? <BadgeCheck className="h-5 w-5 text-emerald-600" /> : <FileText className="h-5 w-5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-gray-900">
                      Justificatif de date de naissance <span className="text-orange-600">*</span>
                    </p>
                    <p className="mt-1 text-xs leading-5 text-gray-600">
                      Carnet de santé, passeport ou certificat vétérinaire. Masquez l’adresse et les autres données personnelles inutiles.
                    </p>

                    {hasProof ? (
                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        {savedProofHref ? (
                          <a
                            href={savedProofHref}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-md border border-amber-200 bg-white px-3 py-2 text-sm font-bold text-amber-900 hover:bg-amber-100"
                          >
                            <FileText className="h-4 w-4" />
                            Voir le justificatif
                          </a>
                        ) : (
                          <p className="inline-flex min-h-10 flex-1 items-center gap-2 text-sm font-semibold text-emerald-800">
                            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" />
                            Justificatif ajouté
                          </p>
                        )}
                        {!birthDateVerified && (
                          <button
                            type="button"
                            onClick={() => setFormData(withoutBirthDateProof)}
                            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-red-200 bg-white px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50"
                          >
                            <X className="h-4 w-4" />
                            Remplacer
                          </button>
                        )}
                      </div>
                    ) : !uploadsEnabled ? (
                      <div className="mt-3">
                        <UploadsDisabledNotice />
                      </div>
                    ) : (
                      <div className="mt-3 flex w-full flex-col items-center gap-1">
                        <input
                          ref={proofInputRef}
                          type="file"
                          accept={BIRTH_DATE_PROOF_ACCEPT}
                          className="sr-only"
                          tabIndex={-1}
                          aria-hidden="true"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            // Même fichier choisi à nouveau après un échec : l'événement doit repartir.
                            event.target.value = "";
                            if (file) void uploadBirthDateProof(file);
                          }}
                        />
                        <button
                          type="button"
                          disabled={proofUploading}
                          aria-busy={proofUploading}
                          onClick={() => proofInputRef.current?.click()}
                          className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-amber-700 px-4 py-2 text-sm font-bold text-white hover:bg-amber-800 disabled:cursor-wait disabled:bg-amber-800"
                        >
                          {/* Place de la roue réservée des deux côtés : le libellé reste centré et ne bouge pas quand elle apparaît. */}
                          <span className="relative inline-flex items-center px-6">
                            {proofUploading && <Loader2 aria-hidden="true" className="absolute left-0 h-4 w-4 animate-spin" />}
                            Ajouter le justificatif
                          </span>
                        </button>
                        <p className="text-xs text-gray-500">{BIRTH_DATE_PROOF_HINT}</p>
                      </div>
                    )}

                    {!birthDateVerified && hasProof && (
                      <p className="mt-2 text-xs font-semibold text-amber-800">En attente de vérification par l’équipe.</p>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
        <StepTitle number="3" title="Santé & habitudes" />

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <TextAreaField
            label="Maladies et informations médicales"
            icon={HeartPulse}
            placeholder="Allergies, maladies chroniques… Écrivez « Aucune connue » si nécessaire."
            value={formData.medicalInfo}
            onChange={(value) => updateField("medicalInfo", value)}
            required
          />
          <TextAreaField
            label="Médicaments"
            icon={Syringe}
            placeholder="Traitements, doses, horaires… Écrivez « Aucun » si nécessaire."
            value={formData.medications}
            onChange={(value) => updateField("medications", value)}
            required
          />
          <TextAreaField
            label="Comportement"
            icon={PawPrint}
            placeholder="Entente avec les animaux, enfants, peurs, habitudes..."
            value={formData.behaviorNotes}
            onChange={(value) => updateField("behaviorNotes", value)}
            required
          />
          <TextAreaField
            label="Repas"
            icon={Scale}
            placeholder="Quantité, fréquence, croquettes, pâtée..."
            value={formData.feedingSchedule}
            onChange={(value) => updateField("feedingSchedule", value)}
            required
          />
          <TextAreaField
            label="Vétérinaire"
            icon={Stethoscope}
            placeholder="Nom, clinique, téléphone"
            value={formData.vetInfo}
            onChange={(value) => updateField("vetInfo", value)}
            required
          />
          <TextAreaField
            label="Contact d'urgence"
            icon={Phone}
            placeholder="Personne à contacter en cas d'urgence"
            value={formData.emergencyContact}
            onChange={(value) => updateField("emergencyContact", value)}
            required
          />
        </div>
      </section>
    </div>
  );
}

function UploadsDisabledNotice() {
  return (
    <p
      role="status"
      className="rounded-md border border-dashed border-gray-300 bg-white px-3 py-2 text-center text-xs font-semibold text-gray-600"
    >
      Téléversement désactivé sur les environnements de test
    </p>
  );
}

function StepTitle({ number, title }: { number: string; title: string }) {
  return (
    <h2 className="flex items-center gap-3 text-lg font-extrabold text-gray-950">
      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-orange-100 text-sm font-extrabold text-orange-700">
        {number}
      </span>
      {title}
    </h2>
  );
}

function SpeciesButton({
  active,
  label,
  icon: Icon,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-24 items-center justify-center gap-4 rounded-lg border p-4 text-left transition ${
        active
          ? "border-orange-500 bg-orange-50 text-orange-800 shadow-sm"
          : "border-gray-200 bg-white text-gray-700 hover:border-orange-200"
      }`}
    >
      <Icon className="h-8 w-8" />
      <span className="text-lg font-extrabold">{label}</span>
    </button>
  );
}

function Field({
  label,
  required,
  className = "",
  children,
}: {
  label: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <Label className="mb-2 block font-bold text-gray-800">
        {label} {required && <span className="text-orange-600">*</span>}
      </Label>
      {children}
    </div>
  );
}

function GenderButton({
  active,
  label,
  icon: Icon,
  onClick,
}: {
  active: boolean;
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-12 min-w-0 items-center justify-center gap-1 rounded-md border px-2 text-sm font-bold transition ${
        active
          ? "border-orange-500 bg-orange-50 text-orange-800"
          : "border-gray-200 bg-gray-50 text-gray-600 hover:border-orange-200"
      }`}
    >
      {Icon && <Icon className="h-4 w-4" />}
      <span className="truncate">{label}</span>
    </button>
  );
}

function ChoiceButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`h-11 rounded-md border px-4 text-sm font-bold transition ${
        active
          ? "border-orange-500 bg-orange-50 text-orange-800"
          : "border-gray-200 bg-gray-50 text-gray-600 hover:border-orange-200"
      }`}
    >
      {label}
    </button>
  );
}

function TextAreaField({
  label,
  icon: Icon,
  placeholder,
  value,
  onChange,
  required = false,
}: {
  label: string;
  icon: LucideIcon;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div>
      <Label className="mb-2 flex items-center gap-2 font-bold text-gray-800">
        <Icon className="h-4 w-4 text-orange-600" />
        {label} {required && <span className="text-orange-600">*</span>}
      </Label>
      <textarea
        className="min-h-28 w-full resize-none rounded-md border border-gray-200 bg-gray-50 p-3 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
      />
    </div>
  );
}
