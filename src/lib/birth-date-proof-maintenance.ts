import {
  extractUploadThingKeyFromUrl,
  isBirthDateProofStorageKey,
  isMigratedBirthDateProofKey,
  isUploadThingKey,
} from "@/lib/pet-birth-date-proof";
import {
  BIRTH_DATE_PROOF_MAX_BYTES,
  createMigratedBirthDateProofKey,
  detectBirthDateProofFileType,
} from "@/lib/pet-birth-date-proof-upload";

/**
 * Logique des deux scripts de reprise du justificatif privé (C50), sans base,
 * UploadThing ni Supabase : les accès sont passés en paramètres (tests
 * simulés, scripts réels dans scripts/).
 *
 * 1. scripts/backfill-pet-birth-date-proof-keys.ts : remplit la clé à partir de
 *    l'adresse enregistrée, seulement là où la clé est vide (facultatif : la
 *    copie lit aussi l'adresse).
 * 2. scripts/copy-pet-birth-date-proofs-to-storage.ts : copie les anciens
 *    fichiers UploadThing dans le bucket privé Supabase.
 *
 * Les deux sont à blanc par défaut (--apply pour agir) et refusent de tourner
 * sans leur variable de confirmation.
 */

export const BACKFILL_CONFIRMATION_VARIABLE = "CONFIRM_PET_PROOF_KEY_BACKFILL";
export const COPY_CONFIRMATION_VARIABLE = "CONFIRM_PET_PROOF_COPY_TO_STORAGE";
export const CONFIRMATION_VALUE = "oui";

/** Message d'erreur si la variable n'est pas posée à « oui », sinon null. */
export function getMissingConfirmation(env: Record<string, string | undefined>, variable: string) {
  return env[variable] === CONFIRMATION_VALUE
    ? null
    : `Refusé : posez ${variable}=${CONFIRMATION_VALUE} pour lancer ce script (à blanc par défaut, --apply pour agir).`;
}

export function isApplyRequested(argv: readonly string[]) {
  return argv.includes("--apply");
}

/** Suppression des anciens fichiers UploadThing : option séparée, avec --apply seulement. */
export function isDeleteLegacyRequested(argv: readonly string[]) {
  return argv.includes("--delete-legacy");
}

export type PetProofRow = {
  id: string;
  ownerId: string;
  birthDateProofUrl: string | null;
  birthDateProofKey: string | null;
};

export type KeyBackfillPlan = {
  updates: { id: string; key: string }[];
  // Adresse qui n'a pas la forme d'un fichier UploadThing : à regarder à la main.
  unrecognized: { id: string }[];
  // Même fichier référencé par des animaux de comptes différents (l'ancien
  // champ acceptait n'importe quelle adresse) : jamais écrit, à regarder à la main.
  shared: { id: string; key: string }[];
  // Clé déjà remplie : jamais touchée.
  alreadyKeyed: number;
};

function proofKeyOf(row: PetProofRow) {
  return row.birthDateProofKey || extractUploadThingKeyFromUrl(row.birthDateProofUrl);
}

export function planBirthDateProofKeyBackfill(rows: readonly PetProofRow[]): KeyBackfillPlan {
  const ownersByKey = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = proofKeyOf(row);
    if (!key) continue;
    const owners = ownersByKey.get(key) ?? new Set<string>();
    owners.add(row.ownerId);
    ownersByKey.set(key, owners);
  }

  const plan: KeyBackfillPlan = { updates: [], unrecognized: [], shared: [], alreadyKeyed: 0 };
  for (const row of rows) {
    if (row.birthDateProofKey) {
      plan.alreadyKeyed += 1;
      continue;
    }
    if (!row.birthDateProofUrl) continue;
    const key = extractUploadThingKeyFromUrl(row.birthDateProofUrl);
    if (!key) plan.unrecognized.push({ id: row.id });
    else if ((ownersByKey.get(key)?.size ?? 0) > 1) plan.shared.push({ id: row.id, key });
    else plan.updates.push({ id: row.id, key });
  }
  return plan;
}

export type KeyBackfillStore = {
  /** Tous les animaux avec un justificatif (clé ou adresse), propriétaire compris. */
  findRowsWithProof(): Promise<PetProofRow[]>;
  /** Écrit la clé seulement si elle est encore vide ; rend le nombre de lignes écrites (0 ou 1). */
  setKeyIfEmpty(id: string, key: string): Promise<number>;
};

