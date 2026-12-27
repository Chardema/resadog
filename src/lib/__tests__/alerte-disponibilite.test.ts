import { createHash } from "crypto";
import { describe, expect, it, vi } from "vitest";
import {
  ALERT_LINK_LIFETIME_MS,
  alertActiveKey,
  availabilityAlertSubscriptionSchema,
  confirmAvailabilityAlert,
  createAlertToken,
  getAlertLinkExpiry,
  getAlertPurgeAt,
  hashAlertToken,
  isAvailabilityAlertEnabled,
  isValidAlertSearch,
  isWellFormedAlertToken,
  processAvailabilityAlerts,
  readAvailabilityAlertLink,
  subscribeToAvailabilityAlert,
  unsubscribeAvailabilityAlert,
  type AlertMailer,
  type AlertSearch,
  type AvailabilityAlertRecord,
  type FullAvailabilityChecker,
  type AvailabilityAlertRepository,
  type NewAvailabilityAlert,
} from "@/lib/availability-alert";
import { draftForAlertSearch } from "@/lib/availability-alert-draft";
import { alertSpeciesForPets } from "@/lib/availability-alert-texts";
import { refusedRange, type CalendarRules } from "@/lib/calendar-grid";

// Données fictives. Base en mémoire : chaque changement de statut est
// vérifié puis écrit sans attente, comme la mise à jour conditionnelle SQL.

type Row = AvailabilityAlertRecord & {
  activeKey: string | null;
  confirmTokenHash: string | null;
  unsubscribeTokenHash: string;
  searchTokenHash: string | null;
  lockedUntil: Date | null;
  notifiedAt: Date | null;
};

function memoryRepo() {
  const rows: Row[] = [];
  let nextId = 1;
  const view = (row: Row): AvailabilityAlertRecord => ({
    id: row.id,
    status: row.status,
    email: row.email,
    serviceType: row.serviceType,
    species: row.species,
    startDate: row.startDate,
    endDate: row.endDate,
    locale: row.locale,
    purgeAt: row.purgeAt,
    linkExpiresAt: row.linkExpiresAt,
  });
  const due = (row: Row, now: Date) =>
    row.purgeAt > now &&
    row.email !== null &&
    (row.status === "ACTIVE" || (row.status === "SENDING" && row.lockedUntil !== null && row.lockedUntil <= now));

  const repo: AvailabilityAlertRepository = {
    async findByActiveKey(activeKey) {
      const row = rows.find((r) => r.activeKey === activeKey);
      return row ? view(row) : null;
    },
    async create(data: NewAvailabilityAlert) {
      if (rows.some((r) => r.activeKey === data.activeKey)) return null;
      const row: Row = {
        ...data,
        id: `alerte-${nextId++}`,
        status: "PENDING",
        linkExpiresAt: null,
        searchTokenHash: null,
        lockedUntil: null,
        notifiedAt: null,
      };
      rows.push(row);
      return view(row);
    },
    async refreshPending(id, data) {
      const row = rows.find((r) => r.id === id && r.status === "PENDING");
      if (!row) return false;
      Object.assign(row, data);
      return true;
    },
    async confirm(hash, now) {
      const row = rows.find((r) => r.confirmTokenHash === hash);
      if (!row || row.purgeAt <= now) return false;
      if (row.status === "PENDING") row.status = "ACTIVE";
      return true;
    },
    async deleteByUnsubscribeTokenHash(hash) {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i].unsubscribeTokenHash === hash || rows[i].searchTokenHash === hash) rows.splice(i, 1);
      }
      return before - rows.length;
    },
    async deleteExpired(now) {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].purgeAt <= now) rows.splice(i, 1);
      return before - rows.length;
    },
    async listDue(now, limit) {
      return rows.filter((r) => due(r, now)).slice(0, limit).map(view);
    },
    async claim(id, now, data) {
      const row = rows.find((r) => r.id === id);
      if (!row || !due(row, now)) return null;
      Object.assign(row, { status: "SENDING", ...data });
      return view(row);
    },
    async release(id) {
      const row = rows.find((r) => r.id === id && r.status === "SENDING");
      if (row) Object.assign(row, { status: "ACTIVE", lockedUntil: null, searchTokenHash: null, linkExpiresAt: null });
    },
    async markNotified(id, now) {
      const row = rows.find((r) => r.id === id && r.status === "SENDING");
      if (row) Object.assign(row, { status: "NOTIFIED", notifiedAt: now, email: null, activeKey: null, confirmTokenHash: null, lockedUntil: null });
    },
    async findBySearchTokenHash(hash) {
      const row = rows.find((r) => r.searchTokenHash === hash);
      return row ? view(row) : null;
    },
  };
  return { repo, rows };
}

