import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-core";

// Décision de Christopher : une demande encore en attente (PENDING, pas encore
// acceptée par Mégane) s'annule toujours sans frais par le client, quel que
// soit le délai avant le début. Une réservation acceptée (CONFIRMED) garde le
// barème 48 h / 50 % (plan complet) et J-7 / 48 h (plan acompte).
// Stripe et Prisma sont simulés ; la base est un magasin en mémoire pour que
// le verrou CANCELLING (updateMany conditionnel) soit réel.

type Row = Record<string, unknown> & { id: string };
type Intent = { id: string; status: string; amount: number; amount_capturable: number; amount_received: number; currency: string };
type Refund = { id: string; payment_intent: string; amount: number; status: string };

const { store, prismaMock, stripeMock, language } = vi.hoisted(() => {
  const store = {
    bookings: new Map<string, Row>(),
    payments: new Map<string, Row>(),
    installments: new Map<string, Row>(),
    intents: new Map<string, Intent>(),
    refunds: [] as Refund[],
  };

  const matches = (row: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, expected]) => row[key] === expected || (row[key] == null && expected == null));

  const updateMany = (rows: Map<string, Row>) => vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    let count = 0;
    for (const row of rows.values()) {
      if (matches(row, where)) {
        Object.assign(row, data);
        count += 1;
      }
    }
    return { count };
  });

  const paymentOf = (bookingId: string) => [...store.payments.values()].find((row) => row.bookingId === bookingId) ?? null;

  const prismaMock = {
    booking: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; clientId: string } }) => {
        const row = store.bookings.get(where.id);
        if (!row || row.clientId !== where.clientId) return null;
        return { ...row, payment: paymentOf(row.id), client: { subscription: null } };
      }),
      updateMany: updateMany(store.bookings),
    },
    payment: {
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.payments.get(where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    bookingInstallment: {
      findFirst: vi.fn(async ({ where }: { where: { bookingId: string } }) => {
        const row = [...store.installments.values()].find((candidate) => candidate.bookingId === where.bookingId);
        return row ? { ...row } : null;
      }),
      updateMany: updateMany(store.installments),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = store.installments.get(where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback(prismaMock)),
  };

  let refundSeq = 0;
  const stripeMock = {
    paymentIntents: {
      retrieve: vi.fn(async (id: string) => {
        const intent = store.intents.get(id);
        if (!intent) throw new Error(`PI inconnu ${id}`);
        return { ...intent };
      }),
      capture: vi.fn(async (id: string, params: { amount_to_capture?: number }) => {
        const intent = store.intents.get(id)!;
        Object.assign(intent, { status: "succeeded", amount_received: params.amount_to_capture ?? intent.amount, amount_capturable: 0 });
        return { ...intent };
      }),
      cancel: vi.fn(async (id: string) => {
        const intent = store.intents.get(id)!;
        Object.assign(intent, { status: "canceled", amount_capturable: 0 });
        return { ...intent };
      }),
    },
    refunds: {
      list: vi.fn(async ({ payment_intent }: { payment_intent: string }) => ({
        data: store.refunds.filter((refund) => refund.payment_intent === payment_intent),
      })),
      create: vi.fn(async (params: { payment_intent: string; amount: number }) => {
        const refund = { id: `re_${++refundSeq}`, payment_intent: params.payment_intent, amount: params.amount, status: "succeeded" };
        store.refunds.push(refund);
        return refund;
      }),
    },
    checkout: { sessions: { retrieve: vi.fn(), expire: vi.fn() } },
  };

  return { store, prismaMock, stripeMock, language: { locale: "fr" as Locale } };
});

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "user_1", role: "CLIENT" } })) }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/stripe/config", () => ({ stripe: stripeMock }));
vi.mock("@/lib/loyalty-ledger", () => ({ reverseBookingLoyalty: vi.fn() }));
vi.mock("@/lib/direct-booking", () => ({ isDirectPayment: () => false }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: language.locale }),
}));

import { POST as cancelRoute } from "@/app/api/bookings/[bookingId]/cancel/route";

// Garde de 300 € le 26/04/2027 à 10:00 (Paris, UTC+2).
const START = new Date("2027-04-26T00:00:00.000Z");
const H10 = new Date("2027-04-25T22:00:00.000Z"); // 10 h avant le début
const H72 = new Date("2027-04-23T08:00:00.000Z"); // 72 h avant le début

