import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { getPetProfileCompletion } from "@/lib/pets";
import { formatIncompletePetProfile, formatPetEditTitle } from "@/lib/pet-profile-form-i18n";

// Fiche de l'animal (/pets/new, /pets/[id]/edit, PetProfileForm) : liste du
// relecteur d'allemand (relecture 3, 7/12/2026). Clé = texte français exact
// du code ; « … » précédé d'une espace insécable.

const NBSP = " ";
const readSource = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const de = (value: string) => translateFrenchText(value, "de");

const FORM = "src/components/pets/PetProfileForm.tsx";
const NEW_PAGE = "src/app/(site)/pets/new/page.tsx";
const EDIT_PAGE = "src/app/(site)/pets/[id]/edit/page.tsx";
const PETS = "src/lib/pets.ts";
const API = ["src/app/api/pets/route.ts", "src/app/api/pets/[id]/route.ts"];
const code = [FORM, NEW_PAGE, EDIT_PAGE, PETS, ...API].map(readSource).join("\n");
// Écrans de la fiche seulement (les messages de validation de l'API, hors de
// la liste du relecteur, ne sont pas couverts ici).
const screens = [FORM, NEW_PAGE, EDIT_PAGE, PETS].map(readSource).join("\n");

// [clé française, allemand du relecteur]
const GERMAN: Array<[string, string]> = [
  // A. Faux sens
  ["Son petit nom", "Name"],
  ["Race", "Rasse"],
  ["race", "Rasse"],
  ["Sexe", "Geschlecht"],
  ["Identité", "Angaben zum Tier"],
  ["Médicaments", "Medikamente"],
  ["médicaments", "Medikamente"],
  ["Repas", "Fütterung"],
  ["Quantité, fréquence, croquettes, pâtée...", `Menge, Häufigkeit, Trockenfutter, Nassfutter${NBSP}…`],
  ["Même une estimation aide à adapter la prestation.", "Auch ein Schätzwert hilft, die Betreuung anzupassen."],
  ["Entente avec les animaux, enfants, peurs, habitudes...", `Verträglichkeit mit Tieren und Kindern, Ängste, Gewohnheiten${NBSP}…`],
  ["Ajouter le justificatif", "Nachweis hinzufügen"],
  ["Voir le justificatif", "Nachweis ansehen"],
  ["Carnet santé", "Gesundheitsakte"],
  ["Création...", `Wird erstellt${NBSP}…`],
  ["Erreur sauvegarde", "Fehler beim Speichern"],
  ["statut stérilisé/castré", "Angabe kastriert/sterilisiert"],
  [
    "Carnet de santé, passeport ou certificat vétérinaire. Masquez l’adresse et les autres données personnelles inutiles.",
    "Impfpass, EU-Heimtierausweis oder tierärztliche Bescheinigung. Bitte schwärzen Sie die Adresse und andere nicht benötigte persönliche Daten.",
  ],
  // B. Naturel et cohérence
  ["Maladies et informations médicales", "Krankheiten und medizinische Angaben"],
  ["maladies et informations médicales", "Krankheiten und medizinische Angaben"],
  [
    "Allergies, maladies chroniques… Écrivez « Aucune connue » si nécessaire.",
    `Allergien, chronische Erkrankungen${NBSP}… Falls nichts bekannt ist, schreiben Sie „Keine bekannt“.`,
  ],
  [
    "Traitements, doses, horaires… Écrivez « Aucun » si nécessaire.",
    `Behandlungen, Dosierung, Uhrzeiten${NBSP}… Falls es keine gibt, schreiben Sie „Keine“.`,
  ],
  ["Nom, clinique, téléphone", "Name, Praxis, Telefon"],
  ["Stérilisé / castré", "Kastriert / sterilisiert"],
  ["Choisissez une réponse, même si la réponse est non.", "Bitte wählen Sie eine Antwort, auch wenn sie „Nein“ lautet."],
  ["Date vérifiée par l’équipe et désormais verrouillée.", "Das Datum wurde vom Team geprüft und kann nicht mehr geändert werden."],
  ["En attente de vérification par l’équipe.", "Wird noch vom Team geprüft."],
  ["Erreur lors de l’envoi du justificatif", "Fehler beim Hochladen des Nachweises"],
  ["Ajouter une photo", "Foto hinzufügen"],
  ["Modifier la photo", "Foto ändern"],
  ["Retour à ma simulation", "Zurück zu meiner Preisberechnung"],
  ["Le profil doit être complété à 100 % pour accéder aux réservations.", `Zum Buchen muss das Profil zu 100${NBSP}% ausgefüllt sein.`],
  ["Ce profil est lié à une réservation et doit être conservé dans l'historique.", "Dieses Profil gehört zu einer Buchung und bleibt deshalb im Verlauf gespeichert."],
  // C. Clés absentes du dictionnaire
  ["sexe", "Geschlecht"],
  ["comportement", "Verhalten"],
  ["repas", "Fütterung"],
  ["contact d’urgence", "Notfallkontakt"],
  ["Image JPG, PNG ou WebP", "JPG-, PNG- oder WebP-Bild"],
  ["Image ou PDF · 4 Mo maximum", `Bild oder PDF · maximal 4${NBSP}MB`],
  ["Siamois", "Siamkatze"],
  ["Le justificatif de naissance est requis", "Bitte fügen Sie einen Nachweis des Geburtsdatums hinzu."],
  // Validation 7/12/2026 : alerte de la photo et messages de l'API
  ["Erreur upload", "Fehler beim Hochladen des Fotos"],
  ["Les informations sur les repas sont requises", "Bitte machen Sie Angaben zur Fütterung."],
  ["Un contact d'urgence est requis", "Bitte geben Sie einen Notfallkontakt an."],
  ["La race est requise", "Bitte geben Sie die Rasse an."],
  ["Indiquez si l'animal est stérilisé ou castré", "Bitte geben Sie an, ob das Tier kastriert oder sterilisiert ist."],
  ["Le sexe est requis", "Bitte wählen Sie das Geschlecht."],
  // Déjà bons dans le catalogue généré, doublés à la main
  ["Type d'animal", "Tierart"],
  ["Mâle", "Männlich"],
  ["Femelle", "Weiblich"],
  ["Date de naissance", "Geburtsdatum"],
  ["Poids", "Gewicht"],
  ["Santé & habitudes", "Gesundheit & Gewohnheiten"],
  ["Comportement", "Verhalten"],
  ["Vétérinaire", "Tierarzt"],
  ["Contact d'urgence", "Notfallkontakt"],
  ["Personne à contacter en cas d'urgence", "Ansprechpartner im Notfall"],
  ["Justificatif de date de naissance", "Nachweis des Geburtsdatums"],
  ["Remplacer", "Ersetzen"],
  ["Retirer la photo", "Foto entfernen"],
  ["Oui", "Ja"],
  ["Enregistrer", "Speichern"],
  ["Créer le profil", "Profil erstellen"],
  ["Retour aux animaux", "Zurück zu den Tieren"],
];