const NOW = new Date("2027-01-10T09:00:00.000Z");
const SEARCH: AlertSearch = { serviceType: "BOARDING", species: "DOG", startDate: "2027-02-01", endDate: "2027-02-04" };
const EMAIL = "client.fictif@example.test";
const urls = {
  confirm: (t: string) => `https://site.example.test/alerte/confirmer#${t}`,
  unsubscribe: (t: string) => `https://site.example.test/alerte/desinscription#${t}`,
  search: (t: string) => `https://site.example.test/alerte/disponibilites#${t}`,
};

let tokenSeries = 0;
function tokens() {
  const series = String(tokenSeries++).padStart(5, "0");
  let n = 0;
  // Jetons fictifs bien formés (43 caractères base64url), uniques, connus du test.
  return () => `jeton${series}${String(n++).padStart(33, "0")}`;
}

function mailer() {
  const confirmations: Parameters<AlertMailer["sendConfirmation"]>[0][] = [];
  const alerts: Parameters<AlertMailer["sendAlert"]>[0][] = [];
  const m: AlertMailer = {
    sendConfirmation: vi.fn(async (input) => void confirmations.push(input)),
    sendAlert: vi.fn(async (input) => void alerts.push(input)),
  };
  return { mailer: m, confirmations, alerts };
}

const unsubscribeToken = (activeKey: string) => createHash("sha256").update(`fictif|${activeKey}`).digest("base64url");
const tokenOf = (url: string) => url.slice(url.indexOf("#") + 1);

async function subscribedAndConfirmed(overrides: Partial<AlertSearch> = {}) {
  const store = memoryRepo();
  const mail = mailer();
  const search = { ...SEARCH, ...overrides };
  await subscribeToAvailabilityAlert(
    { email: EMAIL, ...search, locale: "fr", consent: true },
    { repo: store.repo, mailer: mail.mailer, urls, unsubscribeToken, now: NOW, createToken: tokens() }
  );
  const confirmed = await confirmAvailabilityAlert(tokenOf(mail.confirmations[0].confirmUrl), { repo: store.repo, now: NOW });
  expect(confirmed).toBe(true);
  return { ...store, ...mail, search };
}

describe("réglage ALERTE_DISPONIBILITE_ACTIVE", () => {
  it("absent ou autre que true : désactivé", () => {
    expect(isAvailabilityAlertEnabled({})).toBe(false);
    expect(isAvailabilityAlertEnabled({ ALERTE_DISPONIBILITE_ACTIVE: "" })).toBe(false);
    expect(isAvailabilityAlertEnabled({ ALERTE_DISPONIBILITE_ACTIVE: "1" })).toBe(false);
    expect(isAvailabilityAlertEnabled({ ALERTE_DISPONIBILITE_ACTIVE: "TRUE" })).toBe(false);
    expect(isAvailabilityAlertEnabled({ ALERTE_DISPONIBILITE_ACTIVE: "true" })).toBe(true);
  });
});

