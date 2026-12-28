import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, mockTransaction, tx, prismaMock, mockSendHoursEmail, mockSendGapEmail } = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    availability: { findMany: vi.fn() },
    booking: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    bookingHoursChange: { create: vi.fn() },
    bookingHoursProposal: { findFirst: vi.fn(), create: vi.fn() },
  };
  const prismaMock = {
    $transaction: vi.fn(),
    availability: { findMany: vi.fn() },
    booking: { findUnique: vi.fn(), findMany: vi.fn() },
    bookingHoursChange: { update: vi.fn() },
    bookingHoursProposal: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
  };
  return {
    mockAuth: vi.fn(),
    mockTransaction: prismaMock.$transaction,
    tx,
    prismaMock,
    mockSendHoursEmail: vi.fn(),
    mockSendGapEmail: vi.fn(),
  };
});

vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
// Stripe vide : la route des horaires ne doit jamais l'appeler.
vi.mock("@/lib/stripe/config", () => ({ stripe: {} }));
// E-mail simulé : jamais de Resend dans les tests.
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendDayCareHoursChangedEmail: mockSendHoursEmail,
  sendDayCareHoursGapEmail: mockSendGapEmail,
}));

import { GET as previewHours, PATCH as patchHours } from "@/app/api/admin/bookings/[bookingId]/hours/route";
import { POST as resendHoursEmail } from "@/app/api/admin/bookings/[bookingId]/hours/resend-email/route";
import { planDayCareHoursChange, priceChangeRefusal, type DayCareHoursBooking } from "@/lib/day-care-hours-change";
import { buildDayCareHoursChangedEmail } from "@/lib/email";
import { calculateBookingPrice } from "@/lib/pricing";

const adultDog = { id: "roma", name: "Roma", species: "DOG" as const, age: 4, birthDate: null };

// Roma : garderie confirmée de 8 h à 20 h (12 h, tarif 24 h), 45 €.
function booking(overrides: Partial<DayCareHoursBooking> = {}): DayCareHoursBooking {
  return {
    serviceType: "DAY_CARE",
    status: "CONFIRMED",
    createdAt: new Date("2026-11-20T10:00:00Z"),
    startDate: new Date("2026-12-12T00:00:00Z"),
    endDate: new Date("2026-12-12T00:00:00Z"),
    startTime: "08:00",
    endTime: "20:00",
    totalPrice: 45,
    discountSource: "NONE",
    pets: [adultDog],
    ...overrides,
  };
}

const dbBooking = (overrides: Partial<DayCareHoursBooking> = {}) => ({
  id: "booking-1",
  ...booking(overrides),
  pets: [adultDog],
  pet: null,
  client: { name: "Camille", email: "camille@example.com" },
});

const patchRequest = (body: unknown) => new NextRequest("http://localhost/api/admin/bookings/booking-1/hours", {
  method: "PATCH",
  body: JSON.stringify(body),
  headers: { "content-type": "application/json" },
});
const params = { params: Promise.resolve({ bookingId: "booking-1" }) };

