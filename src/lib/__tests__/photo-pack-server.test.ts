/**
 * Pack photos : règlement, webhook, acceptation, annulations, livraison.
 *
 * Test d'intégration sur une vraie base PostgreSQL migrée : il ne s'exécute
 * que si AUTH_DB_TESTS=1 (la CI applique les migrations avant les tests).
 * Comptes fictifs (example.test) supprimés à la fin. Stripe est simulé en
 * mémoire et les e-mails sont capturés : aucune requête ne sort.
 */
import { NextRequest } from "next/server";
import Stripe from "stripe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { session, mails, plan, fake } = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_dummy";
  process.env.RESEND_API_KEY = "re_test_dummy";
  process.env.CRON_SECRET = "cron-factice";
  return {
    session: { current: null as { user: { id: string; role: string } } | null },
    mails: { sent: [] as { to: string; subject: string; body: string; key?: string }[], failing: false },
    plan: { enabled: true },
    fake: { current: null as unknown as ReturnType<typeof import("../../../tests/helpers/stripe-simule")["createFakeStripe"]> },
  };
});

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
vi.mock("@/lib/stripe/config", async () => {
  const { createFakeStripe } = await import("../../../tests/helpers/stripe-simule");
  fake.current = createFakeStripe();
  return { stripe: fake.current.api };
});
vi.mock("@/lib/payment-plan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/payment-plan")>()),
  isPaymentPlanEnabled: () => plan.enabled,
}));
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (payload: { to: string | string[]; subject: string }, options?: { headers?: Record<string, string>; idempotencyKey?: string }) => {
        if (mails.failing) return { data: null, error: { name: "application_error", message: "panne simulée" } };
        mails.sent.push({
          to: String(payload.to), subject: payload.subject, body: JSON.stringify(payload),
          key: options?.headers?.["Idempotency-Key"] ?? options?.idempotencyKey,
        });
        return { data: { id: "mail_test" }, error: null };
      },
    };
  },
}));

import { prisma } from "@/lib/db/prisma";
import { addCalendarDays, getTodayDateKey } from "@/lib/booking-dates";
import { getLegalDocumentVersion } from "@/lib/legal";
import { getDeliveryDeadline, PHOTO_PACK_TERMS_VERSION } from "@/lib/photo-pack";
import {
  getPhotoPackEmailOffer, getPhotoPackReminderOffer, getPhotoPackView, handlePhotoPackCheckoutCompleted, listPhotoPackTeamViews,
  listPhotoPackViews, runPhotoPackMaintenance, savePhotoPackLink, settlePhotoPackForBooking, startPhotoPackCheckout,
} from "@/lib/photo-pack-server";
import { GET as clientGet, POST as clientPost } from "@/app/api/bookings/[bookingId]/photo-pack/route";
import { GET as download } from "@/app/api/bookings/[bookingId]/photo-pack/telecharger/route";
import { POST as teamPost } from "@/app/api/admin/bookings/[bookingId]/photo-pack/route";
import { DELETE as deleteBooking, PATCH as patchStatus } from "@/app/api/admin/bookings/[bookingId]/status/route";
import { PATCH as patchDirect } from "@/app/api/admin/bookings/direct/[bookingId]/route";
import { POST as noShow } from "@/app/api/admin/bookings/[bookingId]/no-show/route";
import { POST as clientCancel } from "@/app/api/bookings/[bookingId]/cancel/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";

const DOMAIN = "pack-photos.example.test";
const LINK = "https://www.swisstransfer.com/d/0f3a-transfert-factice";
const DAY_MS = 86400_000;
const eventIds: string[] = [];
let counter = 0;

type Row = { status?: "PENDING" | "CONFIRMED" | "IN_PROGRESS" | "COMPLETED"; service?: "BOARDING" | "DAY_CARE" | "HOUSE_SITTING" | "DROP_IN" | "DOG_WALKING"; deposit?: boolean; direct?: boolean; start?: string; end?: string; startTime?: string; endTime?: string; ready?: boolean };

/** Une garde factice, dans l'état qui suit la page de paiement de la garde. */
async function createBooking({ status = "PENDING", service = "BOARDING", deposit = false, direct = false, start, end, startTime = "10:00", endTime = "17:00", ready = true }: Row = {}) {
  counter += 1;
  const from = start ?? addCalendarDays(getTodayDateKey(), 60 + counter * 5);
  const to = end ?? (service === "BOARDING" ? addCalendarDays(from, 2) : from);
  const user = await prisma.user.create({ data: { email: `client-${counter}-${Date.now()}@${DOMAIN}`, name: "Client Factice", emailVerified: new Date() } });
  const pet = await prisma.pet.create({
    data: {
      ownerId: user.id, name: "Biscuit", breed: "Beagle", birthDate: new Date("2020-01-01"), birthDateVerifiedAt: new Date(), birthDateProofKey: "factice", weight: 12,
      gender: "MALE", spayedNeutered: true, medicalInfo: "Aucune", medications: "Aucun", behaviorNotes: "Calme", feedingSchedule: "Matin et soir",
      vetInfo: "Clinique factice", emergencyContact: "Contact factice",
    },
  });
  const amount = deposit ? 60 : 200;
  const intent = fake.current.addIntent({ amount: amount * 100, status: status === "PENDING" ? "requires_capture" : "succeeded", metadata: { type: "booking" } });
  const booking = await prisma.booking.create({
    data: {
      clientId: user.id, petId: pet.id, pets: { connect: { id: pet.id } }, status, serviceType: service, totalPrice: 200,
      startDate: new Date(`${from}T00:00:00Z`), endDate: new Date(`${to}T00:00:00Z`), startTime, endTime,
      ...(deposit ? { paymentPlan: "DEPOSIT_BALANCE" as const, depositAmount: 60, balanceAmount: 140 } : {}),
      payment: {
        create: {
          amount, capturedAmount: status === "PENDING" ? 0 : amount, status: status === "PENDING" ? "PROCESSING" : "SUCCEEDED", paidAt: status === "PENDING" ? null : new Date(),
          ...(direct ? { paymentMethod: "DIRECT_CASH" } : ready ? { stripePaymentId: intent.id, stripeCustomerId: "cus_test", stripeCheckoutSessionId: `cs_garde_${counter}_${Date.now()}` } : {}),
        },
      },
    },
    include: { payment: true },
  });
  return { id: booking.id, userId: user.id, email: user.email, careIntent: intent.id, from, to, checkoutId: booking.payment!.stripeCheckoutSessionId };
}
type Booking = Awaited<ReturnType<typeof createBooking>>;

