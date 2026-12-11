// Tunnel de réservation de bout en bout, avec de vraies écritures en base locale.
// Aucune route du site n'est interceptée : /api/bookings, /api/stripe/checkout,
// /api/stripe/webhook, la route d'acceptation admin et la route d'annulation
// client tournent pour de vrai, contre la base DATABASE_URL (locale seulement).
//
// Cas (390 px, en FR et en DE) :
//   1. Client connecté avec un chien connu : garderie de jour, puis hébergement
//      sur 2 nuits (service, dates et heures, animal, récapitulatif, envoi).
//      En base : réservation PENDING, montant identique au récapitulatif,
//      Payment PROCESSING avec l'identifiant du PaymentIntent après le webhook.
//   2. Acompte : séjour d'au moins 100 € à 14 jours ou plus, plan en deux fois.
//      En base : acompte, solde et échéance du solde, puis échéance programmée
//      à l'acceptation.
//   3. Mégane (admin fictif) accepte la demande du cas 1 par la vraie route
//      PATCH /api/admin/bookings/[id]/status : CONFIRMED, Payment SUCCEEDED.
//   4. Un second client annule sa demande PENDING depuis son espace client
//      (/history) : CANCELLED. Le montant retenu donné par le code est relevé
//      (ligne INFO), sans être imposé.
//   5. Visiteur sans compte : le tunnel s'arrête à la demande de connexion,
//      sans aucune écriture.
//
// Ce qui est créé : un client fictif par langue (un chien), un second client
// fictif (un chien), un admin fictif « Mégane », leurs réservations, paiements,
// échéances et événements webhook. Tout est supprimé à la fin, y compris en
// cas d'échec.
//
// Ce qui est simulé :
//   - Côté serveur, Stripe : le site est lancé avec STRIPE_API_HOST,
//     STRIPE_API_PORT et STRIPE_API_PROTOCOL (voir src/lib/stripe/config.ts) et
//     parle à une façade locale lancée par ce script (127.0.0.1,
//     STRIPE_FACADE_PORT, 12112 par défaut). La façade relaie chaque requête à
//     stripe-mock (STRIPE_MOCK_URL, http://127.0.0.1:12111 par défaut), qui
//     valide les paramètres. stripe-mock n'a pas d'état : la façade complète
//     ses réponses pour les clients, les sessions Checkout et les
//     PaymentIntent (identifiants uniques, métadonnées recopiées, montant lu
//     dans la session, statut requires_capture après le paiement, capture
//     totale ou partielle, annulation). Tout le reste est relayé tel quel.
//   - Côté navigateur, la page Stripe Checkout (checkout.stripe.com) est une
//     page factice servie ici, sans requête réseau. Le paiement est simulé par
//     l'événement checkout.session.completed, signé avec STRIPE_WEBHOOK_SECRET
//     et envoyé à la vraie route /api/stripe/webhook.
//   - Aucun e-mail réel : hors production, le site n'appelle jamais Resend.
// Toute autre requête hors localhost est bloquée.
//
// Prérequis : npm run build, une base migrée (DATABASE_URL, locale seulement),
// stripe-mock (docker run -p 12111:12111 stripe/stripe-mock), Chromium de
// Playwright.
//
// Usage : npm run check:tunnel-complet
// Sans BASE_URL, le script lance lui-même `next start` (port PORT, 3109 par
// défaut) avec les variables STRIPE_API_*. Avec BASE_URL, le serveur déjà lancé
// doit avoir STRIPE_API_HOST=127.0.0.1, STRIPE_API_PORT=<STRIPE_FACADE_PORT>
// et STRIPE_API_PROTOCOL=http.
// STRIPE_WEBHOOK_SECRET doit être celui du serveur.
// Chromium précis : PLAYWRIGHT_CHROMIUM_PATH=/chemin/vers/chrome
// Captures : CAPTURE_DIR=/dossier (→ cas1-<service>-<étape>-<langue>.png, etc.)
// Langues : LOCALES=fr,de

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";
import Stripe from "stripe";

const PORT = Number(process.env.PORT) || 3109;
const LOCALES = (process.env.LOCALES || "fr,de").split(",");
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const captureDir = process.env.CAPTURE_DIR;
const facadePort = Number(process.env.STRIPE_FACADE_PORT) || 12112;
const stripeMockUrl = (process.env.STRIPE_MOCK_URL || "http://127.0.0.1:12111").replace(/\/$/, "");
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
const LOCAL = ["localhost", "127.0.0.1"];
const CHECKOUT_HOST = "checkout.stripe.com";
const PASSWORD = "Tunnel-Complet-2026";
const PREFIX = `tunnel-complet-${crypto.randomBytes(4).toString("hex")}`;
const BAR = "div.fixed.inset-x-0.bottom-0";

if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || !LOCAL.includes(new URL(databaseUrl).hostname)) {
  console.error("DATABASE_URL doit désigner une base locale (comptes fictifs).");
  process.exit(1);
}
if (!LOCAL.includes(new URL(stripeMockUrl).hostname)) {
  console.error("STRIPE_MOCK_URL doit désigner stripe-mock en local.");
  process.exit(1);
}
if (!webhookSecret) {
  console.error("STRIPE_WEBHOOK_SECRET est requis (celui du serveur, valeur factice).");
  process.exit(1);
}
if (process.env.STRIPE_SECRET_KEY?.startsWith("sk_live")) {
  console.error("Clé Stripe de production refusée.");
  process.exit(1);
}