describe("jetons", () => {
  it("aléatoires, base64url de 43 caractères, stockés en sha256", () => {
    const a = createAlertToken();
    const b = createAlertToken();
    expect(a).not.toBe(b);
    expect(isWellFormedAlertToken(a)).toBe(true);
    expect(hashAlertToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashAlertToken(a)).not.toContain(a);
    expect(isWellFormedAlertToken("court")).toBe(false);
    expect(isWellFormedAlertToken(`${a}.`)).toBe(false);
    expect(isWellFormedAlertToken(42)).toBe(false);
  });

  it("la base ne garde que les empreintes", async () => {
    const { rows, confirmations } = await subscribedAndConfirmed();
    const confirmToken = tokenOf(confirmations[0].confirmUrl);
    const unsubscribeToken = tokenOf(confirmations[0].unsubscribeUrl);
    expect(rows[0].confirmTokenHash).toBe(hashAlertToken(confirmToken));
    expect(rows[0].unsubscribeTokenHash).toBe(hashAlertToken(unsubscribeToken));
    expect(JSON.stringify(rows)).not.toContain(confirmToken);
    expect(JSON.stringify(rows)).not.toContain(unsubscribeToken);
  });
});

describe("inscription", () => {
  const base = { email: EMAIL, ...SEARCH, locale: "fr" };

  it("consentement obligatoire : case non cochée refusée", () => {
    expect(availabilityAlertSubscriptionSchema.safeParse({ ...base, consent: true }).success).toBe(true);
    expect(availabilityAlertSubscriptionSchema.safeParse({ ...base, consent: false }).success).toBe(false);
    expect(availabilityAlertSubscriptionSchema.safeParse(base).success).toBe(false);
    expect(availabilityAlertSubscriptionSchema.safeParse({ ...base, consent: "on" }).success).toBe(false);
  });

  it("langue inconnue : français", () => {
    const parsed = availabilityAlertSubscriptionSchema.parse({ ...base, locale: "it", consent: true });
    expect(parsed.locale).toBe("fr");
  });

  it("recherche : début futur, fin dans l'horizon, une nuit au moins en hébergement", () => {
    const today = "2027-01-10";
    expect(isValidAlertSearch(SEARCH, today)).toBe(true);
    expect(isValidAlertSearch({ ...SEARCH, startDate: today }, today)).toBe(false);
    expect(isValidAlertSearch({ ...SEARCH, endDate: SEARCH.startDate }, today)).toBe(false);
    expect(isValidAlertSearch({ ...SEARCH, serviceType: "DAY_CARE", endDate: SEARCH.startDate }, today)).toBe(true);
    expect(isValidAlertSearch({ ...SEARCH, endDate: "2030-01-01" }, today)).toBe(false);
    expect(isValidAlertSearch({ ...SEARCH, startDate: "2027-02-31" }, today)).toBe(false);
  });

  it("envoie d'abord une confirmation ; rien n'est actif avant", async () => {
    const { repo, rows } = memoryRepo();
    const { mailer: m, confirmations } = mailer();
    const result = await subscribeToAvailabilityAlert(
      { ...base, consent: true, locale: "fr" },
      { repo, mailer: m, urls, unsubscribeToken, now: NOW, createToken: tokens() }
    );
    expect(result).toBe("CREATED");
    expect(rows[0].status).toBe("PENDING");
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0].confirmUrl).toMatch(/\/alerte\/confirmer#[A-Za-z0-9_-]{43}$/);
    expect(confirmations[0].unsubscribeUrl).toMatch(/\/alerte\/desinscription#[A-Za-z0-9_-]{43}$/);
    expect(await repo.listDue(NOW, 10)).toEqual([]);
  });

  it("une seule alerte par recherche identique et adresse", async () => {
    const { repo, rows } = memoryRepo();
    const { mailer: m, confirmations } = mailer();
    const deps = { repo, mailer: m, urls, unsubscribeToken, now: NOW, createToken: tokens() };
    const input = { ...base, consent: true as const, locale: "fr" as const };
    expect(await subscribeToAvailabilityAlert(input, deps)).toBe("CREATED");
    // Même adresse écrite autrement : même alerte, nouvelle confirmation.
    expect(await subscribeToAvailabilityAlert({ ...input, email: "  Client.Fictif@Example.TEST " }, deps)).toBe("RESENT");
    expect(rows).toHaveLength(1);
    expect(confirmations).toHaveLength(2);
    // L'ancien lien de confirmation ne vaut plus.
    expect(await confirmAvailabilityAlert(tokenOf(confirmations[0].confirmUrl), { repo, now: NOW })).toBe(false);
    expect(await confirmAvailabilityAlert(tokenOf(confirmations[1].confirmUrl), { repo, now: NOW })).toBe(true);
    // Déjà confirmée : aucun nouvel e-mail.
    expect(await subscribeToAvailabilityAlert(input, deps)).toBe("ALREADY_ACTIVE");
    expect(confirmations).toHaveLength(2);
    // Autre recherche : autre alerte.
    expect(await subscribeToAvailabilityAlert({ ...input, species: "CAT" }, deps)).toBe("CREATED");
    expect(rows).toHaveLength(2);
    expect(alertActiveKey(EMAIL, SEARCH)).toBe(alertActiveKey(" CLIENT.fictif@example.test", SEARCH));
  });

  it("création simultanée : la clé unique laisse passer une seule ligne", async () => {
    const { repo, rows } = memoryRepo();
    const { mailer: m, confirmations } = mailer();
    const deps = { repo, mailer: m, urls, unsubscribeToken, now: NOW, createToken: tokens() };
    const input = { ...base, consent: true as const, locale: "fr" as const };
    const results = await Promise.all([subscribeToAvailabilityAlert(input, deps), subscribeToAvailabilityAlert(input, deps)]);
    expect(rows).toHaveLength(1);
    expect(results.filter((r) => r === "CREATED")).toHaveLength(1);
    expect(confirmations.length).toBeGreaterThanOrEqual(1);
  });

  it("recherche passée ou invalide : rien n'est créé", async () => {
    const { repo, rows } = memoryRepo();
    const { mailer: m, confirmations } = mailer();
    const result = await subscribeToAvailabilityAlert(
      { ...base, startDate: "2027-01-05", consent: true, locale: "fr" },
      { repo, mailer: m, urls, unsubscribeToken, now: NOW, createToken: tokens() }
    );
    expect(result).toBe("INVALID");
    expect(rows).toHaveLength(0);
    expect(confirmations).toHaveLength(0);
  });
});

