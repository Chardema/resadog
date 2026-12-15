import { extractUploadThingKeyFromUrl, isUploadThingKey } from "@/lib/pet-birth-date-proof";

/**
 * Logique des deux scripts de mise en production du justificatif privé (C50),
 * sans base ni UploadThing : les accès sont passés en paramètres (tests
 * simulés, scripts réels dans scripts/).
 *
 * 1. scripts/backfill-pet-birth-date-proof-keys.ts : remplit la clé à partir de
 *    l'adresse enregistrée, seulement là où la clé est vide.
 * 2. scripts/make-pet-birth-date-proofs-private.ts : bascule les fichiers en
 *    accès privé (updateACL).
 *
 * Les deux sont à blanc par défaut (--apply pour agir) et refusent de tourner
 * sans leur variable de confirmation.
 */

export const BACKFILL_CONFIRMATION_VARIABLE = "CONFIRM_PET_PROOF_KEY_BACKFILL";
export const ACL_CONFIRMATION_VARIABLE = "CONFIRM_PET_PROOF_ACL_PRIVATE";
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

export type AclStore = {
  /** Animaux avec un justificatif (clé ou adresse). */
  findRowsWithProof(): Promise<PetProofRow[]>;
};

export type AclApi = {
  updateACL(keys: string[], acl: "private"): Promise<{ success: boolean }>;
};

export async function runBirthDateProofAclSwitch({
  apply,
  store,
  api,
  batchSize = 50,
}: {
  apply: boolean;
  store: AclStore;
  api: AclApi;
  batchSize?: number;
}) {
  const rows = await store.findRowsWithProof();
  const keys = [...new Set(
    rows.map((row) => row.birthDateProofKey).filter((key): key is string => isUploadThingKey(key))
  )];
  // Sans clé : le script de clés doit passer avant, sinon le fichier basculé
  // ne serait plus lisible que par une clé tirée de l'adresse.
  const withoutKey = rows.filter((row) => !row.birthDateProofKey).map((row) => row.id);

  const failedKeys: string[] = [];
  let switched = 0;
  if (apply) {
    for (let index = 0; index < keys.length; index += batchSize) {
      const batch = keys.slice(index, index + batchSize);
      try {
        const result = await api.updateACL(batch, "private");
        if (result.success) switched += batch.length;
        else failedKeys.push(...batch);
      } catch {
        failedKeys.push(...batch);
      }
    }
  }

  return { apply, toSwitch: keys.length, switched, failedKeys, withoutKey };
}