// Clé telle qu'écrite dans le code : JSX (« &amp; ») ou chaîne JS.
const inCode = (source: string) =>
  [source, source.replace(/&/g, "&amp;"), JSON.stringify(source), `"${source}"`, `'${source}'`].some((form) => code.includes(form));

describe("fiche de l'animal : allemand du relecteur, clé = texte français du code", () => {
  it.each(GERMAN)("« %s »", (source, german) => {
    expect(inCode(source), `clé absente du code : ${source}`).toBe(true);
    expect(curatedDeCatalogue[source]).toBe(german);
    expect(de(source)).toBe(german);
  });

  it("« z. B. » et « … » : jamais d'espace simple avant « … », toujours une insécable dans « z. B. »", () => {
    for (const [, german] of GERMAN) {
      expect(german).not.toMatch(/ …/);
      expect(german).not.toMatch(/\.\.\./);
      expect(german).not.toMatch(/z\. B\./);
    }
  });

  it("« Nein » et « Wird gespeichert … » restent à la PR #62 (aucune entrée ici)", () => {
    const block = readSource("src/lib/i18n.de.ts");
    const start = block.indexOf("// Fiche de l'animal (/pets/new, /pets/[id]/edit, PetProfileForm");
    const end = block.indexOf('"Retour aux animaux": "Zurück zu den Tieren"', start);
    const fiche = block.slice(start, end);
    expect(start).toBeGreaterThan(0);
    for (const key of ['"Non":', '"Sauvegarde...":', '"Ex : Rex, Luna...":', '"Ex : 12.5":']) expect(fiche).not.toContain(key);
  });
});