describe("traitement", () => {
  const run = (store: ReturnType<typeof memoryRepo>, m: AlertMailer, isFullyAvailable: FullAvailabilityChecker, now = NOW) =>
    processAvailabilityAlerts({ repo: store.repo, mailer: m, isFullyAvailable, urls, now: () => now, createToken: tokens() });

  it("adresse non confirmée : aucune alerte", async () => {
    const store = memoryRepo();
    const mail = mailer();
    await subscribeToAvailabilityAlert(
      { email: EMAIL, ...SEARCH, locale: "fr", consent: true },
      { repo: store.repo, mailer: mail.mailer, urls, unsubscribeToken, now: NOW, createToken: tokens() }
    );
    const result = await run(store, mail.mailer, async () => true);
    expect(result.notified).toBe(0);
    expect(mail.alerts).toHaveLength(0);
  });

  it("disponibilité partielle : aucune alerte, l'alerte reste active", async () => {
    const ctx = await subscribedAndConfirmed();
    const result = await run(ctx, ctx.mailer, async () => false);
    expect(result).toEqual({ purged: 0, notified: 0, skipped: 1, failed: 0 });
    expect(ctx.alerts).toHaveLength(0);
    expect(ctx.rows[0].status).toBe("ACTIVE");
    expect(ctx.rows[0].email).toBe(EMAIL);
  });

  it("toute la période libre : un seul e-mail, puis adresse effacée", async () => {
    const ctx = await subscribedAndConfirmed();
    const result = await run(ctx, ctx.mailer, async () => true);
    expect(result.notified).toBe(1);
    expect(ctx.alerts).toHaveLength(1);
    const sent = ctx.alerts[0];
    expect(sent.to).toBe(EMAIL);
    expect(sent.idempotencyKey).toBe(`availability-alert:${ctx.rows[0].id}`);
    expect(sent.searchUrl).toMatch(/^https:\/\/site\.example\.test\/alerte\/disponibilites#[A-Za-z0-9_-]{43}$/);
    expect(decodeURIComponent(sent.searchUrl)).not.toContain(EMAIL);
    expect(sent.linkExpiresAt.getTime()).toBe(NOW.getTime() + ALERT_LINK_LIFETIME_MS);
    expect(ctx.rows[0]).toMatchObject({ status: "NOTIFIED", email: null, activeKey: null, confirmTokenHash: null });
    // Passage suivant : plus rien à envoyer.
    await run(ctx, ctx.mailer, async () => true);
    expect(ctx.alerts).toHaveLength(1);
  });

  it("deux traitements simultanés : une seule alerte", async () => {
    const ctx = await subscribedAndConfirmed();
    const slow = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return true;
    };
    const results = await Promise.all([run(ctx, ctx.mailer, slow), run(ctx, ctx.mailer, slow), run(ctx, ctx.mailer, slow)]);
    expect(ctx.alerts).toHaveLength(1);
    expect(results.reduce((sum, r) => sum + r.notified, 0)).toBe(1);
  });

  it("recontrôle juste avant l'envoi : place reprise, rien n'est envoyé", async () => {
    const ctx = await subscribedAndConfirmed();
    const answers = [true, false];
    const result = await run(ctx, ctx.mailer, async () => answers.shift() ?? false);
    expect(result).toMatchObject({ notified: 0, skipped: 1 });
    expect(ctx.alerts).toHaveLength(0);
    expect(ctx.rows[0]).toMatchObject({ status: "ACTIVE", email: EMAIL, searchTokenHash: null, linkExpiresAt: null });
  });

  it("échec d'envoi : l'alerte reste en attente avec son adresse", async () => {
    const ctx = await subscribedAndConfirmed();
    const failing: AlertMailer = { ...ctx.mailer, sendAlert: vi.fn(async () => { throw new Error("panne fictive"); }) };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await run(ctx, failing, async () => true);
    expect(result).toMatchObject({ notified: 0, failed: 1 });
    expect(ctx.rows[0]).toMatchObject({ status: "ACTIVE", email: EMAIL });
  });

  it("début atteint : ligne supprimée, coordonnées comprises", async () => {
    const ctx = await subscribedAndConfirmed();
    const atStart = getAlertPurgeAt(SEARCH.startDate);
    expect(atStart.toISOString()).toBe("2027-01-31T23:00:00.000Z");
    const result = await run(ctx, ctx.mailer, async () => true, atStart);
    expect(result.purged).toBe(1);
    expect(ctx.rows).toHaveLength(0);
    expect(ctx.alerts).toHaveLength(0);
  });

  it("lien valable 24 h, au plus tard jusqu'au début demandé", () => {
    const purgeAt = new Date("2027-02-01T00:00:00.000Z");
    expect(getAlertLinkExpiry(NOW, purgeAt).getTime()).toBe(NOW.getTime() + ALERT_LINK_LIFETIME_MS);
    const late = new Date("2027-01-31T12:00:00.000Z");
    expect(getAlertLinkExpiry(late, purgeAt)).toEqual(purgeAt);
  });
});