const failures = [];
function check(test, condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} [${test}] ${message}${details ? ` (${details})` : ""}`);
  if (!condition) failures.push(`[${test}] ${message}`);
}
const info = (test, message) => console.log(`INFO [${test}] ${message}`);

const randomId = () => crypto.randomBytes(9).toString("hex");
const day = (offset) => new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const cents = (euros) => Math.round(euros * 100);
const parisDate = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(date);
const dateKey = (date) => date.toISOString().slice(0, 10);

// --- Façade Stripe : stripe-mock derrière un état en mémoire ---

function parseForm(text) {
  const out = {};
  for (const [key, value] of new URLSearchParams(text)) {
    const parts = key.split(/[[\]]/).filter(Boolean);
    let node = out;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) node[part] = value;
      else node = node[part] ??= {};
    });
  }
  return out;
}

async function startStripeFacade() {
  const sessions = new Map();
  const intents = new Map();
  const idempotent = new Map();
  const calls = [];

  const relay = async (method, url, headers, body) => {
    const response = await fetch(`${stripeMockUrl}${url}`, {
      method,
      headers: { authorization: "Bearer sk_test_facade", "content-type": "application/x-www-form-urlencoded" },
      body: method === "GET" || method === "HEAD" ? undefined : body,
    });
    return { status: response.status, json: await response.json() };
  };
  const stripeError = (message) => ({ status: 400, json: { error: { type: "invalid_request_error", message } } });
  const intentJson = (base, intent) => ({
    ...base,
    id: intent.id,
    object: "payment_intent",
    amount: intent.amount,
    amount_capturable: intent.status === "requires_capture" ? intent.amount : 0,
    amount_received: intent.amountReceived,
    currency: "eur",
    status: intent.status,
    capture_method: "manual",
    customer: intent.customer,
    metadata: intent.metadata,
    payment_method: intent.paymentMethod,
    latest_charge: null,
    canceled_at: intent.canceledAt,
  });
  const sessionJson = (base, session) => ({
    ...base,
    id: session.id,
    object: "checkout.session",
    url: session.status === "open" ? session.url : null,
    status: session.status,
    payment_status: "unpaid",
    payment_intent: session.paymentIntent,
    customer: session.customer,
    metadata: session.metadata,
    success_url: session.successUrl,
    cancel_url: session.cancelUrl,
    expires_at: session.expiresAt,
    amount_total: session.amount,
    mode: "payment",
  });

  async function handle(method, url, headers, body) {
    const { pathname } = new URL(url, "http://facade");
    calls.push(`${method} ${pathname}`);
    const key = headers["idempotency-key"];
    const replay = method === "POST" && key ? idempotent.get(`${pathname}|${key}`) : null;
    if (replay) return replay;
    const remember = (result) => {
      if (method === "POST" && key && result.status < 300) idempotent.set(`${pathname}|${key}`, result);
      return result;
    };

    if (method === "POST" && pathname === "/v1/customers") {
      const result = await relay(method, url, headers, body);
      if (result.status >= 300) return result;
      return remember({ status: 200, json: { ...result.json, id: `cus_${randomId()}` } });
    }

    if (method === "POST" && pathname === "/v1/checkout/sessions") {
      // La version de stripe-mock utilisée rejette payment_method_types : il est
      // retiré de la copie validée par stripe-mock, le reste est transmis tel quel.
      const validated = new URLSearchParams(body);
      for (const key of [...validated.keys()]) if (key.startsWith("payment_method_types")) validated.delete(key);
      const result = await relay(method, url, headers, validated.toString());
      if (result.status >= 300) return result;
      const form = parseForm(body);
      const amount = Object.values(form.line_items || {}).reduce(
        (sum, item) => sum + Number(item.price_data?.unit_amount || 0) * Number(item.quantity || 1),
        0,
      );
      const id = `cs_test_${randomId()}`;
      const session = {
        id,
        url: `https://${CHECKOUT_HOST}/c/pay/${id}`,
        status: "open",
        customer: form.customer || null,
        metadata: form.metadata || {},
        intentMetadata: form.payment_intent_data?.metadata || {},
        successUrl: form.success_url,
        cancelUrl: form.cancel_url,
        expiresAt: Number(form.expires_at) || Math.floor(Date.now() / 1000) + 1800,
        amount,
        paymentIntent: null,
      };
      sessions.set(id, session);
      return remember({ status: 200, json: sessionJson(result.json, session) });
    }

    const sessionMatch = pathname.match(/^\/v1\/checkout\/sessions\/([^/]+)(\/expire)?$/);
    if (sessionMatch && sessions.has(sessionMatch[1])) {
      const session = sessions.get(sessionMatch[1]);
      const result = await relay(method, url, headers, body);
      if (result.status >= 300) return result;
      if (method === "POST" && sessionMatch[2]) session.status = "expired";
      else if (method === "POST") Object.assign(session.metadata, parseForm(body).metadata || {});
      return { status: 200, json: sessionJson(result.json, session) };
    }

    const intentMatch = pathname.match(/^\/v1\/payment_intents\/([^/]+)(\/capture|\/cancel)?$/);
    if (intentMatch && intents.has(intentMatch[1])) {
      const intent = intents.get(intentMatch[1]);
      const result = await relay(method, url, headers, body);
      if (result.status >= 300) return result;
      if (method === "POST" && intentMatch[2] === "/capture") {
        if (intent.status !== "requires_capture") return stripeError(`PaymentIntent ${intent.id} non capturable (${intent.status})`);
        const requested = Number(parseForm(body).amount_to_capture);
        intent.amountReceived = requested > 0 ? Math.min(requested, intent.amount) : intent.amount;
        intent.status = "succeeded";
      } else if (method === "POST" && intentMatch[2] === "/cancel") {
        if (!["requires_capture", "requires_payment_method"].includes(intent.status)) return stripeError(`PaymentIntent ${intent.id} non annulable (${intent.status})`);
        intent.status = "canceled";
        intent.canceledAt = Math.floor(Date.now() / 1000);
      }
      return { status: 200, json: intentJson(result.json, intent) };
    }

    const result = await relay(method, url, headers, body);
    return result;
  }

  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", async () => {
      try {
        const result = await handle(request.method, request.url, request.headers, Buffer.concat(chunks).toString());
        if (result.status >= 300) console.error(`FAÇADE ${request.method} ${request.url} → ${result.status} ${JSON.stringify(result.json).slice(0, 300)}`);
        response.writeHead(result.status, { "content-type": "application/json" });
        response.end(JSON.stringify(result.json));
      } catch (error) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: { type: "api_error", message: String(error) } }));
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(facadePort, "127.0.0.1", resolve);
  });

  return {
    sessions,
    intents,
    calls,
    // Le client a payé sur Checkout : le PaymentIntent est autorisé (capture
    // manuelle), la session est terminée. Renvoie la session de l'événement.
    complete(sessionId) {
      const session = sessions.get(sessionId);
      if (!session) throw new Error(`Session Checkout inconnue : ${sessionId}`);
      const intent = {
        id: `pi_${randomId()}`,
        amount: session.amount,
        amountReceived: 0,
        status: "requires_capture",
        customer: session.customer,
        metadata: session.intentMetadata,
        paymentMethod: `pm_${randomId()}`,
        canceledAt: null,
      };
      intents.set(intent.id, intent);
      session.paymentIntent = intent.id;
      session.status = "complete";
      return sessionJson({}, session);
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// --- Serveur du site ---

let outboxDir;
async function startServer() {
  outboxDir = fs.mkdtempSync(path.join(os.tmpdir(), "tunnel-complet-outbox-"));
  const nextBin = path.join(process.cwd(), "node_modules/next/dist/bin/next");
  const server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      NEXTAUTH_URL: baseUrl,
      LOCAL_EMAIL_OUTBOX_DIR: outboxDir,
      STRIPE_API_HOST: "127.0.0.1",
      STRIPE_API_PORT: String(facadePort),
      STRIPE_API_PROTOCOL: "http",
    },
  });
  let output = "";
  server.stdout.on("data", (chunk) => (output += chunk));
  server.stderr.on("data", (chunk) => (output += chunk));
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`next start s'est arrêté :\n${output}`);
    try {
      const response = await fetch(`${baseUrl}/`);
      if (response.status < 500) return server;
    } catch {
      // Serveur pas encore prêt.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  server.kill("SIGTERM");
  throw new Error(`next start ne répond pas sur ${baseUrl} :\n${output}`);
}

