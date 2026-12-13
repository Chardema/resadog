// Retour vers la réservation après inscription (inscription-retour-reservation.md) :
// lien d'activation avec clé de retour, simulation gardée 7 jours dans le même
// navigateur, renvoi de l'e-mail depuis la connexion, écrans T1 à T9 et e-mails
// E1 et E2. Parcours réels dans Chromium, tests 1 à 21 de la section 7 (sauf
// Google, Apple et un autre appareil réel). Test 22 : reprise (?reprise=1)
// sans l'adresse, T6a amené sous l'en-tête avec le focus ; aucun saut avec
// l'adresse reprise ni hors reprise ; à 320 px en FR, EN, ES et DE, phrase
// sous « Voir le récapitulatif → » quand seule l'adresse le grise.
//
// Prérequis : npm run build, une base migrée (DATABASE_URL, locale seulement),
// Chromium de Playwright.
//
// Usage : npm run check:retour-reservation
//
// Comptes fictifs (retour-resa-<aléa>@example.test), un compte admin fictif,
// un chien fictif et un code promo fictif sont créés dans la base DATABASE_URL
// (uniquement si elle est sur localhost), puis supprimés avec leurs jetons,
// compteurs de limite et journaux d'e-mails.
//
// Aucun e-mail n'est envoyé : hors production, le site n'appelle jamais Resend
// et copie chaque e-mail dans LOCAL_EMAIL_OUTBOX_DIR (dossier temporaire créé
// ici), où le script lit les liens.
//
// Le script lance lui-même `next start` (port PORT, 3101 par défaut, NEXTAUTH_URL
// réglé sur ce port) puis l'arrête à la fin. Pour viser un serveur déjà démarré
// avec LOCAL_EMAIL_OUTBOX_DIR : BASE_URL=http://localhost:3101 LOCAL_EMAIL_OUTBOX_DIR=/dossier
// Chromium précis : PLAYWRIGHT_CHROMIUM_PATH=/chemin/vers/chrome
// Captures : CAPTURE_DIR=/dossier (→ <ecran>-<langue>-<largeur>.png, aperçus des
//   e-mails et planche-retour-resa.png), largeurs WIDTHS=320,390, langues LOCALES=fr,de
// Relevé complet : REPORT_JSON=/chemin/releve.json
// Toute requête hors localhost est bloquée ; les écritures vers /api/bookings
// et /api/stripe reçoivent une réponse factice.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT) || 3101;
const WIDTHS = (process.env.WIDTHS || "320,390").split(",").map(Number);
const LOCALES = (process.env.LOCALES || "fr,de").split(",");
const HEIGHTS = { 320: 568, 360: 640, 375: 667, 390: 844 };
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const captureDir = process.env.CAPTURE_DIR;
const reportPath = process.env.REPORT_JSON;
const LOCAL = ["localhost", "127.0.0.1"];
const WRITE_ROUTES = /^\/api\/(bookings|stripe)(\/|$)/;
const DRAFT_KEY = "resadog_booking_draft_v1";
const COPY_KEY = "resadog_booking_copy_v1";
const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = "Retour-Fictif-2026";
const PREFIX = `retour-resa-${crypto.randomBytes(4).toString("hex")}`;

if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || !LOCAL.includes(new URL(databaseUrl).hostname)) {
  console.error("DATABASE_URL doit désigner une base locale (comptes fictifs).");
  process.exit(1);
}
if (externalBaseUrl && !process.env.LOCAL_EMAIL_OUTBOX_DIR) {
  console.error("Avec BASE_URL, donnez le LOCAL_EMAIL_OUTBOX_DIR du serveur.");
  process.exit(1);
}
const outboxDir = process.env.LOCAL_EMAIL_OUTBOX_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "retour-resa-outbox-"));

// Textes attendus (inscription-retour-reservation.md, section 6).
const TEXTS = {
  fr: {
    T1: "Ouvrez le lien sur cet appareil, avec ce navigateur, pour retrouver votre simulation.",
    T2: "Connectez-vous pour reprendre votre réservation.",
    T3: "Les dates de votre simulation sont passées. Choisissez-en de nouvelles.",
    T4: "Votre simulation est enregistrée 7 jours sur cet appareil. Gardez le même navigateur pour la retrouver.",
    T5: "Nous n'avons pas retrouvé votre simulation. Elle n'est gardée que 7 jours, sur l'appareil et le navigateur où vous l'avez faite. Vous pouvez la refaire ici.",
    T6a: "Votre adresse n'a pas été conservée. Saisissez-la à nouveau.",
    T6b: "Vos instructions spéciales n'ont pas été conservées. Saisissez-les à nouveau si besoin.",
    T7: "Connectez-vous. Si votre adresse n'est pas encore confirmée, vous pourrez recevoir un nouvel e-mail.",
    T9: "Seul le dernier lien reçu fonctionne. Il expire dans 24 heures. Pensez aux courriers indésirables.",
    title: "Se connecter",
    resend: "Renvoyer l'email",
  },
  de: {
    T1: "Öffnen Sie den Link auf diesem Gerät und in diesem Browser, um Ihre Simulation wiederzufinden.",
    T2: "Melden Sie sich an, um Ihre Buchung fortzusetzen.",
    T3: "Die Termine Ihrer Simulation sind vorbei. Bitte wählen Sie neue.",
    T4: "Ihre Simulation wird 7 Tage auf diesem Gerät gespeichert. Nutzen Sie denselben Browser, um sie wiederzufinden.",
    T5: "Wir haben Ihre Simulation nicht gefunden. Sie wird nur 7 Tage auf dem Gerät und in dem Browser gespeichert, mit denen Sie sie erstellt haben. Sie können sie hier neu erstellen.",
    T6a: "Ihre Adresse wurde nicht gespeichert. Bitte geben Sie sie erneut ein.",
    T6b: "Ihre besonderen Hinweise wurden nicht gespeichert. Bitte geben Sie sie bei Bedarf erneut ein.",
    T7: "Melden Sie sich an. Wenn Ihre E‑Mail‑Adresse noch nicht bestätigt ist, können Sie eine neue E‑Mail anfordern.",
    T9: "Nur der zuletzt erhaltene Link funktioniert. Er läuft nach 24 Stunden ab. Prüfen Sie auch Ihren Spam-Ordner.",
    title: "Anmelden",
  },
};
const E1_FR = "Pour retrouver votre simulation, ouvrez ce lien sur l'appareil et dans le navigateur où vous l'avez faite.";
const E1_EN = "To find your quote again, open this link on the device and in the browser where you made it.";
const E2_FR = "Vous avez fait une simulation ces 7 derniers jours ? Ouvrez ce lien sur le même appareil et dans le même navigateur pour la retrouver.";
const E2_EN = "Made a quote in the last 7 days? Open this link on the same device, in the same browser, to find it again.";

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

async function startServer() {
  const nextBin = path.join(process.cwd(), "node_modules/next/dist/bin/next");
  const server = spawn(process.execPath, [nextBin, "start", "-p", String(PORT)], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXTAUTH_URL: baseUrl, LOCAL_EMAIL_OUTBOX_DIR: outboxDir },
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

const failures = [];
const results = [];
function check(test, condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} [${test}] ${message}${details ? ` (${details})` : ""}`);
  results.push({ test, ok: Boolean(condition), message, details: String(details) });
  if (!condition) failures.push(`[${test}] ${message}`);
}

// --- Base locale : comptes, chien, code promo fictifs ---

const db = new pg.Client({ connectionString: databaseUrl });
let accountCount = 0;
const newEmail = (label) => `${PREFIX}-${label}-${++accountCount}@example.test`;

async function createUser({ label, verified = true, role = "CLIENT" }) {
  const email = newEmail(label);
  const id = `${PREFIX}-${label}-${accountCount}`;
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
     VALUES ($1, $2, ${verified ? "now()" : "NULL"}, 'Client fictif', $3, $4, now())`,
    [id, email, role, await bcrypt.hash(PASSWORD, 10)],
  );
  return { id, email };
}