describe("désinscription", () => {
  it("sans connexion, depuis le premier e-mail : la ligne disparaît", async () => {
    const ctx = await subscribedAndConfirmed();
    expect(await unsubscribeAvailabilityAlert(tokenOf(ctx.confirmations[0].unsubscribeUrl), { repo: ctx.repo })).toBe(true);
    expect(ctx.rows).toHaveLength(0);
    await processAvailabilityAlerts({ repo: ctx.repo, mailer: ctx.mailer, isFullyAvailable: async () => true, urls, now: () => NOW });
    expect(ctx.alerts).toHaveLength(0);
  });

  it("avant confirmation aussi", async () => {
    const store = memoryRepo();
    const mail = mailer();
    await subscribeToAvailabilityAlert(
      { email: EMAIL, ...SEARCH, locale: "fr", consent: true },
      { repo: store.repo, mailer: mail.mailer, urls, unsubscribeToken, now: NOW, createToken: tokens() }
    );
    await unsubscribeAvailabilityAlert(tokenOf(mail.confirmations[0].unsubscribeUrl), { repo: store.repo });
    expect(store.rows).toHaveLength(0);
  });

  it("jeton inconnu : même réponse ; jeton mal formé : refus", async () => {
    const { repo } = memoryRepo();
    expect(await unsubscribeAvailabilityAlert(createAlertToken(), { repo })).toBe(true);
    expect(await unsubscribeAvailabilityAlert("x", { repo })).toBe(false);
  });
});

