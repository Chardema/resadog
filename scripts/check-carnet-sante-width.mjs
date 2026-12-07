// Largeur du carnet de santé (/pets/[id]/health) de 320 à 390 px, en DE, FR,
// EN et ES, pour chaque onglet (aperçu, vaccins, infos médicales) d'un chat
// aux champs remplis et d'un chien aux champs vides. Page réservée à un
// client connecté : check:public-width ne la voit pas, ce script en reprend
// la mesure (scanPage) avec un compte fictif. Critères :
// - document.documentElement.scrollWidth ≤ largeur ;
// - chaque onglet : scrollWidth ≤ clientWidth (libellé non coupé) ;
// - aucune boîte ni aucun texte au-delà du bord droit, aucun texte hors de son
//   cadre, aucun mot coupé à moins de 4 lettres (scanPage de check-public-width) ;
// - aucun texte refusé dans le texte affiché (REFUSED : traductions morceau par
//   morceau, « Dr. Dr », « kilos », tiret long, français restant hors du français).
//
// Prérequis : npm run build, une base migrée (DATABASE_URL), Chromium de Playwright.
//
// Usage : npm run check:carnet-sante-width
//
// Le script crée dans la base DATABASE_URL (uniquement si elle est sur
// localhost) un compte client fictif vérifié, sans 2FA
// (carnet-sante-<aléa>@example.test), avec un chat et un chien fictifs, et
// supprime le tout à la fin.
//
// Le script lance lui-même `next start` (port PORT, 3106 par défaut) puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3101 npm run check:carnet-sante-width
// Chromium précis : PLAYWRIGHT_CHROMIUM_PATH=/chemin/vers/chrome
// Parties : LOCALES=de,fr  WIDTHS=320,390
// Captures pleine page : CAPTURE_DIR=/dossier CAPTURE_SUFFIX=apres
//   → sante-<chat|chien>-<apercu|vaccins|medical>-<langue>-<largeur>-<suffixe>.png
//   à 320 et 390 px, et releve-<suffixe>.json (textes visibles et mesures).
// Toute requête hors localhost est bloquée, toute requête vers /api/bookings
// et /api/stripe aussi.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";
import { scanPage } from "./check-public-width.mjs";

const PORT = Number(process.env.PORT) || 3106;
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(",").map(Number) : [320, 360, 375, 390];
const CAPTURE_WIDTHS = [320, 390];
const LOCALES = process.env.LOCALES ? process.env.LOCALES.split(",") : ["de", "fr", "en", "es"];
const TABS = ["apercu", "vaccins", "medical"];
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const captureDir = process.env.CAPTURE_DIR;
const captureSuffix = process.env.CAPTURE_SUFFIX || "apres";
const DAY_MS = 24 * 60 * 60 * 1000;

// Textes refusés dans <main>, toutes langues puis hors du français.
const REFUSED = [/Mach es|Do it|Hazlo/, /Dr\. Dr/, /kilos/, /\u2014/];
const REFUSED_OUTSIDE_FRENCH = [
  /\b\d+ ans\b/, /Login/, /Iniciar sesión/, /Vue d'ensemble/, /\bVaccins\b/, /Non renseigné/,
  /Zu ändern/, /Bearbeiten Sie die Datei/, /Aucune allergie connue/, /Rappels à faire/,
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

// Compte client fictif et ses deux animaux, dans une base locale seulement ;
// renvoie les identifiants et la suppression.
async function createTestData() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL manquant.");
  const host = new URL(databaseUrl).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    throw new Error(`Compte fictif refusé : la base ${host} n'est pas locale.`);
  }
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const id = `carnet-sante-${crypto.randomUUID()}`;
  const email = `${id}@example.test`;
  const password = crypto.randomBytes(18).toString("base64url");
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
     VALUES ($1, $2, now(), 'Client fictif', 'CLIENT', $3, now())`,
    [id, email, await bcrypt.hash(password, 10)],
  );
  const cat = `${id}-chat`;
  const dog = `${id}-chien`;
  await db.query(
    `INSERT INTO "Pet" (id, name, species, breed, age, weight, gender, "spayedNeutered", "microchipNumber",
       "insuranceInfo", allergies, medications, "medicalInfo", "vetInfo", "lastVetVisit", "ownerId", "updatedAt")
     VALUES ($1, 'Mimi', 'CAT', 'Maine Coon', 4.25, 6.2, 'FEMALE', true, '250269812345678',
       'Assur Animaux 12345', 'Poulet', 'Antiparasitaire mensuel', 'Stérilisée en 2023',
       'Dr Martin, Clinique du Val, 01 23 45 67 89', '2026-02-03T00:00:00.000Z', $2, now())`,
    [cat, id],
  );
  await db.query(
    `INSERT INTO "Pet" (id, name, species, "spayedNeutered", "ownerId", "updatedAt")
     VALUES ($1, 'Biscuit', 'DOG', false, $2, now())`,
    [dog, id],
  );
  const now = Date.now();
  const iso = (offset) => new Date(now + offset * DAY_MS).toISOString();
  const vaccines = [
    // Rappel dans moins de 30 jours, à jour, expiré, nom libre non listé.
    ["Rage", iso(-350), iso(12), "Dr Martin"],
    ["Coryza", iso(-60), iso(300), "Dr Martin"],
    ["Typhus (Panleucopénie)", iso(-460), iso(-95), null],
    ["Felocell 4", iso(-30), null, null],
  ];
  for (const [index, [name, dateGiven, expiryDate, vetName]] of vaccines.entries()) {
    await db.query(
      `INSERT INTO "Vaccine" (id, name, "dateGiven", "expiryDate", "vetName", "petId") VALUES ($1, $2, $3, $4, $5, $6)`,
      [`${cat}-vaccin-${index}`, name, dateGiven, expiryDate, vetName, cat],
    );
  }
  return {
    email,
    password,
    pets: { chat: cat, chien: dog },
    remove: async () => {
      await db.query(`DELETE FROM "User" WHERE id = $1`, [id]);
      await db.end();
    },
  };
}

async function sessionCookies(browser, email, password) {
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

async function openHealthPage(browser, { width, locale, petId, cookies }) {
  const context = await browser.newContext({
    viewport: { width, height: 667 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return route.abort();
    if (/^\/api\/(bookings|stripe)(\/|$)/.test(url.pathname)) return route.abort();
    return route.continue();
  });
  await context.addInitScript((lang) => {
    localStorage.setItem("la-patte-doree-language", lang);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
  }, locale);
  await context.addCookies([{ name: "site-locale", value: locale, url: baseUrl }, ...cookies]);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/pets/${petId}/health`, { waitUntil: "networkidle" });
  await page.waitForFunction((lang) => document.documentElement.lang === lang && document.querySelector("main h1"), locale, { timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return { context, page };
}

// Traduction du DOM et animations terminées : plus aucune modification pendant 500 ms.
function settle(page) {
  return page.evaluate(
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
        observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
        setTimeout(done, 8000);
      }),
  );
}

