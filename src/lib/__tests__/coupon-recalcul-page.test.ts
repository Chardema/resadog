import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import { COUPON_MESSAGE_CODES, COUPON_REASON_CODES, hasExpectedTotalChanged } from "@/lib/coupon-codes";
import {
  getCouponReasonText,
  getCouponSuccessText,
  getCouponTexts,
  getPriceChangedText,
  getPriceUpdatedText,
} from "@/lib/coupon-messages";
import { calculateCouponDiscount, type CouponDiscountType } from "@/lib/coupon-pricing";
import {
  BAR_BANNER_ORDER,
  COUPON_REVALIDATION_DELAY_MS,
  createCouponRevalidator,
  getCouponRefusal,
  getCouponSubmission,
  getPriceUpdateVariant,
  hasUnvalidatedCode,
  pickBarBanner,
} from "@/lib/coupon-recalc";
import { supportedLocales } from "@/lib/i18n-core";
import { calculateBookingPrice } from "@/lib/pricing";

// Coupon : partie page du recalcul (brief coupon-recalcul, parties 3, 5, 6,
// 7, 10 et 15). Les écrans eux-mêmes sont joués par
// scripts/check-coupon-recalcul.mjs (navigateur, base locale).

const NBSP = " ";
const dog = { id: "dog-1", species: "DOG" as const, age: 4 };
const secondDog = { id: "dog-2", species: "DOG" as const, age: 3 };
// La page et les hooks qui en sont sortis : envoi (/api/bookings, Stripe) et
// coupon automatique.
const page = [
  "src/app/(site)/booking/page.tsx",
  "src/components/booking/useBookingSubmit.ts",
  "src/components/booking/useCouponCodes.ts",
].map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8")).join("\n");

function dayCareQuote(days: number, pets = [dog]) {
  const start = new Date(Date.UTC(2027, 2, 1));
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + days - 1);
  return calculateBookingPrice({
    serviceType: "DAY_CARE",
    pets,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    startTime: "08:00",
    endTime: "18:00",
    requestedAt: new Date(Date.UTC(2026, 11, 7)),
  });
}

// Total affiché par la page avec la réponse de la validation (finalAmount du
// serveur), et total que /api/bookings enregistre pour le même devis.
function displayedAndServerTotals(price: ReturnType<typeof dayCareQuote>, coupon: { discountType: CouponDiscountType; discountValue: number }, couponQuote = price) {
  const validation = calculateCouponDiscount({
    totalAmount: couponQuote.priceBeforeDiscounts,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    quantity: couponQuote.quantity,
  });
  const candidate = { code: "ESSAI", discountType: coupon.discountType, finalAmount: validation.finalAmount };
  const displayed = selectBestBookingDiscount({
    originalAmount: price.priceBeforeDiscounts,
    automaticFinalAmount: price.total - price.lastMinuteFee,
    automaticSource: price.gridDiscount.source,
    coupon: candidate,
    isPremium: false,
  }).finalAmount + price.lastMinuteFee;
  const server = calculateCouponDiscount({
    totalAmount: price.priceBeforeDiscounts,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    quantity: price.quantity,
  });
  const stored = resolveBookingTotal({
    price,
    coupon: { code: "ESSAI", discountType: coupon.discountType, finalAmount: server.finalAmount },
    isPremium: false,
  }).finalTotal;
  return { displayed, stored };
}

describe("1. un jour puis 25 jours : total affiché = total serveur", () => {
  const coupons = [
    { discountType: "PERCENTAGE" as const, discountValue: 10 },
    { discountType: "FIXED_AMOUNT" as const, discountValue: 3 },
    { discountType: "CUSTOM_TOTAL" as const, discountValue: 31.5 },
  ];
  for (const coupon of coupons) {
    for (const pets of [[dog], [dog, secondDog]]) {
      it(`${coupon.discountType}, ${pets.length} animal(aux) : revalidé après le changement, expectedTotal égal`, () => {
        for (const days of [1, 25]) {
          const { displayed, stored } = displayedAndServerTotals(dayCareQuote(days, pets), coupon);
          expect(displayed).toBeCloseTo(stored, 2);
          const { expectedTotal } = getCouponSubmission({ appliedCode: "ESSAI", displayedTotal: displayed });
          expect(hasExpectedTotalChanged(expectedTotal, stored)).toBe(false);
        }
      });
    }
  }

  it("sans revalidation (montant du coupon d'un jour gardé pour 25 jours), le serveur refuserait en 409", () => {
    const { displayed, stored } = displayedAndServerTotals(dayCareQuote(25), { discountType: "FIXED_AMOUNT", discountValue: 3 }, dayCareQuote(1));
    expect(hasExpectedTotalChanged(getCouponSubmission({ appliedCode: "ESSAI", displayedTotal: displayed }).expectedTotal, stored)).toBe(true);
  });
});

