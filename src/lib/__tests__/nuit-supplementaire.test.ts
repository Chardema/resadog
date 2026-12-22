import { describe, expect, it, vi } from "vitest";
import { resolveBookingTotal, selectBestBookingDiscount } from "@/lib/booking-discounts";
import {
  expireExtraNightCheckout,
  getBookingExtraNightDiscount,
  getExtraNightOffer,
  isExtraNightEnabled,
  pickExtraNightEmailOption,
  previewTunnelExtraNight,
  quoteExtraNight,
  settleExtraNightCheckout,
  startExtraNightCheckout,
  type CheckoutSessionView,
  type ExtraNightBooking,
  type ExtraNightDraft,
  type ExtraNightGateway,
  type ExtraNightLockedRepository,
  type ExtraNightRecord,
  type ExtraNightRepository,
} from "@/lib/extra-night";
import { buildExtraNightEmailBlock, EXTRA_NIGHT_TEXTS } from "@/lib/extra-night-texts";
import { calculateBookingPrice, getExtraNightDiscount, LAST_MINUTE_FEE } from "@/lib/pricing";

// Nuit supplémentaire : prix, non-cumul, proposition depuis l'e-mail, double
// clic, webhook répété, retour tardif, place reprise, échec. Stripe et la base
// sont des doubles en mémoire ; aucune requête réseau.

const NOW = new Date("2027-03-01T10:00:00.000Z");
const DOG = { id: "pet-dog", species: "DOG" as const, age: 5 };
const CAT = { id: "pet-cat", species: "CAT" as const, age: 5 };

const priceOf = (pets: (typeof DOG | typeof CAT)[], startDate: string, endDate: string) =>
  calculateBookingPrice({ serviceType: "BOARDING", pets, startDate, endDate, startTime: "10:00", endTime: "10:00", requestedAt: NOW });

function booking(overrides: Partial<ExtraNightBooking> = {}): ExtraNightBooking {
  const pets = overrides.pets ?? [DOG];
  const startDate = overrides.startDate ?? "2027-04-10";
  const endDate = overrides.endDate ?? "2027-04-12";
  const resolved = resolveBookingTotal({ price: priceOf(pets as typeof DOG[], startDate, endDate), isPremium: false });
  return {
    id: "booking-1",
    clientId: "client-1",
    status: "CONFIRMED",
    serviceType: "BOARDING",
    paymentPlan: "FULL",
    startDate,
    endDate,
    startTime: "10:00",
    endTime: "10:00",
    totalPrice: resolved.finalTotal,
    priceBeforeDiscounts: resolved.selected.originalAmount,
    discountSource: resolved.selected.source,
    discountAmount: resolved.selected.discountAmount,
    pets,
    clientEmail: "client.fictif@example.test",
    stripeCustomerId: "cus_fictif",
    ...overrides,
  };
}

const deps = (free = true) => ({
  now: NOW,
  isPremium: vi.fn(async () => false),
  isNightFree: vi.fn(async () => free),
});

describe("réglage NUIT_SUPPLEMENTAIRE_ACTIVE", () => {
  it("est désactivé quand il est absent ou différent de true", () => {
    expect(isExtraNightEnabled({})).toBe(false);
    expect(isExtraNightEnabled({ NUIT_SUPPLEMENTAIRE_ACTIVE: "false" })).toBe(false);
    expect(isExtraNightEnabled({ NUIT_SUPPLEMENTAIRE_ACTIVE: "true" })).toBe(true);
  });

  it("désactivé : aucune proposition, aucune lecture de place", async () => {
    const d = deps();
    const offer = await getExtraNightOffer(booking(), null, d, { enabled: false });
    expect(offer).toMatchObject({ eligible: false, reason: "DISABLED" });
    expect(d.isNightFree).not.toHaveBeenCalled();
  });
});