async function userIdByEmail(email) {
  const { rows } = await db.query(`SELECT id FROM "User" WHERE email = $1`, [email]);
  return rows[0]?.id;
}

async function cleanup() {
  await db.query(`DELETE FROM "User" WHERE email LIKE $1`, [`${PREFIX}-%`]);
  await db.query(`DELETE FROM "Coupon" WHERE code LIKE 'RETOURRESA%'`);
  await db.query(`DELETE FROM "VerificationToken" WHERE identifier LIKE $1`, [`%${PREFIX}-%`]);
  await db.query(`DELETE FROM "EmailLog" WHERE array_to_string("to", ',') LIKE $1`, [`%${PREFIX}-%`]);
  await db.query(`DELETE FROM "RateLimitBucket" WHERE key LIKE $1 OR key LIKE '%10.%' OR key LIKE '%198.51.100.%' OR key LIKE '%192.0.2.%' OR key LIKE '%203.0.113.%'`, [`%${PREFIX}-%`]);
}

// --- Copie locale des e-mails ---

function readOutbox() {
  if (!fs.existsSync(outboxDir)) return [];
  return fs.readdirSync(outboxDir).sort().map((file) => JSON.parse(fs.readFileSync(path.join(outboxDir, file), "utf8")));
}

async function waitForMails(to, count, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const mails = readOutbox().filter((mail) => [].concat(mail.to).includes(to));
    if (mails.length >= count) return mails;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`E-mail n° ${count} pour ${to} non reçu`);
}

const activationLink = (mail) => mail.text.match(/Lien d'activation : (\S+)/)?.[1];

// --- Navigateur ---

let browser;
let ipCount = 0;
const newIp = () => `10.${Math.floor(++ipCount / 250)}.${ipCount % 250}.${crypto.randomInt(1, 250)}`;

async function newContext({ width = 390, locale = "fr", blockStorage = false, reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 844 },
    reducedMotion,
    deviceScaleFactor: 2,
    isMobile: width < 768,
    hasTouch: width < 768,
    locale: `${locale}-${locale.toUpperCase()}`,
    // Une adresse IP par navigateur : les limites par IP ne se mélangent pas.
    extraHTTPHeaders: { "x-real-ip": newIp() },
  });
  context.writes = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    const { hostname, pathname } = new URL(request.url());
    if (!LOCAL.includes(hostname)) return route.abort();
    if (request.method() !== "GET" && request.method() !== "HEAD" && WRITE_ROUTES.test(pathname)) {
      context.writes.push(`${request.method()} ${pathname}`);
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }
    return route.continue();
  });
  await context.addCookies([{ name: "site-locale", value: locale, url: baseUrl }]);
  if (blockStorage) {
    // Stockage refusé (navigation privée de certains navigateurs, quota nul) :
    // rien n'est lu, toute écriture échoue.
    await context.addInitScript(() => {
      Storage.prototype.getItem = () => null;
      Storage.prototype.setItem = () => {
        throw new DOMException("Stockage refusé", "QuotaExceededError");
      };
      Storage.prototype.removeItem = () => {
        throw new DOMException("Stockage refusé", "SecurityError");
      };
    });
  } else {
    await context.addInitScript((lang) => {
      localStorage.setItem("la-patte-doree-language", lang);
      localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
    }, locale);
  }
  return context;
}

// Langue appliquée et traduction du DOM terminée (500 ms sans modification).
async function settle(page, locale = "fr") {
  await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        let timer = setTimeout(done, 500);
        const observer = new MutationObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(done, 500);
        });
        function done() {
          observer.disconnect();
          resolve();
        }
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
  );
}

const pageText = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const has = async (page, text) => (await pageText(page)).includes(text);
const storage = (page) =>
  page.evaluate(([draftKey, copyKey]) => ({ tab: sessionStorage.getItem(draftKey), copy: localStorage.getItem(copyKey) }), [DRAFT_KEY, COPY_KEY]);
const currentStep = (page) =>
  page.evaluate(() => [...document.querySelectorAll("main nav button")].findIndex((button) => button.getAttribute("aria-current") === "step") + 1);
const stepTab = (page, n) => page.locator("main nav button").nth(n - 1);

async function gotoBooking(page, url = "/booking", locale = "fr") {
  await page.goto(`${baseUrl}${url}`, { waitUntil: "networkidle" });
  await page.waitForSelector("main nav button[aria-current=step]", { timeout: 20_000 });
  await settle(page, locale);
}

async function goToStep(page, n) {
  const tab = stepTab(page, n);
  await page.waitForFunction((index) => !document.querySelectorAll("main nav button")[index]?.disabled, n - 1, { timeout: 20_000 });
  await tab.click();
  await page.waitForFunction((index) => document.querySelectorAll("main nav button")[index]?.getAttribute("aria-current") === "step", n - 1, { timeout: 10_000 });
  await page.waitForTimeout(500);
}

async function signIn(page, email, password = PASSWORD) {
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("form button[type=submit]");
}

async function signUp(page, email) {
  await page.waitForSelector("#name");
  await page.fill("#name", "Client fictif");
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.click("form button[type=submit]");
  await page.waitForURL(/\/auth\/verify-email\/sent/, { timeout: 20_000 });
}

const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
const dayKey = (offset) => {
  const [y, m, d] = todayKey().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
};

function draft(overrides = {}) {
  return {
    simCounts: { adultDog: 1, puppy: 0, adultCat: 0, kitten: 0 },
    isSimulationManual: false,
    serviceType: "BOARDING",
    startDate: dayKey(40),
    endDate: dayKey(42),
    startTime: "18:00",
    endTime: "18:00",
    visitSlots: [{ date: "", startTime: "09:00", duration: 30 }],
    dayCarePickup: {},
    promoCode: "",
    step: 3,
    addressEntered: false,
    notesEntered: false,
    ...overrides,
  };
}

// Copie de 7 jours posée avant le chargement (sans adresse ni instructions).
async function seedCopy(context, copy) {
  await context.addInitScript(([key, value]) => {
    if (!sessionStorage.getItem("seeded-copy")) {
      localStorage.setItem(key, value);
      sessionStorage.setItem("seeded-copy", "1");
    }
  }, [COPY_KEY, JSON.stringify({ ...copy, savedAt: Date.now() })]);
}

async function seedTab(context, tabDraft) {
  await context.addInitScript(([key, value]) => {
    if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, value);
  }, [DRAFT_KEY, JSON.stringify(tabDraft)]);
}

// --- Captures ---

const captures = [];
async function capture(page, name, locale, width, focusText) {
  const measure = await page.evaluate((text) => {
    const element = text
      ? [...document.querySelectorAll("[role=status], p, span, div, button")].filter((node) => node.textContent.includes(text)).at(-1)
      : null;
    element?.scrollIntoView({ block: "center" });
    const box = element?.closest("[role=status]") ?? element;
    const rect = box?.getBoundingClientRect();
    const lineHeight = box ? parseFloat(getComputedStyle(box).lineHeight) || 24 : 0;
    const padding = box ? parseFloat(getComputedStyle(box).paddingTop) + parseFloat(getComputedStyle(box).paddingBottom) : 0;
    return {
      found: Boolean(element),
      box: rect ? { top: Math.round(rect.top), height: Math.round(rect.height), width: Math.round(rect.width) } : null,
      lines: rect ? Math.round((rect.height - padding) / lineHeight) : null,
      horizontalOverflow: document.scrollingElement.scrollWidth > window.innerWidth,
    };
  }, focusText ?? null);
  await page.waitForTimeout(250);
  const file = `${name}-${locale}-${width}.png`;
  if (captureDir) await page.screenshot({ path: path.join(captureDir, file) });
  captures.push({ file, screen: name, locale, width, text: focusText ?? null, ...measure });
  return measure;
}

