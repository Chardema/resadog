// Clé de retour du lien d'activation (« retour=reservation ») : jamais une
// adresse, seulement une valeur d'une liste fermée, contrôlée à la création du
// lien et à son ouverture. Toute autre valeur est ignorée sans erreur.

import { safeSitePath } from "@/lib/safe-path";

export const RETURN_KEYS = ["reservation", "abonnement", "animal", "dossier"] as const;

export type ReturnKey = (typeof RETURN_KEYS)[number];

// Chemin d'arrivée après la connexion, pour chaque clé.
export const RETURN_PATHS: Record<ReturnKey, string> = {
  reservation: "/booking?reprise=1",
  abonnement: "/subscriptions",
  animal: "/pets/new",
  // Liste des animaux, d'où l'on ouvre la fiche à compléter (lien de E6).
  dossier: "/pets",
};

// Chemin du site (sans paramètres) qui donne chaque clé.
const KEY_BY_PATHNAME: Record<string, ReturnKey> = {
  "/booking": "reservation",
  "/subscriptions": "abonnement",
  "/pets/new": "animal",
  "/pets": "dossier",
};

/** La clé si `value` est exactement une valeur de la liste, sinon null. */
export function parseReturnKey(value: unknown): ReturnKey | null {
  return typeof value === "string" && (RETURN_KEYS as readonly string[]).includes(value)
    ? (value as ReturnKey)
    : null;
}

/** Clé lue dans les paramètres d'une adresse : une seule valeur `retour`, de la liste. */
export function readReturnKey(searchParams: URLSearchParams): ReturnKey | null {
  const values = searchParams.getAll("retour");
  return values.length === 1 ? parseReturnKey(values[0]) : null;
}

/**
 * Clé déduite du `callbackUrl` d'une page de connexion ou d'inscription :
 * « /booking » (ou « /booking?reprise=1 ») donne `reservation`,
 * « /subscriptions » `abonnement`, « /pets/new » `animal`, « /pets » `dossier`, tout le reste rien.
 */
export function returnKeyFromCallbackUrl(callbackUrl: string | null | undefined): ReturnKey | null {
  const path = safeSitePath(callbackUrl, "");
  if (!path) return null;
  const pathname = new URL(path, "http://chemin.invalid").pathname;
  return KEY_BY_PATHNAME[pathname] ?? null;
}