function measureTabs(page) {
  return page.evaluate(() => {
    const buttons = [...document.querySelectorAll("main .grid-cols-3 > button")];
    return {
      scrollWidth: document.documentElement.scrollWidth,
      tabs: buttons.map((button) => ({
        text: button.innerText.replace(/\s+/g, " ").trim(),
        scrollWidth: button.scrollWidth,
        clientWidth: button.clientWidth,
        right: Math.round(button.getBoundingClientRect().right),
      })),
    };
  });
}

const failures = [];
const report = [];
let data = null;
let server = null;
let browser = null;

try {
  data = await createTestData();
  if (!externalBaseUrl) server = await startServer();
  browser = await chromium.launch({ executablePath: chromiumPath() });
  const cookies = await sessionCookies(browser, data.email, data.password);
  if (!cookies) throw new Error("Connexion du compte client fictif impossible.");
  if (captureDir) fs.mkdirSync(captureDir, { recursive: true });

  for (const locale of LOCALES) {
    for (const [animal, petId] of Object.entries(data.pets)) {
      for (const width of WIDTHS) {
        const { context, page } = await openHealthPage(browser, { width, locale, petId, cookies });
        for (const [index, tab] of TABS.entries()) {
          if (index > 0) {
            await page.locator("main .grid-cols-3 > button").nth(index).click();
            await settle(page);
          }
          const label = `${locale} ${animal} ${tab} ${width} px`;
          const measures = await measureTabs(page);
          const scan = await scanPage(page, width);
          const spills = scan.spills.filter((item) => !item.known);
          const shortCuts = scan.shortCuts.filter((cut) => !cut.known);
          const cutTabs = measures.tabs.filter((item) => item.scrollWidth > item.clientWidth || item.right > width);
          const text = await page.evaluate(() => document.querySelector("main").innerText);
          const refused = [...REFUSED, ...(locale === "fr" ? [] : REFUSED_OUTSIDE_FRENCH)].filter((pattern) => pattern.test(text));
          const ok = measures.scrollWidth <= width && !scan.overflow && !spills.length && !shortCuts.length && !cutTabs.length && measures.tabs.length === 3 && !refused.length;
          const tabsText = measures.tabs.map((item) => `${item.text} ${item.clientWidth}/${item.scrollWidth}`).join(" | ");
          console.log(`${ok ? "OK  " : "FAIL"} ${label}  scrollWidth ${measures.scrollWidth}  onglets : ${tabsText}`);
          if (measures.scrollWidth > width || scan.overflow) {
            failures.push(`${label} : scrollWidth ${measures.scrollWidth}, dépasse de ${scan.overflow} px`);
            for (const item of scan.offenders) console.log(`       ${item.right} px  ${item.what}  « ${item.text} »`);
          }
          if (measures.tabs.length !== 3) failures.push(`${label} : ${measures.tabs.length} onglets trouvés`);
          for (const item of cutTabs) failures.push(`${label} : onglet « ${item.text} » coupé (${item.clientWidth}/${item.scrollWidth} px, bord ${item.right} px)`);
          for (const item of spills) failures.push(`${label} : texte hors de son cadre « ${item.text} »`);
          for (const cut of shortCuts) failures.push(`${label} : mot coupé « ${cut.at} »`);
          for (const pattern of refused) failures.push(`${label} : texte refusé ${pattern}`);
          if (captureDir && CAPTURE_WIDTHS.includes(width)) {
            const name = `sante-${animal}-${tab}-${locale}-${width}-${captureSuffix}.png`;
            await page.screenshot({ path: path.join(captureDir, name), fullPage: true });
            report.push({ capture: name, scrollWidth: measures.scrollWidth, tabs: measures.tabs, text });
          }
        }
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
  if (data) {
    await data.remove();
    console.log("Compte client fictif et animaux supprimés.");
  }
}

if (captureDir) {
  fs.writeFileSync(path.join(captureDir, `releve-${captureSuffix}.json`), `${JSON.stringify(report, null, 2)}\n`);
}

const total = LOCALES.length * 2 * WIDTHS.length * TABS.length;
console.log(`\n${total} mesures (${LOCALES.length} langues, 2 animaux, ${TABS.length} onglets, ${WIDTHS.length} largeurs).`);
if (failures.length > 0) {
  console.error(`\n${failures.length} défaut(s) :\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("Carnet de santé dans l'écran, onglets entiers.");