describe("fiche de l'animal : anglais et espagnol", () => {
  it.each([
    ["en", "Son petit nom", "Name"],
    ["es", "Son petit nom", "Nombre"],
    ["es", "Race", "Raza"],
    ["es", "race", "raza"],
    ["es", "Même une estimation aide à adapter la prestation.", "Incluso una estimación ayuda a adaptar el servicio."],
    ["en", "Race", "Breed"],
  ] as const)("%s : « %s »", (locale, source, expected) => {
    expect(translateFrenchText(source, locale)).toBe(expected);
  });
});

// Validation EN/ES et Design (7/12/2026) : textes exacts, écrits à la main.
const ENGLISH_SPANISH: Array<["en" | "es", string, string]> = [
  ["en", "Quantité, fréquence, croquettes, pâtée...", "Amount, frequency, dry food, wet food…"],
  ["es", "Quantité, fréquence, croquettes, pâtée...", "Cantidad, frecuencia, pienso, comida húmeda…"],
  ["en", "Entente avec les animaux, enfants, peurs, habitudes...", "How they get on with animals and children, fears, habits…"],
  ["es", "Entente avec les animaux, enfants, peurs, habitudes...", "Convivencia con animales y niños, miedos, costumbres…"],
  ["en", "Siamois", "Siamese"],
  ["es", "Siamois", "Siamés"],
  ["en", "Image JPG, PNG ou WebP", "JPG, PNG or WebP image"],
  ["es", "Image JPG, PNG ou WebP", "Imagen JPG, PNG o WebP"],
  ["en", "Image ou PDF · 4 Mo maximum", "Image or PDF · 4 MB max"],
  ["es", "Image ou PDF · 4 Mo maximum", "Imagen o PDF · máximo 4 MB"],
  ["en", "La race est requise", "Breed is required"],
  ["en", "Un contact d'urgence est requis", "An emergency contact is required"],
  ["es", "Un contact d'urgence est requis", "Se requiere un contacto de emergencia"],
];
// Catalogues EN et ES non exportés : l'entrée écrite à la main est lue dans le fichier.
const curatedFor = { en: readSource("src/lib/i18n.en.ts"), es: readSource("src/lib/i18n.es.ts") };

describe("fiche de l'animal : anglais et espagnol du relecteur, clé = texte français du code", () => {
  it.each(ENGLISH_SPANISH)("%s : « %s »", (locale, source, expected) => {
    expect(inCode(source), `clé absente du code : ${source}`).toBe(true);
    expect(curatedFor[locale]).toContain(`  ${JSON.stringify(source)}: ${JSON.stringify(expected)},\n`);
    expect(translateFrenchText(source, locale)).toBe(expected);
  });
});

const LOCALES: Locale[] = ["fr", "en", "es", "de"];

describe("D1 : titre de la page d'édition, une phrase par langue", () => {
  it.each([
    ["fr", "Modifier Mimi", "Modifier l'animal"],
    ["en", "Edit Mimi", "Edit pet"],
    ["es", "Editar a Mimi", "Editar mascota"],
    ["de", "Mimi bearbeiten", "Tier bearbeiten"],
  ] as const)("%s", (locale, named, unnamed) => {
    expect(formatPetEditTitle("Mimi", locale)).toBe(named);
    expect(formatPetEditTitle("", locale)).toBe(unnamed);
    expect(formatPetEditTitle("  ", locale)).toBe(unnamed);
  });

  it("le nom n'est jamais traduit ni interprété (« Chat », « $& »)", () => {
    expect(formatPetEditTitle("Chat", "de")).toBe("Chat bearbeiten");
    expect(formatPetEditTitle("$&", "en")).toBe("Edit $&");
  });

  it("la page affiche le titre en data-no-translate, plus de « Modifier {formData.name… »", () => {
    const page = readSource(EDIT_PAGE);
    expect(page).toContain("data-no-translate\n            >\n              {formatPetEditTitle(formData.name, locale)}");
    expect(page).not.toContain("Modifier {formData.name");
  });
});