describe("2. tarif personnalisé : monte jusqu'au plafond, puis baisse avec la durée", () => {
  it("min(total, valeur) puis la remise long séjour, plus avantageuse, l'emporte", () => {
    const value = 100;
    const totals = [1, 2, 3, 4, 5, 6].map((days) => displayedAndServerTotals(dayCareQuote(days), { discountType: "CUSTOM_TOTAL", discountValue: value }).displayed);
    for (let i = 1; i < totals.length; i++) expect(totals[i]).toBeGreaterThanOrEqual(totals[i - 1]);
    expect(totals.at(-1)).toBe(value);
    expect(totals[0]).toBeLessThan(value);
    // Pension longue : la remise long séjour finit par passer sous le tarif personnalisé.
    const boarding = (nights: number, customValue: number) => {
      const price = calculateBookingPrice({ serviceType: "BOARDING", pets: [dog], startDate: "2027-03-01", endDate: `2027-03-${String(1 + nights).padStart(2, "0")}`, startTime: "18:00", endTime: "18:00", requestedAt: new Date(Date.UTC(2026, 11, 7)) });
      const coupon = calculateCouponDiscount({ totalAmount: price.priceBeforeDiscounts, discountType: "CUSTOM_TOTAL", discountValue: customValue });
      return selectBestBookingDiscount({ originalAmount: price.priceBeforeDiscounts, automaticFinalAmount: price.total - price.lastMinuteFee, automaticSource: price.gridDiscount.source, coupon: { code: "PERSO", discountType: "CUSTOM_TOTAL", finalAmount: coupon.finalAmount }, isPremium: false });
    };
    const short = boarding(5, 1000);
    const long = boarding(20, 1000);
    expect(short.source).toBe("NONE");
    expect(long.couponNotUsed || long.source === "COUPON").toBe(true);
  });
});

describe("3 et 9. refus (M-B) ou calcul impossible (M-F)", () => {
  it("400, 403, 404 avec reasonCode : refus, code non envoyé ensuite", () => {
    expect(getCouponRefusal(400, { error: "Montant minimum de 150 € requis pour utiliser ce code", reasonCode: "COUPON_MIN_AMOUNT", reasonParams: { min: 150 } })).toEqual({
      reasonCode: "COUPON_MIN_AMOUNT", reasonParams: { min: 150 }, error: "Montant minimum de 150 € requis pour utiliser ce code",
    });
    expect(getCouponRefusal(400, { error: "x", reasonCode: "COUPON_SERVICE_NOT_APPLICABLE" })?.reasonCode).toBe("COUPON_SERVICE_NOT_APPLICABLE");
    expect(getCouponRefusal(400, { error: "x", reasonCode: "COUPON_COMMON_DATES_REQUIRED" })?.reasonCode).toBe("COUPON_COMMON_DATES_REQUIRED");
    expect(getCouponRefusal(403, { error: "x", reasonCode: "COUPON_ACCOUNT_RESTRICTED" })?.reasonCode).toBe("COUPON_ACCOUNT_RESTRICTED");
    expect(getCouponRefusal(404, { error: "x", reasonCode: "COUPON_INVALID" })?.reasonCode).toBe("COUPON_INVALID");
    // Désappliqué : plus de code appliqué, donc plus de promoCode.
    expect(getCouponSubmission({ appliedCode: null, displayedTotal: 96 })).toEqual({ expectedTotal: 96 });
  });

  it("401, 429, 5xx, réseau, « Code et montant requis » et QUOTE_INVALID : M-F (pas de refus)", () => {
    expect(getCouponRefusal(401, { error: "Vous devez être connecté" })).toBeNull();
    expect(getCouponRefusal(429, { error: "Trop de tentatives. Réessayez plus tard." })).toBeNull();
    expect(getCouponRefusal(500, { error: "Une erreur est survenue" })).toBeNull();
    expect(getCouponRefusal(503, null)).toBeNull();
    expect(getCouponRefusal(400, { error: "Code et montant requis" })).toBeNull();
    expect(getCouponRefusal(400, { error: "Devis invalide", code: "QUOTE_INVALID" })).toBeNull();
    // Un 429 qui porterait un reasonCode reste M-F.
    expect(getCouponRefusal(429, { error: "x", reasonCode: "COUPON_MAX_USES" })).toBeNull();
  });
});