describe("recalcul du prix d'une garderie confirmée", () => {
  it("écart nul : 8 h – 20 h → 8 h – 23 h, toujours le tarif 24 h (45 €)", () => {
    expect(planDayCareHoursChange(booking(), { startTime: "08:00", endTime: "23:00" })).toEqual({
      ok: true,
      before: { startTime: "08:00", endTime: "20:00", total: 45 },
      after: { startTime: "08:00", endTime: "23:00", total: 45 },
      gap: 0,
      action: "APPLY",
      allowed: true,
    });
  });

  it("écart positif : 35 € → 45 € au-delà de 10 h, proposé au client (écart à payer)", () => {
    const plan = planDayCareHoursChange(booking({ startTime: "09:30", endTime: "19:30", totalPrice: 35 }), { startTime: "09:30", endTime: "23:30" });
    expect(plan).toMatchObject({ ok: true, after: { total: 45 }, gap: 10, action: "PROPOSE", allowed: true });
    expect(plan).not.toHaveProperty("refusal");
  });

  it("écart négatif : raccourcir sous 10 h est refusé avec l'écart et une issue", () => {
    expect(planDayCareHoursChange(booking(), { startTime: "09:00", endTime: "18:00" }))
      .toMatchObject({ gap: -10, action: "REFUSE", allowed: false, refusal: priceChangeRefusal(-10) });
    expect(priceChangeRefusal(-10)).toBe("Ce changement modifie le prix (−10\u00a0€). Il n’est pas encore possible ici. Choisissez des horaires au même prix, ou appelez le client.");
  });

  it("plusieurs journées : même configuration d'offres que le site (OFFERS), écart sur le total", () => {
    const fiveDays = { startDate: "2026-12-14", endDate: "2026-12-18", requestedAt: new Date("2026-11-20T10:00:00Z") };
    const price = (startTime: string, endTime: string) => calculateBookingPrice({ serviceType: "DAY_CARE", pets: [adultDog], ...fiveDays, startTime, endTime });
    const original = price("08:00", "20:00");
    expect(original.total).toBe(225);
    const pack = booking({
      startDate: new Date("2026-12-14T00:00:00Z"),
      endDate: new Date("2026-12-18T00:00:00Z"),
      totalPrice: original.total,
      discountSource: original.gridDiscount.source,
    });
    expect(planDayCareHoursChange(pack, { startTime: "08:00", endTime: "23:00" })).toMatchObject({ gap: 0, allowed: true });
    expect(planDayCareHoursChange(pack, { startTime: "09:00", endTime: "18:00" })).toMatchObject({ after: { total: 175 }, gap: -50, allowed: false });
  });

  it("remise liée au client (code promo) et prix qui change : écart non calculable, refus", () => {
    const plan = planDayCareHoursChange(booking({ startTime: "09:30", endTime: "19:30", totalPrice: 31.5, discountSource: "COUPON" }), { startTime: "09:30", endTime: "23:30" });
    expect(plan).toMatchObject({ ok: true, gap: null, allowed: false });
    expect(plan.ok && plan.refusal).toContain("Choisissez des horaires au même prix, ou appelez le client.");
  });

  it("refuse une garderie non confirmée, un autre service ou une reprise après minuit", () => {
    expect(planDayCareHoursChange(booking({ status: "PENDING" }), { startTime: "08:00", endTime: "23:00" })).toMatchObject({ ok: false, code: "NOT_CONFIRMED" });
    expect(planDayCareHoursChange(booking({ serviceType: "HOUSE_SITTING" }), { startTime: "08:00", endTime: "23:00" })).toMatchObject({ ok: false, code: "NOT_DAY_CARE" });
    expect(planDayCareHoursChange(booking(), { startTime: "20:00", endTime: "01:00" })).toMatchObject({ ok: false, code: "INVALID_HOURS" });
  });
});