function seed({
  status,
  plan = "FULL",
  intent,
}: {
  status: "PENDING" | "CONFIRMED";
  plan?: "FULL" | "DEPOSIT_BALANCE";
  intent: "requires_capture" | "succeeded";
}) {
  const cents = plan === "FULL" ? 30000 : 9000;
  store.bookings.set("booking_1", {
    id: "booking_1",
    clientId: "user_1",
    status,
    paymentPlan: plan,
    totalPrice: 300,
    startDate: START,
    startTime: "10:00",
    cancellationOrigin: null,
  });
  store.payments.set("payment_1", {
    id: "payment_1",
    bookingId: "booking_1",
    amount: cents / 100,
    capturedAmount: intent === "succeeded" ? cents / 100 : 0,
    status: intent === "succeeded" ? "SUCCEEDED" : "PROCESSING",
    stripePaymentId: "pi_1",
    paymentMethod: null,
    paidAt: null,
    refundedAt: null,
  });
  store.intents.set("pi_1", {
    id: "pi_1",
    status: intent,
    amount: cents,
    amount_capturable: intent === "requires_capture" ? cents : 0,
    amount_received: intent === "succeeded" ? cents : 0,
    currency: "eur",
  });
  if (plan === "DEPOSIT_BALANCE") {
    store.installments.set("inst_1", {
      id: "inst_1",
      bookingId: "booking_1",
      kind: "BALANCE",
      amount: 210,
      status: "SCHEDULED",
      stripePaymentIntentId: null,
      stripeCheckoutSessionId: null,
      refundedAmount: null,
      nextAttemptAt: new Date("2027-04-19T00:00:00.000Z"),
    });
  }
}

const cancel = async () => {
  const response = await cancelRoute(
    new NextRequest("http://localhost/api/bookings/booking_1/cancel", { method: "POST", body: JSON.stringify({ confirmed: true }) }),
    { params: Promise.resolve({ bookingId: "booking_1" }) }
  );
  return { status: response.status, body: await response.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  store.bookings.clear();
  store.payments.clear();
  store.installments.clear();
  store.intents.clear();
  store.refunds.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.useRealTimers());

describe("annulation d'une demande encore en attente : toujours sans frais", () => {
  it("plan complet, 10 h avant, empreinte non capturée : empreinte libérée, aucune capture", async () => {
    seed({ status: "PENDING", intent: "requires_capture" });
    vi.setSystemTime(H10);
    const { status, body } = await cancel();

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, policy: "FREE", amountRetained: 0, amountRefunded: 0 });
    expect(stripeMock.paymentIntents.cancel).toHaveBeenCalledWith(
      "pi_1",
      {},
      { idempotencyKey: "booking:booking_1:release-authorization" }
    );
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(store.bookings.get("booking_1")).toMatchObject({ status: "CANCELLED", cancellationOrigin: "CLIENT" });
    expect(store.payments.get("payment_1")).toMatchObject({ status: "REFUNDED", capturedAmount: 0, refundAmount: 0 });
  });

  it("plan complet, 10 h avant, paiement déjà encaissé : remboursement de 100 %", async () => {
    seed({ status: "PENDING", intent: "succeeded" });
    vi.setSystemTime(H10);
    const { body } = await cancel();

    expect(body).toMatchObject({ policy: "FREE", amountRefunded: 300, amountRetained: 0 });
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: "pi_1", amount: 30000 }),
      { idempotencyKey: "booking:booking_1:client-cancellation-refund" }
    );
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
    expect(store.payments.get("payment_1")).toMatchObject({ status: "REFUNDED", refundAmount: 300, refundStatus: "SUCCEEDED" });
  });

  it("plan acompte, 10 h avant : rien de retenu ni capturé, acompte libéré, solde fermé", async () => {
    seed({ status: "PENDING", plan: "DEPOSIT_BALANCE", intent: "requires_capture" });
    vi.setSystemTime(H10);
    const { body } = await cancel();

    expect(body).toMatchObject({ policy: "FREE", tier: "FREE", amountRetained: 0, amountRefunded: 0, amountReleased: 90 });
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
    expect(stripeMock.paymentIntents.cancel).toHaveBeenCalledWith(
      "pi_1",
      {},
      { idempotencyKey: "booking:booking_1:client-cancellation:deposit-release" }
    );
    expect(store.installments.get("inst_1")).toMatchObject({ status: "CANCELED", nextAttemptAt: null });
    expect(store.payments.get("payment_1")).toMatchObject({ status: "REFUNDED", capturedAmount: 0 });
    expect(store.bookings.get("booking_1")).toMatchObject({ status: "CANCELLED" });
  });

  it("plan acompte, 10 h avant, acompte déjà encaissé : remboursé en entier", async () => {
    seed({ status: "PENDING", plan: "DEPOSIT_BALANCE", intent: "succeeded" });
    vi.setSystemTime(H10);
    const { body } = await cancel();

    expect(body).toMatchObject({ policy: "FREE", amountRetained: 0, amountRefunded: 90 });
    expect(store.refunds).toEqual([expect.objectContaining({ payment_intent: "pi_1", amount: 9000 })]);
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
  });
});