describe("4. code tapé non validé", () => {
  it("jamais envoyé, le paiement s'arrête (M-D)", () => {
    expect(hasUnvalidatedCode({ fieldCode: "NOEL10", appliedCode: null, refusedCode: null })).toBe(true);
    expect(hasUnvalidatedCode({ fieldCode: " noel10 ", appliedCode: "NOEL10", refusedCode: null })).toBe(false);
    expect(hasUnvalidatedCode({ fieldCode: "NOEL11", appliedCode: "NOEL10", refusedCode: null })).toBe(true);
    // Code refusé (M-B) : le client voit le prix sans le code, le paiement continue.
    expect(hasUnvalidatedCode({ fieldCode: "NOEL10", appliedCode: null, refusedCode: "NOEL10" })).toBe(false);
    expect(hasUnvalidatedCode({ fieldCode: "", appliedCode: null, refusedCode: null })).toBe(false);
    expect(getCouponSubmission({ appliedCode: null, displayedTotal: 45 })).not.toHaveProperty("promoCode");
    expect(getCouponSubmission({ appliedCode: "NOEL10", displayedTotal: 35.004 })).toEqual({ promoCode: "NOEL10", expectedTotal: 35 });
  });

  it("la page n'envoie que le code validé à /api/bookings et /api/stripe/checkout", () => {
    // Seul le brouillon (sessionStorage) garde le texte tapé.
    expect(page.match(/promoCode: formData\.promoCode/g)).toHaveLength(1);
    expect(page).toMatch(/promoCode: formData\.promoCode,\s+notes: formData\.notes,\s+step,/);
    expect(page).toContain("...getCouponSubmission({ appliedCode: appliedCouponCode, displayedTotal: price })");
    expect(page).toContain("promoCode: appliedCouponCode ?? undefined,\n              legalAccepted: true");
  });
});

describe("5. dix changements rapides : un appel après 400 ms, réponses dans le désordre ignorées", () => {
  afterEach(() => vi.useRealTimers());

  it("un seul appel, 400 ms après le dernier changement", async () => {
    vi.useFakeTimers();
    const revalidator = createCouponRevalidator();
    const run = vi.fn();
    for (let i = 0; i < 10; i++) {
      revalidator.schedule(run);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(COUPON_REVALIDATION_DELAY_MS - 100 - 1);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(COUPON_REVALIDATION_DELAY_MS).toBe(400);
  });

  it("la réponse d'une demande remplacée est ignorée et la demande est annulée", async () => {
    vi.useFakeTimers();
    const revalidator = createCouponRevalidator();
    const applied: string[] = [];
    let first: { isLatest: () => boolean; signal: AbortSignal } | null = null;
    revalidator.schedule((isLatest, signal) => { first = { isLatest, signal }; });
    await vi.advanceTimersByTimeAsync(400);
    revalidator.schedule((isLatest) => { if (isLatest()) applied.push("seconde"); });
    await vi.advanceTimersByTimeAsync(400);
    // La première réponse arrive après la seconde : ignorée.
    if (first!.isLatest()) applied.push("première");
    expect(applied).toEqual(["seconde"]);
    expect(first!.signal.aborted).toBe(true);
  });

  it("clic sur « OK » : la revalidation en attente n'est jamais lancée", async () => {
    vi.useFakeTimers();
    const revalidator = createCouponRevalidator();
    const run = vi.fn();
    revalidator.schedule(run);
    revalidator.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).not.toHaveBeenCalled();
  });

  it("la page revalide avec le jeton du code accepté (limite de 20 par heure non entamée)", () => {
    expect(page).toContain("acceptedTokenRef.current?.code === code ? { acceptedToken: acceptedTokenRef.current.token } : {}");
    expect(page).toContain("quote: buildCouponQuote()");
  });
});