describe("prix de la nuit à −20 %", () => {
  it("chien : 90 € deviennent 126 €, nuit à 36 € au lieu de 45 €", () => {
    expect(priceOf([DOG], "2027-04-10", "2027-04-12").total).toBe(90);
    for (const side of ["BEFORE", "AFTER"] as const) {
      const quote = quoteExtraNight({ serviceType: "BOARDING", pets: [DOG], startDate: "2027-04-10", endDate: "2027-04-12", startTime: "10:00", endTime: "10:00", side, isPremium: false, requestedAt: NOW });
      expect(quote).toMatchObject({ finalCents: 12600, nightPriceCents: 4500, nightDiscountCents: 900, discountSource: "EXTRA_NIGHT" });
    }
  });

  it("chat : 70 € deviennent 98 €, nuit à 28 € au lieu de 35 €", () => {
    expect(priceOf([CAT], "2027-04-10", "2027-04-12").total).toBe(70);
    const quote = quoteExtraNight({ serviceType: "BOARDING", pets: [CAT], startDate: "2027-04-10", endDate: "2027-04-12", startTime: "10:00", endTime: "10:00", side: "AFTER", isPremium: false, requestedAt: NOW });
    expect(quote).toMatchObject({ finalCents: 9800, nightPriceCents: 3500, nightDiscountCents: 700 });
    expect(getExtraNightDiscount("CAT")).toBe(7);
  });

  it("13 → 14 périodes chien : 585 € avant, 567 € avec la longue durée, jamais 36 € demandés", () => {
    expect(priceOf([DOG], "2027-04-10", "2027-04-23")).toMatchObject({ quantity: 13, total: 585 });
    const quote = quoteExtraNight({ serviceType: "BOARDING", pets: [DOG], startDate: "2027-04-10", endDate: "2027-04-23", startTime: "10:00", endTime: "10:00", side: "AFTER", isPremium: false, requestedAt: NOW });
    expect(quote).toMatchObject({ finalCents: 56700, discountSource: "LONG_STAY", priceBeforeDiscountsCents: 63000 });
    expect(quote!.finalCents - 58500).toBe(-1800);
    expect(quote!.finalCents - 58500).not.toBe(3600);
  });

  it("une seule remise, la plus avantageuse : la nuit ne se cumule pas avec un code", () => {
    const best = selectBestBookingDiscount({
      originalAmount: 135,
      automaticSource: "NONE",
      automaticFinalAmount: 135,
      coupon: { code: "FICTIF", discountType: "FIXED_AMOUNT", finalAmount: 120 },
      isPremium: false,
      extraNightFinalAmount: 126,
    });
    expect(best.source).toBe("COUPON");
    expect(best.finalAmount).toBe(120);
    const night = selectBestBookingDiscount({ originalAmount: 135, automaticFinalAmount: 135, isPremium: true, extraNightFinalAmount: 126 });
    expect(night.source).toBe(night.premiumDiscount ? "PREMIUM" : "EXTRA_NIGHT");
    expect(night.finalAmount).toBeLessThanOrEqual(126);
  });

  it("supplément de dernière minute : jamais dans l'écart de l'extension", () => {
    const soon = new Date("2027-04-09T20:00:00.000Z");
    const quote = quoteExtraNight({ serviceType: "BOARDING", pets: [DOG], startDate: "2027-04-10", endDate: "2027-04-12", startTime: "10:00", endTime: "10:00", side: "AFTER", isPremium: false, requestedAt: soon });
    expect(priceOf([DOG], "2027-04-10", "2027-04-12").lastMinuteFee).toBe(0);
    expect(LAST_MINUTE_FEE).toBe(10);
    expect(quote!.finalCents).toBe(12600);
  });

  it("refusée hors hébergement ou avec plusieurs animaux", () => {
    const input = { startDate: "2027-04-10", endDate: "2027-04-12", side: "AFTER" as const, isPremium: false, requestedAt: NOW };
    expect(quoteExtraNight({ ...input, serviceType: "DAY_CARE", pets: [DOG] })).toBeNull();
    expect(quoteExtraNight({ ...input, serviceType: "BOARDING", pets: [DOG, { ...DOG, id: "pet-2" }] })).toBeNull();
  });
});

