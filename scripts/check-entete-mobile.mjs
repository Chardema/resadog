// L'en-tête mobile garde « La Patte Dorée » entière et son bouton principal
// entier et cliquable, à au moins 8 px de la marque, de 320 à 390 px, en
// français, anglais, espagnol, néerlandais et allemand, visiteur anonyme ou
// client connecté.
//
// Prérequis : npm run build, une base migrée (DATABASE_URL), Chromium de Playwright.
//
// Usage : npm run check:entete-mobile
//
// Sans CHECK_CLIENT_EMAIL/CHECK_CLIENT_PASSWORD, le script crée un compte client
// fictif vérifié, sans 2FA (entete-mobile-<aléa>@example.test), dans la base
// DATABASE_URL — uniquement si elle est sur localhost — et le supprime à la fin.
// Sinon il se connecte avec le compte donné (vérifié, sans 2FA).
//
// Le script lance lui-même `next start` (port PORT, 3103 par défaut) puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3103 node scripts/check-entete-mobile.mjs
// Chromium précis : PLAYWRIGHT_CHROMIUM_PATH=/chemin/vers/chrome
// Captures du haut de page : CAPTURE_DIR=/dossier CAPTURE_SUFFIX=apres
//   → entete-<langue>-<largeur>-<anonyme|connecte>-<suffixe>.png (page de la langue)
// Toute requête hors localhost est bloquée.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT) || 3103;
const WIDTHS = [320, 360, 375, 390];
const MIN_GAP = 8;
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
let email = process.env.CHECK_CLIENT_EMAIL;
let password = process.env.CHECK_CLIENT_PASSWORD;
const captureDir = process.env.CAPTURE_DIR;
const captureSuffix = process.env.CAPTURE_SUFFIX || "apres";

// Page de chaque langue et libellés attendus du bouton de l'en-tête.
const LANGUAGES = [
  { locale: "fr", url: "/garde-chien-disneyland-paris", book: "Réserver", account: "Compte" },
  { locale: "en", url: "/en/dog-boarding-disneyland-paris", book: "Book", account: "Account" },
  { locale: "es", url: "/es/guarderia-perros-disneyland-paris", book: "Reservar", account: "Cuenta" },
  // Le néerlandais n'existe que sur sa page : sur « / », l'en-tête reste en français.
  { locale: "nl", url: "/nl/hondenopvang-disneyland-parijs", book: "Boeken", account: "Account", noHome: true },
  { locale: "de", url: "/de/hundebetreuung-disneyland-paris", book: "Buchen", account: "Konto" },
];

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

// Compte client fictif, créé dans une base locale seulement ; renvoie sa suppression.
async function createTestClient() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL manquant (ou CHECK_CLIENT_EMAIL/CHECK_CLIENT_PASSWORD).");
  const host = new URL(databaseUrl).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    throw new Error(`Compte fictif refusé : la base ${host} n'est pas locale.`);
  }
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const id = `entete-mobile-${crypto.randomUUID()}`;
  email = `${id}@example.test`;
  password = crypto.randomBytes(18).toString("base64url");
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
     VALUES ($1, $2, now(), 'Client fictif', 'CLIENT', $3, now())`,
    [id, email, await bcrypt.hash(password, 10)],
  );
  return async () => {
    await db.query(`DELETE FROM "User" WHERE id = $1`, [id]);
    await db.end();
  };
}

const failures = [];
function check(condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} ${message}${details ? ` (${details})` : ""}`);
  if (!condition) failures.push(message);
}

async function sessionCookies(browser) {
  const context = await browser.newContext();
  const csrf = await (await context.request.get(`${baseUrl}/api/auth/csrf`)).json();
  await context.request.post(`${baseUrl}/api/auth/callback/credentials`, {
    form: { csrfToken: csrf.csrfToken, email, password, callbackUrl: baseUrl },
    maxRedirects: 0,
  });
  const session = await (await context.request.get(`${baseUrl}/api/auth/session`)).json();
  const cookies = session?.user ? await context.cookies() : null;
  await context.close();
  return cookies;
}

async function openHeader(browser, width, locale, url, cookies) {
  const context = await browser.newContext({ viewport: { width, height: 667 } });
  await context.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === "localhost" || host === "127.0.0.1" ? route.continue() : route.abort();
  });
  // Langue choisie (utile sur les pages sans préfixe), bannière cookies écartée.
  await context.addInitScript((lang) => {
    localStorage.setItem("la-patte-doree-language", lang);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
  }, locale);
  await context.addCookies([{ name: "site-locale", value: locale, url: baseUrl }, ...(cookies ?? [])]);
  const page = await context.newPage();
  await page.goto(`${baseUrl}${url}`, { waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector("header[data-app-nav] .animate-pulse"));
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}