describe("8. raisons : quatre langues, repli français", () => {
  it("chaque reasonCode a ses quatre textes, terminés par un point", () => {
    for (const code of COUPON_REASON_CODES) {
      const texts = supportedLocales.map((locale) => getCouponReasonText(locale, code, { min: 50 }, "Texte serveur"));
      for (const { text, translated } of texts) {
        expect(translated).toBe(true);
        expect(text).toMatch(/\.$/);
      }
      expect(new Set(texts.map(({ text }) => text)).size).toBe(4);
    }
  });

  it("allemand exactement comme le brief, montant au format de la langue", () => {
    expect(getCouponReasonText("de", "COUPON_INVALID", undefined, "").text).toBe("Dieser Code ist ungültig.");
    expect(getCouponReasonText("de", "COUPON_MAX_USES", undefined, "").text).toBe("Das Nutzungslimit dieses Codes ist erreicht.");
    expect(getCouponReasonText("de", "COUPON_MIN_AMOUNT", { min: 1121.5 }, "").text).toBe(`Dieser Code gilt erst ab einem Buchungswert von 1.121,50${NBSP}€.`);
    expect(getCouponReasonText("de", "COUPON_COMMON_DATES_REQUIRED", undefined, "").text).toBe("Der Code gilt nur, wenn alle Tiere dieselben Termine haben.");
    expect(getCouponReasonText("fr", "COUPON_MIN_AMOUNT", { min: 50 }, "").text).toBe(`Un montant minimum de 50${NBSP}€ est requis.`);
    expect(getCouponReasonText("en", "COUPON_MIN_AMOUNT", { min: 37.5 }, "").text).toBe(`A minimum booking amount of 37.50${NBSP}€ is required.`);
    expect(getCouponReasonText("es", "COUPON_MIN_AMOUNT", { min: 37.5 }, "").text).toBe(`Se requiere un importe mínimo de 37,50${NBSP}€.`);
  });

  it("code inconnu : texte français du serveur", () => {
    expect(getCouponReasonText("de", "COUPON_NEW_REASON", undefined, "Ce code promo est suspendu")).toEqual({ text: "Ce code promo est suspendu.", translated: false });
    expect(getCouponReasonText("en", "COUPON_MIN_AMOUNT", undefined, "Montant minimum requis.")).toEqual({ text: "Montant minimum requis.", translated: false });
  });

  it("M-B complet sans second point avant la phrase finale", () => {
    const reason = getCouponReasonText("de", "COUPON_EXPIRED", undefined, "").text;
    expect(getCouponTexts("de").noLongerApplies("NOEL10", reason)).toBe("Ihr Code NOEL10 gilt für diese Buchung nicht mehr. Dieser Code ist abgelaufen. Der angezeigte Preis gilt ohne Code.");
    expect(getCouponTexts("fr").noLongerApplies("NOEL10", getCouponReasonText("fr", "COUPON_EXPIRED", undefined, "").text)).toBe("Votre code NOEL10 ne s'applique plus à cette réservation. Ce code a expiré. Le prix affiché est celui sans le code.");
  });
});

