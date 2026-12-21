import type { CouponReasonParams } from "@/lib/coupon-codes";
import type { PriceUpdateVariant } from "@/lib/coupon-messages";

/**
 * Règles du recalcul du code promo sur la page de réservation (brief
 * coupon-recalcul, parties 3, 5 et 15), sans React : testées à part.
 */

export const COUPON_REVALIDATION_DELAY_MS = 400;

export type CouponRefusalInfo = {
  reasonCode: string;
  reasonParams?: CouponReasonParams;
  error: string;
};

/**
 * Réponse d'erreur de /api/coupons/validate ou /api/bookings : refus du coupon
 * (M-B) seulement si elle porte un `reasonCode` avec un statut 400, 403 ou
 * 404. Tout le reste (401, 429, 5xx, « Code et montant requis »,
 * QUOTE_INVALID) est un calcul impossible (M-F) : null.
 */
export function getCouponRefusal(status: number, body: unknown): CouponRefusalInfo | null {
  if (![400, 403, 404].includes(status) || !body || typeof body !== "object") return null;
  const { reasonCode, reasonParams, error } = body as { reasonCode?: unknown; reasonParams?: unknown; error?: unknown };
  if (typeof reasonCode !== "string" || !reasonCode) return null;
  const min = reasonParams && typeof reasonParams === "object" ? (reasonParams as { min?: unknown }).min : undefined;
  return {
    reasonCode,
    ...(typeof min === "number" ? { reasonParams: { min } } : {}),
    error: typeof error === "string" ? error : "",
  };
}

export type CouponPriceSnapshot = {
  total: number;
  couponApplied: boolean;
  couponNotUsed: boolean;
};

/**
 * M-A selon l'état du code avant et après la revalidation (15.1). Rien si le
 * montant ne change pas (au centime) ou si aucun code n'était appliqué.
 * retenu → retenu : A1 ; retenu → non retenu : A2 ; non retenu → retenu : A3 ;
 * non retenu → non retenu : rien (l'avis bleu reste).
 */
export function getPriceUpdateVariant(before: CouponPriceSnapshot, after: CouponPriceSnapshot): PriceUpdateVariant | null {
  if (!before.couponApplied || !after.couponApplied) return null;
  if (Math.round(before.total * 100) === Math.round(after.total * 100)) return null;
  if (!before.couponNotUsed && !after.couponNotUsed) return "A1";
  if (!before.couponNotUsed && after.couponNotUsed) return "A2";
  if (before.couponNotUsed && !after.couponNotUsed) return "A3";
  return null;
}

// Un seul bandeau à la fois dans la barre, dans cet ordre (partie 3).
export const BAR_BANNER_ORDER = [
  "PRICE_CHANGED",
  "FIRST_BOOKING_OFFER_CHANGED",
  "ISOLATED_NIGHT_CHANGED",
  "COUPON_REMOVED",
  "RECALC_FAILED",
  "PRICE_UPDATED",
] as const;

export type BarBanner = (typeof BAR_BANNER_ORDER)[number];

export function pickBarBanner(active: Partial<Record<BarBanner, boolean>>): BarBanner | null {
  return BAR_BANNER_ORDER.find((banner) => active[banner]) ?? null;
}

/**
 * Code tapé dans le champ mais jamais validé (M-D) : ni appliqué, ni refusé
 * par le serveur. Un code refusé (M-B ou refus au premier « OK ») n'arrête
 * pas le paiement : le client voit le prix sans le code.
 */
export function hasUnvalidatedCode(input: { fieldCode: string; appliedCode: string | null; refusedCode: string | null }) {
  const code = input.fieldCode.trim().toUpperCase();
  if (!code) return false;
  if (input.appliedCode && code === input.appliedCode.toUpperCase()) return false;
  if (input.refusedCode && code === input.refusedCode.toUpperCase()) return false;
  return true;
}

/**
 * Champs du code et du total pour /api/bookings et /api/stripe/checkout :
 * `promoCode` seulement pour un code validé, `expectedTotal` = total affiché
 * (supplément de dernière minute compris).
 */
export function getCouponSubmission(input: { appliedCode: string | null; displayedTotal: number }) {
  return {
    ...(input.appliedCode ? { promoCode: input.appliedCode } : {}),
    expectedTotal: Math.round(input.displayedTotal * 100) / 100,
  };
}

type Timer = ReturnType<typeof setTimeout>;

/**
 * Revalidation du code appliqué : chaque changement du devis relance l'attente
 * de 400 ms et annule la demande précédente ; seule la réponse de la dernière
 * demande compte (`isLatest`). `cancel` invalide aussi la demande en cours
 * (clic sur « OK », code effacé).
 */
export function createCouponRevalidator(delayMs = COUPON_REVALIDATION_DELAY_MS) {
  let sequence = 0;
  let timer: Timer | null = null;
  let controller: AbortController | null = null;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    controller?.abort();
    controller = null;
  };

  return {
    schedule(run: (isLatest: () => boolean, signal: AbortSignal) => Promise<void> | void, delay = delayMs) {
      stop();
      sequence += 1;
      const id = sequence;
      timer = setTimeout(() => {
        timer = null;
        controller = new AbortController();
        void run(() => id === sequence, controller.signal);
      }, delay);
      return id;
    },
    cancel() {
      stop();
      sequence += 1;
    },
    isPending() {
      return timer !== null;
    },
  };
}