function measureHeader(page) {
  return page.evaluate(() => {
    const header = document.querySelector("header[data-app-nav]");
    const bar = header.firstElementChild;
    const brandLink = bar.querySelector("a[href='/']");
    const brand = brandLink.querySelector("span");
    const button = bar.querySelector("a.bg-gray-900");
    const menu = bar.querySelector("button[aria-expanded]");
    const rect = (element) => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const b = rect(button);
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return {
      brandFont: getComputedStyle(brand).fontFamily.split(",")[0].trim().replace(/"/g, ""),
      brandFontLoaded: [...document.fonts].some((face) => face.family.replace(/"/g, "") === "Geist" && face.status === "loaded"),
      brandText: brand.textContent,
      brandScroll: brand.scrollWidth,
      brandClient: brand.clientWidth,
      brandLink: rect(brandLink),
      bar: rect(bar),
      button: b,
      buttonText: button.textContent,
      buttonScroll: button.scrollWidth,
      buttonClient: button.clientWidth,
      buttonHit: Boolean(hit && button.contains(hit)),
      menu: rect(menu),
      viewport: window.innerWidth,
    };
  });
}

const rows = [];
let deleteTestClient = null;
let server = null;
let browser = null;

try {
  if (!email || !password) deleteTestClient = await createTestClient();
  if (!externalBaseUrl) server = await startServer();
  browser = await chromium.launch({ executablePath: chromiumPath() });
  const cookies = email && password ? await sessionCookies(browser) : null;
  check(Boolean(cookies), "connexion du compte client de test", email);
  if (captureDir) fs.mkdirSync(captureDir, { recursive: true });

  for (const language of LANGUAGES) {
    const cases = [
      { state: "anonyme", url: language.url, label: language.book, cookies: null, capture: true },
      { state: "connecte", url: language.url, label: language.account, cookies, capture: true },
      { state: "connecte", url: "/", label: language.account, cookies, capture: false },
    ].filter((entry) => (entry.state === "anonyme" || entry.cookies) && !(entry.url === "/" && language.noHome));

    for (const { state, url, label, cookies: stateCookies, capture } of cases) {
      for (const width of WIDTHS) {
        const { context, page } = await openHeader(browser, width, language.locale, url, stateCookies);
        const m = await measureHeader(page);
        const gap = m.button.left - m.brandLink.right;
        rows.push({ locale: language.locale, width, state, url, brand: `${m.brandClient}/${m.brandScroll}`, gap: Math.round(gap * 10) / 10, button: m.buttonText });
        if (captureDir && capture) {
          await page.screenshot({ path: path.join(captureDir, `entete-${language.locale}-${width}-${state}-${captureSuffix}.png`) });
        }
        const prefix = `${language.locale.toUpperCase()}, ${width} px, ${state}, ${url}`;
        // Mesures valables seulement avec la police du site, pas une police de secours.
        check(m.brandFont === "Geist" && m.brandFontLoaded, `${prefix} : police Geist chargée pour la marque`,
          m.brandFontLoaded ? m.brandFont : `police Geist non chargée, ${m.brandFont}`);
        check(m.brandText === "La Patte Dorée" && m.brandScroll <= m.brandClient,
          `${prefix} : marque entière`, `${m.brandClient}/${m.brandScroll} px`);
        check(m.buttonText === label, `${prefix} : bouton « ${label} »`, `reçu « ${m.buttonText} »`);
        check(m.buttonScroll <= m.buttonClient, `${prefix} : texte du bouton non coupé`, `${m.buttonClient}/${m.buttonScroll} px`);
        check(m.button.left >= m.brandLink.right && m.button.right <= m.menu.left
          && m.button.left >= m.bar.left && m.button.right <= m.bar.right && m.bar.right <= m.viewport,
        `${prefix} : bouton entier dans l'en-tête, sans chevauchement`,
        `${Math.round(m.button.left)}–${Math.round(m.button.right)} px`);
        check(gap >= MIN_GAP, `${prefix} : ≥ ${MIN_GAP} px entre la marque et le bouton`, `${gap.toFixed(1)} px`);
        check(m.button.height >= 44 && m.buttonHit, `${prefix} : bouton cliquable (≥ 44 px, non recouvert)`,
          `${Math.round(m.button.height)} px`);
        await context.close();
      }
    }
  }
} finally {
  await browser?.close();
  if (server) {
    server.kill("SIGTERM");
    console.log(`Serveur next start (port ${PORT}) arrêté.`);
  }
  if (deleteTestClient) {
    await deleteTestClient();
    console.log("Compte client fictif supprimé.");
  }
}

console.log("\nMarque visible/nécessaire (px) et écart marque-bouton :");
console.table(rows);

if (failures.length > 0) {
  console.error(`\n${failures.length} critère(s) en échec.`);
  process.exit(1);
}
console.log("\nEn-tête mobile OK.");