// Chromium attendu par playwright-core, sinon le plus récent du cache.
function chromiumPath() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  if (fs.existsSync(chromium.executablePath())) return undefined;
  const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
  const candidates = fs.existsSync(cache)
    ? fs.readdirSync(cache).filter((name) => /^chromium-\d+$/.test(name)).sort().reverse()
    : [];
  for (const dir of candidates) {
    for (const binary of [
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-linux/chrome",
    ]) {
      const candidate = path.join(cache, dir, binary);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

// --- Base locale : comptes, chiens, nettoyage ---

// Prisma écrit les dates en UTC dans des colonnes « timestamp » sans fuseau :
// pg doit les lire en UTC et non dans le fuseau de la machine.
pg.types.setTypeParser(1114, (value) => new Date(`${value.replace(" ", "T")}Z`));
const db = new pg.Client({ connectionString: databaseUrl });
const webhookEventIds = [];
let accountCount = 0;

async function createUser({ label, name = "Client fictif", role = "CLIENT", withPet = true }) {
  const n = ++accountCount;
  const id = `${PREFIX}-${label}-${n}`;
  const email = `${id}@example.test`;
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
     VALUES ($1, $2, now(), $3, $4, $5, now())`,
    [id, email, name, role, await bcrypt.hash(PASSWORD, 10)],
  );
  if (withPet) {
    await db.query(
      `INSERT INTO "Pet" (id, name, species, breed, "birthDate", "birthDateProofUrl", "birthDateVerifiedAt", weight, gender, "spayedNeutered",
         "medicalInfo", medications, "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact", "ownerId", "updatedAt")
       VALUES ($1, 'Rex', 'DOG', 'Beagle', '2021-03-01', 'https://example.test/preuve.pdf', now(), 12, 'MALE', true,
         'Aucune', 'Aucun', 'Calme', 'Matin et soir', 'Vétérinaire fictif', 'Contact fictif', $2, now())`,
      [`${id}-chien`, id],
    );
  }
  return { id, email, petId: `${id}-chien` };
}

async function cleanup() {
  const users = `SELECT id FROM "User" WHERE email LIKE $1`;
  const bookings = `SELECT id FROM "Booking" WHERE "clientId" IN (${users})`;
  const like = [`${PREFIX}-%`];
  await db.query(`DELETE FROM "Payment" WHERE "bookingId" IN (${bookings})`, like);
  await db.query(`DELETE FROM "Booking" WHERE "clientId" IN (${users})`, like);
  await db.query(`DELETE FROM "User" WHERE email LIKE $1`, like);
  await db.query(`DELETE FROM "EmailLog" WHERE array_to_string("to", ',') LIKE $1`, [`%${PREFIX}-%`]).catch(() => {});
  await db.query(`DELETE FROM "RateLimitBucket" WHERE key LIKE $1 OR key LIKE '10.%'`, [`%${PREFIX}-%`]).catch(() => {});
  if (webhookEventIds.length) await db.query(`DELETE FROM "StripeWebhookEvent" WHERE id = ANY($1)`, [webhookEventIds]);
}

async function leftovers() {
  const { rows } = await db.query(
    `SELECT (SELECT count(*) FROM "User" WHERE email LIKE $1)::int AS users,
            (SELECT count(*) FROM "Booking" WHERE "clientId" LIKE $2)::int AS bookings,
            (SELECT count(*) FROM "Payment" WHERE "bookingId" NOT IN (SELECT id FROM "Booking"))::int AS orphans`,
    [`${PREFIX}-%`, `${PREFIX}-%`],
  );
  return rows[0];
}

async function lastBooking(clientId) {
  const { rows } = await db.query(
    `SELECT b.id, b.status, b."serviceType", b."totalPrice", b."startDate", b."endDate", b."petId", b."depositPaid",
            b."paymentPlan", b."depositAmount", b."balanceAmount", b."balanceDueAt", b."mandateAcceptedAt", b."cancellationOrigin",
            p.amount AS "paymentAmount", p.status AS "paymentStatus", p."stripePaymentId", p."stripeCheckoutSessionId",
            p."capturedAmount", p."refundAmount", p."stripePaymentMethodId"
       FROM "Booking" b LEFT JOIN "Payment" p ON p."bookingId" = b.id
      WHERE b."clientId" = $1 ORDER BY b."createdAt" DESC LIMIT 1`,
    [clientId],
  );
  return rows[0];
}

async function bookingById(id) {
  const { rows } = await db.query(
    `SELECT b.id, b.status, b."depositPaid", b."cancelledAt", b."cancellationOrigin",
            p.status AS "paymentStatus", p."capturedAmount", p."refundAmount", p.amount AS "paymentAmount"
       FROM "Booking" b LEFT JOIN "Payment" p ON p."bookingId" = b.id WHERE b.id = $1`,
    [id],
  );
  return rows[0];
}

async function bookingCount() {
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM "Booking"`);
  return rows[0].n;
}

// --- Navigateur ---

let browser;
let ipCount = 0;
const newIp = () => `10.${Math.floor(++ipCount / 250)}.${ipCount % 250}.${crypto.randomInt(1, 250)}`;
const blockedHosts = new Set();
const checkoutPages = [];

const FAKE_CHECKOUT = (sessionId) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stripe Checkout (simulé)</title></head><body style="font-family:system-ui;margin:0;padding:24px;background:#f6f9fc;color:#1a1f36">
<h1 style="font-size:20px">Stripe Checkout (page simulée)</h1>
<p>Aucune requête n'est partie vers Stripe. Cette page est servie par le contrôle local.</p>
<p style="font-size:13px;color:#697386">Session ${sessionId}</p></body></html>`;

async function newContext(locale, { width = 390, height = 844 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: `${locale}-${locale.toUpperCase()}`,
    // Une adresse IP par navigateur : les limites par IP ne se mélangent pas.
    extraHTTPHeaders: { "x-real-ip": newIp() },
  });
  context.writes = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === CHECKOUT_HOST) {
      checkoutPages.push(url.pathname);
      return route.fulfill({ status: 200, contentType: "text/html", body: FAKE_CHECKOUT(url.pathname.split("/").pop()) });
    }
    if (!LOCAL.includes(url.hostname)) {
      blockedHosts.add(url.hostname);
      return route.abort();
    }
    if (!["GET", "HEAD"].includes(request.method()) && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth/")) {
      context.writes.push(`${request.method()} ${url.pathname}`);
    }
    return route.continue();
  });
  await context.addCookies([{ name: "site-locale", value: locale, url: baseUrl }]);
  await context.addInitScript((lang) => {
    localStorage.setItem("la-patte-doree-language", lang);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
  }, locale);
  return context;
}

async function login(context, email) {
  const { csrfToken } = await (await context.request.get(`${baseUrl}/api/auth/csrf`)).json();
  await context.request.post(`${baseUrl}/api/auth/callback/credentials`, {
    form: { csrfToken, email, password: PASSWORD, callbackUrl: `${baseUrl}/booking` },
    maxRedirects: 0,
  });
  if (!(await context.cookies()).some((cookie) => cookie.name.includes("session-token"))) {
    throw new Error(`Connexion impossible pour ${email}`);
  }
}

let shotCount = 0;
async function shot(page, name, { full = false } = {}) {
  if (!captureDir) return;
  fs.mkdirSync(captureDir, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(captureDir, `${name}.png`), fullPage: full });
  shotCount++;
}

// « 1 121,50 € », « 1.121,50 € » ou « 45 € » → nombre.
const parseAmount = (text) => Number(text.replace(/[^\d,.]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
const nextButton = (page) => page.locator(`${BAR} button`).first();

async function waitBarEnabled(page) {
  await page.waitForFunction((bar) => {
    const button = document.querySelector(`${bar} button`);
    return button && !button.disabled;
  }, BAR, { timeout: 20_000 });
}

// Heure de reprise « jusqu'à la fermeture du parc » : un clic suffit, `check()`
// échoue quand la page se redessine juste après.
async function pickParkDay(page) {
  const radio = page.locator("input[type=radio][value=PARK_DAY]");
  const isChecked = () => page.waitForFunction(() => document.querySelector("input[type=radio][value=PARK_DAY]")?.checked, null, { timeout: 4_000 });
  for (let attempt = 1; ; attempt++) {
    await radio.click({ force: true });
    try {
      await isChecked();
      return;
    } catch (error) {
      if (attempt === 4) throw error;
    }
  }
}

// Paiement d'une demande : webhook signé, puis retour sur la page de succès.
async function sendWebhook(session) {
  const event = { id: `evt_${PREFIX}_${randomId()}`, object: "event", type: "checkout.session.completed", data: { object: session } };
  webhookEventIds.push(event.id);
  const payload = JSON.stringify(event);
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
  const response = await fetch(`${baseUrl}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": header },
    body: payload,
  });
  return { status: response.status, body: await response.text() };
}

