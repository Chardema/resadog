import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Lien privé de suivi (lot 2a, PR 3, C29 à C34) : jeton haché, page en lecture
// seule sans session, même réponse pour un lien mauvais ou expiré, liste
// blanche des champs, renvoi limité et muet sur l'existence de l'adresse.

const { store, bookings, users, afterCallbacks, counters, mockEmailLogCreate, mockFindFirst } = vi.hoisted(() => ({
  store: new Map<string, { id: string; bookingId: string; tokenHash: string; createdAt: Date; lastUsedAt: Date | null }>(),
  bookings: new Map<string, Record<string, unknown>>(),
  users: new Map<string, { id: string; email: string }>(),
  afterCallbacks: [] as Array<() => unknown>,
  counters: new Map<string, number>(),
  mockEmailLogCreate: vi.fn(),
  mockFindFirst: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  distributedRateLimit: vi.fn(async (key: string, options: { maxRequests: number }) => {
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    return { success: count <= options.maxRequests, remaining: Math.max(0, options.maxRequests - count), resetIn: 3600 };
  }),
}));

// Base en mémoire. Seuls ces modèles existent : toute autre écriture (session,
// compte, demande) ferait échouer le test.
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: { findFirst: mockFindFirst },
    emailLog: { create: mockEmailLogCreate },
    booking: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => bookings.get(where.id) ?? null),
      findMany: vi.fn(async ({ where }: { where: { clientId: string } }) =>
        [...bookings.entries()].filter(([, booking]) => booking.clientId === where.clientId).map(([id, booking]) => ({ id, ...booking }))
      ),
    },
    bookingTrackingLink: {
      upsert: vi.fn(async ({ where, create, update }) => {
        const current = store.get(where.bookingId);
        const next = current ? { ...current, ...update } : { id: `link-${where.bookingId}`, createdAt: new Date(), lastUsedAt: null, ...create };
        store.set(where.bookingId, next);
        return next;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const link = [...store.values()].find((candidate) => candidate.tokenHash === where.tokenHash);
        return link ? { id: link.id, booking: bookings.get(link.bookingId) } : null;
      }),
      update: vi.fn(async ({ where, data }) => {
        const link = [...store.values()].find((candidate) => candidate.id === where.id)!;
        Object.assign(link, data);
        return link;
      }),
    },
  },
}));
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, after: (callback: () => unknown) => afterCallbacks.push(callback) };
});
// Aucun envoi réel : Resend ne peut pas être construit dans ce fichier.
vi.mock("resend", () => ({
  Resend: vi.fn(() => {
    throw new Error("Resend interdit dans les tests");
  }),
}));

const DAY = 24 * 60 * 60 * 1000;
const dateKey = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
const day = (offsetDays: number) => new Date(`${dateKey(offsetDays)}T00:00:00.000Z`);

const completePet = {
  id: "pet-1",
  name: "Rex",
  breed: "Labrador",
  birthDate: new Date("2020-03-01"),
  birthDateProofUrl: "https://storage.example.test/proof-secret.pdf",
  birthDateProofKey: "proofs/secret-key.pdf",
  birthDateVerifiedAt: new Date("2026-12-01"),
  weight: 30,
  gender: "MALE",
  spayedNeutered: true,
  medicalInfo: "Allergie-secrète",
  medications: "Aucun",
  behaviorNotes: "Calme",
  feedingSchedule: "Matin et soir",
  vetInfo: "Clinique Vétérinaire Secrète",
  emergencyContact: "Voisin 0611223344",
};

