/**
 * Offres ciblées : interrupteurs, dates de lancement et libellés.
 *
 * Les interrupteurs sont des constantes de code, désactivés par défaut. Une
 * offre ne s'applique que si la demande a été créée à partir de son lancement
 * (`requestedAt >= launchAt`). Les fonctions de calcul acceptent une
 * configuration injectée pour que les tests activent une offre sans toucher
 * aux constantes.
 */

import type { Locale } from "@/lib/i18n-core";
import type { WeekdayOfferExclusion } from "@/lib/offer-calendar";
import { RETURN_CODE_NAME } from "@/lib/code-retour-texts";

export type OfferKey = "WEEKDAY" | "FIRST_BOOKING" | "DAY_PACK";
export type OfferSwitch = { enabled: boolean; launchAt: Date | null };
export type OffersConfig = Readonly<Record<OfferKey, OfferSwitch>>;

// Activation : passer `enabled` à true et fixer `launchAt` (heure de Paris
// explicite, par ex. new Date("2027-01-04T00:00:00+01:00")), avec accord.
export const OFFERS: OffersConfig = {
  // Offre 1 : -15 % du lundi au jeudi, hors vacances zone C et jours fériés.
  WEEKDAY: { enabled: false, launchAt: null },
  // Offre 2 : -10 % sur la 1re réservation en ligne (hébergement seul).
  FIRST_BOOKING: { enabled: false, launchAt: null },
  // Offre 3 : forfait garderie chien 5 jours consécutifs.
  DAY_PACK: { enabled: false, launchAt: null },
};

export const NO_OFFERS: OffersConfig = {
  WEEKDAY: { enabled: false, launchAt: null },
  FIRST_BOOKING: { enabled: false, launchAt: null },
  DAY_PACK: { enabled: false, launchAt: null },
};

export const WEEKDAY_OFFER_RATE = 0.15;
export const WEEKDAY_OFFER_SERVICES: readonly string[] = ["BOARDING"];
// A1 : offre 2 limitée à l'hébergement.
export const FIRST_BOOKING_OFFER_RATE = 0.1;
export const FIRST_BOOKING_OFFER_SERVICES: readonly string[] = ["BOARDING"];
// A2 : offre 3 en V1, remise de grille sur 5 dates consécutives d'une même
// réservation de garderie (chien, 10 h maximum par jour). Pas de carnet.
export const DAY_PACK_DAYS = 5;
export const DAY_PACK_PRICE = 150;
export const DAY_PACK_SERVICES: readonly string[] = ["DAY_CARE"];

/** L'offre s'applique-t-elle à une demande créée à `requestedAt` ? */
export function isOfferApplicable(key: OfferKey, requestedAt: Date, config: OffersConfig = OFFERS) {
  const offer = config[key];
  return offer.enabled && offer.launchAt !== null && requestedAt.getTime() >= offer.launchAt.getTime();
}

/** Offre affichée publiquement (accueil, tarifs, FAQ, CGV) à `now`. */
export function isOfferLive(key: OfferKey, now = new Date(), config: OffersConfig = OFFERS) {
  return isOfferApplicable(key, now, config);
}

/**
 * Offre déjà programmée (date de lancement fixée), même coupée depuis : des
 * réservations remisées peuvent exister et doivent rester contrôlées.
 */
export function isOfferConfigured(key: OfferKey, config: OffersConfig = OFFERS) {
  return config[key].launchAt !== null;
}

export function hasLiveOffer(now = new Date(), config: OffersConfig = OFFERS) {
  return (Object.keys(config) as OfferKey[]).some((key) => isOfferLive(key, now, config));
}

// --- Sources et libellés de remise -----------------------------------------

export type DiscountSource = "NONE" | "LONG_STAY" | "WEEKDAY" | "FIRST_BOOKING" | "DAY_PACK" | "PREMIUM" | "COUPON" | "EXTRA_NIGHT" | "ISOLATED_NIGHT" | "REFERRAL" | "RESIDENT" | "RETURN_CODE";
export type GridDiscountSource = "LONG_STAY" | "WEEKDAY" | "DAY_PACK";

export const DISCOUNT_SOURCE_LABELS: Record<Exclude<DiscountSource, "NONE">, string> = {
  LONG_STAY: "Remise long séjour -10 %",
  WEEKDAY: "Offre semaine -15 %",
  FIRST_BOOKING: "Offre 1re réservation -10 %",
  DAY_PACK: "Forfait garderie 5 jours",
  PREMIUM: "Avantage Premium -10 %",
  COUPON: "Code promo",
  // Nuit supplémentaire : remise de la seule période ajoutée.
  EXTRA_NIGHT: "−20 % sur cette nuit",
  // Nuit isolée : libellé de la planche.
  ISOLATED_NIGHT: "Nuit isolée · −15 %",
  // Parrainage : libellé de la planche.
  REFERRAL: "Remise de parrainage",
  // Résidents de Bussy-Saint-Georges : libellé de la planche.
  RESIDENT: "Offre résidents (−10 %)",
  // Code de retour : nom à confirmer, écrit une seule fois.
  RETURN_CODE: RETURN_CODE_NAME,
};

// Libellé de la remise d'un code promo, écrit dans chaque langue autour du
// code : le traducteur de la page ne trouverait aucune clé « Code promo
// CRPCTD89B67 ». À afficher dans un élément data-no-translate (le code n'est
// jamais traduit).
export const COUPON_DISCOUNT_LABELS: Record<Locale, string> = {
  fr: "Code promo",
  en: "Promo code",
  es: "Código promocional",
  de: "Gutscheincode",
};

export function getCouponDiscountLabel(couponCode: string, locale: Locale) {
  return `${COUPON_DISCOUNT_LABELS[locale]} ${couponCode}`;
}

// Libellé français (admin, notes, Checkout Stripe, partie française des e-mails).
export function getDiscountSourceLabel(source: DiscountSource | null | undefined, couponCode?: string | null) {
  if (!source || source === "NONE") return null;
  if (source === "COUPON" && couponCode) return getCouponDiscountLabel(couponCode, "fr");
  return DISCOUNT_SOURCE_LABELS[source];
}

export const WEEKDAY_OFFER_LINE_LABEL = "Offre semaine -15 % (du lundi au jeudi, hors vacances scolaires et jours fériés)";
export const DAY_PACK_LINE_LABEL = "Forfait garderie 5 jours consécutifs (chien)";
export const DAY_PACK_OFFER_NOTICE = "Forfait 5 jours de garderie consécutifs pour un chien : 150 €";
export const FIRST_BOOKING_VISITOR_NOTICE = "-10 % sur votre 1re réservation, sous conditions. Connectez-vous pour savoir si vous y avez droit.";
export const BEST_ADVANTAGE_NOTICE = "Une seule remise s’applique : celle qui vous fait payer le moins.";
export const COUPON_NOT_USED_NOTICE = "n’est pas utilisé pour cette réservation. Il n’est donc pas consommé";
export const OFFERS_NON_CUMULATIVE_NOTICE = "Offres non cumulables : la plus avantageuse est appliquée.";

export const WEEKDAY_EXCLUSION_LABELS: Record<WeekdayOfferExclusion, string> = {
  WEEKEND: "début un vendredi, un samedi ou un dimanche",
  OUT_OF_COVERAGE: "calendrier des vacances pas encore publié",
  PUBLIC_HOLIDAY: "jour férié",
  SCHOOL_HOLIDAY: "vacances scolaires de la zone C",
};