// Parcours réel du tunnel jusqu'à la page Stripe simulée, puis paiement
// simulé. Renvoie le total lu dans le récapitulatif et la réservation créée.
async function runTunnel(facade, page, client, { tag, locale, service, start, end, plan = false, shotPrefix }) {
  const step = (n, name) => `${shotPrefix}-${n}-${name}-${locale}`;
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => [...document.querySelectorAll("div.rounded-2xl.cursor-pointer")].some((element) => element.textContent.includes("✅")),
    null,
    { timeout: 20_000 },
  );

  // Étape 1 : animal (déjà choisi) et service.
  const icon = service === "DAY_CARE" ? "☀️" : "🏠";
  await page.locator("div.rounded-2xl.cursor-pointer", { has: page.locator("div.text-3xl", { hasText: icon }) }).first().click();
  await page.waitForTimeout(500);
  await shot(page, step("1", "service"), { full: true });
  await waitBarEnabled(page);
  await nextButton(page).click();

  // Étape 2 : dates et heures.
  if (service === "DAY_CARE") {
    await page.locator("#day-care-start-date").fill(start);
    await page.locator("#day-care-end-date").fill(end);
    await pickParkDay(page);
  } else {
    await page.locator("#boarding-start-date").fill(start);
    await page.locator("#boarding-end-date").fill(end);
  }
  await page.waitForTimeout(800);
  await shot(page, step("2", "dates"), { full: true });
  await waitBarEnabled(page);
  await nextButton(page).click();

  // Étape 3 : récapitulatif, case légale, plan acompte si proposé.
  await page.waitForSelector("#recap-total strong", { timeout: 20_000 });
  const recapText = await page.locator("#recap-total strong").first().innerText();
  const recapTotal = parseAmount(recapText);
  await shot(page, step("3", "recapitulatif"), { full: true });
  const mandate = page.locator("#balance-mandate-checkbox");
  check(tag, (await mandate.count()) === (plan ? 1 : 0), plan ? "plan en deux fois proposé au récapitulatif" : "pas de plan en deux fois au récapitulatif");
  await page.locator("#legal-checkbox").check();
  if (plan) await mandate.check();
  await page.locator("#legal-checkbox").scrollIntoViewIfNeeded();
  await shot(page, step("4", "envoi"));

  // Envoi : vraies écritures, puis page Stripe simulée.
  await page.locator("button[type=submit]", { hasText: "💳" }).click();
  try {
    await page.waitForURL(new RegExp(CHECKOUT_HOST.replace(/\./g, "\\.")), { timeout: 30_000 });
  } catch (error) {
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 600);
    throw new Error(`${tag} : pas de redirection vers Stripe (${page.url()}). Page : ${text}. Appels : ${page.context().writes.join(", ")}. Façade : ${facade.calls.join(", ")}`, { cause: error });
  }
  const sessionId = new URL(page.url()).pathname.split("/").pop();
  const before = await lastBooking(client.id);
  await shot(page, step("5", "stripe-simule"));

  const session = facade.complete(sessionId);
  const webhook = await sendWebhook(session);
  check(tag, webhook.status === 200, "webhook checkout.session.completed accepté par la vraie route", `${webhook.status} ${webhook.body}`);
  const successUrl = new URL(session.success_url);
  await page.goto(`${baseUrl}${successUrl.pathname}${successUrl.search}`, { waitUntil: "networkidle" });
  await shot(page, step("6", "confirmation"), { full: true });
  const after = await lastBooking(client.id);
  return { recapTotal, recapText, before, after, sessionId, session };
}