function makeBooking(overrides: Record<string, unknown> = {}) {
  return {
    clientId: "client-1",
    status: "PENDING",
    serviceType: "BOARDING",
    startDate: day(10),
    endDate: day(12),
    startTime: "09:00",
    endTime: "18:00",
    totalPrice: 90,
    depositAmount: null,
    paymentPlan: "FULL",
    balanceAmount: null,
    balanceDueAt: null,
    cancellationOrigin: null,
    cancelledAt: null,
    updatedAt: new Date(),
    // Champs interdits sur la page : présents ici pour vérifier qu'ils ne sortent pas.
    client: {
      role: "CLIENT",
      emailVerified: new Date(),
      name: "Jeanne Dupont-Secret",
      email: "jeanne.secret@example.test",
      phone: "0699887766",
      address: "12 rue Secrète, 77000 Melun",
      cardLast4: "4242",
    },
    pet: completePet,
    pets: [completePet],
    payment: { capturedAmount: 0, status: "PENDING", cardLast4: "4242" },
    ...overrides,
  };
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

async function postTracking(body: string) {
  const { POST } = await import("@/app/api/suivi/route");
  const response = await POST(
    new Request("http://localhost:3101/api/suivi", { method: "POST", headers: { "Content-Type": "application/json" }, body })
  );
  return {
    status: response.status,
    body: await response.json(),
    cacheControl: response.headers.get("cache-control"),
    robots: response.headers.get("x-robots-tag"),
    setCookie: response.headers.get("set-cookie"),
  };
}

async function resend(email: string, ip = "203.0.113.1") {
  const { POST } = await import("@/app/api/suivi/renvoi/route");
  const response = await POST(
    new Request("http://localhost:3101/api/suivi/renvoi", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": ip },
      body: JSON.stringify({ email }),
    })
  );
  return { status: response.status, body: await response.json(), setCookie: response.headers.get("set-cookie") };
}

async function runAfter() {
  while (afterCallbacks.length) await afterCallbacks.shift()?.();
}