describe("tunnel de réservation", () => {
  const tunnel = { pet: DOG, startTime: "10:00", endTime: "10:00", isPremium: false, requestedAt: NOW };

  it("aperçu chien : 90 € deviennent 126 €, avant ou après", () => {
    for (const side of ["BEFORE", "AFTER"] as const) {
      const preview = previewTunnelExtraNight({ ...tunnel, startDate: "2027-04-10", endDate: "2027-04-12", side });
      expect(preview).toMatchObject({ side, originalPeriods: 2, originalTotalCents: 9000, newTotalCents: 12600, nightCents: 3600, nightFullCents: 4500, otherDiscountBetter: false });
    }
    expect(previewTunnelExtraNight({ ...tunnel, startDate: "2027-04-10", endDate: "2027-04-12", side: "BEFORE" })).toMatchObject({ startDate: "2027-04-09", endDate: "2027-04-12" });
  });

  it("aperçu chat : 70 € deviennent 98 €", () => {
    const preview = previewTunnelExtraNight({ ...tunnel, pet: CAT, startDate: "2027-04-10", endDate: "2027-04-12", side: "AFTER" });
    expect(preview).toMatchObject({ originalTotalCents: 7000, newTotalCents: 9800 });
  });

  it("aperçu 13 → 14 périodes : 585 € puis 567 €, la longue durée l'emporte (N5)", () => {
    const preview = previewTunnelExtraNight({ ...tunnel, startDate: "2027-04-10", endDate: "2027-04-23", side: "AFTER" });
    expect(preview).toMatchObject({ originalPeriods: 13, originalTotalCents: 58500, newTotalCents: 56700, otherDiscountBetter: true });
  });

  it("aucune nuit avant une garde qui commence trop tôt", () => {
    const soon = new Date("2027-04-09T09:00:00.000Z");
    expect(previewTunnelExtraNight({ ...tunnel, requestedAt: soon, startDate: "2027-04-10", endDate: "2027-04-12", side: "BEFORE" })).toBeNull();
  });

  it("création de la demande : la remise de la nuit est recalculée côté serveur", () => {
    const request = { enabled: true, side: "AFTER" as const, serviceType: "BOARDING", pets: [DOG], startDate: "2027-04-10", endDate: "2027-04-13", startTime: "10:00", endTime: "10:00", extendedQuantity: 3, requestedAt: NOW };
    expect(getBookingExtraNightDiscount(request)).toBe(9);
    expect(getBookingExtraNightDiscount({ ...request, pets: [CAT] })).toBe(7);
    const resolved = resolveBookingTotal({ price: priceOf([DOG], "2027-04-10", "2027-04-13"), isPremium: false, extraNightDiscount: 9 });
    expect(resolved.finalTotal).toBe(126);
    expect(resolved.selected.source).toBe("EXTRA_NIGHT");
  });

  it("création de la demande : refusée si le réglage est désactivé ou les dates ne collent pas", () => {
    const request = { enabled: true, side: "AFTER" as const, serviceType: "BOARDING", pets: [DOG], startDate: "2027-04-10", endDate: "2027-04-13", startTime: "10:00", endTime: "10:00", extendedQuantity: 3, requestedAt: NOW };
    expect(getBookingExtraNightDiscount({ ...request, enabled: false })).toBeNull();
    expect(getBookingExtraNightDiscount({ ...request, extendedQuantity: 4 })).toBeNull();
    expect(getBookingExtraNightDiscount({ ...request, pets: [DOG, { ...DOG, id: "pet-2" }] })).toBeNull();
    expect(getBookingExtraNightDiscount({ ...request, serviceType: "DAY_CARE" })).toBeNull();
  });
});