describe("route de l'équipe /api/admin/bookings/[id]/hours", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "megane", name: "Mégane", role: "SITTER" } });
    mockTransaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => callback(tx));
    tx.bookingHoursChange.create.mockImplementation(async ({ data }: { data: object }) => ({ id: "change-1", ...data }));
    tx.bookingHoursProposal.findFirst.mockResolvedValue(null);
    prismaMock.bookingHoursProposal.findFirst.mockResolvedValue(null);
    prismaMock.bookingHoursProposal.findMany.mockResolvedValue([]);
    for (const client of [tx, prismaMock]) {
      client.availability.findMany.mockResolvedValue([]);
      client.booking.findMany.mockResolvedValue([]);
    }
    mockSendHoursEmail.mockResolvedValue({ id: "email-1" });
  });

  describe("hébergement accepté le même jour", () => {
    const boarding = (start: string, end: string) => ({
      id: "sejour", serviceType: "BOARDING", startDate: new Date(`${start}T00:00:00Z`), endDate: new Date(`${end}T00:00:00Z`),
      startTime: null, endTime: null, specialRequests: null,
    });

    it.each([
      ["arrivée", "2026-12-12", "2026-12-14"],
      ["départ", "2026-12-10", "2026-12-12"],
    ])("jour de l'%s : refus sous verrou, rien n'est modifié", async (_label, start, end) => {
      tx.booking.findUnique.mockResolvedValue(dbBooking());
      tx.booking.findMany.mockResolvedValue([boarding(start, end)]);
      const response = await patchHours(patchRequest({ startTime: "08:00", endTime: "23:00" }), params);

      expect(response.status).toBe(409);
      expect(JSON.stringify(await response.json())).toContain("Un hébergement est accepté ce jour-là");
      expect(tx.$executeRaw.mock.calls.map(([, key]) => key)).toEqual([
        "booking-confirmation:BOARDING:2026-12-12",
        "booking-confirmation:DAY_CARE:2026-12-12",
      ]);
      expect(tx.booking.update).not.toHaveBeenCalled();
      expect(mockSendHoursEmail).not.toHaveBeenCalled();
    });

    it("l'aperçu annonce le refus", async () => {
      prismaMock.booking.findUnique.mockResolvedValue(dbBooking());
      prismaMock.booking.findMany.mockResolvedValue([boarding("2026-12-12", "2026-12-14")]);
      const response = await previewHours(new NextRequest("http://localhost/api/admin/bookings/booking-1/hours?startTime=08:00&endTime=23:00"), params);
      expect((await response.json()).blocker).toContain("Un hébergement est accepté ce jour-là");
    });

    it("un blocage manuel le même jour ne cache pas l'hébergement (changement et aperçu)", async () => {
      const blocked = [{ date: new Date("2026-12-12T00:00:00Z"), available: false, maxSlots: 0 }];
      tx.booking.findUnique.mockResolvedValue(dbBooking());
      tx.booking.findMany.mockResolvedValue([boarding("2026-12-10", "2026-12-12")]);
      tx.availability.findMany.mockResolvedValue(blocked);
      expect((await patchHours(patchRequest({ startTime: "08:00", endTime: "23:00" }), params)).status).toBe(409);
      expect(tx.booking.update).not.toHaveBeenCalled();

      prismaMock.booking.findUnique.mockResolvedValue(dbBooking());
      prismaMock.booking.findMany.mockResolvedValue([boarding("2026-12-10", "2026-12-12")]);
      prismaMock.availability.findMany.mockResolvedValue(blocked);
      const preview = await previewHours(new NextRequest("http://localhost/api/admin/bookings/booking-1/hours?startTime=08:00&endTime=23:00"), params);
      expect((await preview.json()).blocker).toContain("Un hébergement est accepté ce jour-là");
    });

    it("un blocage manuel posé après l'acceptation n'empêche pas le changement", async () => {
      tx.booking.findUnique.mockResolvedValue(dbBooking());
      tx.availability.findMany.mockResolvedValue([{ date: new Date("2026-12-12T00:00:00Z"), available: false, maxSlots: 0 }]);
      expect((await patchHours(patchRequest({ startTime: "08:00", endTime: "23:00" }), params)).status).toBe(200);
    });
  });

  it("écart nul : horaires changés, trace complète, e-mail d'information au client", async () => {
    tx.booking.findUnique.mockResolvedValue(dbBooking());
    const response = await patchHours(patchRequest({ startTime: "08:00", endTime: "23:00", note: "Reprise après le spectacle." }), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, emailSent: true });

    expect(tx.booking.update).toHaveBeenCalledWith({ where: { id: "booking-1" }, data: { startTime: "08:00", endTime: "23:00" } });
    expect(tx.bookingHoursChange.create).toHaveBeenCalledWith({
      data: {
        bookingId: "booking-1",
        changedById: "megane",
        changedByName: "Mégane",
        previousStartTime: "08:00",
        previousEndTime: "20:00",
        newStartTime: "08:00",
        newEndTime: "23:00",
        previousTotal: 45,
        newTotal: 45,
        clientNote: "Reprise après le spectacle.",
      },
    });
    expect(mockSendHoursEmail).toHaveBeenCalledWith("camille@example.com", {
      clientName: "Camille",
      petName: "Roma",
      startDate: "2026-12-12",
      endDate: "2026-12-12",
      before: { startTime: "08:00", endTime: "20:00", total: 45 },
      after: { startTime: "08:00", endTime: "23:00", total: 45 },
      note: "Reprise après le spectacle.",
    }, "day-care-hours-change-1");
    expect(prismaMock.bookingHoursChange.update).toHaveBeenCalledWith({ where: { id: "change-1" }, data: { clientNotifiedAt: expect.any(Date) } });
  });

  it("e-mail non parti (hors production) : horaires changés, trace sans date d'envoi, équipe prévenue", async () => {
    tx.booking.findUnique.mockResolvedValue(dbBooking());
    mockSendHoursEmail.mockResolvedValue(null);
    const response = await patchHours(patchRequest({ startTime: "08:00", endTime: "23:00" }), params);
    const body = await response.json();
    expect(body.emailSent).toBe(false);
    expect(body.message).toContain("prévenez-le directement");
    expect(tx.booking.update).toHaveBeenCalled();
    expect(prismaMock.bookingHoursChange.update).not.toHaveBeenCalled();
  });

  it("écart négatif : refus, aucun changement, aucune trace, aucun e-mail", async () => {
    tx.booking.findUnique.mockResolvedValue(dbBooking());
    const response = await patchHours(patchRequest({ startTime: "09:00", endTime: "18:00" }), params);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toBe(priceChangeRefusal(-10));
    expect(body.plan).toMatchObject({ gap: -10, allowed: false, before: { total: 45 }, after: { total: 35 } });
    expect(tx.booking.update).not.toHaveBeenCalled();
    expect(tx.bookingHoursChange.create).not.toHaveBeenCalled();
    expect(mockSendHoursEmail).not.toHaveBeenCalled();
  });

  it("aperçu : Avant / Maintenant / écart, sans rien écrire", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(dbBooking({ startTime: "09:30", endTime: "19:30", totalPrice: 35 }));
    const response = await previewHours(new NextRequest("http://localhost/api/admin/bookings/booking-1/hours?startTime=09:30&endTime=23:30"), params);
    expect((await response.json()).plan).toMatchObject({ before: { total: 35 }, after: { total: 45 }, gap: 10, action: "PROPOSE" });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("refuse un client", async () => {
    mockAuth.mockResolvedValue({ user: { id: "client", role: "CLIENT" } });
    expect((await patchHours(patchRequest({ startTime: "08:00", endTime: "23:00" }), params)).status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("n'appelle jamais Stripe", async () => {
    const fs = await import("node:fs");
    const source = fs.readFileSync("src/app/api/admin/bookings/[bookingId]/hours/route.ts", "utf8")
      + fs.readFileSync("src/lib/day-care-hours-change.ts", "utf8");
    expect(source).not.toMatch(/from "(stripe|@\/lib\/stripe[^"]*)"|refunds?\.create|checkout\.sessions/);
  });
});

describe("renvoi de l'e-mail d'horaires /api/admin/bookings/[id]/hours/resend-email", () => {
  // Roma : 8 h – 20 h passé à 8 h – 23 h, e-mail non parti.
  const unsentChange = {
    id: "change-1",
    previousStartTime: "08:00",
    previousEndTime: "20:00",
    newStartTime: "08:00",
    newEndTime: "23:00",
    previousTotal: 45,
    newTotal: 45,
    clientNote: "Reprise après le spectacle.",
    clientNotifiedAt: null as Date | null,
  };
  const changedBooking = (change: Partial<typeof unsentChange> = {}) => ({
    ...dbBooking({ startTime: "08:00", endTime: "23:00" }),
    hoursChanges: [{ ...unsentChange, ...change }],
  });
  const requestId = "0b5d7a52-4a0e-4c35-9d36-2f1c5a7e8b11";
  const resendRequest = (body: unknown = { changeId: "change-1", requestId }) => new NextRequest("http://localhost/api/admin/bookings/booking-1/hours/resend-email", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "megane", name: "Mégane", role: "SITTER" } });
    mockSendHoursEmail.mockResolvedValue({ id: "email-2" });
  });

  it("renvoie l'e-mail d'horaires (pas la confirmation), une fois par clic, puis marque le client prévenu", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(changedBooking());
    const response = await resendHoursEmail(resendRequest(), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, message: "E-mail d’horaires renvoyé au client." });
    expect(mockSendHoursEmail).toHaveBeenCalledTimes(1);
    expect(mockSendHoursEmail).toHaveBeenCalledWith("camille@example.com", {
      clientName: "Camille",
      petName: "Roma",
      startDate: "2026-12-12",
      endDate: "2026-12-12",
      before: { startTime: "08:00", endTime: "20:00", total: 45 },
      after: { startTime: "08:00", endTime: "23:00", total: 45 },
      note: "Reprise après le spectacle.",
    }, `day-care-hours-change-1-resend-${requestId}`);
    expect(prismaMock.bookingHoursChange.update).toHaveBeenCalledWith({ where: { id: "change-1" }, data: { clientNotifiedAt: expect.any(Date) } });
  });

  it("e-mail toujours pas parti : erreur claire, client non marqué prévenu", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(changedBooking());
    mockSendHoursEmail.mockResolvedValue(null);
    const response = await resendHoursEmail(resendRequest(), params);
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain("prévenez le client directement");
    expect(prismaMock.bookingHoursChange.update).not.toHaveBeenCalled();
  });

  it("changement payé (écart) : renvoie la confirmation du paiement, jamais « 0 €, prix inchangé »", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(changedBooking({ previousTotal: 35, newTotal: 45, proposal: { id: "proposal-1" } } as Partial<typeof unsentChange>));
    prismaMock.bookingHoursProposal.findUnique.mockResolvedValue({
      id: "proposal-1",
      status: "PAID",
      clientLocale: "fr",
      previousStartTime: "08:00",
      previousEndTime: "20:00",
      newStartTime: "08:00",
      newEndTime: "23:00",
      previousTotalCents: 3500,
      newTotalCents: 4500,
      gapCents: 1000,
      deadlineAt: new Date("2026-12-11T23:00:00Z"),
      clientNote: null,
      booking: dbBooking({ startTime: "08:00", endTime: "23:00" }),
    });
    mockSendGapEmail.mockResolvedValue({ id: "email-3" });
    const response = await resendHoursEmail(resendRequest(), params);
    expect(response.status).toBe(200);
    expect(mockSendHoursEmail).not.toHaveBeenCalled();
    expect(mockSendGapEmail).toHaveBeenCalledWith("PAID", "camille@example.com", expect.objectContaining({ gap: 10 }), "fr", `day-care-hours-change-1-resend-${requestId}`);
    expect(prismaMock.bookingHoursChange.update).toHaveBeenCalledWith({ where: { id: "change-1" }, data: { clientNotifiedAt: expect.any(Date) } });
  });

  it("refuse si l'e-mail est déjà parti, si un autre changement a suivi, ou sans identifiant de clic", async () => {
    prismaMock.booking.findUnique.mockResolvedValue(changedBooking({ clientNotifiedAt: new Date() }));
    expect((await resendHoursEmail(resendRequest(), params)).status).toBe(409);
    prismaMock.booking.findUnique.mockResolvedValue(changedBooking({ id: "change-2" }));
    expect((await resendHoursEmail(resendRequest(), params)).status).toBe(409);
    prismaMock.booking.findUnique.mockResolvedValue(changedBooking());
    expect((await resendHoursEmail(resendRequest({ changeId: "change-1" }), params)).status).toBe(400);
    expect(mockSendHoursEmail).not.toHaveBeenCalled();
  });

  it("refuse un client", async () => {
    mockAuth.mockResolvedValue({ user: { id: "client", role: "CLIENT" } });
    expect((await resendHoursEmail(resendRequest(), params)).status).toBe(403);
    expect(mockSendHoursEmail).not.toHaveBeenCalled();
  });
});