describe("D2 : « Profil incomplet » traduit (préfixe et chaque libellé)", () => {
  const all = getPetProfileCompletion({}, { requireBirthDateProof: true }).missingFields;

  it("13 champs obligatoires", () => {
    expect(all).toHaveLength(13);
  });

  it.each([
    ["fr", `Profil incomplet${NBSP}: nom, race, date de naissance, justificatif de date de naissance, poids, sexe, statut stérilisé/castré, maladies et informations médicales, médicaments, comportement, repas, vétérinaire, contact d’urgence.`],
    ["en", "Incomplete profile: name, breed, date of birth, proof of date of birth, weight, sex, spayed/neutered status, diseases and medical information, medication, behavior, feeding, vet, emergency contact."],
    ["es", "Perfil incompleto: nombre, raza, fecha de nacimiento, justificante de fecha de nacimiento, peso, sexo, esterilizado/castrado, enfermedades e información médica, medicamentos, comportamiento, alimentación, veterinario, contacto de emergencia."],
    ["de", "Unvollständiges Profil: Name, Rasse, Geburtsdatum, Nachweis des Geburtsdatums, Gewicht, Geschlecht, Angabe kastriert/sterilisiert, Krankheiten und medizinische Angaben, Medikamente, Verhalten, Fütterung, Tierarzt, Notfallkontakt."],
  ] as const)("%s", (locale, expected) => {
    expect(formatIncompletePetProfile(all, locale)).toBe(expected);
  });

  it("un seul champ manquant", () => {
    const missing = getPetProfileCompletion({ name: "Mimi", breed: "" }, { requireBirthDateProof: false }).missingFields.slice(0, 1);
    expect(formatIncompletePetProfile(missing, "de")).toBe("Unvollständiges Profil: Rasse.");
    expect(formatIncompletePetProfile(missing, "fr")).toBe(`Profil incomplet${NBSP}: race.`);
  });

  it.each([NEW_PAGE, EDIT_PAGE])("%s : message écrit dans la langue de la page, en data-no-translate", (file) => {
    const page = readSource(file);
    expect(page).not.toContain("`Profil incomplet");
    expect(page).toContain("setMissingFields(completion.missingFields);");
    expect(page).toContain("<span data-no-translate>{formatIncompletePetProfile(missingFields, locale)}</span>");
  });
});