function checkRequest(tag, run, { serviceType, start, end, petId }) {
  const { recapTotal, before, after, session } = run;
  const intent = facadeIntent(session);
  check(tag, before && before.status === "PENDING", "réservation PENDING créée par le tunnel", before?.status);
  check(tag, before?.serviceType === serviceType, `service ${serviceType}`, before?.serviceType);
  check(tag, before?.petId === petId, "animal : le chien connu du client");
  check(tag, dateKey(before.startDate) === start && dateKey(before.endDate) === end, `dates ${start} → ${end} en base`, `${dateKey(before.startDate)} → ${dateKey(before.endDate)}`);
  check(tag, Math.abs(before.totalPrice - recapTotal) < 0.005, "montant en base identique au récapitulatif", `${before.totalPrice} € / ${recapTotal} €`);
  check(tag, before?.paymentStatus === "PROCESSING" && before.stripePaymentId === null, "Payment créé à l'envoi : PROCESSING, pas encore de PaymentIntent", `${before?.paymentStatus} ${before?.stripePaymentId}`);
  check(tag, after?.stripePaymentId === intent?.id, "après le webhook, Payment relié au PaymentIntent", after?.stripePaymentId);
  check(tag, after?.status === "PENDING" && after?.paymentStatus === "PROCESSING", "après le webhook : réservation PENDING, Payment PROCESSING", `${after?.status} ${after?.paymentStatus}`);
  return after;
}