describe("désinscription après un renvoi de la confirmation", () => {
  it("le lien du premier e-mail supprime toujours l'alerte", async () => {
    const { repo, rows } = memoryRepo();
    const { mailer: m, confirmations } = mailer();
    const deps = { repo, mailer: m, urls, unsubscribeToken, now: NOW, createToken: tokens() };
    const input = { email: EMAIL, ...SEARCH, locale: "fr" as const, consent: true as const };
    await subscribeToAvailabilityAlert(input, deps);
    await subscribeToAvailabilityAlert(input, deps);
    await confirmAvailabilityAlert(tokenOf(confirmations[1].confirmUrl), { repo, now: NOW });
    await unsubscribeAvailabilityAlert(tokenOf(confirmations[0].unsubscribeUrl), { repo });
    expect(rows).toHaveLength(0);
  });
});

describe("lien de l'alerte", () => {
  async function notified() {
    const ctx = await subscribedAndConfirmed();
    await processAvailabilityAlerts({ repo: ctx.repo, mailer: ctx.mailer, isFullyAvailable: async () => true, urls, now: () => NOW, createToken: tokens() });
    return { ...ctx, token: tokenOf(ctx.alerts[0].searchUrl) };
  }

  it("dates libres : recherche reprise, sans adresse", async () => {
    const ctx = await notified();
    const view = await readAvailabilityAlertLink(ctx.token, { repo: ctx.repo, isFullyAvailable: async () => true, now: NOW });
    expect(view).toEqual({ state: "AVAILABLE", search: SEARCH });
    expect(JSON.stringify(view)).not.toContain("@");
  });

  it("place reprise avant l'expiration (A9) : nouvelle alerte proposée", async () => {
    const ctx = await notified();
    const view = await readAvailabilityAlertLink(ctx.token, { repo: ctx.repo, isFullyAvailable: async () => false, now: NOW });
    expect(view).toEqual({ state: "TAKEN", search: SEARCH, canCreateAlert: true });
  });

  it("lien expiré (A8) : nouvelle alerte seulement si la recherche est encore complète", async () => {
    const ctx = await notified();
    const later = new Date(NOW.getTime() + ALERT_LINK_LIFETIME_MS);
    expect(await readAvailabilityAlertLink(ctx.token, { repo: ctx.repo, isFullyAvailable: async () => false, now: later }))
      .toEqual({ state: "EXPIRED", search: SEARCH, canCreateAlert: true });
    expect(await readAvailabilityAlertLink(ctx.token, { repo: ctx.repo, isFullyAvailable: async () => true, now: later }))
      .toEqual({ state: "EXPIRED", search: SEARCH, canCreateAlert: false });
  });

  it("lien inconnu, mal formé ou supprimé : expiré sans recherche", async () => {
    const ctx = await notified();
    const deps = { repo: ctx.repo, isFullyAvailable: async () => true, now: NOW };
    expect(await readAvailabilityAlertLink(createAlertToken(), deps)).toEqual({ state: "EXPIRED", search: null, canCreateAlert: false });
    expect(await readAvailabilityAlertLink("x", deps)).toEqual({ state: "EXPIRED", search: null, canCreateAlert: false });
    // Début atteint : la ligne est purgée, le lien ne mène plus à rien.
    await ctx.repo.deleteExpired(getAlertPurgeAt(SEARCH.startDate));
    expect(await readAvailabilityAlertLink(ctx.token, deps)).toEqual({ state: "EXPIRED", search: null, canCreateAlert: false });
  });

  it("le lien de désinscription de l'alerte supprime la ligne restante", async () => {
    const ctx = await notified();
    await unsubscribeAvailabilityAlert(tokenOf(ctx.alerts[0].unsubscribeUrl), { repo: ctx.repo });
    expect(ctx.rows).toHaveLength(0);
  });
});