describe("D3 : alert() dans la langue de la page (t(), comme le confirm() du carnet)", () => {
  // Depuis #67, l'erreur passe par onUploadError (session perdue : T2, sinon alert()).
  it("les deux messages d'erreur d'envoi passent par t()", () => {
    const form = readSource(FORM);
    expect(form).toContain('onUploadError={() => onUploadError(t("Erreur upload"))}');
    expect(form).toContain('const fail = () => onUploadError(t("Erreur lors de l’envoi du justificatif"));');
    expect(form).not.toMatch(/alert\("/);
  });

  it.each([
    ["fr", "Erreur upload", "Erreur lors de l’envoi du justificatif"],
    ["en", "Upload error", "Error sending proof"],
    ["es", "Error al subir", "Error al enviar el justificante"],
    ["de", "Fehler beim Hochladen des Fotos", "Fehler beim Hochladen des Nachweises"],
  ] as const)("%s", (locale, photo, proof) => {
    expect(translateFrenchText("Erreur upload", locale)).toBe(photo);
    expect(translateFrenchText("Erreur lors de l’envoi du justificatif", locale)).toBe(proof);
  });
});

describe("D4 : textes du bouton d'envoi et placeholders atteints par la traduction", () => {
  const form = readSource(FORM);

  it("textes des boutons d'envoi rendus en texte, sans data-no-translate", () => {
    // Photo : toujours UploadButton.
    expect(form).toContain('allowedContent: "Image JPG, PNG ou WebP",');
    expect(form).toContain("button: uploadButtonLabel,");
    // Justificatif : champ fichier vers le bucket privé, mêmes textes.
    // Le libellé est dans un span qui réserve la place de la roue, toujours en texte.
    expect(form).toMatch(/[>}]\s*Ajouter le justificatif\s*(<\/span>\s*)?<\/button>/);
    expect(form).toContain('const BIRTH_DATE_PROOF_HINT = "Image ou PDF · 4 Mo maximum";');
    expect(form).toContain("{BIRTH_DATE_PROOF_HINT}");
    expect(form).not.toContain("data-no-translate");
  });

  it("placeholders (attribut traduit par la page) : aucun ne reste en français en allemand", () => {
    const placeholders = [...form.matchAll(/placeholder="([^"]+)"/g)].map((match) => match[1]);
    // 6 zones de texte, « Ex : Rex, Luna... » et « Ex : 12.5 » (PR #62).
    expect(placeholders).toHaveLength(8);
    for (const placeholder of placeholders) expect(de(placeholder), placeholder).not.toBe(placeholder);
    expect(de("Siamois")).toBe("Siamkatze");
  });
});

describe("anciens textes refusés", () => {
  // Tous les textes français des fichiers de la fiche (JSX et chaînes).
  const sources = [
    ...new Set([
      ...[...screens.matchAll(/"([^"\n]{2,})"/g)].map((match) => match[1]),
      ...[...screens.matchAll(/>\s*([^<>{}\n]*\p{L}[^<>{}\n]*?)\s*</gu)].map((match) => match[1].replace(/&amp;/g, "&")),
      ...[...code.matchAll(/"([^"\n]{2,})"/g)].map((match) => match[1]),
      ...GERMAN.map(([source]) => source),
      ...ENGLISH_SPANISH.map(([, source]) => source),
    ]),
  ];
  const all = getPetProfileCompletion({}, { requireBirthDateProof: true }).missingFields;

  it.each([
    ["de", "Sein kleiner Name"],
    ["de", "Züchten"],
    ["de", "züchten"],
    ["de", "Drogen"],
    ["de", "Mahlzeit"],
    ["de", "Beweis"],
    ["de", "Reisepass"],
    ["de", "Maische"],
    ["de", "Kostenvoranschlag"],
    ["de", "Gesundheitsnotizbuch"],
    ["de", "Rennen"],
    ["de", "kastriert oder kastriert"],
    ["en", "His little name"],
    ["es", "su pequeño nombre"],
    ["es", "Criar"],
    ["es", "criar"],
    ["es", "presupuesto"],
    // « hombre o mujer » : vérifié par le test de l'espagnol au vouvoiement (lot 1).
    ["en", "mash"],
    ["en", "Understanding with"],
    ["en", "Race is required"],
    ["es", "croquetas"],
    ["es", "puré"],
    ["es", "Entendimiento con"],
    ["en", "Siamois"],
    ["es", "Siamois"],
    ["de", "Siamois"],
  ] as const)("%s : « %s »", (locale, old) => {
    expect(sources.filter((source) => translateFrenchText(source, locale).includes(old))).toEqual([]);
  });

  it("« Bearbeiten Mimi » : jamais", () => {
    expect(formatPetEditTitle("Mimi", "de")).not.toContain("Bearbeiten Mimi");
    expect(`${de("Modifier")} Mimi`).not.toBe(formatPetEditTitle("Mimi", "de"));
  });

  it("« Profil incomplet » seulement en français", () => {
    for (const locale of LOCALES.filter((value) => value !== "fr")) {
      expect(formatIncompletePetProfile(all, locale)).not.toContain("Profil incomplet");
      expect(formatIncompletePetProfile(all, locale)).not.toContain("Profil incomplet".replace(" ", NBSP));
    }
    expect(formatIncompletePetProfile(all, "fr")).toContain("Profil incomplet");
  });
});