let facadeRef;
const facadeIntent = (session) => facadeRef.intents.get(session.payment_intent);

// --- Cas ---

async function caseOne(locale, offsets, facade) {
  const tag = `1 ${locale}`;
  const client = await createUser({ label: `client-${locale}` });
  const context = await newContext(locale);
  await login(context, client.email);
  const page = await context.newPage();

  // Garderie de jour : une journée.
  const dayStart = day(offsets.day);
  const dayCare = await runTunnel(facade, page, client, { tag, locale, service: "DAY_CARE", start: dayStart, end: dayStart, shotPrefix: "cas1-garderie" });
  const dayBooking = checkRequest(`${tag} garderie`, dayCare, { serviceType: "DAY_CARE", start: dayStart, end: dayStart, petId: client.petId });
  const dayIntent = facadeIntent(dayCare.session);
  check(`${tag} garderie`, dayIntent?.amount === cents(dayBooking.totalPrice) && dayIntent.status === "requires_capture", "PaymentIntent simulé : montant du récapitulatif, requires_capture", `${dayIntent?.amount} ${dayIntent?.status}`);
  check(`${tag} garderie`, dayBooking.paymentAmount === dayBooking.totalPrice && dayBooking.paymentPlan === "FULL", "Payment.amount = total, plan FULL", `${dayBooking.paymentAmount} ${dayBooking.paymentPlan}`);

  // Hébergement sur 2 nuits (moins de 14 jours : pas de plan en deux fois).
  const stayStart = day(offsets.stay);
  const stayEnd = day(offsets.stay + 2);
  const stay = await runTunnel(facade, page, client, { tag, locale, service: "BOARDING", start: stayStart, end: stayEnd, shotPrefix: "cas1-hebergement" });
  const stayBooking = checkRequest(`${tag} hébergement`, stay, { serviceType: "BOARDING", start: stayStart, end: stayEnd, petId: client.petId });
  const stayIntent = facadeIntent(stay.session);
  check(`${tag} hébergement`, stayIntent?.amount === cents(stayBooking.totalPrice), "PaymentIntent simulé : montant du récapitulatif", `${stayIntent?.amount}`);
  check(`${tag} hébergement`, stayBooking.paymentPlan === "FULL", "moins de 14 jours : plan FULL", stayBooking.paymentPlan);
  info(tag, `garderie ${dayBooking.totalPrice} €, hébergement 2 nuits ${stayBooking.totalPrice} €`);
  await context.close();
  return { client, dayBooking, stayBooking };
}

