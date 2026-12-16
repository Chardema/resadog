import type { Locale } from "@/lib/i18n-core";
import type { RequiredPetProfileField } from "@/lib/pets";

// Fiche de l'animal (/pets/new, /pets/[id]/edit) : phrases écrites
// directement dans la langue de la page, puis affichées en data-no-translate.
// Le traducteur du DOM traduisait « Modifier » et le nom à part (« Bearbeiten
// Mimi ») et ne trouvait aucune clé pour « Profil incomplet : … » assemblé en
// français. DE : relecteur d'allemand ; EN et ES : à relire par Design.

const EDIT_TITLE: Record<Locale, { named: string; unnamed: string }> = {
  fr: { named: "Modifier {name}", unnamed: "Modifier l'animal" },
  en: { named: "Edit {name}", unnamed: "Edit pet" },
  es: { named: "Editar a {name}", unnamed: "Editar mascota" },
  de: { named: "{name} bearbeiten", unnamed: "Tier bearbeiten" },
};

// Titre de la page d'édition : « Modifier Mimi », « Mimi bearbeiten ». Le nom
// saisi par le client n'est jamais traduit.
export function formatPetEditTitle(name: string, locale: Locale) {
  const title = EDIT_TITLE[locale];
  const petName = name.trim();
  return petName ? title.named.replace("{name}", () => petName) : title.unnamed;
}

type IncompleteProfileText = {
  prefix: string;
  labels: Record<RequiredPetProfileField, string>;
};

// Le français reprend les libellés de src/lib/pets.ts (field.label) ; EN et
// ES reprennent ceux du formulaire dans ces langues.
const INCOMPLETE_PROFILE: Record<Exclude<Locale, "fr">, IncompleteProfileText> = {
  en: {
    prefix: "Incomplete profile: ",
    labels: {
      name: "name",
      breed: "breed",
      birthDate: "date of birth",
      birthDateProofUrl: "proof of date of birth",
      weight: "weight",
      gender: "sex",
      spayedNeutered: "spayed/neutered status",
      medicalInfo: "diseases and medical information",
      medications: "medication",
      behaviorNotes: "behavior",
      feedingSchedule: "feeding",
      vetInfo: "vet",
      emergencyContact: "emergency contact",
    },
  },
  es: {
    prefix: "Perfil incompleto: ",
    labels: {
      name: "nombre",
      breed: "raza",
      birthDate: "fecha de nacimiento",
      birthDateProofUrl: "justificante de fecha de nacimiento",
      weight: "peso",
      gender: "sexo",
      spayedNeutered: "esterilizado/castrado",
      medicalInfo: "enfermedades e información médica",
      medications: "medicamentos",
      behaviorNotes: "comportamiento",
      feedingSchedule: "alimentación",
      vetInfo: "veterinario",
      emergencyContact: "contacto de emergencia",
    },
  },
  de: {
    prefix: "Unvollständiges Profil: ",
    labels: {
      name: "Name",
      breed: "Rasse",
      birthDate: "Geburtsdatum",
      birthDateProofUrl: "Nachweis des Geburtsdatums",
      weight: "Gewicht",
      gender: "Geschlecht",
      spayedNeutered: "Angabe kastriert/sterilisiert",
      medicalInfo: "Krankheiten und medizinische Angaben",
      medications: "Medikamente",
      behaviorNotes: "Verhalten",
      feedingSchedule: "Fütterung",
      vetInfo: "Tierarzt",
      emergencyContact: "Notfallkontakt",
    },
  },
};

// Message d'un profil incomplet (getPetProfileCompletion().missingFields) :
// « Profil incomplet : nom, race. », « Unvollständiges Profil: Name, Rasse. ».
export function formatIncompletePetProfile(
  missingFields: ReadonlyArray<{ key: RequiredPetProfileField; label: string }>,
  locale: Locale,
) {
  if (locale === "fr") return `Profil incomplet : ${missingFields.map((field) => field.label).join(", ")}.`;
  const text = INCOMPLETE_PROFILE[locale];
  return `${text.prefix}${missingFields.map((field) => text.labels[field.key]).join(", ")}.`;
}