export async function runBirthDateProofKeyBackfill({
  apply,
  store,
}: {
  apply: boolean;
  store: KeyBackfillStore;
}) {
  const plan = planBirthDateProofKeyBackfill(await store.findRowsWithProof());
  let written = 0;
  if (apply) {
    for (const { id, key } of plan.updates) {
      written += await store.setKeyIfEmpty(id, key);
    }
  }
  return {
    apply,
    toWrite: plan.updates.length,
    written,
    unrecognized: plan.unrecognized.map(({ id }) => id),
    shared: plan.shared,
    alreadyKeyed: plan.alreadyKeyed,
  };
}

// Copie des anciens fichiers UploadThing vers le bucket privé Supabase.
//
// Pour chaque animal dont le justificatif est encore chez UploadThing (clé
// UploadThing, ou ancienne adresse quand la clé est vide) : télécharger,
// vérifier taille et type sur les octets, envoyer au bucket sous
// « legacy/<ownerId>/<petId>.<ext> » (upsert: false), relire la copie et la
// comparer octet par octet, puis seulement enregistrer la nouvelle clé et
// effacer l'ancienne adresse (écriture conditionnelle : ligne inchangée).
// L'ancien fichier UploadThing n'est supprimé qu'avec --delete-legacy, après
// la relecture et l'écriture, et seulement quand plus aucun animal ne le
// référence. Un fichier référencé par des comptes différents n'est jamais
// copié ni supprimé : il est listé. Rejouable : les animaux déjà dans le
// bucket sont ignorés ; une copie déjà faite (arrêt avant l'écriture) est
// retrouvée par sa clé fixe et comparée au lieu d'être dupliquée.
// Les journaux ne portent que des identifiants d'animaux, jamais de clé ni
// d'adresse de fichier (une ancienne clé UploadThing donne accès au fichier).

export type LegacyCopyStore = {
  /** Animaux avec un justificatif (clé ou adresse), propriétaire compris. */
  findRowsWithProof(): Promise<PetProofRow[]>;
  /**
   * Écrit la nouvelle clé et efface l'adresse, seulement si la clé et
   * l'adresse sont encore celles de `row` ; rend le nombre de lignes écrites.
   */
  replaceWithStorageKey(row: PetProofRow, storageKey: string): Promise<number>;
  /**
   * Nombre de références restantes à cette ancienne clé, dans tous les champs
   * qui peuvent porter une adresse UploadThing (justificatif, photo, avatar,
   * pièces jointes), pas seulement le justificatif.
   */
  countLegacyReferences(legacyKey: string): Promise<number>;
};

export type LegacyFileApi = {
  /** Octets de l'ancien fichier ; peut s'arrêter au-delà de `maxBytes` (la taille est revérifiée). */
  download(legacyKey: string, maxBytes: number): Promise<Uint8Array>;
  deleteFiles(legacyKeys: string[]): Promise<{ success: boolean; deletedCount: number }>;
};

export type StorageBucketApi = {
  /** « created », ou « exists » si l'objet existe déjà (upsert: false). Autre erreur : exception. */
  upload(path: string, bytes: Uint8Array, contentType: string): Promise<"created" | "exists">;
  download(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
};

/** Erreur Supabase Storage « objet déjà présent » (envoi avec upsert: false). */
export function isStorageAlreadyExistsError(error: { message?: string; statusCode?: string; status?: number }) {
  return error.statusCode === "409" || error.status === 409 || /already exists/i.test(error.message ?? "");
}

export type LegacyCopyPlan = {
  copies: { row: PetProofRow; legacyKey: string }[];
  // Clé ou adresse qui n'a pas la forme d'un fichier UploadThing : à regarder à la main.
  unrecognized: string[];
  // Même fichier référencé par des animaux de comptes différents : jamais copié ni supprimé.
  shared: string[];
  // Déjà dans le bucket : jamais touché.
  alreadyInStorage: number;
};

function legacyKeyOf(row: PetProofRow) {
  if (isBirthDateProofStorageKey(row.birthDateProofKey)) return null;
  if (row.birthDateProofKey) return isUploadThingKey(row.birthDateProofKey) ? row.birthDateProofKey : null;
  return extractUploadThingKeyFromUrl(row.birthDateProofUrl);
}

export function planBirthDateProofLegacyCopy(rows: readonly PetProofRow[]): LegacyCopyPlan {
  const ownersByKey = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = legacyKeyOf(row);
    if (!key) continue;
    const owners = ownersByKey.get(key) ?? new Set<string>();
    owners.add(row.ownerId);
    ownersByKey.set(key, owners);
  }

  const plan: LegacyCopyPlan = { copies: [], unrecognized: [], shared: [], alreadyInStorage: 0 };
  for (const row of rows) {
    if (isBirthDateProofStorageKey(row.birthDateProofKey)) {
      plan.alreadyInStorage += 1;
      continue;
    }
    if (!row.birthDateProofKey && !row.birthDateProofUrl) continue;
    const legacyKey = legacyKeyOf(row);
    if (!legacyKey) plan.unrecognized.push(row.id);
    else if ((ownersByKey.get(legacyKey)?.size ?? 0) > 1) plan.shared.push(row.id);
    else plan.copies.push({ row, legacyKey });
  }
  return plan;
}