const packOf = (booking: Booking) => prisma.photoPack.findUnique({ where: { bookingId: booking.id } });
const careOf = (booking: Booking) => prisma.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { payment: true } });
const careState = async (booking: Booking) => {
  const { status, totalPrice, depositAmount, updatedAt, payment } = await careOf(booking);
  return { status, totalPrice, depositAmount, updatedAt, payment };
};
const mailsTo = (booking: Booking, text = "") => mails.sent.filter((mail) => mail.to.includes(booking.email) && mail.subject.includes(text));

const as = (id: string, role = "CLIENT") => { session.current = { user: { id, role } }; };
const ctx = (booking: { id: string }) => ({ params: Promise.resolve({ bookingId: booking.id }) });
const post = (body: unknown, method = "POST") => new NextRequest("http://localhost:3000/api/test", { method, body: JSON.stringify(body) });
const get = (query = "") => new NextRequest(`http://localhost:3000/api/test${query}`);

const start = (booking: Booking, extra: Partial<Parameters<typeof startPhotoPackCheckout>[0]> = {}) =>
  startPhotoPackCheckout({ bookingId: booking.id, userId: booking.userId, consent: true, placement: "HISTORY", locale: "fr", baseUrl: "http://localhost:3000", ...extra });

/** Webhook réel, signature comprise. */
async function send(type: string, object: unknown, id = `evt_pack_${Date.now()}_${(counter += 1)}`) {
  eventIds.push(id);
  const payload = JSON.stringify({ id, object: "event", type, data: { object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_test_dummy" });
  return webhook(new NextRequest("http://localhost:3000/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } }));
}

/** Le client ajoute le pack et paie ; webhook reçu sauf demande contraire. */
async function buy(booking: Booking, { notify = true } = {}) {
  const started = await start(booking);
  expect(started).toMatchObject({ ok: true });
  const open = (await packOf(booking))!;
  const paid = fake.current.pay(open.stripeCheckoutSessionId!);
  if (notify) expect((await send("checkout.session.completed", paid.session)).status).toBe(200);
  return { ...paid, packId: open.id };
}
const accept = (booking: Booking) => { as("equipe", "ADMIN"); return patchStatus(post({ status: "CONFIRMED" }, "PATCH"), ctx(booking)); };
const teamCancel = (booking: Booking) => { as("equipe", "ADMIN"); return patchStatus(post({ status: "CANCELLED", confirmed: true, reason: "Motif factice" }, "PATCH"), ctx(booking)); };
const cancelByClient = (booking: Booking) => { as(booking.userId); return clientCancel(post({ confirmed: true }), ctx(booking)); };
const team = (booking: Booking, body: Record<string, unknown>, role = "ADMIN") => { as("equipe", role); return teamPost(post(body), ctx(booking)); };
const delivery = (extra = {}) => ({ action: "deliver", link: LINK, hasPassword: false, sharpPhotosConfirmed: true, noGpsConfirmed: true, ...extra });
const refundsOf = (intent: string) => fake.current.refunds.filter((refund) => refund.payment_intent === intent);

async function cleanup() {
  const users = { client: { email: { endsWith: `@${DOMAIN}` } } };
  await prisma.payment.deleteMany({ where: { booking: users } });
  await prisma.bookingNoShow.deleteMany({ where: { booking: users } });
  await prisma.loyaltyTransaction.deleteMany({ where: { booking: users } });
  await prisma.booking.deleteMany({ where: users });
  await prisma.pet.deleteMany({ where: { owner: { email: { endsWith: `@${DOMAIN}` } } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
  await prisma.stripeWebhookEvent.deleteMany({ where: { id: { in: eventIds.splice(0) } } });
}

describe.skipIf(process.env.AUTH_DB_TESTS !== "1")("pack photos sur base réelle", { timeout: 30_000 }, () => {
  const logs: string[] = [];
  beforeAll(cleanup);
  beforeEach(() => {
    process.env.PACK_PHOTOS_ACTIVE = "true";
    // Les e-mails ne sont construits qu'en production : « resend » est simulé
    // ci-dessus et toute requête réseau est refusée.
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Réseau interdit dans les tests"); }));
    session.current = null;
    mails.sent.length = 0;
    mails.failing = false;
    plan.enabled = true;
    logs.length = 0;
    fake.current.reset();
    for (const level of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => { logs.push(args.map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join(" ")); });
    }
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    // Le lien n'apparaît dans aucun journal ni aucun e-mail, quel que soit le test.
    expect(logs.join("\n")).not.toMatch(/swisstransfer\.com\/d\//);
    expect(mails.sent.map((mail) => mail.body).join("\n")).not.toMatch(/swisstransfer\.com\/d\//);
    await cleanup();
  });
  afterAll(async () => {
    delete process.env.PACK_PHOTOS_ACTIVE;
    await prisma.$disconnect();
  });

  describe("ajout", () => {
    it("refuse les autres services, un autre client, une garde terminée et un pack déjà pris", async () => {
      for (const service of ["DROP_IN", "DOG_WALKING", "HOUSE_SITTING"] as const) {
        expect(await start(await createBooking({ service }))).toEqual({ ok: false, error: "SERVICE" });
      }
      const booking = await createBooking();
      expect(await start(booking, { userId: "autre-client" })).toEqual({ ok: false, error: "NOT_FOUND" });
      expect(await start(booking, { consent: false })).toEqual({ ok: false, error: "CONSENT" });
      const yesterday = addCalendarDays(getTodayDateKey(), -1);
      expect(await start(await createBooking({ status: "CONFIRMED", start: addCalendarDays(yesterday, -2), end: yesterday }))).toEqual({ ok: false, error: "STAY_ENDED" });
      expect(await start(await createBooking({ ready: false }))).toEqual({ ok: false, error: "NOT_READY" });
      expect(fake.current.count("checkout.sessions.create")).toBe(0);
      await buy(booking);
      expect(await start(booking)).toEqual({ ok: false, error: "ALREADY_TAKEN" });
    });

    it("réglage fermé : aucun achat nouveau, mais un pack déjà pris est encore réglé", async () => {
      const booking = await createBooking();
      const { intent } = await buy(booking);
      delete process.env.PACK_PHOTOS_ACTIVE;
      expect(await start(await createBooking())).toEqual({ ok: false, error: "DISABLED" });
      expect((await accept(booking)).status).toBe(200);
      expect(fake.current.intents.get(intent.id)?.status).toBe("succeeded");
      expect((await packOf(booking))?.status).toBe("PAID");
    });

    it("route client : connexion exigée, prix de l'écran ignoré, jamais de cache", async () => {
      const booking = await createBooking();
      expect((await clientPost(post({ action: "checkout", placement: "HISTORY", consent: true }), ctx(booking))).status).toBe(401);
      as(booking.userId);
      expect((await clientPost(post({ action: "checkout", placement: "HISTORY", consent: "true" }), ctx(booking))).status).toBe(400);
      expect((await clientPost(post({ action: "checkout", placement: "AILLEURS", consent: true }), ctx(booking))).status).toBe(400);
      const response = await clientPost(post({ action: "checkout", placement: "HISTORY", consent: true, amountCents: 1, price: 0.01 }), ctx(booking));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const params = fake.current.calls.find((call) => call.method === "checkout.sessions.create")!.params as { line_items: { price_data: { unit_amount: number } }[] };
      expect(params.line_items[0].price_data.unit_amount).toBe(2500);
      expect(await packOf(booking)).toMatchObject({ amountCents: 2500, consentVersion: "2026-12-24", cgvVersion: getLegalDocumentVersion(), termsVersion: PHOTO_PACK_TERMS_VERSION, source: "HISTORY" });
      expect((await packOf(booking))?.consentAt).toBeInstanceOf(Date);
    });

    it("garde en attente : autorisation seule, sans identifiant de réservation, garde inchangée", async () => {
      const booking = await createBooking();
      const before = await careState(booking);
      const { intent, packId } = await buy(booking);
      const params = fake.current.calls.find((call) => call.method === "checkout.sessions.create")!.params as { metadata: object; payment_intent_data: { capture_method: string; metadata: object } };
      expect(params.payment_intent_data.capture_method).toBe("manual");
      for (const metadata of [params.metadata, params.payment_intent_data.metadata]) {
        expect(metadata).toEqual({ type: "photo_pack", photoPackId: packId, attempt: "1" });
      }
      expect(await packOf(booking)).toMatchObject({ status: "AUTHORIZED", stripePaymentIntentId: intent.id, capturedAt: null });
      expect(fake.current.intents.get(intent.id)?.amount_received).toBe(0);
      expect(await careState(booking)).toEqual(before);
      expect(mailsTo(booking)).toHaveLength(0);
    });

    it("garde acceptée : payé tout de suite, un e-mail et une facture à part, garde inchangée", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      const before = await careState(booking);
      const { intent } = await buy(booking);
      const pack = await packOf(booking);
      expect(pack).toMatchObject({ status: "PAID", stripePaymentIntentId: intent.id });
      expect(pack?.invoiceUrl).toMatch(/^https:\/\/invoice\.example\.test/);
      expect(await careState(booking)).toEqual(before);
      await send("payment_intent.succeeded", fake.current.intents.get(intent.id));
      expect(mailsTo(booking)).toHaveLength(1);
      expect(fake.current.count("invoices.create")).toBe(1);
    });

    it("double clic : une seule page de paiement, un seul pack", async () => {
      const booking = await createBooking();
      const results = await Promise.all([start(booking), start(booking)]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(fake.current.count("checkout.sessions.create")).toBe(1);
    });

    it("nouvel essai : la page précédente est fermée ; déjà payée, l'ajout est refusé", async () => {
      const booking = await createBooking();
      await start(booking);
      const first = (await packOf(booking))!.stripeCheckoutSessionId!;
      expect(await start(booking)).toMatchObject({ ok: true });
      expect(fake.current.sessions.get(first)?.status).toBe("expired");
      const second = (await packOf(booking))!;
      expect(second.checkoutAttempt).toBe(2);
      fake.current.pay(second.stripeCheckoutSessionId!);
      expect(await start(booking)).toEqual({ ok: false, error: "ALREADY_TAKEN" });
      expect((await packOf(booking))?.status).toBe("AUTHORIZED");
    });

    it("retour de la page avant le webhook : l'état est relu, le webhook ne change rien ensuite", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      const { session: checkout } = await buy(booking, { notify: false });
      as(booking.userId);
      const body = await (await clientGet(get("?sync=1"), ctx(booking))).json();
      expect(body.photoPack).toMatchObject({ display: "PAID", checking: false });
      await send("checkout.session.completed", checkout);
      expect((await packOf(booking))?.status).toBe("PAID");
      expect(mailsTo(booking)).toHaveLength(1);
    });
  });

  describe("acceptation", () => {
    it("débite la garde puis le pack dans la même requête, une fois malgré un double clic", async () => {
      const booking = await createBooking();
      const { intent } = await buy(booking);
      const responses = await Promise.all([accept(booking), accept(booking)]);
      expect(responses.some((response) => response.status === 200)).toBe(true);
      await accept(booking);
      const captured = fake.current.calls.filter((call) => call.method === "paymentIntents.capture").map((call) => call.id);
      expect(captured.indexOf(booking.careIntent)).toBeLessThan(captured.indexOf(intent.id));
      expect(captured.filter((id) => id === intent.id)).toHaveLength(1);
      expect((await careOf(booking)).status).toBe("CONFIRMED");
      expect(await packOf(booking)).toMatchObject({ status: "PAID" });
      expect((await careOf(booking)).payment).toMatchObject({ capturedAmount: 200, amount: 200 });
      expect(mails.sent.filter((mail) => mail.key?.startsWith("pack:") && mail.key.endsWith(":paid"))).toHaveLength(1);
    });

    it("plan acompte : seul l'acompte est débité pour la garde, le pack en entier", async () => {
      const booking = await createBooking({ deposit: true });
      const { intent } = await buy(booking);
      expect((await accept(booking)).status).toBe(200);
      expect(fake.current.intents.get(booking.careIntent)?.amount_received).toBe(6000);
      expect(fake.current.intents.get(intent.id)?.amount_received).toBe(2500);
      expect(await careOf(booking)).toMatchObject({ totalPrice: 200, depositAmount: 60, balanceAmount: 140 });
    });

    it("pack refusé par la banque : garde acceptée, pack retiré et libéré, client et équipe prévenus", async () => {
      const booking = await createBooking();
      const { intent } = await buy(booking);
      const capture = fake.current.api.paymentIntents.capture;
      vi.spyOn(fake.current.api.paymentIntents, "capture").mockImplementation((id, params, options) => {
        if (id !== intent.id) return capture(id, params, options);
        throw new Stripe.errors.StripeCardError({ type: "card_error", message: "Carte refusée" });
      });
      const response = await accept(booking);
      expect(response.status).toBe(200);
      expect((await response.json()).photoPack).toMatchObject({ status: "REMOVED" });
      expect((await careOf(booking)).status).toBe("CONFIRMED");
      expect(await packOf(booking)).toMatchObject({ status: "REMOVED", removalReason: "CAPTURE_FAILED" });
      expect((await packOf(booking))?.teamAttentionAt).toBeInstanceOf(Date);
      expect(fake.current.intents.get(intent.id)?.status).toBe("canceled");
      expect(mails.sent.filter((mail) => mail.key?.endsWith(":removed"))).toHaveLength(1);
    });

    it("panne de Stripe pendant la capture : garde acceptée, rattrapage quotidien sans second débit", async () => {
      const booking = await createBooking();
      const { intent } = await buy(booking);
      const capture = fake.current.api.paymentIntents.capture;
      const spy = vi.spyOn(fake.current.api.paymentIntents, "capture").mockImplementation((id, params, options) => {
        if (id !== intent.id) return capture(id, params, options);
        throw new Stripe.errors.StripeConnectionError({ type: "api_error", message: "Coupure" });
      });
      expect((await accept(booking)).status).toBe(200);
      expect((await packOf(booking))?.status).toBe("AUTHORIZED");
      spy.mockImplementation(capture);
      plan.enabled = false;
      await runPhotoPackMaintenance();
      await runPhotoPackMaintenance();
      expect((await packOf(booking))?.status).toBe("PAID");
      expect(fake.current.intents.get(intent.id)?.amount_received).toBe(2500);
    });

    it("réponse perdue après une capture réussie : le pack est bien payé", async () => {
      const booking = await createBooking();
      const { intent } = await buy(booking);
      const capture = fake.current.api.paymentIntents.capture;
      vi.spyOn(fake.current.api.paymentIntents, "capture").mockImplementation(async (id, params, options) => {
        const result = await capture(id, params, options);
        if (id === intent.id) throw new Stripe.errors.StripeConnectionError({ type: "api_error", message: "Coupure" });
        return result;
      });
      await accept(booking);
      expect((await packOf(booking))?.status).toBe("PAID");
    });

    it("garde acceptée pendant que le client est sur la page : autorisation débitée au webhook", async () => {
      const booking = await createBooking();
      await start(booking);
      const sessionId = (await packOf(booking))!.stripeCheckoutSessionId!;
      await accept(booking);
      const paid = fake.current.pay(sessionId);
      expect(paid.intent.status).toBe("requires_capture");
      await send("checkout.session.completed", paid.session);
      expect((await packOf(booking))?.status).toBe("PAID");
      expect(fake.current.intents.get(paid.intent.id)?.status).toBe("succeeded");
    });
  });

  describe("annulations", () => {
    it.each([["l'équipe", teamCancel], ["le client", cancelByClient]] as const)("avant acceptation, par %s : les deux autorisations sont libérées", async (_name, cancel) => {
      for (const deposit of [false, true]) {
        const booking = await createBooking({ deposit });
        const { intent } = await buy(booking);
        expect((await cancel(booking)).status).toBe(200);
        expect((await careOf(booking)).status).toBe("CANCELLED");
        expect(fake.current.intents.get(booking.careIntent)?.status).toBe("canceled");
        expect(fake.current.intents.get(intent.id)?.status).toBe("canceled");
        expect((await packOf(booking))?.status).toBe("RELEASED");
        expect(refundsOf(intent.id)).toHaveLength(0);
      }
    });

    it.each([["l'équipe", teamCancel], ["le client", cancelByClient]] as const)("après acceptation, par %s : pack remboursé en entier, une fois", async (_name, cancel) => {
      for (const deposit of [false, true]) {
        const booking = await createBooking({ deposit });
        const { intent } = await buy(booking);
        await accept(booking);
        expect((await cancel(booking)).status).toBe(200);
        await cancel(booking);
        await runPhotoPackMaintenance();
        expect(await packOf(booking)).toMatchObject({ status: "REFUNDED", refundReason: "BOOKING_CANCELLED" });
        expect(refundsOf(intent.id).map((refund) => refund.amount)).toEqual([2500]);
        expect(mails.sent.filter((mail) => mail.to.includes(booking.email) && mail.key?.endsWith(":refunded"))).toHaveLength(1);
      }
    });

    it("annulation tardive du client : retenue sur la garde, pack remboursé à 100 %", async () => {
      const tomorrow = addCalendarDays(getTodayDateKey(), 1);
      const booking = await createBooking({ status: "CONFIRMED", start: tomorrow, end: addCalendarDays(tomorrow, 1), startTime: "08:00" });
      const { intent } = await buy(booking);
      const body = await (await cancelByClient(booking)).json();
      expect(body).toMatchObject({ policy: "LATE", amountRefunded: 100, amountRetained: 100 });
      expect(refundsOf(intent.id).map((refund) => refund.amount)).toEqual([2500]);
    });

    it("réservation directe annulée par l'équipe : pack payé en ligne remboursé", async () => {
      const booking = await createBooking({ status: "CONFIRMED", direct: true });
      const { intent } = await buy(booking);
      as("equipe", "ADMIN");
      const response = await patchDirect(post({ action: "CANCEL", reference: "Référence factice", date: getTodayDateKey(), refunded: true }, "PATCH"), ctx(booking));
      expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
      expect((await packOf(booking))?.status).toBe("REFUNDED");
      expect(refundsOf(intent.id)).toHaveLength(1);
    });

    it("non-présentation : garde retenue, pack remboursé à 100 %", async () => {
      // Dépôt attendu il y a deux heures, à l'heure de Paris.
      const paris = (offsetMs: number) => new Date(Date.now() + offsetMs).toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T").slice(0, 16);
      const [from, startTime] = paris(-2 * 3600_000).split("T");
      const [to, endTime] = paris(6 * 3600_000).split("T");
      const booking = await createBooking({ status: "CONFIRMED", start: from, end: to, startTime, endTime });
      fake.current.sessions.set(booking.checkoutId!, { id: booking.checkoutId!, object: "checkout.session", status: "complete", url: null, payment_intent: booking.careIntent, metadata: { legalAccepted: "true", legalVersion: "2026-12-01" }, params: {} });
      const { intent } = await buy(booking);
      const equipe = await prisma.user.create({ data: { email: `equipe-${Date.now()}@${DOMAIN}`, role: "ADMIN" } });
      as(equipe.id, "ADMIN");
      const response = await noShow(post({ confirmed: true, reminderSentAt: paris(-90 * 60_000), responseDeadline: paris(-60 * 60_000), contactEvidence: "Relance écrite factice sans réponse", lossEvidence: "Créneau factice resté inoccupé" }), ctx(booking));
      expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
      expect((await careOf(booking)).status).toBe("CANCELLED");
      expect(refundsOf(booking.careIntent)).toHaveLength(0);
      expect(refundsOf(intent.id).map((refund) => refund.amount)).toEqual([2500]);
      expect((await packOf(booking))?.status).toBe("REFUNDED");
    });

    it("garde annulée pendant que le client est sur la page : la page est fermée, un paiement déjà fait est rendu", async () => {
      const closed = await createBooking();
      await start(closed);
      await cancelByClient(closed);
      expect(fake.current.sessions.get((await packOf(closed))!.stripeCheckoutSessionId!)?.status).toBe("expired");
      expect(await packOf(closed)).toMatchObject({ status: "REMOVED", removalReason: "ABANDONED" });

      const paidLate = await createBooking();
      const { intent, session: checkout } = await buy(paidLate, { notify: false });
      await cancelByClient(paidLate);
      await send("checkout.session.completed", checkout);
      expect((await packOf(paidLate))?.status).toBe("RELEASED");
      expect(fake.current.intents.get(intent.id)?.status).toBe("canceled");
    });

    it("remboursement refusé par Stripe : reste dû, équipe prévenue, repris le lendemain", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      const { intent } = await buy(booking);
      fake.current.failures.set("refunds.create", () => { throw new Stripe.errors.StripeConnectionError({ type: "api_error", message: "Coupure" }); });
      // L'annulation de la garde passe par le même appel : état posé directement.
      await prisma.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED" } });
      await settlePhotoPackForBooking(booking.id);
      expect(await packOf(booking)).toMatchObject({ status: "PAID", refundStatus: "FAILED" });
      expect((await listPhotoPackTeamViews([booking.id])).get(booking.id)).toMatchObject({ refundFailed: true, attention: true });
      fake.current.failures.clear();
      await runPhotoPackMaintenance();
      expect((await packOf(booking))?.status).toBe("REFUNDED");
      expect(refundsOf(intent.id)).toHaveLength(1);
    });

    it("suppression refusée si le pack est payé, autorisation libérée sinon", async () => {
      const paid = await createBooking({ status: "CONFIRMED" });
      await buy(paid);
      as("equipe", "ADMIN");
      expect((await deleteBooking(get(), ctx(paid))).status).toBe(409);
      expect((await careOf(paid)).payment).not.toBeNull();
      const pending = await createBooking();
      const { intent } = await buy(pending);
      as("equipe", "ADMIN");
      expect((await deleteBooking(get(), ctx(pending))).status).toBe(200);
      expect(fake.current.intents.get(intent.id)?.status).toBe("canceled");
      expect(await prisma.booking.findUnique({ where: { id: pending.id } })).toBeNull();
    });
  });

  describe("webhook", () => {
    it("chaque événement du pack passe par sa branche, sans toucher à la garde", async () => {
      const booking = await createBooking();
      const before = await careState(booking);
      const { intent, session: checkout } = await buy(booking);
      const metadata = intent.metadata;
      const events: [string, unknown][] = [
        ["checkout.session.completed", checkout],
        ["checkout.session.expired", { ...checkout, status: "expired" }],
        ["payment_intent.succeeded", { ...intent, status: "succeeded" }],
        ["payment_intent.payment_failed", { ...intent, status: "requires_payment_method" }],
        ["refund.updated", { id: "re_x", object: "refund", amount: 2500, status: "pending", payment_intent: "pi_inconnu", metadata }],
        ["refund.failed", { id: "re_x", object: "refund", amount: 2500, status: "failed", payment_intent: "pi_inconnu", metadata }],
      ];
      for (const [type, object] of events) expect((await send(type, object)).status, type).toBe(200);
      expect((await packOf(booking))?.status).toBe("AUTHORIZED");
      expect(await careState(booking)).toEqual(before);
      expect(mails.sent).toHaveLength(0);
    });

    it.each(["payment_intent.canceled", "charge.expired"])("%s du pack : la demande de garde reste en attente", async (type) => {
      const booking = await createBooking();
      const before = await careState(booking);
      const { intent } = await buy(booking);
      fake.current.intents.get(intent.id)!.status = "canceled";
      const object = type === "charge.expired"
        ? { id: "ch_test", object: "charge", payment_intent: intent.id, metadata: {} }
        : { ...intent, status: "canceled" };
      expect((await send(type, object)).status).toBe(200);
      expect(await packOf(booking)).toMatchObject({ status: "REMOVED", removalReason: "AUTHORIZATION_EXPIRED" });
      expect(await careState(booking)).toEqual(before);
    });

    it("autorisation de la garde expirée : le pack est libéré", async () => {
      const booking = await createBooking();
      const { intent } = await buy(booking);
      const care = fake.current.intents.get(booking.careIntent)!;
      care.status = "canceled";
      expect((await send("payment_intent.canceled", { ...care, capture_method: "manual", canceled_at: Math.floor(Date.now() / 1000), metadata: { type: "booking", bookingId: booking.id, bookingIds: booking.id } })).status).toBe(200);
      expect((await careOf(booking)).status).toBe("EXPIRED");
      expect(fake.current.intents.get(intent.id)?.status).toBe("canceled");
      expect((await packOf(booking))?.status).toBe("RELEASED");
    });

    it("paiement d'une tentative périmée : rendu, jamais gardé", async () => {
      const booking = await createBooking();
      const { session: checkout } = await buy(booking);
      const stray = fake.current.addIntent({ amount: 2500, metadata: { ...checkout.metadata, attempt: "9" } });
      await handlePhotoPackCheckoutCompleted({ ...checkout, metadata: stray.metadata, payment_intent: stray.id } as unknown as Stripe.Checkout.Session);
      expect(fake.current.intents.get(stray.id)?.status).toBe("canceled");
      const unknown = fake.current.addIntent({ amount: 2500, status: "succeeded", metadata: { type: "photo_pack", photoPackId: "inconnu", attempt: "1" } });
      await send("payment_intent.succeeded", unknown);
      expect(refundsOf(unknown.id).map((refund) => refund.amount)).toEqual([2500]);
      expect((await packOf(booking))?.status).toBe("AUTHORIZED");
    });

    it("remboursement fait à la main dans Stripe : pack remboursé, garde inchangée", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      const before = await careState(booking);
      const { intent } = await buy(booking);
      const refund = await fake.current.api.refunds.create({ payment_intent: intent.id, amount: 2500 });
      expect((await send("refund.updated", refund)).status).toBe(200);
      expect(await packOf(booking)).toMatchObject({ status: "REFUNDED", refundReason: "OTHER", refundId: refund.id });
      expect(await careState(booking)).toEqual(before);
      expect(mailsTo(booking)).toHaveLength(2);
    });

    it("remboursement rejeté après coup : le pack redevient payé et l'équipe est prévenue", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      const { intent } = await buy(booking);
      expect((await team(booking, { action: "refund", reason: "OTHER" })).status).toBe(200);
      const refund = fake.current.refunds.find((item) => item.payment_intent === intent.id)!;
      refund.status = "failed";
      await send("refund.failed", refund);
      expect(await packOf(booking)).toMatchObject({ status: "PAID", refundStatus: "FAILED", teamAcknowledgedAt: null });
    });
  });

  describe("livraison et lien", () => {
    const delivered = async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      await buy(booking);
      const response = await team(booking, delivery());
      expect(response.status).toBe(200);
      return booking;
    };

    it("rôle équipe exigé sur chaque action", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      await buy(booking);
      for (const action of ["deliver", "replace", "resend", "refund", "acknowledge"]) {
        expect((await team(booking, { ...delivery(), action, reason: "OTHER" }, "CLIENT")).status).toBe(403);
      }
      session.current = null;
      expect((await teamPost(post(delivery()), ctx(booking))).status).toBe(403);
      expect((await packOf(booking))?.status).toBe("PAID");
    });

    it("refuse un pack non payé, des cases non cochées ou un lien invalide", async () => {
      const pending = await createBooking();
      await buy(pending);
      expect((await team(pending, delivery())).status).toBe(409);
      const booking = await createBooking({ status: "CONFIRMED" });
      await buy(booking);
      for (const bad of [
        { sharpPhotosConfirmed: false }, { noGpsConfirmed: undefined }, { link: "https://swisstransfer.com.exemple.test/d/x" },
      ]) expect((await team(booking, delivery(bad))).status, JSON.stringify(bad)).toBe(400);
      expect((await packOf(booking))?.linkUrl).toBeNull();
    });

    it("livré : auteur, 15 jours quoi que dise l'écran, un seul e-mail, sans le lien", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      await buy(booking);
      expect((await team(booking, delivery({ expiresOn: addCalendarDays(getTodayDateKey(), 2) }))).status).toBe(200);
      expect(getTodayDateKey((await packOf(booking))!.linkExpiresAt!)).toBe(addCalendarDays(getTodayDateKey(), 15));
      expect(await packOf(booking)).toMatchObject({ status: "DELIVERED", linkSavedBy: "equipe", sharpPhotosConfirmedBy: "equipe", noGpsConfirmedBy: "equipe" });
      expect((await team(booking, delivery())).status).toBe(409);
      await runPhotoPackMaintenance();
      expect(mails.sent.filter((mail) => mail.key?.endsWith(":delivered"))).toHaveLength(1);
    });

    it("le lien n'est rendu qu'au client propriétaire connecté, sans cache", async () => {
      const booking = await delivered();
      session.current = null;
      expect((await download(get(), ctx(booking))).headers.get("location")).toContain("/auth/signin");
      as("autre-client");
      expect((await download(get(), ctx(booking))).status).toBe(404);
      expect((await clientGet(get(), ctx(booking))).status).toBe(404);
      as(booking.userId);
      const response = await download(get(), ctx(booking));
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(LINK);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(await prisma.photoPackEvent.count({ where: { bookingId: booking.id, type: "DOWNLOAD" } })).toBe(1);
      const view = JSON.stringify([
        await (await clientGet(get(), ctx(booking))).json(),
        [...(await listPhotoPackViews(booking.userId)).values()],
        [...(await listPhotoPackTeamViews([booking.id])).values()],
      ]);
      expect(view).not.toContain("swisstransfer");
      expect(JSON.stringify(await prisma.photoPackEvent.findMany({ where: { bookingId: booking.id } }))).not.toContain("swisstransfer");
    });

    it("remboursé après la livraison : téléchargement et rappel jusqu'à la date, plus de nouveau lien", async () => {
      const booking = await delivered();
      await team(booking, { action: "refund", reason: "WITHDRAWAL" });
      expect(await packOf(booking)).toMatchObject({ status: "REFUNDED", refundReason: "WITHDRAWAL" });
      expect(mails.sent.find((mail) => mail.key?.endsWith(":refunded"))?.body).toContain("restent téléchargeables");
      as(booking.userId);
      expect(await getPhotoPackView(booking.id, booking.userId)).toMatchObject({ display: "REFUNDED", canDownload: true });
      expect((await download(get(), ctx(booking))).headers.get("location")).toBe(LINK);
      expect((await team(booking, delivery({ action: "replace" }))).status).toBe(409);
      await runPhotoPackMaintenance(new Date(Date.now() + 12 * DAY_MS));
      expect(mails.sent.filter((mail) => mail.key?.includes(":reminder:"))).toHaveLength(1);
      await prisma.photoPack.update({ where: { bookingId: booking.id }, data: { linkExpiresAt: new Date(Date.now() - 1000) } });
      as(booking.userId);
      expect((await download(get(), ctx(booking))).headers.get("location")).toContain("/pack-photos");
      expect(await getPhotoPackView(booking.id, booking.userId)).toMatchObject({ canDownload: false });
    });

    it("garde annulée après la livraison : remboursé, téléchargement gardé", async () => {
      const booking = await delivered();
      await teamCancel(booking);
      expect((await packOf(booking))?.status).toBe("REFUNDED");
      as(booking.userId);
      expect((await download(get(), ctx(booking))).headers.get("location")).toBe(LINK);
    });

    it("remboursé sans livraison ou lien expiré : aucun téléchargement", async () => {
      const refunded = await createBooking({ status: "CONFIRMED" });
      await buy(refunded);
      await team(refunded, { action: "refund", reason: "MINIMUM_NOT_MET" });
      as(refunded.userId);
      expect((await download(get(), ctx(refunded))).status).toBe(404);
      const booking = await delivered();
      await prisma.photoPack.update({ where: { bookingId: booking.id }, data: { linkExpiresAt: new Date(Date.now() - 1000) } });
      as(booking.userId);
      expect((await download(get(), ctx(booking))).headers.get("location")).toContain("/pack-photos");
      expect(await getPhotoPackView(booking.id, booking.userId)).toMatchObject({ display: "LINK_EXPIRED", resend: "POSSIBLE" });
    });

    it("nouveau lien après expiration : une seule fois, même en double clic, demandé dans le mois", async () => {
      const booking = await delivered();
      const today = getTodayDateKey();
      const expire = (daysAgo: number) => prisma.photoPack.update({ where: { bookingId: booking.id }, data: { linkExpiresAt: new Date(Date.now() - daysAgo * DAY_MS - 1000), reminderSentAt: new Date() } });
      const replace = (requestedOn?: string) => team(booking, delivery({ action: "replace", sharpPhotosConfirmed: undefined, requestedOn }));
      await expire(40);
      for (const bad of [undefined, addCalendarDays(today, -41), today, addCalendarDays(today, 1)]) expect((await replace(bad)).status, String(bad)).toBe(400);
      expect((await getPhotoPackView(booking.id, booking.userId))?.resend).toBe("TOO_LATE");
      // Demandé à temps, traité plus tard : accepté. Le second clic vaut correction : un seul renvoi compté, date inchangée.
      const asked = addCalendarDays(today, -20);
      expect((await Promise.all([replace(asked), replace(asked)])).map((response) => response.status).sort()).toEqual([200, 200]);
      const pack = await packOf(booking);
      expect(pack?.reminderSentAt).toBeNull();
      expect(getTodayDateKey(pack!.linkExpiresAt!)).toBe(addCalendarDays(today, 15));
      expect((await listPhotoPackTeamViews([booking.id])).get(booking.id)).toMatchObject({ lastResentOn: today, resentAfterExpiry: 1 });
      const [saved] = await prisma.photoPackLinkReplacement.findMany({ where: { author: "equipe", afterExpiry: true, pack: { bookingId: booking.id } } });
      expect(saved.requestedOn?.toISOString().slice(0, 10)).toBe(asked);
      await expire(1);
      const refused = await replace(today);
      expect(refused.status).toBe(409);
      expect((await refused.json()).code).toBe("RESEND_USED");
      expect((await getPhotoPackView(booking.id, booking.userId))?.resend).toBe("USED");
      expect(fake.current.count("checkout.sessions.create")).toBe(1);
    });

    it("correction avant expiration : date et rappel inchangés, nouveau lien toujours possible", async () => {
      const booking = await delivered();
      const reminderSentAt = new Date();
      const linkExpiresAt = new Date(Date.now() + 2 * DAY_MS);
      await prisma.photoPack.update({ where: { bookingId: booking.id }, data: { linkExpiresAt, reminderSentAt } });
      for (let index = 0; index < 2; index += 1) expect((await team(booking, delivery({ action: "replace", link: `${LINK}-bis` }))).status).toBe(200);
      expect(await packOf(booking)).toMatchObject({ linkUrl: `${LINK}-bis`, linkExpiresAt, reminderSentAt });
      expect((await getPhotoPackView(booking.id, booking.userId))?.resend).toBe("POSSIBLE");
    });

    it("rappel : une seule fois à trois jours, rattrapé la veille", async () => {
      const reminders = () => mails.sent.filter((mail) => mail.key?.includes(":reminder:"));
      await delivered();
      const now = Date.now();
      await runPhotoPackMaintenance(new Date(now + 11 * DAY_MS));
      expect(reminders()).toHaveLength(0);
      await runPhotoPackMaintenance(new Date(now + 12 * DAY_MS));
      await runPhotoPackMaintenance(new Date(now + 13 * DAY_MS));
      expect(reminders()).toHaveLength(1);
      mails.sent.length = 0;
      await delivered();
      await runPhotoPackMaintenance(new Date(now + 14 * DAY_MS));
      expect(reminders().map((mail) => mail.subject)).toEqual([expect.stringContaining("expire demain")]);
    });

    it("délai de 72 h : équipe prévenue avant, puis chaque jour jusqu'au remboursement, jamais automatique", async () => {
      const today = getTodayDateKey();
      const booking = await createBooking({ status: "CONFIRMED", start: today, end: addCalendarDays(today, 1) });
      const { intent } = await buy(booking);
      const deadline = getDeliveryDeadline((await careOf(booking))).getTime();
      const run = (offsetMs: number) => runPhotoPackMaintenance(new Date(deadline + offsetMs));
      const alerts = (kind: string) => mails.sent.filter((mail) => mail.key?.includes(`:team:${kind}:`));
      expect(await run(-25 * 3600_000)).toMatchObject({ deliveryDue: 0, refundDue: 0 });
      expect(await run(-12 * 3600_000)).toMatchObject({ deliveryDue: 1, refundDue: 0 });
      expect(alerts("DELIVERY_DUE")).toHaveLength(1);
      expect(await run(3600_000)).toMatchObject({ deliveryDue: 0, refundDue: 1, errors: 0 });
      // Livraison en retard : le remboursement reste dû.
      expect(await savePhotoPackLink(booking.id, { ...delivery(), replace: false }, "equipe", new Date(deadline + 2 * 3600_000))).toEqual({ ok: true });
      // E-mail en panne : compté, repris le lendemain.
      mails.failing = true;
      expect(await run(DAY_MS)).toMatchObject({ refundDue: 0, errors: 1 });
      mails.failing = false;
      expect(await run(2 * DAY_MS)).toMatchObject({ refundDue: 1 });
      expect(new Set(alerts("REFUND_DUE").map((mail) => mail.key)).size).toBe(2);
      expect((await listPhotoPackTeamViews([booking.id], new Date(deadline + 2 * DAY_MS))).get(booking.id)).toMatchObject({ refundDue: true });
      expect(refundsOf(intent.id)).toHaveLength(0);
      expect((await team(booking, { action: "refund", reason: "MINIMUM_NOT_MET" })).status).toBe(200);
      expect(refundsOf(intent.id).map((refund) => refund.amount)).toEqual([2500]);
      expect(await run(3 * DAY_MS)).toMatchObject({ refundDue: 0 });
    });

    it("e-mail en panne : la livraison reste enregistrée et l'e-mail part le lendemain", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      await buy(booking);
      mails.failing = true;
      expect((await team(booking, delivery())).status).toBe(200);
      expect(await packOf(booking)).toMatchObject({ status: "DELIVERED", deliveryNotifiedAt: null });
      mails.failing = false;
      await runPhotoPackMaintenance();
      expect(mails.sent.filter((mail) => mail.key?.endsWith(":delivered"))).toHaveLength(1);
    });

    it("remboursement par l'équipe : totalité, une seule fois, motif obligatoire", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      const { intent } = await buy(booking);
      expect((await team(booking, { action: "refund" })).status).toBe(400);
      const responses = await Promise.all([team(booking, { action: "refund", reason: "MINIMUM_NOT_MET" }), team(booking, { action: "refund", reason: "MINIMUM_NOT_MET" })]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      expect(refundsOf(intent.id).map((refund) => refund.amount)).toEqual([2500]);
      expect((await careOf(booking)).status).toBe("CONFIRMED");
    });
  });

  describe("propositions et mesure", () => {
    it("e-mail de confirmation et rappel de la veille : seulement si éligible, ni pris ni refusé", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      expect(await getPhotoPackEmailOffer(booking.id)).toMatchObject({ path: expect.stringContaining("?depuis=email") });
      expect((await getPhotoPackReminderOffer(booking.id))?.path).toContain("?depuis=email");
      expect(await getPhotoPackReminderOffer((await createBooking({ status: "CONFIRMED", service: "HOUSE_SITTING" })).id)).toBeNull();
      as(booking.userId);
      expect((await clientPost(post({ action: "decline", placement: "CONFIRMATION" }), ctx(booking))).status).toBe(200);
      expect(await getPhotoPackReminderOffer(booking.id)).toBeNull();
      expect(await getPhotoPackEmailOffer(booking.id)).toBeNull();
      // « Non merci » ne retire pas l'ajout depuis l'historique.
      expect((await listPhotoPackViews(booking.userId)).get(booking.id)?.canAdd).toBe(true);
      const taken = await createBooking({ status: "CONFIRMED" });
      await buy(taken);
      expect(await getPhotoPackReminderOffer(taken.id)).toBeNull();
      delete process.env.PACK_PHOTOS_ACTIVE;
      expect(await getPhotoPackReminderOffer((await createBooking({ status: "CONFIRMED" })).id)).toBeNull();
    });

    it("compte les affichages une fois par emplacement, l'ajout et le paiement", async () => {
      const booking = await createBooking({ status: "CONFIRMED" });
      as(booking.userId);
      for (const placement of ["CONFIRMATION", "CONFIRMATION", "HISTORY"]) await clientPost(post({ action: "shown", placement }), ctx(booking));
      as("autre-client");
      expect((await clientPost(post({ action: "shown", placement: "HISTORY" }), ctx(booking))).status).toBe(404);
      await buy(booking);
      const events = await prisma.photoPackEvent.findMany({ where: { bookingId: booking.id }, select: { placement: true, type: true } });
      expect(events.map((event) => `${event.placement}:${event.type}`).sort()).toEqual(["CONFIRMATION:SHOWN", "HISTORY:ADD", "HISTORY:PAID", "HISTORY:SHOWN"]);
    });
  });
});
