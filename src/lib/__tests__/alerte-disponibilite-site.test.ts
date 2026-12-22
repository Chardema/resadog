import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n-core";
import type { AlertSearch } from "@/lib/availability-alert";

// Réglage, routes, pages, offre et e-mails de l'alerte de disponibilité.
// Resend et la base sont simulés ; aucune requête ni aucun envoi réel.

const { mockSend, mockEmailLogCreate, rateLimit, afterCallbacks } = vi.hoisted(() => ({
  mockSend: vi.fn(),
  mockEmailLogCreate: vi.fn(),
  rateLimit: vi.fn(async () => ({ success: true })),
  afterCallbacks: [] as (() => unknown)[],
}));

vi.mock("resend", () => ({
  Resend: vi.fn(function ResendMock() {
    return { emails: { send: mockSend } };
  }),
}));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    emailLog: { create: mockEmailLogCreate },
    availabilityAlert: new Proxy({}, { get: () => vi.fn(() => { throw new Error("base interdite dans ce test"); }) }),
  },
}));
vi.mock("@/lib/rate-limit", () => ({ distributedRateLimit: rateLimit }));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (callback: () => unknown) => afterCallbacks.push(callback) };
});
let locale: Locale = "fr";
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale }),
}));

const SEARCH: AlertSearch = { serviceType: "BOARDING", species: "DOG", startDate: "2027-02-01", endDate: "2027-02-04" };
const EMAIL = "client.fictif@example.test";
const TOKEN = "A".repeat(43);