describe("reprise dans le tunnel", () => {
  it("service et dates de la recherche, étape des dates, animaux selon l'espèce", () => {
    const draft = draftForAlertSearch(null, { ...SEARCH, species: "CAT" });
    expect(draft).toMatchObject({
      serviceType: "BOARDING",
      startDate: SEARCH.startDate,
      endDate: SEARCH.endDate,
      startTime: "18:00",
      endTime: "18:00",
      step: 2,
      simCounts: { adultDog: 0, puppy: 0, adultCat: 1, kitten: 0 },
      serviceAddress: "",
    });
  });

  it("simulation existante : animaux et saisies gardés, heures par défaut si le service change", () => {
    const draft = draftForAlertSearch(
      { serviceType: "DAY_CARE", startTime: "08:00", endTime: "17:00", simCounts: { adultDog: 2, puppy: 0, adultCat: 0, kitten: 0 }, notes: "Note fictive" },
      { ...SEARCH, serviceType: "HOUSE_SITTING" }
    );
    expect(draft).toMatchObject({ startTime: "09:30", endTime: "19:30", simCounts: { adultDog: 2 }, notes: "Note fictive" });
  });

  it("espèce de la recherche selon les animaux choisis", () => {
    expect(alertSpeciesForPets([])).toBe("DOG");
    expect(alertSpeciesForPets([{ species: "DOG" }])).toBe("DOG");
    expect(alertSpeciesForPets([{ species: "CAT" }])).toBe("CAT");
    expect(alertSpeciesForPets([{ species: "CAT" }, { species: "DOG" }])).toBe("DOG_CAT");
  });
});

describe("calendrier : période refusée car complète", () => {
  const rules = (mode: "nights" | "days"): CalendarRules => ({
    mode,
    min: "2027-01-10",
    max: "2027-03-10",
    unavailable: new Set(["2027-02-02"]),
  });
  const empty = { start: "", end: "", awaitingEnd: false };

  it("hébergement : nuit prise au clic d'arrivée", () => {
    expect(refusedRange(rules("nights"), empty, "2027-02-02")).toEqual({ start: "2027-02-02", end: "2027-02-03" });
    expect(refusedRange(rules("nights"), empty, "2027-02-05")).toBeNull();
  });

  it("hébergement : départ au-delà d'une nuit prise", () => {
    const selection = { start: "2027-02-01", end: "2027-02-02", awaitingEnd: true };
    expect(refusedRange(rules("nights"), selection, "2027-02-05")).toEqual({ start: "2027-02-01", end: "2027-02-05" });
    // Départ le jour pris : la seule nuit (le 1er) est libre, rien n'est complet.
    expect(refusedRange(rules("nights"), selection, "2027-02-02")).toBeNull();
    expect(refusedRange(rules("nights"), selection, "2027-02-03")).toEqual({ start: "2027-02-01", end: "2027-02-03" });
  });

  it("jours : un seul jour pris", () => {
    expect(refusedRange(rules("days"), empty, "2027-02-02")).toEqual({ start: "2027-02-02", end: "2027-02-02" });
  });

  it("hors du calendrier : rien", () => {
    expect(refusedRange(rules("days"), empty, "2027-01-05")).toBeNull();
    expect(refusedRange(rules("nights"), empty, "2027-03-10")).toBeNull();
  });
});
