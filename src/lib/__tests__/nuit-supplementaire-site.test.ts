import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildExtraNightEmailBlock } from "@/lib/extra-night-texts";

// Réglage NUIT_SUPPLEMENTAIRE_ACTIVE : routes, page, tunnel et e-mail de
// confirmation. Resend, la base et la session sont simulés ; aucune requête
// ni aucun envoi réel.

const { mockSend, mockEmailLogCreate, mockAuth } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockEmailLogCreate: vi.fn(),
  mockAuth: vi.fn(async () => { throw new Error("session interdite dans ce test"); }),
}));

vi.mock("resend", () => ({
  Resend: vi.fn(function ResendMock() {
    return { emails: { send: mockSend } };
  }),
}));
const forbidden = new Proxy({}, { get: () => vi.fn(() => { throw new Error("base interdite dans ce test"); }) });
vi.mock("@/lib/db/prisma", () => ({
  prisma: new Proxy({ emailLog: { create: mockEmailLogCreate } }, {
    get: (target, key) => (key in target ? target[key as keyof typeof target] : forbidden),
  }),
}));
vi.mock("@/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/stripe/config", () => ({ stripe: forbidden }));

const post = (url: string, body: BodyInit) =>
  new Request(`https://site.example.test${url}`, { method: "POST", body }) as never;

beforeEach(() => {
  mockSend.mockReset();
  mockSend.mockResolvedValue({ data: { id: "email-fictif" }, error: null });
  mockEmailLogCreate.mockReset();
  mockAuth.mockClear();
  // Envoi simulé : Resend est un double, aucune clé réelle.
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("RESEND_API_KEY", "re_cle_fictive");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("réglage absent : site inchangé", () => {
  beforeEach(() => {
    vi.stubEnv("NUIT_SUPPLEMENTAIRE_ACTIVE", "");
  });

  it("routes de la nuit supplémentaire : 404, sans session ni base", async () => {
    const client = await import("@/app/api/bookings/[bookingId]/extra-night/route");
    const team = await import("@/app/api/admin/extra-nights/route");
    const form = new FormData();
    form.set("side", "AFTER");
    const responses = [
      await client.POST(post("/api/bookings/b1/extra-night", form), { params: Promise.resolve({ bookingId: "b1" }) }),
      await team.GET(),
      await team.POST(post("/api/admin/extra-nights", JSON.stringify({ id: "x" }))),
    ];
    expect(responses.map((response) => response.status)).toEqual([404, 404, 404]);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("page de proposition : introuvable", async () => {
    const page = await import("@/app/(site)/dashboard/bookings/[id]/nuit-supplementaire/page");
    await expect(page.default({ params: Promise.resolve({ id: "b1" }), searchParams: Promise.resolve({}) }))
      .rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
    expect(mockAuth).not.toHaveBeenCalled();
  });

  it("tunnel : la mise en page rend ses enfants tels quels, option masquée", async () => {
    const { default: BookingLayout } = await import("@/app/(site)/booking/layout");
    const child = createElement("p", null, "contenu");
    expect(BookingLayout({ children: child })).toBe(child);
    const { useExtraNightEnabled } = await import("@/components/extra-night/ExtraNightFlag");
    const Probe = () => createElement("span", null, String(useExtraNightEnabled()));
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<span>false</span>");
  });

  it("e-mail de confirmation : aucun bloc, aucune lecture de la base", async () => {
    const { getExtraNightEmailOffer } = await import("@/lib/extra-night-server");
    expect(await getExtraNightEmailOffer("b1", "client-1")).toBeNull();
    const { sendBookingConfirmationEmail } = await import("@/lib/email");
    await sendBookingConfirmationEmail("client.fictif@example.test", "Client", {
      petName: "Médor", startDate: "10/04/2027", endDate: "12/04/2027", totalPrice: 90, bookingId: "booking-fictif", extraNight: null,
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(mockSend.mock.calls);
    expect(sent).not.toContain("nuit-supplementaire");
    expect(sent).not.toContain("Voir la proposition");
  });
});

describe("réglage actif", () => {
  beforeEach(() => {
    vi.stubEnv("NUIT_SUPPLEMENTAIRE_ACTIVE", "true");
  });

  it("tunnel : fournisseur ajouté, option activée", async () => {
    const { default: BookingLayout } = await import("@/app/(site)/booking/layout");
    const { useExtraNightEnabled } = await import("@/components/extra-night/ExtraNightFlag");
    const Probe = () => createElement("span", null, String(useExtraNightEnabled()));
    const tree = BookingLayout({ children: createElement(Probe) }) as ReactNode;
    expect(isValidElement(tree)).toBe(true);
    expect(renderToStaticMarkup(tree as ReactElement)).toBe("<span>true</span>");
  });

  it("e-mail de confirmation : lien vers la proposition, jamais vers un paiement", async () => {
    const block = (locale: "fr" | "en") => buildExtraNightEmailBlock({
      locale, side: "AFTER", nightStart: "2027-04-12", nightEnd: "2027-04-13", newStartDate: "2027-04-10", newEndDate: "2027-04-13",
      startTime: "10:00", endTime: "10:00", amountDueCents: 3600, nightFullCents: 4500, nightDiscounted: true,
    });
    const { sendBookingConfirmationEmail } = await import("@/lib/email");
    await sendBookingConfirmationEmail("client.fictif@example.test", "Client", {
      petName: "Médor", startDate: "10/04/2027", endDate: "12/04/2027", totalPrice: 90, bookingId: "booking-fictif",
      extraNight: { path: "/dashboard/bookings/booking-fictif/nuit-supplementaire?cote=apres", fr: block("fr"), en: block("en") },
    });
    const sent = JSON.stringify(mockSend.mock.calls);
    expect(sent).toContain("/dashboard/bookings/booking-fictif/nuit-supplementaire?cote=apres");
    expect(sent).toContain("Voir la proposition");
    expect(sent).not.toMatch(/checkout\.stripe|Aucun débit au clic/);
  });
});
