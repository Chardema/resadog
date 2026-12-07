// Chemins de retour (callbackUrl, returnTo, next) limités au site : jamais de
// redirection ouverte vers un autre domaine.

export const DEFAULT_RETURN_PATH = "/dashboard";

// Un seul « / » au début, suivi d'autre chose que « / » ou « \ » (ou rien).
const SITE_PATH = /^\/(?![/\\])/;
// Tabulations, retours à la ligne et autres caractères de contrôle : les
// navigateurs les suppriment (« /\t/exemple.com » devient « //exemple.com »).
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const PROBE_ORIGIN = "http://chemin.invalid";

/**
 * Renvoie `value` si c'est un chemin du site (« /booking », « /pets/new?returnTo=/booking »),
 * sinon `fallback` (« /dashboard » par défaut). Refuse « https://… », « //… », « /\… »,
 * « javascript:… », « %2F%2F… » et tout ce qui ne commence pas par un seul « / ».
 */
export function safeSitePath(value: string | null | undefined, fallback: string = DEFAULT_RETURN_PATH): string {
  if (typeof value !== "string" || !SITE_PATH.test(value) || CONTROL_CHARACTERS.test(value)) return fallback;
  try {
    // Dernière vérification avec l'analyseur d'adresses du navigateur.
    if (new URL(value, PROBE_ORIGIN).origin !== PROBE_ORIGIN) return fallback;
  } catch {
    return fallback;
  }
  return value;
}