beforeEach(() => {
  store.clear();
  bookings.clear();
  users.clear();
  counters.clear();
  afterCallbacks.length = 0;
  mockEmailLogCreate.mockReset().mockResolvedValue({});
  mockFindFirst.mockReset().mockImplementation(async ({ where }) => users.get(where.email.equals.toLowerCase()) ?? null);
  vi.stubEnv("NEXTAUTH_URL", "http://localhost:3101");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("jeton : haché, jamais en clair (C29)", () => {
  it("seul le sha256 est enregistré ; le jeton n'apparaît nulle part en base", async () => {
    const { createBookingTrackingLink } = await import("@/lib/booking-tracking-link");
    bookings.set("b1", makeBooking());
    const { token, url } = await createBookingTrackingLink("b1");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const saved = store.get("b1")!;
    expect(saved.tokenHash).toBe(sha256(token));
    expect(JSON.stringify([...store.values()])).not.toContain(token);
    // Le jeton n'est que dans le fragment : ni chemin, ni requête.
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/suivi");
    expect(parsed.search).toBe("");
    expect(parsed.hash).toBe(`#${token}`);
  });

  it("une ligne par demande : le renvoi remplace le hachage, l'ancien lien ne marche plus", async () => {
    const { createBookingTrackingLink, readTrackingView } = await import("@/lib/booking-tracking-link");
    bookings.set("b1", makeBooking());
    const first = await createBookingTrackingLink("b1");
    const second = await createBookingTrackingLink("b1");
    expect(store.size).toBe(1);
    expect(store.get("b1")!.tokenHash).toBe(sha256(second.token));
    expect(await readTrackingView(first.token)).toBeNull();
    expect(await readTrackingView(second.token)).not.toBeNull();
    expect(store.get("b1")!.lastUsedAt).toBeInstanceOf(Date);
  });
});

describe("validité du lien", () => {
  it("acceptée : fin de la garde + 30 jours ; refusée ou annulée : clôture + 30 jours ; expirée : dernière mise à jour + 30 jours", async () => {
    const { getTrackingLinkExpiry } = await import("@/lib/booking-tracking-view");
    const base = { endDate: new Date("2026-12-20T00:00:00.000Z"), endTime: "18:00", cancelledAt: null, updatedAt: new Date("2026-12-10T08:00:00.000Z") };
    // 18 h à Paris en décembre = 17 h UTC.
    expect(getTrackingLinkExpiry({ ...base, status: "CONFIRMED" }).toISOString()).toBe("2027-01-19T17:00:00.000Z");
    expect(getTrackingLinkExpiry({ ...base, status: "CANCELLED", cancelledAt: new Date("2026-12-11T10:00:00.000Z") }).toISOString()).toBe("2027-01-10T10:00:00.000Z");
    expect(getTrackingLinkExpiry({ ...base, status: "EXPIRED" }).toISOString()).toBe("2027-01-09T08:00:00.000Z");
  });
});

describe("page de suivi : mauvais lien = lien expiré (C32)", () => {
  it("jeton inconnu, expiré, mal formé, absent ou corps illisible : même réponse", async () => {
    const { createBookingTrackingLink } = await import("@/lib/booking-tracking-link");
    bookings.set("old", makeBooking({ status: "CANCELLED", cancellationOrigin: "TEAM", cancelledAt: new Date(Date.now() - 31 * DAY) }));
    const expired = await createBookingTrackingLink("old");
    const unknown = "A".repeat(43);

    const responses = [
      await postTracking(JSON.stringify({ token: expired.token })),
      await postTracking(JSON.stringify({ token: unknown })),
      await postTracking(JSON.stringify({ token: "abc" })),
      await postTracking(JSON.stringify({})),
      await postTracking("pas du json"),
    ];
    expect(new Set(responses.map((response) => JSON.stringify(response))).size).toBe(1);
    expect(responses[0]).toMatchObject({ status: 200, body: { valid: false } });
    // L'expiré n'est pas marqué comme utilisé.
    expect(store.get("old")!.lastUsedAt).toBeNull();
  });

  it("réponse jamais en cache ni indexée", async () => {
    const response = await postTracking(JSON.stringify({ token: "A".repeat(43) }));
    expect(response.cacheControl).toBe("private, no-store, max-age=0");
    expect(response.robots).toBe("noindex, nofollow");
  });
});

describe("le jeton ne passe jamais dans l'adresse (C29)", () => {
  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

  it("la page lit le fragment et l'envoie dans le corps d'un POST", () => {
    const page = read("src/app/(suivi)/suivi/page.tsx");
    expect(page).toContain("window.location.hash");
    expect(page).toMatch(/fetch\("\/api\/suivi", \{\s*method: "POST"/);
    expect(page).toContain("JSON.stringify({ token })");
    expect(page).not.toMatch(/searchParams|\?token|\/suivi\/\$\{|useParams/);
  });

  it("la route ne lit ni le chemin ni la requête, et il n'existe pas de route /suivi/[jeton]", () => {
    const route = read("src/app/api/suivi/route.ts");
    expect(route).not.toMatch(/searchParams|nextUrl|request\.url|params/);
    const entries = fs.readdirSync(path.join(process.cwd(), "src/app/(suivi)/suivi"));
    expect(entries).toEqual(["page.tsx"]);
    expect(fs.readdirSync(path.join(process.cwd(), "src/app/api/suivi")).sort()).toEqual(["renvoi", "route.ts"]);
  });
});

describe("aucune session (C34)", () => {
  it("lecture valide : aucun cookie posé, aucune écriture hors du lien", async () => {
    const { createBookingTrackingLink } = await import("@/lib/booking-tracking-link");
    bookings.set("b1", makeBooking());
    const { token } = await createBookingTrackingLink("b1");
    const response = await postTracking(JSON.stringify({ token }));
    expect(response.body.valid).toBe(true);
    expect(response.setCookie).toBeNull();
    // La base simulée n'a ni session ni compte : une création aurait échoué.
    const { prisma } = await import("@/lib/db/prisma");
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it("aucun module de session dans la page, la route ou la bibliothèque du lien", () => {
    for (const file of [
      "src/app/api/suivi/route.ts",
      "src/app/api/suivi/renvoi/route.ts",
      "src/lib/booking-tracking-link.ts",
      "src/lib/booking-tracking-view.ts",
      "src/app/(suivi)/suivi/page.tsx",
      "src/components/suivi/TrackingRequestView.tsx",
    ]) {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/next-auth|signIn\(|cookies\(\)|@\/lib\/auth"|session\.create|encode\(/);
    }
  });
});

describe("champs interdits absents (C31)", () => {
  const FORBIDDEN = [
    "jeanne.secret@example.test", "0699887766", "Dupont-Secret", "Jeanne", "rue Secrète", "Melun", "4242",
    "proof-secret", "secret-key", "Allergie-secrète", "Clinique", "0611223344", "Labrador", "client-1", "pet-1",
  ];

  it.each([
    ["en attente, dossier complet", {}],
    ["acceptée", { status: "CONFIRMED", depositAmount: 27, payment: { capturedAmount: 27, status: "SUCCEEDED", cardLast4: "4242" } }],
    ["refusée", { status: "CANCELLED", cancellationOrigin: "TEAM", cancelledAt: new Date() }],
  ])("%s : seule la liste blanche sort", async (_label, overrides) => {
    const { createBookingTrackingLink } = await import("@/lib/booking-tracking-link");
    bookings.set("b1", makeBooking(overrides));
    const { token } = await createBookingTrackingLink("b1");
    const { body } = await postTracking(JSON.stringify({ token }));
    expect(Object.keys(body.view).sort()).toEqual([
      "balance", "chargedAtAcceptance", "emailConfirmed", "endDate", "endTime", "expiredIncomplete", "missing", "nothingCharged",
      "petNames", "serviceType", "startDate", "startTime", "state", "totalPrice",
    ]);
    const json = JSON.stringify(body);
    for (const value of FORBIDDEN) expect(json, value).not.toContain(value);
    expect(body.view.petNames).toEqual(["Rex"]);
  });

  it("états et ce qui manque (T22, T24, T25)", async () => {
    const { buildTrackingView } = await import("@/lib/booking-tracking-view");
    const toVerify = { ...completePet, birthDateVerifiedAt: null };
    const noProof = { ...completePet, birthDateVerifiedAt: null, birthDateProofUrl: null, birthDateProofKey: null, weight: null };
    const view = (overrides: Record<string, unknown>) => buildTrackingView(makeBooking(overrides) as never);
    expect(view({}).state).toBe("COMPLETE");
    expect(view({ pet: toVerify, pets: [toVerify] })).toMatchObject({ state: "TO_COMPLETE", missing: [{ kind: "verification", animal: "Rex", petId: "pet-1" }] });
    expect(view({ pet: noProof, pets: [noProof] }).missing).toEqual([
      { kind: "profile", animal: "Rex", petId: "pet-1" },
      { kind: "proof", animal: "Rex", petId: "pet-1" },
    ]);
    expect(view({ status: "CANCELLED", cancellationOrigin: "TEAM" })).toMatchObject({ state: "DECLINED", nothingCharged: true });
    expect(view({ status: "CANCELLED", cancellationOrigin: "CLIENT" }).state).toBe("CANCELLED");
    expect(view({ status: "EXPIRED" })).toMatchObject({ state: "EXPIRED", nothingCharged: true, missing: [] });
  });

  it("dossier complet mais adresse non confirmée : « Adresse à confirmer », sans liste", async () => {
    const { buildTrackingView } = await import("@/lib/booking-tracking-view");
    const unverified = makeBooking({ client: { ...makeBooking().client, emailVerified: null } });
    expect(buildTrackingView(unverified as never)).toMatchObject({ state: "ADDRESS", missing: [] });
  });

  it("raison de l'expiration : seulement s'il restait quelque chose à faire côté client", async () => {
    const { buildTrackingView } = await import("@/lib/booking-tracking-view");
    const noProof = { ...completePet, birthDateVerifiedAt: null, birthDateProofUrl: null, birthDateProofKey: null, weight: null };
    const expired = (overrides: Record<string, unknown>) => buildTrackingView(makeBooking({ status: "EXPIRED", ...overrides }) as never);
    expect(expired({ pet: noProof, pets: [noProof] }).expiredIncomplete).toBe(true);
    expect(expired({}).expiredIncomplete).toBe(false);
    // Il ne manque que la vérification par Mégane : rien à faire côté client.
    const awaitingVerification = { ...completePet, birthDateVerifiedAt: null };
    const { getTrackingMissingItems } = await import("@/lib/booking-tracking-view");
    expect(getTrackingMissingItems(makeBooking({ pet: awaitingVerification, pets: [awaitingVerification] }) as never).map((i) => i.kind)).toEqual(["verification"]);
    const onlyVerification = expired({ pet: awaitingVerification, pets: [awaitingVerification] });
    expect(onlyVerification.expiredIncomplete).toBe(false);
    // Adresse non confirmée : incomplet, même si la fiche l'est.
    expect(expired({ client: { ...makeBooking().client, emailVerified: null } }).expiredIncomplete).toBe(true);
  });

  it("règle commune /suivi et E7 : dossier complet = rien à faire côté client et adresse confirmée", async () => {
    const { buildTrackingView, isClientDossierComplete } = await import("@/lib/booking-tracking-view");
    const awaitingVerification = { ...completePet, birthDateVerifiedAt: null };
    const noProof = { ...completePet, birthDateVerifiedAt: null, birthDateProofUrl: null, birthDateProofKey: null };
    const unverifiedEmail = { ...makeBooking().client, emailVerified: null };
    const cases: Array<[string, Record<string, unknown>, boolean]> = [
      ["tout est fait", {}, true],
      ["il ne reste que la vérification par Mégane", { pet: awaitingVerification, pets: [awaitingVerification] }, true],
      ["adresse non confirmée", { client: unverifiedEmail }, false],
      ["pièce client manquante", { pet: noProof, pets: [noProof] }, false],
    ];
    for (const [, overrides, complete] of cases) {
      const booking = makeBooking({ status: "EXPIRED", ...overrides }) as never;
      expect(isClientDossierComplete(booking)).toBe(complete);
      expect(buildTrackingView(booking).expiredIncomplete).toBe(!complete);
    }
  });
});

// Argent : le chiffre « débités à l'acceptation » est le montant capturé
// enregistré (Payment.capturedAmount, paiement encaissé), jamais le montant prévu.
describe("montant affiché à l'acceptation", () => {
  const accepted = async (overrides: Record<string, unknown>) => {
    const { buildTrackingView } = await import("@/lib/booking-tracking-view");
    return buildTrackingView(makeBooking({ status: "CONFIRMED", ...overrides }) as never);
  };

  it("acompte encaissé : le montant capturé, avec le solde et sa date", async () => {
    const view = await accepted({
      paymentPlan: "DEPOSIT_BALANCE",
      depositAmount: 27,
      balanceAmount: 63,
      balanceDueAt: new Date("2027-01-13T10:00:00Z"),
      payment: { capturedAmount: 27, status: "SUCCEEDED" },
    });
    expect(view.chargedAtAcceptance).toBe(27);
    expect(view.balance).toEqual({ amount: 63, dueDate: "2027-01-13" });
  });

  it("paiement total encaissé : le total capturé, aucun solde", async () => {
    const view = await accepted({ depositAmount: 90, payment: { capturedAmount: 90, status: "SUCCEEDED" } });
    expect(view.chargedAtAcceptance).toBe(90);
    expect(view.balance).toBeNull();
  });

  it.each([
    ["aucun paiement", null],
    ["autorisation non capturée", { capturedAmount: 0, status: "PENDING" }],
    ["montant capturé à zéro", { capturedAmount: 0, status: "SUCCEEDED" }],
    ["paiement échoué", { capturedAmount: 27, status: "FAILED" }],
  ])("rien d'encaissé (%s) : aucun chiffre, ni solde", async (_label, payment) => {
    const view = await accepted({
      paymentPlan: "DEPOSIT_BALANCE",
      depositAmount: 27,
      balanceAmount: 63,
      balanceDueAt: new Date("2027-01-13T10:00:00Z"),
      payment,
    });
    expect(view.chargedAtAcceptance).toBeNull();
    expect(view.balance).toBeNull();
  });

  it("le montant capturé prime sur l'acompte prévu ; le solde n'est pas affiché s'il ne correspond pas", async () => {
    const view = await accepted({
      paymentPlan: "DEPOSIT_BALANCE",
      depositAmount: 27,
      balanceAmount: 63,
      balanceDueAt: new Date("2027-01-13T10:00:00Z"),
      payment: { capturedAmount: 30, status: "SUCCEEDED" },
    });
    expect(view.chargedAtAcceptance).toBe(30);
    expect(view.balance).toBeNull();
  });
});

describe("renvoi du lien (T16, C32)", () => {
  beforeEach(() => {
    users.set("connu@example.test", { id: "client-1", email: "connu@example.test" });
  });

  it("même réponse pour une adresse connue ou inconnue ; recherche seulement après la réponse", async () => {
    bookings.set("b1", makeBooking());
    const known = await resend("connu@example.test");
    const unknown = await resend("inconnu@example.test");
    expect(known).toEqual(unknown);
    expect(known).toEqual({ status: 200, body: { success: true }, setCookie: null });
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("3 par heure pour une même IP et une même adresse, puis 429", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await resend("connu@example.test")).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect((await resend("connu@example.test", "198.51.100.7")).status).toBe(200);
    expect((await resend("autre@example.test")).status).toBe(200);
    const limited = await resend("connu@example.test");
    expect(limited.body).toEqual({ error: "Trop de demandes. Réessayez dans une heure." });
    // Une adresse inconnue est limitée de la même façon.
    for (let i = 0; i < 2; i++) await resend("inconnu@example.test", "192.0.2.9");
    expect((await resend("inconnu@example.test", "192.0.2.9")).status).toBe(200);
    expect((await resend("inconnu@example.test", "192.0.2.9")).status).toBe(429);
  });

  it("au plus 10 renvois par heure pour une même IP, toutes adresses confondues", async () => {
    for (let i = 0; i < 10; i++) expect((await resend(`a${i}@example.test`, "192.0.2.50")).status).toBe(200);
    expect((await resend("a10@example.test", "192.0.2.50")).status).toBe(429);
  });

  it("au plus 6 renvois par heure pour une même adresse, toutes IP confondues", async () => {
    for (let i = 0; i < 6; i++) expect((await resend("cible@example.test", `203.0.113.${i}`)).status).toBe(200);
    expect((await resend("cible@example.test", "203.0.113.99")).status).toBe(429);
  });

  it("adresse invalide : 400", async () => {
    expect((await resend("pas-une-adresse")).status).toBe(400);
  });

  describe("E9 (copie locale, aucun envoi)", () => {
    let outbox: string;
    beforeEach(() => {
      outbox = fs.mkdtempSync(path.join(os.tmpdir(), "lien-suivi-"));
      vi.stubEnv("LOCAL_EMAIL_OUTBOX_DIR", outbox);
      vi.stubEnv("VERCEL_ENV", "preview");
      vi.spyOn(console, "info").mockImplementation(() => {});
    });
    afterEach(() => fs.rmSync(outbox, { recursive: true, force: true }));
    const readOutbox = () => fs.readdirSync(outbox).sort().map((file) => JSON.parse(fs.readFileSync(path.join(outbox, file), "utf8")));

    it("un e-mail par demande dont le lien est encore valable ; rien pour une adresse inconnue", async () => {
      bookings.set("active", makeBooking());
      bookings.set("closed-old", makeBooking({ status: "CANCELLED", cancellationOrigin: "TEAM", cancelledAt: new Date(Date.now() - 40 * DAY) }));
      await resend("inconnu@example.test");
      await runAfter();
      expect(readOutbox()).toHaveLength(0);

      await resend("connu@example.test");
      await runAfter();
      const mails = readOutbox();
      expect(mails).toHaveLength(1);
      const [mail] = mails;
      expect(mail.to).toBe("connu@example.test");
      expect(mail.subject).toBe("Votre lien de suivi / Your link to follow your request");
      const token = mail.text.match(/\/suivi#([A-Za-z0-9_-]{43})\. Il reste valable jusqu’au /)?.[1];
      expect(token).toBeTruthy();
      expect(mail.text).toContain("Voici le lien pour suivre votre demande : http://localhost:3101/suivi#");
      expect(mail.text).toContain("Here is the link to follow your request: http://localhost:3101/suivi#");
      expect(store.get("active")!.tokenHash).toBe(sha256(token!));
      expect(store.has("closed-old")).toBe(false);
      // Le journal des e-mails ne garde ni le corps ni le lien.
      expect(JSON.stringify(mockEmailLogCreate.mock.calls)).not.toContain(token);
    });
  });
});
