// Offre résidents de Bussy-Saint-Georges : règles pures, sans base de données
// (testées seules).
//
// -10 % une seule fois sur la première visite à domicile (DROP_IN) ou la
// première garderie (DAY_CARE). Hébergement et garde à domicile exclus. Le
// droit est unique pour les deux prestations confondues.
//
// Commune déclarée (méthode R2, à l'essai) : on lit la commune déclarée par le
// client dans l'adresse de résidence qu'il saisit, sans vérification d'adresse
// supplémentaire ni justificatif. Cette méthode ne prouve pas le domicile.

export const RESIDENT_OFFER_RATE = 0.1;
export const RESIDENT_OFFER_SERVICES: readonly string[] = ["DROP_IN", "DAY_CARE"];
export const RESIDENT_COMMUNE_LABEL = "Bussy-Saint-Georges";
export const RESIDENT_POSTAL_CODE = "77600";
// Paiement : l'offre a été consommée par une autre réservation entre la
// demande et le paiement. Aucune session n'est ouverte.
export const RESIDENT_LOST_CODE = "RESIDENT_LOST";

/** Réglage serveur RESIDENTS_BUSSY_ACTIF : absent ou autre que "true" = désactivé. */
export function isResidentOfferEnabled(env: Record<string, string | undefined> = process.env) {
  return env.RESIDENTS_BUSSY_ACTIF === "true";
}

export function isResidentOfferService(serviceType: string) {
  return RESIDENT_OFFER_SERVICES.includes(serviceType);
}

// MATCH : commune déclarée Bussy-Saint-Georges.
// AMBIGUOUS : commune absente, incohérente ou illisible (R2).
// OUTSIDE : une autre commune est identifiée (R3).
export type ResidentCommuneStatus = "MATCH" | "AMBIGUOUS" | "OUTSIDE";