async function caseTwo(locale, offset, client, facade) {
  const tag = `2 ${locale}`;
  const context = await newContext(locale);
  await login(context, client.email);
  const page = await context.newPage();
  const start = day(offset);
  const end = day(offset + 3);
  const run = await runTunnel(facade, page, client, { tag, locale, service: "BOARDING", start, end, plan: true, shotPrefix: "cas2-acompte" });
  const booking = checkRequest(tag, run, { serviceType: "BOARDING", start, end, petId: client.petId });
  check(tag, booking.totalPrice >= 100, "séjour d'au moins 100 €", `${booking.totalPrice} €`);
  const deposit = Math.ceil(booking.totalPrice * 0.3 - 1e-9);
  const share = Math.round((booking.depositAmount / booking.totalPrice) * 1000) / 10;
  check(tag, booking.paymentPlan === "DEPOSIT_BALANCE", "plan DEPOSIT_BALANCE en base", booking.paymentPlan);
  check(tag, booking.depositAmount === deposit, "acompte : 30 % du total arrondi à l'euro supérieur", `${booking.depositAmount} € (${share} % de ${booking.totalPrice} €)`);
  check(tag, Math.abs(booking.depositAmount + booking.balanceAmount - booking.totalPrice) < 0.005, "acompte + solde = total", `${booking.depositAmount} + ${booking.balanceAmount}`);
  check(tag, booking.paymentAmount === booking.depositAmount && facadeIntent(run.session)?.amount === cents(booking.depositAmount), "Payment et PaymentIntent portent l'acompte seul", `${booking.paymentAmount} / ${facadeIntent(run.session)?.amount}`);
  const dueKey = booking.balanceDueAt && parisDate(booking.balanceDueAt);
  const expectedDue = parisDate(new Date(Date.parse(`${start}T12:00:00Z`) - 7 * 24 * 60 * 60 * 1000));
  check(tag, dueKey === expectedDue, "échéance du solde : 7 jours avant le début (heure de Paris, minuit)", `${dueKey} / attendu ${expectedDue}`);
  check(tag, Boolean(booking.mandateAcceptedAt) && Boolean(booking.stripePaymentMethodId), "autorisation du solde enregistrée et carte rattachée", `${booking.mandateAcceptedAt?.toISOString?.()} ${booking.stripePaymentMethodId}`);
  await context.close();
  return booking;
}

async function caseThree(locale, bookings, facade) {
  const tag = `3 ${locale}`;
  const admin = await createUser({ label: `admin-${locale}`, name: "Mégane", role: "ADMIN", withPet: false });
  const context = await newContext(locale);
  await login(context, admin.email);
  const accept = async (booking, label) => {
    const response = await context.request.patch(`${baseUrl}/api/admin/bookings/${booking.id}/status`, { data: { status: "CONFIRMED" } });
    check(tag, response.ok(), `Mégane accepte ${label} par la vraie route`, `${response.status()} ${response.ok() ? "" : await response.text()}`);
    return bookingById(booking.id);
  };
  const confirmed = await accept(bookings.dayBooking, "la garderie du cas 1");
  const intent = facade.intents.get(bookings.dayBooking.stripePaymentId);
  check(tag, confirmed.status === "CONFIRMED" && confirmed.depositPaid === true, "réservation CONFIRMED, acompte marqué payé", `${confirmed.status} ${confirmed.depositPaid}`);
  check(tag, confirmed.paymentStatus === "SUCCEEDED" && confirmed.capturedAmount === bookings.dayBooking.totalPrice, "Payment SUCCEEDED, montant capturé = total", `${confirmed.paymentStatus} ${confirmed.capturedAmount} €`);
  check(tag, intent?.status === "succeeded" && intent.amountReceived === cents(bookings.dayBooking.totalPrice), "PaymentIntent simulé capturé", `${intent?.status} ${intent?.amountReceived}`);
  const stayPending = await bookingById(bookings.stayBooking.id);
  check(tag, stayPending.status === "PENDING", "l'hébergement du cas 1 reste PENDING", stayPending.status);

  // Plan acompte : l'acceptation capture l'acompte et programme le solde.
  const planConfirmed = await accept(bookings.planBooking, "le séjour avec acompte du cas 2");
  const { rows } = await db.query(`SELECT kind, amount, status, "dueAt" FROM "BookingInstallment" WHERE "bookingId" = $1`, [bookings.planBooking.id]);
  check(tag, planConfirmed.status === "CONFIRMED", "séjour avec acompte CONFIRMED", planConfirmed.status);
  check(
    tag,
    rows.length === 1 && rows[0].status === "SCHEDULED" && rows[0].amount === bookings.planBooking.balanceAmount && rows[0].dueAt.getTime() === bookings.planBooking.balanceDueAt.getTime(),
    "échéance du solde programmée (montant et date du cas 2)",
    JSON.stringify(rows.map((row) => [row.kind, row.amount, row.status, row.dueAt.toISOString()])),
  );
  await context.close();
}

async function caseFour(locale, offset, facade) {
  const tag = `4 ${locale}`;
  const client = await createUser({ label: `second-${locale}` });
  const context = await newContext(locale);
  await login(context, client.email);
  const page = await context.newPage();
  const start = day(offset);
  const run = await runTunnel(facade, page, client, { tag, locale, service: "DAY_CARE", start, end: start, shotPrefix: "cas4-annulation" });
  const booking = run.after;
  check(tag, booking.status === "PENDING" && Boolean(booking.stripePaymentId), "demande PENDING avec autorisation bancaire", `${booking.status} ${booking.stripePaymentId}`);

  await page.goto(`${baseUrl}/history`, { waitUntil: "networkidle" });
  await page.locator("button.text-red-600").first().waitFor({ timeout: 20_000 });
  await shot(page, `cas4-annulation-7-historique-${locale}`, { full: true });
  await page.locator("button.text-red-600").first().click();
  const dialog = page.locator("[role=dialog]");
  await dialog.locator("input[type=checkbox]").check();
  await shot(page, `cas4-annulation-8-confirmation-${locale}`);
  const responsePromise = page.waitForResponse((response) => /\/api\/bookings\/[^/]+\/cancel$/.test(new URL(response.url()).pathname));
  await dialog.locator("button.bg-red-600").click();
  const response = await responsePromise;
  const result = await response.json().catch(() => ({}));
  check(tag, response.ok() && result.success === true, "annulation acceptée par la vraie route", `${response.status()} ${JSON.stringify(result)}`);
  await page.waitForTimeout(800);
  await shot(page, `cas4-annulation-9-apres-${locale}`, { full: true });
  const cancelled = await bookingById(booking.id);
  const intent = facade.intents.get(booking.stripePaymentId);
  check(tag, cancelled.status === "CANCELLED" && cancelled.cancellationOrigin === "CLIENT", "réservation CANCELLED, annulée par le client", `${cancelled.status} ${cancelled.cancellationOrigin}`);
  info(tag, `code actuel : politique ${result.policy}, retenu ${result.amountRetained} €, remboursé ${result.amountRefunded} €, libéré ${result.amountReleased ?? "n/a"} €, Payment ${cancelled.paymentStatus}, PaymentIntent ${intent?.status}`);
  await context.close();
}