describe("réservation acceptée : barème inchangé", () => {
  it("10 h avant, empreinte non capturée : capture de 50 % comme avant", async () => {
    seed({ status: "CONFIRMED", intent: "requires_capture" });
    vi.setSystemTime(H10);
    const { body } = await cancel();

    expect(body).toMatchObject({ policy: "LATE", amountRetained: 150 });
    expect(stripeMock.paymentIntents.capture).toHaveBeenCalledWith(
      "pi_1",
      { amount_to_capture: 15000 },
      { idempotencyKey: "booking:booking_1:late-cancellation-capture" }
    );
    expect(stripeMock.paymentIntents.cancel).not.toHaveBeenCalled();
  });

  it("72 h avant : annulation gratuite comme avant", async () => {
    seed({ status: "CONFIRMED", intent: "requires_capture" });
    vi.setSystemTime(H72);
    const { body } = await cancel();

    expect(body).toMatchObject({ policy: "FREE", amountRetained: 0 });
    expect(stripeMock.paymentIntents.cancel).toHaveBeenCalledWith(
      "pi_1",
      {},
      { idempotencyKey: "booking:booking_1:release-authorization" }
    );
    expect(stripeMock.paymentIntents.capture).not.toHaveBeenCalled();
  });
});

// Fenêtre de confirmation de /history : une demande en attente n'annonce plus
// de retenue, dans chaque langue ; une réservation acceptée garde le barème.
describe("fenêtre d'annulation de l'historique", () => {
  const FREE_FULL = "Cette demande n’a pas encore été acceptée : son annulation est gratuite, quel que soit le délai avant le début. L’autorisation sur votre carte est levée ou le paiement est remboursé intégralement.";
  const FREE_DEPOSIT = "Cette demande n’a pas encore été acceptée : son annulation est gratuite, quel que soit le délai avant le début. L’autorisation de l’acompte sur votre carte est levée ou l’acompte est remboursé intégralement, et le solde n’est pas prélevé.";

  const render = async (status: string, paymentPlan?: "DEPOSIT_BALANCE") => {
    const { BookingHistoryView } = await import("@/components/dashboard/BookingHistoryView");
    return renderToString(createElement(BookingHistoryView, {
      bookings: [],
      filter: "all",
      onFilterChange: () => {},
      now: new Date("2026-12-06T12:00:00.000Z"),
      bookingToCancel: {
        id: "b1",
        startDate: "2026-12-12T12:00:00.000Z",
        endDate: "2026-12-15T12:00:00.000Z",
        status,
        serviceType: "BOARDING",
        pets: [{ name: "Biscuit" }],
        totalPrice: 81,
        createdAt: "2026-12-01T12:00:00.000Z",
        paymentPlan,
      },
      cancelConfirmed: false,
      cancelLoading: false,
      cancelError: "",
      onAskCancel: () => {},
      onCancelConfirmedChange: () => {},
      onConfirmCancel: () => {},
      onCloseCancel: () => {},
    })).replace(/&#x27;/g, "'");
  };

  it("demande en attente : annulation gratuite, aucune retenue annoncée", async () => {
    for (const [plan, text] of [[undefined, FREE_FULL], ["DEPOSIT_BALANCE", FREE_DEPOSIT]] as const) {
      const html = await render("PENDING", plan);
      expect(html).toContain(text);
      expect(html).not.toMatch(/50 ?%/);
      expect(html).not.toContain("retenu");
    }
  });

  it("réservation acceptée : barème affiché comme avant", async () => {
    expect(await render("CONFIRMED")).toContain("En dessous de ce délai, 50% du paiement est retenu.");
    expect(await render("CONFIRMED", "DEPOSIT_BALANCE")).toContain("À moins de 48 h, 50 % du montant total est retenu.");
  });

  it("textes traduits à la main en anglais, espagnol et allemand", () => {
    const expected: Record<"en" | "es" | "de", [string, string]> = {
      en: [
        "This request has not been accepted yet: cancelling it is free, no matter how soon it starts. The card authorisation is released or the payment is refunded in full.",
        "This request has not been accepted yet: cancelling it is free, no matter how soon it starts. The deposit authorisation is released or the deposit is refunded in full, and the balance is not charged.",
      ],
      es: [
        "Esta solicitud aún no ha sido aceptada: su cancelación es gratuita, sin importar cuánto falte para el inicio. La autorización en su tarjeta se libera o el pago se reembolsa íntegramente.",
        "Esta solicitud aún no ha sido aceptada: su cancelación es gratuita, sin importar cuánto falte para el inicio. La autorización del anticipo se libera o el anticipo se reembolsa íntegramente, y el saldo no se cobra.",
      ],
      de: [
        "Diese Anfrage wurde noch nicht angenommen: Die Stornierung ist kostenlos, egal wie viel Zeit bis zum Beginn bleibt. Der reservierte Betrag wird freigegeben oder die Zahlung vollständig erstattet.",
        "Diese Anfrage wurde noch nicht angenommen: Die Stornierung ist kostenlos, egal wie viel Zeit bis zum Beginn bleibt. Der reservierte Betrag der Anzahlung wird freigegeben oder die Anzahlung vollständig erstattet, und die Restzahlung wird nicht abgebucht.",
      ],
    };
    for (const [locale, [full, deposit]] of Object.entries(expected) as Array<["en" | "es" | "de", [string, string]]>) {
      expect(translateFrenchText(FREE_FULL, locale)).toBe(full);
      expect(translateFrenchText(FREE_DEPOSIT, locale)).toBe(deposit);
    }
  });
});