function sameBytes(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export type LegacyCopyIssue = { id: string; reason: string };

export async function runBirthDateProofLegacyCopy({
  apply,
  deleteLegacy,
  store,
  legacy,
  bucket,
}: {
  apply: boolean;
  deleteLegacy: boolean;
  store: LegacyCopyStore;
  legacy: LegacyFileApi;
  bucket: StorageBucketApi;
}) {
  if (deleteLegacy && !apply) {
    throw new Error("--delete-legacy demande --apply : la suppression suit une copie relue et enregistrée.");
  }
  const plan = planBirthDateProofLegacyCopy(await store.findRowsWithProof());
  const rejected: LegacyCopyIssue[] = [];
  const failed: LegacyCopyIssue[] = [];
  let copied = 0;
  let legacyDeleted = 0;
  let legacyKept = 0;

  if (apply) {
    for (const { row, legacyKey } of plan.copies) {
      let bytes: Uint8Array;
      try {
        bytes = await legacy.download(legacyKey, BIRTH_DATE_PROOF_MAX_BYTES);
      } catch {
        failed.push({ id: row.id, reason: "téléchargement UploadThing impossible" });
        continue;
      }
      if (bytes.length === 0 || bytes.length > BIRTH_DATE_PROOF_MAX_BYTES) {
        rejected.push({ id: row.id, reason: "taille hors limite (vide ou plus de 4 Mo)" });
        continue;
      }
      const fileType = detectBirthDateProofFileType(bytes);
      if (!fileType) {
        rejected.push({ id: row.id, reason: "type non accepté (ni JPEG, PNG, WebP, HEIC, ni PDF)" });
        continue;
      }
      const storageKey = createMigratedBirthDateProofKey(row.ownerId, row.id, fileType.extension);
      if (!isMigratedBirthDateProofKey(storageKey)) {
        rejected.push({ id: row.id, reason: "identifiant d'animal ou de compte inattendu" });
        continue;
      }

      // Retire une copie créée par ce passage quand elle ne sera pas enregistrée.
      const discard = async (created: boolean) => {
        if (created) await bucket.remove(storageKey).catch(() => undefined);
      };

      let created = false;
      try {
        created = (await bucket.upload(storageKey, bytes, fileType.contentType)) === "created";
        const copy = await bucket.download(storageKey);
        if (!sameBytes(bytes, copy)) {
          await discard(created);
          failed.push({ id: row.id, reason: "copie relue différente de l'original" });
          continue;
        }
      } catch {
        failed.push({ id: row.id, reason: "envoi ou relecture dans le bucket impossible" });
        continue;
      }

      let written = 0;
      try {
        written = await store.replaceWithStorageKey(row, storageKey);
      } catch {
        // Copie gardée : l'écriture a pu passer. Un nouveau passage la retrouve.
        failed.push({ id: row.id, reason: "écriture en base incertaine, à relancer" });
        continue;
      }
      if (written === 0) {
        // Fiche modifiée entre la lecture et l'écriture : rien n'est enregistré.
        await discard(created);
        failed.push({ id: row.id, reason: "fiche modifiée pendant la copie, à relancer" });
        continue;
      }
      copied += 1;

      if (!deleteLegacy) continue;
      try {
        if ((await store.countLegacyReferences(legacyKey)) > 0) {
          // Encore référencé (autre animal du même compte pas encore copié) :
          // supprimé au passage du dernier.
          legacyKept += 1;
          continue;
        }
        const result = await legacy.deleteFiles([legacyKey]);
        if (result.success) legacyDeleted += 1;
        else failed.push({ id: row.id, reason: "copie faite, ancien fichier UploadThing non supprimé" });
      } catch {
        failed.push({ id: row.id, reason: "copie faite, ancien fichier UploadThing non supprimé" });
      }
    }
  }

  return {
    apply,
    deleteLegacy,
    toCopy: plan.copies.length,
    copied,
    alreadyInStorage: plan.alreadyInStorage,
    unrecognized: plan.unrecognized,
    shared: plan.shared,
    rejected,
    failed,
    legacyDeleted,
    legacyKept,
  };
}