const post = (url: string, body: unknown) =>
  new Request(`https://site.example.test${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.7" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  mockSend.mockReset();
  mockEmailLogCreate.mockReset();
  rateLimit.mockClear();
  afterCallbacks.length = 0;
  locale = "fr";
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("réglage absent : site inchangé", () => {
  beforeEach(() => {
    vi.stubEnv("ALERTE_DISPONIBILITE_ACTIVE", "");
    vi.stubEnv("CRON_SECRET", "secret-fictif");
  });

  it("routes de l'alerte : 404, sans rien lire ni écrire", async () => {
    const api = await import("@/lib/availability-alert-api");
    const responses = await Promise.all([
      api.handleAlertSubscribe(post("/api/alertes-disponibilite", { email: EMAIL, ...SEARCH, locale: "fr", consent: true })),
      api.handleAlertConfirm(post("/api/alertes-disponibilite/confirmer", { token: TOKEN })),
      api.handleAlertUnsubscribe(post("/api/alertes-disponibilite/desinscription", { token: TOKEN })),
      api.handleAlertLink(post("/api/alertes-disponibilite/lien", { token: TOKEN })),
      api.handleAlertProcessing(new Request("https://site.example.test/api/cron/availability-alerts", { headers: { authorization: "Bearer secret-fictif" } })),
    ]);
    expect(responses.map((r) => r.status)).toEqual([404, 404, 404, 404, 404]);
    expect(rateLimit).not.toHaveBeenCalled();
    expect(afterCallbacks).toHaveLength(0);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("pages /alerte/* : introuvables", async () => {
    const pages = await Promise.all([
      import("@/app/(suivi)/alerte/confirmer/page"),
      import("@/app/(suivi)/alerte/desinscription/page"),
      import("@/app/(suivi)/alerte/disponibilites/page"),
    ]);
    for (const page of pages) expect(() => page.default()).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });

  it("tunnel : la mise en page rend ses enfants tels quels, sans fournisseur", async () => {
    const { default: BookingLayout } = await import("@/app/(site)/booking/layout");
    const child = createElement("p", null, "contenu");
    expect(BookingLayout({ children: child })).toBe(child);
  });

  it("sans fournisseur, l'offre d'alerte est désactivée", async () => {
    const { useAvailabilityAlertEnabled } = await import("@/components/alerte/AvailabilityAlertFlag");
    const Probe = () => createElement("span", null, String(useAvailabilityAlertEnabled()));
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<span>false</span>");
  });
});

describe("réglage actif", () => {
  beforeEach(() => {
    vi.stubEnv("ALERTE_DISPONIBILITE_ACTIVE", "true");
    vi.stubEnv("CRON_SECRET", "secret-fictif");
  });

  it("tunnel : fournisseur ajouté, offre activée", async () => {
    const { default: BookingLayout } = await import("@/app/(site)/booking/layout");
    const { useAvailabilityAlertEnabled } = await import("@/components/alerte/AvailabilityAlertFlag");
    const Probe = () => createElement("span", null, String(useAvailabilityAlertEnabled()));
    const tree = BookingLayout({ children: createElement(Probe) }) as ReactNode;
    expect(isValidElement(tree)).toBe(true);
    expect(renderToStaticMarkup(tree as ReactElement)).toBe("<span>true</span>");
  });

  it("inscription sans case cochée : refusée, rien n'est programmé", async () => {
    const { handleAlertSubscribe } = await import("@/lib/availability-alert-api");
    for (const consent of [false, undefined, "on"]) {
      const response = await handleAlertSubscribe(post("/api/alertes-disponibilite", { email: EMAIL, ...SEARCH, locale: "fr", consent }));
      expect(response.status).toBe(400);
    }
    expect(afterCallbacks).toHaveLength(0);
  });

  it("inscription valable : même réponse pour tous, traitement après la réponse", async () => {
    const { handleAlertSubscribe } = await import("@/lib/availability-alert-api");
    const response = await handleAlertSubscribe(post("/api/alertes-disponibilite", { email: EMAIL, ...SEARCH, locale: "fr", consent: true }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(afterCallbacks).toHaveLength(1);
  });

  it("trop de demandes : 429", async () => {
    rateLimit.mockResolvedValueOnce({ success: false });
    const { handleAlertSubscribe } = await import("@/lib/availability-alert-api");
    const response = await handleAlertSubscribe(post("/api/alertes-disponibilite", { email: EMAIL, ...SEARCH, locale: "fr", consent: true }));
    expect(response.status).toBe(429);
  });

  it("traitement : secret obligatoire", async () => {
    const { handleAlertProcessing } = await import("@/lib/availability-alert-api");
    const call = (authorization?: string) =>
      handleAlertProcessing(new Request("https://site.example.test/api/cron/availability-alerts", { headers: authorization ? { authorization } : {} }));
    expect((await call()).status).toBe(401);
    expect((await call("Bearer autre")).status).toBe(401);
  });
});

describe("offre sous le calendrier", () => {
  it("case de consentement vide par défaut, adresse obligatoire", async () => {
    const { AvailabilityAlertOffer } = await import("@/components/alerte/AvailabilityAlertOffer");
    const html = renderToStaticMarkup(createElement(AvailabilityAlertOffer, { ...SEARCH, initiallyOpen: true }));
    const checkbox = html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0] ?? "";
    expect(checkbox).not.toBe("");
    expect(checkbox).not.toMatch(/checked/);
    expect(checkbox).toMatch(/required/);
    expect(html).toMatch(/<input[^>]*type="email"[^>]*required/);
    expect(html).toContain("Je souhaite recevoir un e-mail si ces dates se libèrent.");
    expect(html).toContain("data-no-translate");
    // Rendue dans le formulaire du tunnel : aucun formulaire imbriqué.
    expect(html).not.toContain("<form");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*disabled/);
  });

  it("période complète puis bouton, dans la langue du visiteur", async () => {
    const { AvailabilityAlertOffer } = await import("@/components/alerte/AvailabilityAlertOffer");
    const render = () => renderToStaticMarkup(createElement(AvailabilityAlertOffer, SEARCH));
    expect(render()).toContain("Prévenez-moi");
    expect(render()).not.toContain("type=\"email\"");
    locale = "de";
    expect(render()).toContain("Benachrichtigen Sie mich");
  });
});

describe("e-mails", () => {
  const confirmUrl = `https://site.example.test/alerte/confirmer#${TOKEN}`;
  const unsubscribeUrl = `https://site.example.test/alerte/desinscription#${"B".repeat(43)}`;
  const searchUrl = `https://site.example.test/alerte/disponibilites#${"C".repeat(43)}`;
  const linkExpiresAt = new Date("2027-01-11T09:00:00.000Z");

  it("confirmation en français : textes A3, A4, A5", async () => {
    const { buildAvailabilityAlertConfirmationEmail } = await import("@/lib/email");
    const mail = buildAvailabilityAlertConfirmationEmail({ locale: "fr", search: SEARCH, confirmUrl, unsubscribeUrl });
    expect(mail.subject.replace(/\s/g, " ")).toBe("Confirmez votre alerte pour la période du 1er février au 4 février 2027");
    expect(mail.text).toContain("Bonjour, confirmez votre adresse pour recevoir une alerte si toute la période se libère. Vous ne recevrez qu’une seule alerte pour cette recherche.");
    expect(mail.text).toContain("Confirmer mon adresse");
    expect(mail.text).toContain("Me désinscrire en un clic");
    expect(mail.html).toContain(`href="${confirmUrl}"`);
    expect(mail.html).toContain(`href="${unsubscribeUrl}"`);
    expect(mail.html).toContain('<html lang="fr"');
  });

  it("alerte en français : textes A6, A7 ; lien sans adresse", async () => {
    const { buildAvailabilityAlertEmail } = await import("@/lib/email");
    const mail = buildAvailabilityAlertEmail({ locale: "fr", search: SEARCH, searchUrl, unsubscribeUrl, linkExpiresAt });
    expect(mail.subject.replace(/\s/g, " ")).toBe("Du 1er février au 4 février 2027, vos dates sont à nouveau disponibles");
    expect(mail.text).toContain("Bonjour, vous pouvez à nouveau réserver pour toute la période demandée. Aucune place n’est bloquée. Ce lien est valable jusqu’au 11 janvier 2027 à 10:00.");
    expect(mail.html).toContain(`href="${searchUrl}"`);
    expect(mail.html).not.toContain("@example.test");
    expect(mail.text).not.toContain(EMAIL);
  });

  it.each([
    ["en", "Confirm your alert for the period", "your dates are available again", 'lang="en"'],
    ["es", "Confirme su alerta para el período", "sus fechas vuelven a estar disponibles", 'lang="es"'],
    ["de", "Bestätigen Sie Ihre Benachrichtigung", "sind Ihre Termine wieder verfügbar", 'lang="de"'],
  ] as const)("%s : textes et langue de la page", async (lang, confirmSubject, alertSubject, htmlLang) => {
    const { buildAvailabilityAlertConfirmationEmail, buildAvailabilityAlertEmail } = await import("@/lib/email");
    const confirmation = buildAvailabilityAlertConfirmationEmail({ locale: lang, search: SEARCH, confirmUrl, unsubscribeUrl });
    const alert = buildAvailabilityAlertEmail({ locale: lang, search: SEARCH, searchUrl, unsubscribeUrl, linkExpiresAt });
    expect(confirmation.subject).toContain(confirmSubject);
    expect(alert.subject).toContain(alertSubject);
    expect(confirmation.html).toContain(htmlLang);
    expect(alert.html).toContain(htmlLang);
    expect(`${confirmation.text}${alert.text}`).not.toMatch(/[–—]/);
  });

  it("textes français sans tiret long ni demi-tiret", async () => {
    const { AVAILABILITY_ALERT_TEXTS } = await import("@/lib/availability-alert-texts");
    expect(JSON.stringify(AVAILABILITY_ALERT_TEXTS)).not.toMatch(/[–—]/);
  });

  it("journal des envois : adresse masquée", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_cle_fictive");
    mockSend.mockResolvedValue({ data: { id: "re_fictif" }, error: null });
    const { sendAvailabilityAlertEmail } = await import("@/lib/email");
    await sendAvailabilityAlertEmail({
      to: EMAIL,
      locale: "fr",
      search: SEARCH,
      searchUrl,
      unsubscribeUrl,
      linkExpiresAt,
      idempotencyKey: "availability-alert:fictif",
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][1]).toEqual({ headers: { "Idempotency-Key": "availability-alert:fictif" } });
    const logged = mockEmailLogCreate.mock.calls[0][0].data;
    expect(logged.to).toEqual(["c***@example.test"]);
    expect(JSON.stringify(mockEmailLogCreate.mock.calls)).not.toContain(EMAIL);
  });
});
