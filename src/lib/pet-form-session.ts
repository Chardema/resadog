// Fiches animal (/pets/new, /pets/[id]/edit) et session : règle « pas de
// formulaire sans connexion, une saisie commencée n'est jamais effacée ».
// Logique sans React, partagée par les pages et testée par vitest.

/** `motif` de la connexion depuis une fiche animal : affiche T1. */
export const PET_SIGN_IN_MOTIF = "animal";

/**
 * Connexion avec retour sur la page demandée (chemin complet, `?returnTo=…`
 * compris). `motif: PET_SIGN_IN_MOTIF` affiche T1 sur la connexion (fiches seulement).
 */
export function signInPathFor(currentPath: string, options: { motif?: typeof PET_SIGN_IN_MOTIF } = {}): string {
  const params = new URLSearchParams({ callbackUrl: currentPath });
  if (options.motif) params.set("motif", options.motif);
  return `/auth/signin?${params}`;
}

type SessionLike = { user?: { id?: string | null; twoFactorVerified?: boolean } | null } | null | undefined;

/** Identifiant du compte connecté, ou null (sans session, ou double authentification en attente). */
export function sessionUserIdOf(session: SessionLike): string | null {
  const user = session?.user;
  if (!user?.id || user.twoFactorVerified === false) return null;
  return user.id;
}

/** Lecture fraîche de la session : identifiant, null sans session, undefined si la lecture échoue. */
export type SessionReading = string | null | undefined;

export async function readSessionUserId(fetcher: typeof fetch = fetch): Promise<SessionReading> {
  try {
    const response = await fetcher("/api/auth/session", { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return undefined;
    return sessionUserIdOf(await response.json());
  } catch {
    return undefined;
  }
}

/**
 * T2 : plus de session, ou une session d'un autre compte que celui du premier
 * affichage du formulaire (connexion sous un autre compte dans un autre onglet).
 */
export function isSessionLost(ownerId: string, sessionUserId: string | null): boolean {
  return sessionUserId !== ownerId;
}

export type PetSubmitOutcome<T> =
  | { kind: "session" }
  | { kind: "unknown" }
  | { kind: "incomplete"; missingFields: string[] }
  | { kind: "sent"; result: T };

/**
 * Clic sur « Créer le profil » / « Enregistrer » : la session est vérifiée
 * AVANT le contrôle « Profil incomplet ». Sans session : T2 seul (ni
 * « Profil incomplet » ni « Non authentifié »), et rien n'est envoyé.
 * Session d'un autre compte que `ownerId` : même chose, la saisie n'est
 * jamais envoyée sous un autre compte. Session illisible (réseau) : rien
 * n'est envoyé non plus.
 */
export async function submitPetForm<T>({
  ownerId,
  readSessionUserId: readUserId,
  missingFields,
  send,
}: {
  ownerId: string;
  readSessionUserId: () => Promise<SessionReading>;
  missingFields: () => string[];
  send: () => Promise<T>;
}): Promise<PetSubmitOutcome<T>> {
  const userId = await readUserId();
  if (userId === undefined) return { kind: "unknown" };
  if (isSessionLost(ownerId, userId)) return { kind: "session" };
  const missing = missingFields();
  if (missing.length > 0) return { kind: "incomplete", missingFields: missing };
  return { kind: "sent", result: await send() };
}