describe("15.1. M-A1, M-A2, M-A3 selon couponNotUsed avant et après", () => {
  const snap = (total: number, couponNotUsed: boolean, couponApplied = true) => ({ total, couponNotUsed, couponApplied });
  it("retenu → retenu → non retenu → retenu → non retenu → non retenu", () => {
    expect(getPriceUpdateVariant(snap(25, false), snap(35, false))).toBe("A1");
    expect(getPriceUpdateVariant(snap(95, false), snap(189, true))).toBe("A2");
    expect(getPriceUpdateVariant(snap(189, true), snap(95, false))).toBe("A3");
    expect(getPriceUpdateVariant(snap(189, true), snap(210, true))).toBeNull();
  });
  it("même montant ou aucun code : pas de bandeau", () => {
    expect(getPriceUpdateVariant(snap(35, false), snap(35.004, false))).toBeNull();
    expect(getPriceUpdateVariant(snap(35, false, false), snap(45, false, false))).toBeNull();
  });
  it("jamais « s'applique toujours » quand le code n'est pas utilisé (long séjour)", () => {
    const longStay = (nights: number) => {
      const price = calculateBookingPrice({ serviceType: "BOARDING", pets: [dog], startDate: "2027-03-01", endDate: `2027-03-${String(1 + nights).padStart(2, "0")}`, startTime: "18:00", endTime: "18:00", requestedAt: new Date(Date.UTC(2026, 11, 7)) });
      const coupon = calculateCouponDiscount({ totalAmount: price.priceBeforeDiscounts, discountType: "FIXED_AMOUNT", discountValue: 10 });
      const selected = selectBestBookingDiscount({ originalAmount: price.priceBeforeDiscounts, automaticFinalAmount: price.total - price.lastMinuteFee, automaticSource: price.gridDiscount.source, coupon: { code: "NOEL10", discountType: "FIXED_AMOUNT", finalAmount: coupon.finalAmount }, isPremium: false });
      return snap(selected.finalAmount, selected.couponNotUsed);
    };
    const short = longStay(3);
    const long = longStay(20);
    expect(short.couponNotUsed).toBe(false);
    expect(long.couponNotUsed).toBe(true);
    expect(getPriceUpdateVariant(short, long)).toBe("A2");
    expect(getPriceUpdateVariant(long, short)).toBe("A3");
    expect(getPriceUpdatedText("fr", short.total, long.total, "NOEL10", "A2")).not.toContain("toujours");
  });
  it("textes M-A dans les quatre langues, montants formatés", () => {
    expect(getPriceUpdatedText("fr", 25, 35, "NOEL10", "A1")).toBe(`Le prix est passé de 25${NBSP}€ à 35${NBSP}€. Votre code NOEL10 s'applique toujours.`);
    expect(getPriceUpdatedText("de", 1121.5, 1046.5, "NOEL10", "A1")).toBe(`Der Preis hat sich von 1.121,50${NBSP}€ auf 1.046,50${NBSP}€ geändert. Ihr Code NOEL10 gilt weiterhin.`);
    expect(getPriceUpdatedText("de", 95, 189, "NOEL10", "A2")).toBe(`Der Preis hat sich von 95${NBSP}€ auf 189${NBSP}€ geändert. Ihr Code NOEL10 wird nicht mehr verwendet, weil ein anderer Rabatt für Sie günstiger ist. Er wird dabei nicht verbraucht.`);
    expect(getPriceUpdatedText("de", 189, 95, "NOEL10", "A3")).toBe(`Der Preis hat sich von 189${NBSP}€ auf 95${NBSP}€ geändert. Ihr Code NOEL10 wird jetzt angewendet.`);
    expect(getPriceUpdatedText("en", 189, 95, "NOEL10", "A3")).toBe(`The price went from 189${NBSP}€ to 95${NBSP}€. Your code NOEL10 now applies.`);
    expect(getPriceUpdatedText("es", 95, 189, "NOEL10", "A2")).toBe(`El precio ha pasado de 95${NBSP}€ a 189${NBSP}€. Su código NOEL10 ya no se usa porque otro descuento es más ventajoso. No se ha consumido.`);
  });
});