// Aperçu HTML d'un e-mail à 320 px, page entière.
async function captureEmail(mail, name) {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 });
  await context.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
  const page = await context.newPage();
  await page.setContent(mail.html, { waitUntil: "load" });
  const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth > window.innerWidth);
  const file = `${name}-fr-en-320.png`;
  if (captureDir) await page.screenshot({ path: path.join(captureDir, file), fullPage: true });
  captures.push({ file, screen: name, locale: "fr-en", width: 320, horizontalOverflow: overflow });
  await context.close();
}

async function contactSheet() {
  if (!captureDir) return;
  const files = captures.map((entry) => entry.file).filter((file) => fs.existsSync(path.join(captureDir, file)));
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:16px;font:12px system-ui;background:#f3f4f6;display:grid;grid-template-columns:repeat(8,1fr);gap:12px;align-items:start}
    figure{margin:0;background:#fff;padding:6px;border-radius:6px} img{width:100%;display:block} figcaption{margin-top:4px;word-break:break-all}</style>
    ${files.map((file) => `<figure><img src="data:image/png;base64,${fs.readFileSync(path.join(captureDir, file)).toString("base64")}"><figcaption>${file}</figcaption></figure>`).join("")}`;
  const context = await browser.newContext({ viewport: { width: 2400, height: 1200 } });
  await context.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
  const page = await context.newPage();
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({ path: path.join(captureDir, "planche-retour-resa.png"), fullPage: true });
  await context.close();
}

// --- Parcours ---

let server = null;
const report = { baseUrl, date: new Date().toISOString(), results, captures, timings: {} };
const pageErrors = [];

try {
  await db.connect();
  if (!externalBaseUrl) server = await startServer();
  browser = await chromium.launch({ executablePath: chromiumPath() });
  if (captureDir) fs.mkdirSync(captureDir, { recursive: true });

  const couponCode = `RETOURRESA${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  await db.query(
    `INSERT INTO "Coupon" (id, code, description, "discountType", "discountValue", "restrictedTo", "applicableServices", "updatedAt")
     VALUES ($1, $2, 'Contrôle local retour réservation', 'PERCENTAGE', 10, ARRAY[]::text[], ARRAY[]::"ServiceType"[], now())`,
    [`${PREFIX}-coupon`, couponCode],
  );

  // Tests 1, 2, 6, 9, 10, 20 : simulation réelle, inscription depuis le tunnel, lien dans un nouvel onglet.
  const contextA = await newContext();
  const pageA = await contextA.newPage();
  pageA.on("pageerror", (error) => pageErrors.push(String(error)));
  await gotoBooking(pageA);
  await pageA.waitForTimeout(800);
  check(6, (await storage(pageA)).copy === null, "visite de /booking sans date : aucune copie écrite");
  await goToStep(pageA, 2);
  await pageA.fill("#boarding-start-date", dayKey(40));
  await pageA.fill("input.w-24.uppercase", couponCode);
  await goToStep(pageA, 3);
  await pageA.fill("textarea", "Allergique au poulet, gamelle bleue");
  await pageA.waitForTimeout(600);
  const copyA = JSON.parse((await storage(pageA)).copy ?? "null");
  check(9, copyA && !JSON.stringify(copyA).includes("poulet") && !("notes" in copyA) && !("serviceAddress" in copyA),
    "copie localStorage sans adresse ni instructions", JSON.stringify(copyA));
  check(9, copyA?.notesEntered === true && copyA?.addressEntered === false, "oui/non : instructions saisies, adresse non saisie");
  check(1, copyA?.startDate === dayKey(40) && copyA?.promoCode === couponCode && copyA?.step === 3, "copie : dates, code promo et étape");
  check(21, await has(pageA, TEXTS.fr.T4), "/booking visiteur : T4 à la place de « sauvegardée automatiquement »");

  const email1 = newEmail("tunnel");
  await pageA.locator("a[href^='/auth/signup?callbackUrl=']").first().click();
  await signUp(pageA, email1);
  await settle(pageA);
  check(1, await has(pageA, TEXTS.fr.T1), "« Vérifiez votre boîte mail » : T1 (retour réservation)");
  const [mail1] = await waitForMails(email1, 1);
  const link1 = activationLink(mail1);
  const link1Url = new URL(link1);
  check(1, link1Url.searchParams.get("retour") === "reservation" && !link1Url.searchParams.has("callbackUrl"), "lien : retour=reservation, aucune adresse de retour", link1);
  check(21, mail1.html.includes(E1_FR.replaceAll("'", "&#039;")) && mail1.text.includes(E1_EN), "e-mail d'activation : ligne E1 (FR et EN, HTML et texte)");
  await captureEmail(mail1, "e1");

  // Nouvel onglet : la simulation n'existe que dans la copie.
  const tab2 = await contextA.newPage();
  await tab2.goto(link1, { waitUntil: "networkidle" });
  await settle(tab2);
  const afterLink = new URL(tab2.url());
  check(1, afterLink.pathname === "/auth/signin" && afterLink.searchParams.get("verification") === "success" && afterLink.searchParams.get("callbackUrl") === "/booking?reprise=1",
    "lien ouvert : connexion avec callbackUrl=/booking?reprise=1", tab2.url());
  check(1, (await tab2.locator("h1").textContent()).trim() === "Se connecter" && await has(tab2, TEXTS.fr.T2), "connexion après le lien : « Se connecter » et T2");
  const validated = tab2.waitForResponse((response) => response.url().includes("/api/coupons/validate"), { timeout: 20_000 }).catch(() => null);
  await signIn(tab2, email1);
  await tab2.waitForURL(/\/booking\?reprise=1/, { timeout: 20_000 });
  await tab2.waitForSelector("main nav button[aria-current=step]");
  await settle(tab2);
  const restored1 = JSON.parse((await storage(tab2)).tab ?? "null");
  check(1, restored1?.startDate === dayKey(40) && (await currentStep(tab2)) === 3, "/booking après connexion : même simulation, étape 3", JSON.stringify({ step: await currentStep(tab2), startDate: restored1?.startDate }));
  check(1, !(await has(tab2, TEXTS.fr.T5)), "aucun T5 quand la simulation est retrouvée");
  check(10, await has(tab2, TEXTS.fr.T6b), "hébergement avec instructions : T6b");
  const validateResponse = await validated;
  check(1, validateResponse?.status() === 200, "code promo repris : revalidé par le serveur après connexion", validateResponse ? String(validateResponse.status()) : "aucun appel");
  await goToStep(tab2, 2);
  check(10, !(await has(tab2, TEXTS.fr.T6a)), "hébergement : aucun message sur l'adresse (étape 2)");

  // Test 2 : tous les onglets fermés, nouvel onglet.
  await pageA.close();
  await tab2.close();
  const tab3 = await contextA.newPage();
  await gotoBooking(tab3);
  const restored2 = JSON.parse((await storage(tab3)).tab ?? "null");
  check(2, restored2?.startDate === dayKey(40) && !(await has(tab3, TEXTS.fr.T5)), "tous les onglets fermés : simulation retrouvée", JSON.stringify({ startDate: restored2?.startDate, step: await currentStep(tab3) }));

  // Test 20 : lien déjà utilisé, autre navigateur.
  {
    const context = await newContext();
    const page = await context.newPage();
    await page.goto(link1, { waitUntil: "networkidle" });
    await settle(page);
    check(20, new URL(page.url()).searchParams.get("verification") === "invalid" && await has(page, TEXTS.fr.T7), "lien déjà utilisé : message d'invalidité et T7");
    await signIn(page, email1);
    await page.waitForURL(/\/booking\?reprise=1/, { timeout: 20_000 });
    check(20, true, "lien déjà utilisé : connexion normale vers /booking");
    check(20, (await page.getByRole("button", { name: TEXTS.fr.resend }).count()) === 0, "lien déjà utilisé : pas de bouton de renvoi");
    await context.close();
  }

  // Test 13 : « Profil validé » ouvert le lendemain.
  {
    const ownerId = await userIdByEmail(email1);
    const petId = `${PREFIX}-chien`;
    await db.query(
      `INSERT INTO "Pet" (id, name, species, breed, "birthDate", "birthDateProofUrl", weight, gender, "spayedNeutered",
         "medicalInfo", medications, "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact", "ownerId", "updatedAt")
       VALUES ($1, 'Rex', 'DOG', 'Labrador', '2020-05-01', 'https://example.test/preuve.pdf', 28, 'MALE', true,
         'Aucune', 'Aucun', 'Calme', 'Deux repas', 'Clinique fictive', 'Contact fictif', $2, now())`,
      [petId, ownerId],
    );
    const admin = await createUser({ label: "admin", role: "ADMIN" });
    const adminContext = await newContext();
    const { csrfToken } = await (await adminContext.request.get(`${baseUrl}/api/auth/csrf`)).json();
    await adminContext.request.post(`${baseUrl}/api/auth/callback/credentials`, {
      form: { csrfToken, email: admin.email, password: PASSWORD, callbackUrl: baseUrl },
      maxRedirects: 0,
    });
    const verify = await adminContext.request.post(`${baseUrl}/api/admin/pets/${petId}/verify-birth-date`);
    check(13, verify.ok(), "« Profil validé » envoyé par l'admin fictif (copie locale)", String(verify.status()));
    await adminContext.close();
    const approved = (await waitForMails(email1, 2)).find((mail) => mail.subject.startsWith("Profil validé"));
    check(21, approved && approved.html.includes(E2_FR) && approved.text.includes(E2_EN), "e-mail « Profil validé » : ligne E2 (FR et EN, HTML et texte)");
    if (approved) await captureEmail(approved, "e2");

    // Le lendemain : copie enregistrée la veille, onglet neuf, lien /booking de l'e-mail.
    await tab3.evaluate((key) => {
      const copy = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...copy, savedAt: copy.savedAt - 24 * 60 * 60 * 1000 }));
    }, COPY_KEY);
    await tab3.close();
    const tab4 = await contextA.newPage();
    const availability = tab4.waitForResponse((response) => response.url().includes("/api/availability/check"), { timeout: 20_000 }).catch(() => null);
    await gotoBooking(tab4, new URL(approved?.text.match(/Accéder à mon espace: (\S+)/)?.[1] ?? `${baseUrl}/booking`).pathname);
    const restored13 = JSON.parse((await storage(tab4)).tab ?? "null");
    check(13, restored13?.startDate === dayKey(40) && !(await has(tab4, TEXTS.fr.T5)), "simulation présente le lendemain, aucun T5");
    check(13, (await availability)?.ok() === true, "disponibilités recalculées");
    await goToStep(tab4, 1);
    const rexSelected = await tab4.evaluate(() => [...document.querySelectorAll("div.rounded-2xl.cursor-pointer")].some((card) => card.textContent.includes("Rex") && card.textContent.includes("✅")));
    check(13, rexSelected, "animal validé sélectionné et visible");
    const bar = await tab4.evaluate(() => document.querySelector("div.fixed.inset-x-0.bottom-0")?.innerText ?? "");
    check(13, /\d/.test(bar) && bar.includes("€"), "prix recalculé affiché", bar.replace(/\s+/g, " ").slice(0, 80));

    // Test 7 : déconnexion volontaire.
    await tab4.goto(`${baseUrl}/dashboard`, { waitUntil: "networkidle" });
    await tab4.locator("header button[aria-expanded]").first().click();
    await tab4.getByRole("button", { name: "Se déconnecter" }).click();
    await tab4.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
    const afterLogout = await storage(tab4);
    check(7, afterLogout.copy === null && afterLogout.tab === null, "déconnexion volontaire : onglet et copie effacés");
    await gotoBooking(tab4);
    check(7, (await currentStep(tab4)) === 1 && (await storage(tab4)).copy === null, "après déconnexion : rien n'est restauré");
  }
  await contextA.close();

  // Test 7 : copie de plus de 7 jours, réservation réussie.
  {
    const context = await newContext();
    await context.addInitScript(([key, value]) => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem(key, value);
        sessionStorage.setItem("seeded", "1");
      }
    }, [COPY_KEY, JSON.stringify({ ...draft(), savedAt: Date.now() - 7 * DAY - 60_000 })]);
    const page = await context.newPage();
    await gotoBooking(page);
    check(7, (await currentStep(page)) === 1 && (await storage(page)).copy === null, "copie de plus de 7 jours : rien n'est restauré, copie effacée");
    await context.close();
  }
  {
    const context = await newContext();
    await seedCopy(context, draft());
    const page = await context.newPage();
    await gotoBooking(page);
    check(7, (await storage(page)).copy !== null, "copie présente avant la réservation");
    await page.goto(`${baseUrl}/booking/success?bookingId=${PREFIX}-reservation`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const after = await storage(page);
    check(7, after.copy === null && after.tab === null, "réservation réussie : onglet et copie effacés");
    // Retouche C (13/12) : plus de redirection automatique au bout de 10 s ; la page reste,
    // avec le bouton « Aller à mon espace client ».
    await page.waitForTimeout(11_000);
    const link = page.locator('a[href="/dashboard"]', { hasText: "Aller à mon espace client" });
    check(7, new URL(page.url()).pathname === "/booking/success" && await link.count() === 1 && !(await has(page, "Redirection automatique")),
      "« Demande reçue » : toujours affichée après 11 s, bouton vers l'espace client présent, aucun compte à rebours");
    await context.close();
  }

  // Test 3 : autre navigateur.
  {
    const contextC = await newContext();
    const pageC = await contextC.newPage();
    const email3 = newEmail("autre-navigateur");
    await pageC.goto(`${baseUrl}/auth/signup?callbackUrl=%2Fbooking`, { waitUntil: "networkidle" });
    await signUp(pageC, email3);
    const [mail] = await waitForMails(email3, 1);
    await contextC.close();
    const contextB = await newContext();
    const pageB = await contextB.newPage();
    await pageB.goto(activationLink(mail), { waitUntil: "networkidle" });
    await signIn(pageB, email3);
    await pageB.waitForURL(/\/booking\?reprise=1/, { timeout: 20_000 });
    await pageB.waitForSelector("main nav button[aria-current=step]");
    await settle(pageB);
    check(3, (await currentStep(pageB)) === 1 && await has(pageB, TEXTS.fr.T5), "autre navigateur : /booking étape 1 avec T5");
    await goToStep(pageB, 2);
    check(3, !(await has(pageB, TEXTS.fr.T5)), "T5 disparaît à l'étape 2");
    await goToStep(pageB, 1);
    check(3, !(await has(pageB, TEXTS.fr.T5)), "T5 ne revient pas à l'étape 1");
    await contextB.close();
  }

  // Test 4 : aucune sortie du site.
  {
    const request = (await newContext()).request;
    for (const extra of ["retour=inconnue", "retour=https%3A%2F%2Fexemple.com", "retour=%2F%2Fexemple.com", "retour=%2F%5Cexemple.com", "retour=reservation&retour=reservation", "retour=reservation&retour=animal"]) {
      const response = await request.get(`${baseUrl}/api/auth/verify-email?email=x%40example.test&token=${"a".repeat(43)}&${extra}`, { maxRedirects: 0 });
      const location = new URL(response.headers().location, baseUrl);
      check(4, LOCAL.includes(location.hostname) && location.pathname === "/auth/signin" && !location.searchParams.has("callbackUrl"), `verify-email ${extra} : connexion sans callbackUrl`, location.href);
    }
    const account = await createUser({ label: "chemin" });
    for (const callbackUrl of ["https://exemple.com", "//exemple.com", "/\\exemple.com"]) {
      const context = await newContext();
      const page = await context.newPage();
      await page.goto(`${baseUrl}/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`, { waitUntil: "networkidle" });
      await signIn(page, account.email);
      await page.waitForURL((url) => url.pathname !== "/auth/signin", { timeout: 20_000 }).catch(() => {});
      const landed = new URL(page.url());
      check(4, LOCAL.includes(landed.hostname) && landed.pathname === "/dashboard", `connexion avec callbackUrl ${JSON.stringify(callbackUrl)} : /dashboard`, page.url());
      await context.close();
    }
  }

  // Test 5 : inscription hors tunnel.
  {
    const context = await newContext();
    const page = await context.newPage();
    const email = newEmail("hors-tunnel");
    await page.goto(`${baseUrl}/auth/signup`, { waitUntil: "networkidle" });
    await signUp(page, email);
    await settle(page);
    check(5, !(await has(page, TEXTS.fr.T1)), "inscription hors tunnel : pas de T1");
    const [mail] = await waitForMails(email, 1);
    check(5, !new URL(activationLink(mail)).searchParams.has("retour") && !mail.text.includes(E1_EN), "lien sans clé, e-mail sans E1");
    await page.goto(activationLink(mail), { waitUntil: "networkidle" });
    await settle(page);
    check(5, !(await has(page, TEXTS.fr.T2)), "connexion après le lien : pas de T2");
    await signIn(page, email);
    await page.waitForURL((url) => url.pathname === "/dashboard", { timeout: 20_000 }).catch(() => {});
    check(5, new URL(page.url()).pathname === "/dashboard", "inscription hors tunnel : /dashboard", page.url());
    await context.close();
  }

  // Test 8 : première date passée (service à dates, service à passages).
  {
    const context = await newContext();
    await seedCopy(context, draft({ startDate: dayKey(-1), endDate: dayKey(2), step: 3 }));
    const page = await context.newPage();
    await gotoBooking(page);
    check(8, (await currentStep(page)) === 2 && await has(page, TEXTS.fr.T3), "hébergement, date passée : étape 2 et T3");
    check(8, (await page.inputValue("#boarding-start-date")) === "", "dates vidées");
    const kept = JSON.parse((await storage(page)).tab);
    check(8, kept.serviceType === "BOARDING" && kept.simCounts.adultDog === 1, "service et animaux gardés");
    await page.fill("#boarding-start-date", dayKey(30));
    await page.waitForTimeout(300);
    check(8, !(await has(page, TEXTS.fr.T3)), "T3 disparaît dès qu'une date est choisie");
    await context.close();
  }
  {
    const context = await newContext();
    await seedCopy(context, draft({ serviceType: "DROP_IN", startDate: "", endDate: "", startTime: "09:00", endTime: "09:00", visitSlots: [{ date: dayKey(-2), startTime: "09:00", duration: 30 }, { date: dayKey(3), startTime: "09:00", duration: 30 }] }));
    const page = await context.newPage();
    await gotoBooking(page);
    const tab = JSON.parse((await storage(page)).tab);
    check(8, (await currentStep(page)) === 2 && await has(page, TEXTS.fr.T3) && tab.visitSlots.every((slot) => !slot.date) && tab.serviceType === "DROP_IN",
      "visite, premier passage passé : étape 2, T3, passages vidés, service gardé");
    await context.close();
  }

  // Test 9 : T6a et T6b seulement pour les champs réellement saisis ; ils restent au rechargement.
  {
    const context = await newContext();
    await seedCopy(context, draft({ serviceType: "DROP_IN", startDate: "", endDate: "", startTime: "09:00", endTime: "09:00", visitSlots: [{ date: dayKey(20), startTime: "09:00", duration: 30 }], addressEntered: true, notesEntered: false, step: 3 }));
    const page = await context.newPage();
    await gotoBooking(page);
    check(9, (await currentStep(page)) === 2 && await has(page, TEXTS.fr.T6a), "adresse saisie, non reprise : étape 2 et T6a");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector("main nav button[aria-current=step]");
    await settle(page);
    check(9, await has(page, TEXTS.fr.T6a), "T6a reste après un rechargement tant que le champ est vide");
    await page.fill("#service-address", "1 rue Fictive, 77700 Serris");
    await page.waitForTimeout(300);
    check(9, !(await has(page, TEXTS.fr.T6a)), "T6a disparaît quand l'adresse est saisie");
    await goToStep(page, 3);
    check(9, !(await has(page, TEXTS.fr.T6b)), "instructions non saisies : pas de T6b");
    check(9, !(((await storage(page)).copy) ?? "").includes("Fictive"), "l'adresse saisie ne va jamais dans la copie");
    await context.close();
  }

  // Test 11 : stockage bloqué.
  {
    const context = await newContext({ blockStorage: true });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
    await page.waitForSelector("main nav button[aria-current=step]", { timeout: 20_000 });
    await goToStep(page, 2);
    await page.fill("#boarding-start-date", dayKey(25));
    await goToStep(page, 3);
    check(11, (await currentStep(page)) === 3, "stockage refusé : tunnel jusqu'au récapitulatif");
    check(11, errors.length === 0, "stockage refusé : aucune erreur JavaScript", errors.join(" | ").slice(0, 200));
    report.blockedStoragePageErrors = errors;
    await context.close();
  }

  // Test 12 : deux onglets différents.
  {
    const context = await newContext();
    const first = await context.newPage();
    await gotoBooking(first);
    await goToStep(first, 2);
    await first.fill("#boarding-start-date", dayKey(50));
    await first.waitForTimeout(400);
    const second = await context.newPage();
    await gotoBooking(second);
    await goToStep(second, 2);
    await second.fill("#boarding-start-date", dayKey(60));
    await second.waitForTimeout(400);
    await first.reload({ waitUntil: "networkidle" });
    await second.reload({ waitUntil: "networkidle" });
    await first.waitForSelector("main nav button[aria-current=step]");
    await second.waitForSelector("main nav button[aria-current=step]");
    await first.waitForTimeout(400);
    check(12, (await first.inputValue("#boarding-start-date")) === dayKey(50) && (await second.inputValue("#boarding-start-date")) === dayKey(60),
      "deux onglets : chacun garde sa simulation au rechargement");
    await context.close();
  }

  // Tests 14 et 16 : lien expiré, renvoi depuis la connexion.
  {
    const context = await newContext();
    const page = await context.newPage();
    const email = newEmail("expire");
    await page.goto(`${baseUrl}/auth/signup?callbackUrl=%2Fbooking`, { waitUntil: "networkidle" });
    await signUp(page, email);
    const [mail] = await waitForMails(email, 1);
    await db.query(`UPDATE "VerificationToken" SET expires = now() - interval '1 hour' WHERE identifier = $1`, [`email-verification:${email}`]);
    await page.goto(activationLink(mail), { waitUntil: "networkidle" });
    await settle(page);
    check(14, new URL(page.url()).searchParams.get("verification") === "invalid" && await has(page, TEXTS.fr.T7), "lien expiré : message rouge et T7");
    await signIn(page, email, "Mauvais-Mot-2026");
    // Le message rouge du lien expiré est déjà là : attendre la réponse de la connexion elle-même.
    await page.getByText("Identifiants incorrects.").waitFor({ timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(300);
    check(16, await has(page, "Identifiants incorrects.") && (await page.getByRole("button", { name: TEXTS.fr.resend }).count()) === 0, "mauvais mot de passe : « Identifiants incorrects. », pas de bouton");
    await signIn(page, newEmail("inconnue"));
    await page.waitForTimeout(800);
    check(16, await has(page, "Identifiants incorrects.") && (await page.getByRole("button", { name: TEXTS.fr.resend }).count()) === 0, "adresse inconnue : « Identifiants incorrects. », pas de bouton");
    await signIn(page, email);
    const button = page.getByRole("button", { name: TEXTS.fr.resend });
    await button.waitFor({ timeout: 10_000 });
    check(14, await has(page, "Confirmez votre adresse email avant de vous connecter."), "adresse non confirmée : message rouge et bouton");
    await page.fill("#email", `${email}x`);
    check(14, (await button.count()) === 0, "le bouton disparaît si l'adresse change");
    await page.fill("#email", email);
    await button.click();
    await page.waitForFunction((text) => document.body.innerText.includes(text), TEXTS.fr.T9, { timeout: 10_000 });
    check(14, await has(page, "Si cette adresse correspond à un compte non vérifié, un nouvel email vient d'être envoyé.") && await button.isDisabled(), "après renvoi : message générique, T9, bouton désactivé");
    const mails = await waitForMails(email, 2);
    const newLink = activationLink(mails[1]);
    check(14, new URL(newLink).searchParams.get("retour") === "reservation" && mails[1].text.includes(E1_EN), "nouveau lien : retour=reservation et E1");
    await page.goto(newLink, { waitUntil: "networkidle" });
    check(14, new URL(page.url()).searchParams.get("verification") === "success", "nouveau lien : adresse confirmée");
    await signIn(page, email);
    await page.waitForURL(/\/booking\?reprise=1/, { timeout: 20_000 }).catch(() => {});
    check(14, /\/booking\?reprise=1/.test(page.url()), "puis /booking", page.url());
    await context.close();
  }

  // Test 15 : ancien lien après renvoi.
  {
    const context = await newContext();
    const page = await context.newPage();
    const email = newEmail("ancien-lien");
    await page.goto(`${baseUrl}/auth/signup?callbackUrl=%2Fbooking`, { waitUntil: "networkidle" });
    await signUp(page, email);
    await page.getByRole("button", { name: TEXTS.fr.resend }).click();
    const mails = await waitForMails(email, 2);
    const [oldLink, latestLink] = mails.map(activationLink);
    check(15, new URL(latestLink).searchParams.get("retour") === "reservation", "renvoi depuis « Vérifiez votre boîte mail » : la clé est transmise");
    await page.goto(oldLink, { waitUntil: "networkidle" });
    check(15, new URL(page.url()).searchParams.get("verification") === "invalid", "ancien lien : message d'invalidité");
    await page.goto(latestLink, { waitUntil: "networkidle" });
    check(15, new URL(page.url()).searchParams.get("verification") === "success", "dernier lien : adresse confirmée");
    await context.close();
  }

  // Test 17 : « Mot de passe oublié » sur un compte non confirmé.
  {
    const account = await createUser({ label: "oubli", verified: false });
    const context = await newContext();
    const forgot = await context.request.post(`${baseUrl}/api/auth/forgot-password`, { data: { email: account.email } });
    const resetMail = (await waitForMails(account.email, 1))[0];
    const resetUrl = new URL(resetMail.text.match(/(http\S+reset-password\S+)/)?.[1]);
    const newPassword = "Nouveau-Fictif-2026";
    const reset = await context.request.post(`${baseUrl}/api/auth/reset-password`, {
      data: { email: resetUrl.searchParams.get("email"), token: resetUrl.searchParams.get("token"), password: newPassword },
    });
    check(17, forgot.ok() && reset.ok(), "mot de passe changé sur un compte non confirmé");
    const page = await context.newPage();
    await page.goto(`${baseUrl}/auth/signin`, { waitUntil: "networkidle" });
    await signIn(page, account.email, newPassword);
    await page.getByRole("button", { name: TEXTS.fr.resend }).waitFor({ timeout: 10_000 }).catch(() => {});
    check(17, (await page.getByRole("button", { name: TEXTS.fr.resend }).count()) === 1, "le bouton de renvoi apparaît à la connexion");
    await context.close();
  }

  // Tests 18 et 19 : appel direct du renvoi.
  {
    const request = (await newContext()).request;
    const call = async (email, ip) => {
      const started = performance.now();
      const response = await request.post(`${baseUrl}/api/auth/resend-verification`, { data: { email }, headers: { "x-real-ip": ip } });
      return { status: response.status(), body: await response.text(), ms: Math.round(performance.now() - started) };
    };
    const unverified = await createUser({ label: "non-confirme", verified: false });
    const verified = await createUser({ label: "confirme" });
    const same = [];
    for (const [label, email] of [["inconnue", newEmail("inconnue")], ["confirmée", verified.email], ["non confirmée", unverified.email]]) {
      same.push({ label, ...(await call(email, newIp())) });
    }
    report.timings.renvoi = same;
    check(18, new Set(same.map((entry) => `${entry.status} ${entry.body}`)).size === 1 && same[0].status === 200, "adresse inconnue, confirmée ou non : même statut et même texte", same.map((entry) => `${entry.label} ${entry.status} ${entry.ms} ms`).join(", "));

    const refusals = {};
    // 4e demande en une heure, même IP et même adresse.
    for (const [label, email] of [["compte", (await createUser({ label: "limite-heure", verified: false })).email], ["sans compte", newEmail("limite-heure")]]) {
      const ip = newIp();
      const statuses = [];
      for (let i = 0; i < 4; i += 1) statuses.push(await call(email, ip));
      refusals[`4e en une heure, ${label}`] = statuses.at(-1);
      check(19, statuses.slice(0, 3).every((entry) => entry.status === 200) && statuses[3].status === 429 && statuses[3].body.includes("Trop de demandes. Réessayez dans une heure."), `4e demande en une heure (${label}) : refus`);
    }
    // 6e demande en 24 h depuis des IP différentes.
    for (const [label, email] of [["compte", (await createUser({ label: "limite-jour", verified: false })).email], ["sans compte", newEmail("limite-jour")]]) {
      const statuses = [];
      for (let i = 0; i < 6; i += 1) statuses.push(await call(email, newIp()));
      refusals[`6e en 24 h, ${label}`] = statuses.at(-1);
      check(19, statuses.slice(0, 5).every((entry) => entry.status === 200) && statuses[5].status === 429 && statuses[5].body.includes("Trop de tentatives. Réessayez plus tard."), `6e demande en 24 h depuis des IP différentes (${label}) : refus`);
    }
    // 11e demande depuis la même IP.
    {
      const ip = newIp();
      const statuses = [];
      for (let i = 0; i < 10; i += 1) statuses.push(await call(newEmail("meme-ip"), ip));
      const withAccount = await call((await createUser({ label: "meme-ip", verified: false })).email, ip);
      const withoutAccount = await call(newEmail("meme-ip"), ip);
      refusals["11e depuis la même IP, compte"] = withAccount;
      refusals["11e depuis la même IP, sans compte"] = withoutAccount;
      check(19, statuses.every((entry) => entry.status === 200) && withAccount.status === 429 && withAccount.body === withoutAccount.body && withoutAccount.status === 429,
        "11e demande depuis la même IP : refus, identique avec ou sans compte");
    }
    check(19, refusals["4e en une heure, compte"].body === refusals["4e en une heure, sans compte"].body && refusals["6e en 24 h, compte"].body === refusals["6e en 24 h, sans compte"].body,
      "refus identiques avec ou sans compte");
    report.timings.refus = refusals;
  }

  // Test 21 et captures : 320 × 568 et 390 × 844, FR et DE.
  for (const locale of LOCALES) {
    const texts = TEXTS[locale] ?? TEXTS.fr;
    const unverified = await createUser({ label: `captures-${locale}`, verified: false });
    for (const width of WIDTHS) {
      const prefix = `${locale.toUpperCase()} ${width} px`;
      const open = async (url, seed) => {
        const context = await newContext({ width, locale });
        if (seed) await seed(context);
        const page = await context.newPage();
        page.on("pageerror", (error) => pageErrors.push(String(error)));
        await page.goto(`${baseUrl}${url}`, { waitUntil: "networkidle" });
        await settle(page, locale);
        return { context, page };
      };
      const shot = async (name, page, key) => {
        const m = await capture(page, name, locale, width, key ? texts[key] : undefined);
        if (key) check(21, m.found, `${prefix} ${name} : ${key} affiché`);
        check(21, !m.horizontalOverflow, `${prefix} ${name} : aucun débordement horizontal`);
        if (key && m.lines !== null && name !== "connexion-lien" && name !== "lien-invalide" && name !== "apres-renvoi") {
          check(21, m.lines <= 8, `${prefix} ${name} : encadré de 8 lignes au plus`, `${m.lines} lignes`);
        }
      };
      {
        const { context, page } = await open("/booking", (c) => seedTab(c, draft()));
        await page.waitForSelector("textarea");
        await settle(page, locale);
        await shot("booking-visiteur", page, "T4");
        await context.close();
      }
      {
        const { context, page } = await open(`/auth/verify-email/sent?email=${encodeURIComponent(newEmail("capture"))}&callbackUrl=%2Fbooking`);
        await shot("boite-mail", page, "T1");
        await context.close();
      }
      {
        const { context, page } = await open("/auth/signin?verification=success&callbackUrl=%2Fbooking%3Freprise%3D1");
        check(21, (await page.locator("h1").textContent()).trim() === texts.title, `${prefix} connexion après le lien : titre « ${texts.title} »`);
        await shot("connexion-lien", page, "T2");
        await context.close();
      }
      {
        const { context, page } = await open("/auth/signin?verification=invalid&callbackUrl=%2Fbooking%3Freprise%3D1");
        await shot("lien-invalide", page, "T7");
        await context.close();
      }
      {
        const { context, page } = await open("/auth/signin?callbackUrl=%2Fbooking%3Freprise%3D1");
        await signIn(page, unverified.email);
        await page.waitForSelector("form ~ * button, main section > div button[type=button]", { timeout: 10_000 }).catch(() => {});
        await page.waitForFunction(() => [...document.querySelectorAll("button[type=button]")].some((button) => button.className.includes("border-gray-300")), null, { timeout: 10_000 });
        await settle(page, locale);
        await capture(page, "non-confirmee", locale, width, null);
        const resendButton = page.locator("button.border-gray-300");
        await resendButton.click();
        await page.waitForFunction((text) => document.body.innerText.includes(text), texts.T9, { timeout: 10_000 }).catch(() => {});
        await settle(page, locale);
        check(21, await resendButton.isDisabled(), `${prefix} après renvoi : bouton désactivé`);
        await shot("apres-renvoi", page, "T9");
        await context.close();
      }
      {
        const { context, page } = await open("/booking", (c) => seedCopy(c, draft({ startDate: dayKey(-1), endDate: dayKey(1) })));
        await shot("t3", page, "T3");
        await context.close();
      }
      {
        const { context, page } = await open("/booking", (c) => seedCopy(c, draft({ serviceType: "DROP_IN", startDate: "", endDate: "", startTime: "09:00", endTime: "09:00", visitSlots: [{ date: dayKey(20), startTime: "09:00", duration: 30 }], addressEntered: true })));
        await shot("t6a", page, "T6a");
        await context.close();
      }
      {
        const { context, page } = await open("/booking", (c) => seedCopy(c, draft({ notesEntered: true })));
        await page.waitForSelector("textarea");
        await settle(page, locale);
        await shot("t6b", page, "T6b");
        await context.close();
      }
      {
        const { context, page } = await open("/booking?reprise=1");
        await shot("t5", page, "T5");
        await context.close();
      }
    }
  }
  // Test 22 : reprise après connexion (?reprise=1), compte fictif sans animal.
  // Sans l'adresse : T6a juste sous l'en-tête fixe, au-dessus de la barre du
  // bas, avec le focus (avec et sans animation). Avec l'adresse reprise, ou
  // sans ?reprise=1 : la page s'ouvre en haut, focus inchangé.
  const visit = { serviceType: "DROP_IN", startDate: "", endDate: "", startTime: "09:00", endTime: "09:00", visitSlots: [{ date: dayKey(20), startTime: "09:00", duration: 30 }] };
  const openReprise = async ({ account, locale, width, url, seed, reducedMotion }) => {
    const context = await newContext({ width, locale, reducedMotion });
    const { csrfToken } = await (await context.request.get(`${baseUrl}/api/auth/csrf`)).json();
    await context.request.post(`${baseUrl}/api/auth/callback/credentials`, {
      form: { csrfToken, email: account.email, password: PASSWORD, callbackUrl: baseUrl },
      maxRedirects: 0,
    });
    await seed(context);
    const page = await context.newPage();
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    await gotoBooking(page, url, locale);
    // Défilement animé et remise en place éventuelle (SETTLE_FALLBACK_MS).
    await page.waitForTimeout(1800);
    return { context, page };
  };
  for (const locale of LOCALES) {
    const texts = TEXTS[locale] ?? TEXTS.fr;
    const account = await createUser({ label: `reprise-adresse-${locale}` });
    const open = (options) => openReprise({ account, locale, ...options });
    const measure = (page) =>
      page.evaluate((text) => {
        const bar = document.querySelector("header[data-app-nav]")?.firstElementChild;
        const headerBottom = bar ? Math.round(bar.getBoundingClientRect().bottom) : 0;
        const bottomBar = document.querySelector("div.fixed.inset-x-0.bottom-0");
        const bottomTop = bottomBar ? Math.round(bottomBar.getBoundingClientRect().top) : innerHeight;
        const notice = [...document.querySelectorAll("[role=status]")].find((node) => node.textContent.includes(text));
        const rect = notice?.getBoundingClientRect();
        const field = document.querySelector("#service-address")?.getBoundingClientRect();
        return {
          scrollY: Math.round(scrollY),
          headerBottom,
          bottomTop,
          notice: rect ? { top: Math.round(rect.top), bottom: Math.round(rect.bottom) } : null,
          field: field ? { top: Math.round(field.top), bottom: Math.round(field.bottom) } : null,
          noticeFocused: Boolean(notice) && document.activeElement === notice,
          focusOnBody: document.activeElement === document.body,
        };
      }, texts.T6a);
    for (const width of WIDTHS) {
      const prefix = `${locale.toUpperCase()} ${width} px`;
      for (const reducedMotion of ["no-preference", "reduce"]) {
        const label = reducedMotion === "reduce" ? " (sans animation)" : "";
        const { context, page } = await open({ width, url: "/booking?reprise=1", seed: (c) => seedCopy(c, draft({ ...visit, addressEntered: true })), reducedMotion });
        const m = await measure(page);
        report.reprise ??= [];
        report.reprise.push({ locale, width, reducedMotion, cas: "sans adresse", ...m });
        check(22, (await currentStep(page)) === 2 && m.notice !== null, `${prefix} reprise sans l'adresse${label} : étape 2 et T6a`);
        check(22, m.notice && Math.abs(m.notice.top - (m.headerBottom + 16)) <= 8 && m.notice.bottom <= m.bottomTop,
          `${prefix} reprise sans l'adresse${label} : T6a sous l'en-tête, dans la fenêtre`, JSON.stringify({ headerBottom: m.headerBottom, notice: m.notice, bottomTop: m.bottomTop }));
        check(22, m.field && m.field.bottom <= m.bottomTop, `${prefix} reprise sans l'adresse${label} : champ adresse visible sous le message`, JSON.stringify(m.field));
        check(22, m.noticeFocused, `${prefix} reprise sans l'adresse${label} : focus sur T6a`);
        if (reducedMotion === "no-preference") await capture(page, "reprise-sans-adresse", locale, width, null);
        await context.close();
      }
      {
        const { context, page } = await open({ width, url: "/booking?reprise=1", seed: (c) => seedTab(c, draft({ ...visit, serviceAddress: "1 rue Fictive, 77700 Serris", addressEntered: true, step: 2 })) });
        const m = await measure(page);
        report.reprise.push({ locale, width, cas: "adresse reprise", ...m });
        check(22, (await currentStep(page)) === 2 && m.notice === null && m.scrollY === 0 && m.focusOnBody,
          `${prefix} reprise avec l'adresse : pas de T6a, page en haut, focus inchangé`, JSON.stringify({ scrollY: m.scrollY, notice: m.notice }));
        await context.close();
      }
      {
        const { context, page } = await open({ width, url: "/booking", seed: (c) => seedCopy(c, draft({ ...visit, addressEntered: true })) });
        const m = await measure(page);
        report.reprise.push({ locale, width, cas: "hors reprise", ...m });
        check(22, m.notice !== null && m.scrollY === 0 && !m.noticeFocused,
          `${prefix} sans ?reprise=1 : T6a affiché, page en haut, sans focus`, JSON.stringify({ scrollY: m.scrollY }));
        await context.close();
      }
    }
  }

  // Test 22, suite : « Voir le récapitulatif → » grisé, à 320 et 390 px, en FR,
  // EN, ES et DE (et à 768 px en FR). Sous 768 px, un seul bouton visible :
  // celui de la barre du bas ; la phrase est sous le champ adresse. À partir
  // de 768 px, bouton de l'étape visible et phrase sous ce bouton. Adresse
  // courte (« 12 rue ») seule bloquante : phrase visible, dans la fenêtre,
  // sans débordement horizontal. Un autre blocage en plus (créneau
  // indisponible, aucune date donc total à 0) : pas de phrase.
  const ADDRESS_HINTS = {
    fr: "Saisissez l'adresse de la prestation pour continuer.",
    en: "Enter the address of the service to continue.",
    es: "Introduzca la dirección del servicio para continuar.",
    de: "Geben Sie die Adresse für die Betreuung ein, um fortzufahren.",
  };
  const hintCases = [
    { cas: "adresse seule bloquante", visitSlots: visit.visitSlots, expected: true },
    { cas: "créneau indisponible", visitSlots: visit.visitSlots, unavailable: true, expected: false },
    { cas: "aucune date (total à 0)", visitSlots: [{ date: "", startTime: "09:00", duration: 30 }], expected: false },
  ];
  const RECAP_LABELS = { fr: "Voir le récapitulatif", en: "View summary", es: "Ver el resumen", de: "Zur Übersicht" };
  for (const locale of ["fr", "en", "es", "de"]) {
    const hint = ADDRESS_HINTS[locale];
    const recapLabel = RECAP_LABELS[locale];
    const account = await createUser({ label: `reprise-phrase-${locale}` });
    for (const width of locale === "fr" ? [320, 390, 768] : [320, 390])
    for (const { cas, visitSlots, unavailable, expected } of hintCases) {
      const prefix = `${locale.toUpperCase()} ${width} px`;
      const seed = async (context) => {
        // Sans date, la copie de 7 jours n'est pas gardée : brouillon d'onglet à l'étape 2.
        if (visitSlots[0].date) await seedCopy(context, draft({ ...visit, visitSlots, addressEntered: true }));
        else await seedTab(context, draft({ ...visit, visitSlots, step: 2 }));
        if (unavailable) {
          await context.route(/\/api\/availability\/check/, (route) =>
            route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: false, unavailableDates: [visit.visitSlots[0].date] }) }));
        }
      };
      const { context, page } = await openReprise({ account, locale, width, url: "/booking?reprise=1", seed });
      await page.fill("#service-address", "12 rue");
      // Vérification des disponibilités et traduction de la phrase.
      if (expected) await page.waitForFunction((text) => document.body.innerText.includes(text), hint, { timeout: 10_000 }).catch(() => {});
      else await page.waitForTimeout(2500);
      await settle(page, locale);
      const m = await page.evaluate(({ text, label }) => {
        const shown = (element) => element.checkVisibility() && element.getBoundingClientRect().width > 0;
        const mobile = innerWidth < 768;
        const bottomBar = [...document.querySelectorAll("div.fixed.inset-x-0.bottom-0")].find(shown);
        const recapButtons = [...document.querySelectorAll("button")].filter((b) => shown(b) && b.textContent.trim().startsWith(label));
        // Sous 768 px : bouton de la barre du bas. Ensuite : bouton de l'étape, juste avant la phrase.
        const node = [...document.querySelectorAll("form p")].find((p) => p.textContent.trim() === text && shown(p));
        const button = mobile ? bottomBar && [...bottomBar.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label)) : node ? node.previousElementSibling : [...document.querySelectorAll("form button")].filter(shown).at(-1);
        (node ?? button)?.scrollIntoView({ block: "center" });
        const bar = document.querySelector("header[data-app-nav]")?.firstElementChild;
        const headerBottom = bar ? Math.round(bar.getBoundingClientRect().bottom) : 0;
        const bottomTop = bottomBar ? Math.round(bottomBar.getBoundingClientRect().top) : innerHeight;
        const box = (element) => {
          if (!element) return null;
          const r = element.getBoundingClientRect();
          return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) };
        };
        const style = node ? getComputedStyle(node) : null;
        return {
          headerBottom,
          bottomTop,
          innerWidth,
          scrollWidth: document.scrollingElement.scrollWidth,
          mobile,
          recapVisible: recapButtons.length,
          buttonDisabled: button ? button.disabled : null,
          button: box(button),
          hint: box(node),
          hintVisible: Boolean(node) && node.checkVisibility() && style.visibility === "visible" && Number(style.opacity) > 0,
          hintStyle: style ? { fontSize: style.fontSize, lineHeight: style.lineHeight, color: style.color, role: node.getAttribute("role"), ariaLive: node.getAttribute("aria-live") } : null,
        };
      }, { text: hint, label: recapLabel });
      report.reprisePhrase ??= [];
      report.reprisePhrase.push({ locale, width, cas, ...m });
      const noOverflow = m.scrollWidth <= m.innerWidth;
      check(22, m.recapVisible === 1, `${prefix} ${cas} : un seul bouton « ${recapLabel} » visible à l'étape 2`, String(m.recapVisible));
      if (expected) {
        check(22, m.buttonDisabled === true && m.hintVisible, `${prefix} ${cas} : bouton grisé, phrase affichée`, JSON.stringify(m.hintStyle));
        if (!m.mobile) check(22, m.hint && m.button && m.hint.top >= m.button.bottom, `${prefix} ${cas} : phrase sous le bouton`, JSON.stringify({ button: m.button, hint: m.hint }));
        check(22, m.hint && m.hint.top >= m.headerBottom && m.hint.bottom <= m.bottomTop && m.hint.left >= 0 && m.hint.right <= m.innerWidth,
          `${prefix} ${cas} : phrase dans la fenêtre, entre l'en-tête et la barre du bas`, JSON.stringify({ headerBottom: m.headerBottom, hint: m.hint, bottomTop: m.bottomTop }));
        check(22, noOverflow, `${prefix} ${cas} : aucun débordement horizontal`, `${m.scrollWidth}/${m.innerWidth}`);
        await capture(page, "reprise-phrase-adresse", locale, width, null);
      } else {
        check(22, m.buttonDisabled === true && m.hint === null, `${prefix} ${cas} : bouton grisé, pas de phrase`);
      }
      check(22, context.writes.length === 0, `${prefix} ${cas} : aucune écriture vers /api/bookings ni /api/stripe`, context.writes.join(", "));
      await context.close();
    }
  }

  report.pageErrors = pageErrors;
  await contactSheet();
} finally {
  await browser?.close();
  if (server) {
    server.kill("SIGTERM");
    console.log(`Serveur next start (port ${PORT}) arrêté.`);
  }
  try {
    await cleanup();
    console.log("Comptes, chien, code promo, jetons, compteurs et journaux fictifs supprimés.");
  } finally {
    await db.end().catch(() => {});
  }
  if (!process.env.LOCAL_EMAIL_OUTBOX_DIR) fs.rmSync(outboxDir, { recursive: true, force: true });
}

const byTest = {};
for (const result of results) {
  byTest[result.test] ??= { ok: 0, fail: 0 };
  byTest[result.test][result.ok ? "ok" : "fail"] += 1;
}
report.byTest = byTest;
console.table(byTest);
if (reportPath) {
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Relevé : ${reportPath}`);
}
if (failures.length > 0) {
  console.error(`\n${failures.length} critère(s) en échec :\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`\nRetour vers la réservation OK : ${results.length} critères.`);