describe("bloc de l'e-mail de confirmation", () => {
  it("annonce le complément réel et les nouveaux horaires, sans lien de paiement", () => {
    const block = buildExtraNightEmailBlock({
      locale: "fr", side: "AFTER", nightStart: "2027-04-12", nightEnd: "2027-04-13", newStartDate: "2027-04-10", newEndDate: "2027-04-13",
      startTime: "10:00", endTime: "10:00", amountDueCents: 3600, nightFullCents: 4500, nightDiscounted: true,
    });
    expect(block.offer).toContain("36");
    expect(block.offer).toContain("45");
    expect(block.button).toBe(EXTRA_NIGHT_TEXTS.fr.seeOffer);
    expect(block.times).toContain("10");
  });

  it("allemand : « Uhr » n'apparaît qu'une fois", () => {
    const block = buildExtraNightEmailBlock({
      locale: "de", side: "BEFORE", nightStart: "2027-04-09", nightEnd: "2027-04-10", newStartDate: "2027-04-09", newEndDate: "2027-04-12",
      startTime: "10:00", endTime: "10:00", amountDueCents: 3600, nightFullCents: 4500, nightDiscounted: true,
    });
    expect(block.times.match(/Uhr/g)?.length ?? 0).toBeLessThanOrEqual(1);
  });

  it("aucun texte ne promet « aucun débit au clic » ni un complément à 0 €", () => {
    const all = JSON.stringify(EXTRA_NIGHT_TEXTS);
    expect(all).not.toMatch(/Aucun débit au clic/i);
    expect(all).not.toMatch(/Complément débité 0/i);
    expect(all).not.toMatch(/[\u2013\u2014]/);
  });
});

// ---------------------------------------------------------------------------
// Doubles en mémoire
// ---------------------------------------------------------------------------

function memory(initial: ExtraNightBooking) {
  const state = {
    booking: { ...initial },
    record: null as ExtraNightRecord | null,
    sessions: new Map<string, CheckoutSessionView & { key: string }>(),
    intents: new Map<string, { id: string; status: string; amount: number }>(),
    captures: [] as string[],
    cancels: [] as string[],
    isolated: [] as string[],
    nightFree: true,
    captureFails: false,
  };

  const repo: ExtraNightRepository = {
    loadBooking: async () => ({ ...state.booking }),
    loadRecord: async () => (state.record ? { ...state.record } : null),
    openAttempt: async ({ draft, expectedAttempt, expiresAt }) => {
      const current = state.record?.checkoutAttempt ?? null;
      if (current !== expectedAttempt) return null;
      state.record = {
        ...draft,
        id: "night-1",
        status: "AWAITING_PAYMENT",
        checkoutAttempt: (current ?? -1) + 1,
        checkoutExpiresAt: expiresAt,
        stripeCheckoutSessionId: null,
        stripePaymentIntentId: null,
      };
      return { ...state.record };
    },
    saveCheckoutSession: async (_id, attempt, sessionId) => {
      if (!state.record || state.record.checkoutAttempt !== attempt) return false;
      state.record.stripeCheckoutSessionId = sessionId;
      return true;
    },
    isolate: async (draft: ExtraNightDraft, reason) => {
      state.isolated.push(reason);
      state.record = {
        ...draft,
        id: "night-1",
        status: "ISOLATED",
        checkoutAttempt: state.record?.checkoutAttempt ?? 0,
        checkoutExpiresAt: null,
        stripeCheckoutSessionId: null,
        stripePaymentIntentId: null,
      };
      return state.record;
    },
  };

  const gateway: ExtraNightGateway = {
    createCheckoutSession: vi.fn(async ({ idempotencyKey, record }) => {
      const existing = [...state.sessions.values()].find((session) => session.key === idempotencyKey);
      if (existing) return existing;
      const id = `cs_fictif_${state.sessions.size + 1}`;
      const session = { id, status: "open" as const, url: `https://paiement.example.test/${id}`, key: idempotencyKey };
      state.sessions.set(id, session);
      state.intents.set(`pi_${id}`, { id: `pi_${id}`, status: "requires_capture", amount: record.amountDueCents });
      return session;
    }),
    retrieveCheckoutSession: async (id) => state.sessions.get(id)!,
    expireCheckoutSession: vi.fn(async (id) => {
      const session = state.sessions.get(id)!;
      if (session.status === "open") session.status = "expired";
    }),
    retrievePaymentIntent: async (id) => ({ ...state.intents.get(id)! }),
    capturePaymentIntent: vi.fn(async (id) => {
      if (state.captureFails) throw new Error("carte refusée");
      const intent = state.intents.get(id)!;
      if (intent.status === "requires_capture") {
        intent.status = "succeeded";
        state.captures.push(id);
      }
    }),
    cancelPaymentIntent: vi.fn(async (id) => {
      const intent = state.intents.get(id)!;
      if (intent.status === "requires_capture") {
        intent.status = "canceled";
        state.cancels.push(id);
      }
    }),
  };

  const locked: ExtraNightLockedRepository = {
    loadRecordById: async () => (state.record ? { ...state.record } : null),
    loadBooking: async () => ({ ...state.booking }),
    applyExtension: async (record, paymentIntentId) => {
      state.booking.startDate = record.newStartDate;
      state.booking.endDate = record.newEndDate;
      state.booking.totalPrice = Math.round(state.booking.totalPrice * 100 + record.amountDueCents) / 100;
      state.record = { ...state.record!, status: "PAID", stripePaymentIntentId: paymentIntentId };
    },
    close: async (_id, status, paymentIntentId) => {
      state.record = { ...state.record!, status, stripePaymentIntentId: paymentIntentId };
    },
    isolatePaid: async (_id, reason, paymentIntentId) => {
      state.isolated.push(reason);
      state.record = { ...state.record!, status: "ISOLATED", stripePaymentIntentId: paymentIntentId };
    },
    isNightFree: async () => state.nightFree,
  };

  const log = vi.fn();
  const start = (side: "BEFORE" | "AFTER" = "AFTER", userId = "client-1") =>
    startExtraNightCheckout(
      { bookingId: state.booking.id, userId, side, locale: "fr", returnBaseUrl: "https://site.example.test" },
      { now: NOW, isPremium: async () => false, isNightFree: async () => state.nightFree, repo, gateway, log }
    );
  const complete = (sessionId: string) => {
    state.sessions.get(sessionId)!.status = "complete";
    return settleExtraNightCheckout(
      { id: sessionId, metadata: { type: "extra_night", extraNightId: "night-1", bookingId: state.booking.id }, paymentIntentId: `pi_${sessionId}` },
      { now: NOW, gateway, withLock: (_id, fn) => fn(locked), log }
    );
  };
  return { state, repo, gateway, locked, log, start, complete };
}