describe("15.2. messages de succès et plafonnement", () => {
  it("quatre messages traduits, montants formatés, espace insécable avant « % »", () => {
    expect(getCouponSuccessText("de", "COUPON_PERCENT", { value: 10 }, "").text).toBe(`Rabatt von 10${NBSP}% angewendet.`);
    expect(getCouponSuccessText("de", "COUPON_FIXED", { amount: 3.5 }, "").text).toBe(`Rabatt von 3,50${NBSP}€ angewendet.`);
    expect(getCouponSuccessText("de", "COUPON_CAPPED", { amount: 20 }, "").text).toBe(`Rabatt auf 20${NBSP}€ begrenzt.`);
    expect(getCouponSuccessText("de", "COUPON_CUSTOM_TOTAL", { amount: 1121.5 }, "").text).toBe(`Sonderpreis angewendet: 1.121,50${NBSP}€.`);
    expect(getCouponSuccessText("fr", "COUPON_PERCENT", { value: 12.5 }, "").text).toBe(`Réduction de 12,5${NBSP}% appliquée.`);
    expect(getCouponSuccessText("fr", "COUPON_CUSTOM_TOTAL", { amount: 1121.5 }, "").text).toBe(`Tarif personnalisé appliqué${NBSP}: 1${NBSP}121,50${NBSP}€.`);
    expect(getCouponSuccessText("en", "COUPON_PERCENT", { value: 10 }, "").text).toBe("10% discount applied.");
    expect(getCouponSuccessText("en", "COUPON_CAPPED", { amount: 20 }, "").text).toBe(`Discount capped at 20${NBSP}€.`);
    expect(getCouponSuccessText("es", "COUPON_FIXED", { amount: 1121.5 }, "").text).toBe(`Descuento de 1121,50${NBSP}€ aplicado.`);
    for (const code of COUPON_MESSAGE_CODES) {
      for (const locale of supportedLocales) expect(getCouponSuccessText(locale, code, { value: 10, amount: 10 }, "x").translated).toBe(true);
    }
  });

  it("code inconnu : message français du serveur", () => {
    expect(getCouponSuccessText("de", "COUPON_NEW", {}, "Réduction de 10% appliquée")).toEqual({ text: "Réduction de 10% appliquée.", translated: false });
  });

  it("le plafond apparaît ou disparaît avec la durée, sans bandeau (succès, jamais M-B ni M-A)", () => {
    // Garderie : 35 € jusqu'à 10 h par jour, 45 € au-delà ; code de 8 € par
    // jour, plafond de 20 % (7 € puis 9 €).
    const message = (endTime: string) => {
      const price = calculateBookingPrice({ serviceType: "DAY_CARE", pets: [dog], startDate: "2027-03-05", endDate: "2027-03-05", startTime: "08:00", endTime, requestedAt: new Date(Date.UTC(2026, 11, 7)) });
      const result = calculateCouponDiscount({ totalAmount: price.priceBeforeDiscounts, discountType: "FIXED_AMOUNT", discountValue: 8, quantity: price.quantity });
      return getCouponSuccessText("fr", result.capped ? "COUPON_CAPPED" : "COUPON_FIXED", { amount: result.discountAmount }, "").text;
    };
    expect(message("18:00")).toBe(`Réduction plafonnée à 7${NBSP}€.`);
    expect(message("20:00")).toBe(`Réduction de 8${NBSP}€ appliquée.`);
    expect(message("18:00")).toBe(`Réduction plafonnée à 7${NBSP}€.`);
    // Même code : un changement de plafond n'est jamais un refus.
    expect(getCouponRefusal(200, { success: true, capped: true })).toBeNull();
  });

  it("traduction machine allemande « Angewendeter personalisierter Tarif: » supprimée", () => {
    const de = fs.readFileSync(path.join(process.cwd(), "src/lib/i18n.de.generated.ts"), "utf8");
    expect(de).not.toContain("Angewendeter personalisierter Tarif");
    expect(de).toContain('"Tarif personnalisé appliqué :": "Sonderpreis angewendet:"');
  });
});