const TARGET = "bussy saint georges";
const COUNTRY = /^france$/;
const POSTAL_CODE = /(?:^|\D)(\d{5})(?!\d)/g;
// Lettres (accents compris), espace, apostrophe, point et tiret.
const COMMUNE_CHARACTERS = /^[\p{L}' .-]+$/u;
const MAX_COMMUNE_WORDS = 6;

/** Minuscules, tirets et espaces multiples réduits à une espace. */
function normalizeCommune(value: string) {
  return value
    .replace(/[’‘`]/g, "'")
    .replace(/[-‐‑–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function classifyCommune(raw: string, postalCode: string | null): ResidentCommuneStatus {
  const commune = normalizeCommune(raw.replace(/^[\s,;.:]+|[\s,;.:]+$/g, ""));
  if (!commune || !/\p{L}/u.test(commune)) return "AMBIGUOUS";
  if (commune === TARGET) {
    // Code postal présent mais différent : adresse incohérente.
    return postalCode && postalCode !== RESIDENT_POSTAL_CODE ? "AMBIGUOUS" : "MATCH";
  }
  // « Bussy-St-Georges », « Bussy-Saint-Martin », « Bussy » seul : à vérifier.
  if (commune.startsWith("bussy")) return "AMBIGUOUS";
  if (!COMMUNE_CHARACTERS.test(commune)) return "AMBIGUOUS";
  if (commune.split(" ").length > MAX_COMMUNE_WORDS) return "AMBIGUOUS";
  return "OUTSIDE";
}

/**
 * Commune déclarée dans l'adresse de résidence :
 * - texte qui suit le dernier code postal à 5 chiffres (même ligne ou ligne
 *   suivante), sinon texte qui le précède sur sa ligne s'il désigne Bussy ;
 * - sans code postal : dernière ligne (ou segment après une virgule) quand
 *   l'adresse en compte plusieurs ;
 * - « France » en dernière ligne est ignoré.
 * Le code postal 77600 seul ne suffit jamais (il couvre plusieurs communes).
 */
export function checkResidentCommune(address: string | null | undefined): ResidentCommuneStatus {
  if (!address) return "AMBIGUOUS";
  const segments = address
    .split(/[,\n;]/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  while (segments.length > 0 && COUNTRY.test(normalizeCommune(segments[segments.length - 1]))) segments.pop();
  if (segments.length === 0) return "AMBIGUOUS";

  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const matches = [...segments[index].matchAll(POSTAL_CODE)];
    if (matches.length === 0) continue;
    const last = matches[matches.length - 1];
    const postalCode = last[1];
    const start = (last.index ?? 0) + last[0].indexOf(postalCode);
    const after = segments[index].slice(start + postalCode.length);
    if (/\p{L}/u.test(after)) return classifyCommune(after, postalCode);
    if (index + 1 < segments.length) return classifyCommune(segments[index + 1], postalCode);
    // « Bussy-Saint-Georges 77600 » : commune écrite avant le code postal.
    const before = normalizeCommune(segments[index].slice(0, start));
    if (before === TARGET || before.startsWith("bussy")) return classifyCommune(before, postalCode);
    return "AMBIGUOUS";
  }

  // Sans code postal : la commune seule, ou la dernière ligne d'une adresse
  // en plusieurs lignes.
  const only = normalizeCommune(segments[segments.length - 1]);
  if (segments.length === 1 && only !== TARGET && !only.startsWith("bussy")) return "AMBIGUOUS";
  return classifyCommune(segments[segments.length - 1], null);
}

type ResidentPrice = {
  // Prix avant remises, hors dernière minute (calculateBookingPrice).
  priceBeforeDiscounts: number;
  // Suppléments par animal compris dans priceBeforeDiscounts (chiot).
  supplements: number;
  // Supplément de durée partagé (visites), compris dans priceBeforeDiscounts.
  durationExtra: number;
};

const toCents = (amount: number) => Math.round(Math.max(0, amount) * 100);

/** Remise en centimes : 10 % du prix hors options et suppléments, arrondie une fois. */
export function getResidentDiscountCents(price: ResidentPrice) {
  const base = Math.max(0, toCents(price.priceBeforeDiscounts) - toCents(price.supplements) - toCents(price.durationExtra));
  return Math.round(base * RESIDENT_OFFER_RATE);
}

/**
 * Prix candidat de l'offre pour selectBestBookingDiscount : 35,00 € → 31,50 €,
 * 15,00 € → 13,50 €. Null si le réglage est coupé, la prestation exclue, la
 * commune non reconnue ou l'offre déjà utilisée (décidé par le serveur).
 */
export function getResidentFinalAmount(input: {
  enabled: boolean;
  serviceType: string;
  commune: ResidentCommuneStatus | null;
  available: boolean;
  price: ResidentPrice;
}) {
  if (!input.enabled || !input.available || input.commune !== "MATCH") return null;
  if (!isResidentOfferService(input.serviceType)) return null;
  const discount = getResidentDiscountCents(input.price);
  if (discount <= 0) return null;
  return (toCents(input.price.priceBeforeDiscounts) - discount) / 100;
}

// État affiché dans le tunnel.
// NOT_ELIGIBLE : prestation exclue (hébergement, garde à domicile).
// USED : offre déjà utilisée (R4).
// TO_CHECK : adresse non saisie.
export type ResidentOfferState = "NOT_ELIGIBLE" | "USED" | "TO_CHECK" | "AMBIGUOUS" | "OUTSIDE" | "APPLIED";

export function getResidentOfferState(input: {
  serviceType: string;
  used: boolean;
  commune: ResidentCommuneStatus | null;
}): ResidentOfferState {
  if (!isResidentOfferService(input.serviceType)) return "NOT_ELIGIBLE";
  if (input.used) return "USED";
  if (input.commune === null) return "TO_CHECK";
  if (input.commune === "MATCH") return "APPLIED";
  return input.commune;
}