async function caseFive(locale) {
  const tag = `5 ${locale}`;
  const context = await newContext(locale);
  const page = await context.newPage();
  const bookingsBefore = await bookingCount();
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  await page.locator("div.rounded-2xl.cursor-pointer", { has: page.locator("div.text-3xl", { hasText: "☀️" }) }).first().click();
  await waitBarEnabled(page);
  await nextButton(page).click();
  const start = day(3);
  await page.locator("#day-care-start-date").fill(start);
  await page.locator("#day-care-end-date").fill(start);
  await pickParkDay(page);
  await waitBarEnabled(page);
  await nextButton(page).click();
  await page.waitForSelector("#recap-total strong", { timeout: 20_000 });
  check(tag, (await page.locator("#legal-checkbox").count()) === 0 && (await page.locator("button[type=submit]", { hasText: "💳" }).count()) === 0, "visiteur : ni case légale ni bouton de paiement au récapitulatif");
  await shot(page, `cas5-visiteur-1-recapitulatif-${locale}`, { full: true });
  await page.locator("a[href*='/auth/signin?callbackUrl']").first().click();
  await page.waitForURL(/\/auth\/signin/, { timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  check(tag, new URL(page.url()).searchParams.get("callbackUrl") === "/booking", "demande de connexion avec retour vers /booking", page.url());
  await shot(page, `cas5-visiteur-2-connexion-${locale}`);
  check(tag, context.writes.length === 0, "aucune écriture pendant le parcours du visiteur", context.writes.join(", "));
  check(tag, (await bookingCount()) === bookingsBefore, "aucune réservation créée en base", `${bookingsBefore} → ${await bookingCount()}`);
  await context.close();
}

// --- Exécution ---

let facade;
let server;
try {
  await db.connect();
  facade = await startStripeFacade();
  facadeRef = facade;
  if (!externalBaseUrl) server = await startServer();
  browser = await chromium.launch({ executablePath: chromiumPath() });

  const offsets = {
    fr: { day: 3, stay: 8, plan: 30, second: 5 },
    de: { day: 4, stay: 10, plan: 40, second: 6 },
  };
  for (const locale of LOCALES) {
    console.log(`\n--- ${locale.toUpperCase()} ---`);
    const o = offsets[locale] || offsets.fr;
    const one = await caseOne(locale, o, facade);
    one.planBooking = await caseTwo(locale, o.plan, one.client, facade);
    await caseThree(locale, { ...one, dayBooking: one.dayBooking, stayBooking: one.stayBooking }, facade);
    await caseFour(locale, o.second, facade);
    await caseFive(locale);
  }

  // Rien n'est parti ailleurs que vers la façade locale (puis stripe-mock).
  const hosts = [...blockedHosts].filter((host) => host !== CHECKOUT_HOST);
  check("réseau", hosts.length === 0, "aucune requête du navigateur hors localhost (hors page Stripe simulée)", hosts.join(", "));
  check("réseau", checkoutPages.length >= LOCALES.length * 4, "pages Stripe Checkout servies par la page factice", `${checkoutPages.length}`);
  info("Stripe", `${facade.calls.length} appels serveur vers la façade locale (${[...new Set(facade.calls.map((call) => call.replace(/\/(cs_test|pi|cus)_[^/]+/, "/:id")))].join(", ")})`);
  if (outboxDir) info("e-mails", `${fs.existsSync(outboxDir) ? fs.readdirSync(outboxDir).length : 0} copie(s) locale(s), aucun e-mail réel`);
} catch (error) {
  console.error(error);
  failures.push(`Erreur : ${error.message}`);
} finally {
  await browser?.close().catch(() => {});
  if (server) server.kill("SIGTERM");
  await facade?.close().catch(() => {});
  try {
    await cleanup();
    const left = await leftovers();
    check("nettoyage", left.users === 0 && left.bookings === 0 && left.orphans === 0, "comptes, réservations et paiements fictifs supprimés", JSON.stringify(left));
  } catch (error) {
    console.error("Nettoyage impossible :", error);
    failures.push(`Nettoyage : ${error.message}`);
  }
  await db.end().catch(() => {});
  if (outboxDir) fs.rmSync(outboxDir, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`\n${failures.length} contrôle(s) en échec :\n${failures.map((failure) => `- ${failure}`).join("\n")}`);
  process.exit(1);
}
console.log(`\nTunnel complet conforme (${shotCount} capture(s)).`);