describe("partie 7 : messages M-B à M-F dans les quatre langues", () => {
  it("allemand relu, repris tel quel", () => {
    const de = getCouponTexts("de");
    expect(de.notAppliedShort("NOEL10")).toBe("Code NOEL10 nicht angewendet. Der Preis gilt ohne Code.");
    expect(de.seeReason).toBe("Grund anzeigen");
    expect(getPriceChangedText("de", 1046.5)).toBe(`Der Preis hat sich geändert: Die Gesamtsumme beträgt jetzt 1.046,50${NBSP}€.`);
    expect(de.checkNewTotal).toBe("Gesamtsumme prüfen");
    expect(de.clickOkToApply).toBe("Klicken Sie auf „OK“, um Ihren Code anzuwenden.");
    expect(de.calculating).toBe(`Preis wird berechnet${NBSP}…`);
    expect(de.priceToCheck).toBe("Preis nicht aktuell");
    expect(de.recalcFailed).toBe("Der Preis konnte nicht neu berechnet werden.");
    expect(de.retry).toBe("Erneut versuchen");
    expect(de.updatedBadge).toBe("Aktualisiert");
  });

  it("aucun texte vide, aucun tiret long, textes différents du français", () => {
    const fr = getCouponTexts("fr");
    for (const locale of supportedLocales) {
      const texts = getCouponTexts(locale);
      for (const [key, value] of Object.entries(texts)) {
        const text = typeof value === "function" ? value("NOEL10", "Raison.", "NOEL10", "A1") : value;
        expect(text, `${locale}.${key}`).toBeTruthy();
        expect(text).not.toContain("—");
        if (locale !== "fr" && !["promoCodeLabel"].includes(key)) {
          const french = (fr as Record<string, unknown>)[key];
          expect(text).not.toBe(typeof french === "function" ? french("NOEL10", "Raison.", "NOEL10", "A1") : french);
        }
      }
    }
  });

  it("avis bleu (code non retenu) : phrase traduite, plus assemblée en français", () => {
    expect(getCouponTexts("fr").couponNotUsed("NOEL10")).toBe("Le code NOEL10 n’est pas utilisé pour cette réservation. Il n’est donc pas consommé.");
    expect(getCouponTexts("es").couponNotUsed("NOEL10")).toBe("El código NOEL10 no se usa en esta reserva. Por lo tanto, no se consume.");
    expect(page).not.toContain("{COUPON_NOT_USED_NOTICE}");
    const es = fs.readFileSync(path.join(process.cwd(), "src/lib/i18n.es.generated.ts"), "utf8");
    expect(es).not.toContain("el codigo");
  });

  it("messages locaux du champ traduits (« Code requis », « Sélectionnez vos dates d'abord »)", () => {
    expect(getCouponTexts("en").codeRequired).toBe("Code required");
    expect(getCouponTexts("es").selectDatesFirst).toBe("Seleccione primero sus fechas");
    expect(getCouponTexts("de").connectionError).toBe("Verbindungsfehler");
    expect(page).not.toMatch(/error: "Code requis"|error: "Sélectionnez vos dates d'abord"|"Erreur de connexion" \}/);
  });
});

describe("partie 3 : un seul bandeau dans la barre, dans l'ordre", () => {
  it("M-C, offre 1re réservation, M-B, M-F, M-A", () => {
    expect(BAR_BANNER_ORDER).toEqual(["PRICE_CHANGED", "FIRST_BOOKING_OFFER_CHANGED", "ISOLATED_NIGHT_CHANGED", "COUPON_REMOVED", "RECALC_FAILED", "PRICE_UPDATED"]);
    expect(pickBarBanner({ PRICE_UPDATED: true, RECALC_FAILED: true, COUPON_REMOVED: true })).toBe("COUPON_REMOVED");
    expect(pickBarBanner({ PRICE_UPDATED: true, PRICE_CHANGED: true })).toBe("PRICE_CHANGED");
    expect(pickBarBanner({ PRICE_UPDATED: true, RECALC_FAILED: true })).toBe("RECALC_FAILED");
    expect(pickBarBanner({})).toBeNull();
  });
});

describe("15.3 et 15.4 dans la page", () => {
  it("coupon automatique jamais écrit dans le champ avant d'être appliqué, refus silencieux", () => {
    expect(page).not.toContain("promoCode: data.autoCoupon.code");
    expect(page).toContain("setAutoCouponCode(data.autoCoupon.code.trim().toUpperCase())");
    expect(page).toMatch(/if \(isAuto\) \{\n\s+\/\/ Jamais appliqué : aucun message, champ vide/);
  });
  it("après un M-B, aucune nouvelle tentative automatique", () => {
    expect(page).toContain("if (autoCouponTriedRef.current === autoCouponCode || autoCouponTriedRef.current === `${autoCouponCode}|${couponQuoteKey}`) return;");
  });
});