describe("e-mail d'information (structure G4, sans bouton de paiement)", () => {
  const email = buildDayCareHoursChangedEmail({
    clientName: "Camille",
    petName: "Biscuit",
    startDate: "2026-12-12",
    endDate: "2026-12-12",
    before: { startTime: "08:00", endTime: "20:00", total: 45 },
    after: { startTime: "08:00", endTime: "23:00", total: 45 },
    note: "Vous restez jusqu'à la fermeture <du parc>.",
  });

  it("donne anciens et nouveaux horaires en français, anglais et espagnol, avec la ligne allemande", () => {
    expect(email.subject).toBe("Horaires modifiés : garde de Biscuit, samedi 12 décembre / New times for Biscuit's day care");
    expect(email.text).toContain("Avant : 8 h à 20 h · 45\u00a0€");
    expect(email.text).toContain("Maintenant : 8 h à 23 h · 45\u00a0€");
    expect(email.text).toContain("Before: 8\u00a0am to 8\u00a0pm · 45\u00a0€");
    expect(email.text).toContain("Écart : 0\u00a0€, prix inchangé");
    expect(email.text).toContain("Difference: 0\u00a0€, price unchanged");
    expect(email.text).toContain("Diferencia: 0\u00a0€, precio sin cambios");
    expect(email.text).toContain("Ahora: de 8:00 a 23:00 · 45\u00a0€");
    expect(email.text).toContain("Hinweis: Die englische Version dieser Nachricht finden Sie weiter unten.");
    expect(email.html).toContain('<section lang="es">');
    expect(email.text).toContain("non affilié à Disneyland Paris");
  });

  it("ne répète pas la phrase d'ouverture dans le bandeau", () => {
    const lead = "Mégane a modifié les horaires de la garde de Biscuit";
    expect(email.html.split(lead).length - 1).toBe(1);
    expect(email.html).toContain("English and Spanish below");
  });

  it("numéro formaté avec lien d'appel dans les trois langues", () => {
    expect(email.text).toContain("appelez Mégane au 07 64 46 12 70.");
    expect(email.text).toContain("call Mégane on +33 7 64 46 12 70.");
    expect(email.text).toContain("llame a Mégane al +33 7 64 46 12 70.");
    expect(email.text).not.toContain("+33764461270");
    expect(email.html.match(/<a href="tel:\+33764461270"[^>]*>(07 64 46 12 70|\+33 7 64 46 12 70)<\/a>/g)).toHaveLength(3);
  });

  it("n'a ni bouton de paiement ni lien de refus, et échappe le mot de l'équipe", () => {
    expect(email.html).not.toMatch(/Payer|Pay the|Pagar|href="(?!tel:)/);
    expect(email.html).toContain("&lt;du parc&gt;");
  });
});