describe("proposition depuis l'e-mail", () => {
  it("l'ouverture de la proposition ne touche ni Stripe ni la base", async () => {
    const env = memory(booking());
    const offer = await getExtraNightOffer(env.state.booking, null, deps());
    expect(offer.eligible).toBe(true);
    if (offer.eligible) {
      expect(offer.options.map((option) => [option.side, option.amountDueCents, option.newTotalCents])).toEqual([
        ["BEFORE", 3600, 12600],
        ["AFTER", 3600, 12600],
      ]);
    }
    expect(env.gateway.createCheckoutSession).not.toHaveBeenCalled();
    expect(env.state.record).toBeNull();
  });

  it("e-mail : propose l'après de préférence, jamais un solde négatif", async () => {
    const offer = await getExtraNightOffer(booking(), null, deps());
    expect(pickExtraNightEmailOption(offer)?.side).toBe("AFTER");
    const negative = await getExtraNightOffer(booking({ endDate: "2027-04-23" }), null, deps());
    expect(pickExtraNightEmailOption(negative)).toBeNull();
    expect(pickExtraNightEmailOption(await getExtraNightOffer(booking(), null, deps(false)))).toBeNull();
  });

  it("refuse un autre titulaire", async () => {
    const env = memory(booking());
    expect(await env.start("AFTER", "intrus")).toEqual({ kind: "REFUSED", reason: "NOT_FOUND" });
    expect(env.gateway.createCheckoutSession).not.toHaveBeenCalled();
  });

  it("refuse une garde déjà commencée, non confirmée ou à plusieurs animaux", async () => {
    const started = await getExtraNightOffer(booking({ startDate: "2027-02-27" }), null, deps());
    expect(started).toMatchObject({ eligible: false, reason: "STARTED" });
    expect(await getExtraNightOffer(booking({ status: "PENDING" }), null, deps())).toMatchObject({ reason: "NOT_CONFIRMED" });
    expect(await getExtraNightOffer(booking({ pets: [DOG, { ...DOG, id: "pet-2" }] }), null, deps())).toMatchObject({ reason: "SEVERAL_PETS" });
  });

  it("refuse une garde payée avec une autre remise (code, Premium…)", async () => {
    const offer = await getExtraNightOffer(booking({ discountSource: "COUPON" }), null, deps());
    expect(offer).toMatchObject({ eligible: false, reason: "OTHER_DISCOUNT" });
  });

  it("double clic : une seule session Stripe, même lien", async () => {
    const env = memory(booking());
    const first = await env.start();
    const second = await env.start();
    expect(first).toEqual({ kind: "REDIRECT", url: "https://paiement.example.test/cs_fictif_1" });
    expect(second).toEqual(first);
    expect(env.gateway.createCheckoutSession).toHaveBeenCalledTimes(1);
    expect(env.state.record).toMatchObject({ status: "AWAITING_PAYMENT", amountDueCents: 3600, checkoutAttempt: 0 });
  });

  it("changement de côté avant paiement : l'ancienne session est expirée", async () => {
    const env = memory(booking());
    await env.start("AFTER");
    const result = await env.start("BEFORE");
    expect(env.gateway.expireCheckoutSession).toHaveBeenCalledWith("cs_fictif_1");
    expect(result).toEqual({ kind: "REDIRECT", url: "https://paiement.example.test/cs_fictif_2" });
    expect(env.state.record).toMatchObject({ side: "BEFORE", newStartDate: "2027-04-09", checkoutAttempt: 1 });
  });

  it("retour bancaire incertain : vérification en cours, aucun second paiement", async () => {
    const env = memory(booking());
    await env.start();
    env.state.sessions.get("cs_fictif_1")!.status = "complete";
    expect(await env.start()).toEqual({ kind: "PAYMENT_PENDING" });
    expect(await env.start("BEFORE")).toEqual({ kind: "PAYMENT_PENDING" });
    expect(env.gateway.createCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it("solde négatif (13 → 14 périodes) : isolé, journalisé, aucun appel Stripe", async () => {
    const env = memory(booking({ startDate: "2027-04-10", endDate: "2027-04-23" }));
    expect(env.state.booking.totalPrice).toBe(585);
    expect(await env.start()).toEqual({ kind: "ISOLATED" });
    expect(env.state.isolated).toEqual(["NEGATIVE_OR_ZERO_BALANCE"]);
    expect(env.state.record).toMatchObject({ status: "ISOLATED", amountDueCents: -1800, newTotalCents: 56700 });
    expect(env.log).toHaveBeenCalledWith(expect.stringContaining("isolée"), expect.objectContaining({ reason: "NEGATIVE_OR_ZERO_BALANCE" }));
    expect(env.gateway.createCheckoutSession).not.toHaveBeenCalled();
    expect(await env.start()).toEqual({ kind: "ISOLATED" });
  });

  it("solde autorisé (acompte et solde) : jamais utilisé pour le supplément, isolé", async () => {
    const env = memory(booking({ paymentPlan: "DEPOSIT_BALANCE" }));
    expect(await env.start()).toEqual({ kind: "ISOLATED" });
    expect(env.state.isolated).toEqual(["AUTHORIZED_BALANCE"]);
    expect(env.gateway.createCheckoutSession).not.toHaveBeenCalled();
  });

  it("nuit déjà prise à l'ouverture : indisponible, rien n'est créé", async () => {
    const env = memory(booking());
    env.state.nightFree = false;
    expect(await env.start()).toEqual({ kind: "UNAVAILABLE" });
    expect(env.state.record).toBeNull();
  });
});

describe("webhook checkout.session.completed", () => {
  it("place libre : capture sous le verrou, une seule extension même si le webhook est répété", async () => {
    const env = memory(booking());
    await env.start();
    expect(await env.complete("cs_fictif_1")).toBe("APPLIED");
    expect(await env.complete("cs_fictif_1")).toBe("DUPLICATE");
    expect(env.state.captures).toEqual(["pi_cs_fictif_1"]);
    expect(env.state.booking).toMatchObject({ endDate: "2027-04-13", totalPrice: 126 });
    expect(env.state.record).toMatchObject({ status: "PAID" });
    expect(await env.start()).toEqual({ kind: "ALREADY_PAID" });
  });

  it("place reprise entre-temps (N3) : autorisation libérée, garde initiale intacte", async () => {
    const env = memory(booking());
    await env.start();
    env.state.nightFree = false;
    expect(await env.complete("cs_fictif_1")).toBe("UNAVAILABLE");
    expect(env.state.captures).toEqual([]);
    expect(env.state.cancels).toEqual(["pi_cs_fictif_1"]);
    expect(env.state.booking).toMatchObject({ endDate: "2027-04-12", totalPrice: 90 });
    expect(env.state.record).toMatchObject({ status: "UNAVAILABLE" });
  });

  it("capture refusée (N4) : distincte de N3, garde initiale intacte, aucun débit", async () => {
    const env = memory(booking());
    await env.start();
    env.state.captureFails = true;
    expect(await env.complete("cs_fictif_1")).toBe("FAILED");
    expect(env.state.record).toMatchObject({ status: "FAILED" });
    expect(env.state.cancels).toEqual(["pi_cs_fictif_1"]);
    expect(env.state.booking.totalPrice).toBe(90);
  });

  it("retour tardif d'une ancienne session : autorisation libérée, rien n'est appliqué", async () => {
    const env = memory(booking());
    await env.start("AFTER");
    await env.start("BEFORE");
    // L'ancienne session a été payée juste avant son expiration.
    env.state.sessions.get("cs_fictif_1")!.status = "open";
    expect(await env.complete("cs_fictif_1")).toBe("LATE_RELEASED");
    expect(env.state.cancels).toEqual(["pi_cs_fictif_1"]);
    expect(env.state.captures).toEqual([]);
    expect(env.state.booking.endDate).toBe("2027-04-12");
    expect(await env.complete("cs_fictif_2")).toBe("APPLIED");
    expect(env.state.booking).toMatchObject({ startDate: "2027-04-09", endDate: "2027-04-12", totalPrice: 126 });
  });

  it("garde modifiée entre-temps : échec, autorisation libérée", async () => {
    const env = memory(booking());
    await env.start();
    env.state.booking.status = "CANCELLED";
    expect(await env.complete("cs_fictif_1")).toBe("FAILED");
    expect(env.state.cancels).toEqual(["pi_cs_fictif_1"]);
  });

  it("paiement déjà capturé mais nuit prise : isolé pour l'équipe, aucun remboursement automatique", async () => {
    const env = memory(booking());
    await env.start();
    env.state.intents.get("pi_cs_fictif_1")!.status = "succeeded";
    env.state.nightFree = false;
    expect(await env.complete("cs_fictif_1")).toBe("ISOLATED");
    expect(env.state.isolated).toEqual(["NIGHT_TAKEN_AFTER_CAPTURE"]);
    expect(env.gateway.cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it("montant autorisé différent : refusé, autorisation libérée", async () => {
    const env = memory(booking());
    await env.start();
    env.state.intents.get("pi_cs_fictif_1")!.amount = 100;
    expect(await env.complete("cs_fictif_1")).toBe("FAILED");
    expect(env.state.captures).toEqual([]);
  });

  it("session expirée : tentative close, un nouvel essai reste possible", async () => {
    const env = memory(booking());
    await env.start();
    const expired = await expireExtraNightCheckout(
      { id: "cs_fictif_1", metadata: { type: "extra_night", extraNightId: "night-1", bookingId: "booking-1" } },
      { now: NOW, withLock: (_id, fn) => fn(env.locked) }
    );
    expect(expired).toBe("EXPIRED");
    expect(env.state.record?.status).toBe("FAILED");
    expect(await env.start()).toEqual({ kind: "REDIRECT", url: "https://paiement.example.test/cs_fictif_2" });
  });

  it("ignore les sessions d'un autre parcours", async () => {
    const env = memory(booking());
    const result = await settleExtraNightCheckout(
      { id: "cs_autre", metadata: { type: "booking" }, paymentIntentId: "pi_autre" },
      { gateway: env.gateway, withLock: (_id, fn) => fn(env.locked) }
    );
    expect(result).toBe("IGNORED");
  });
});
