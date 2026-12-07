// Fiche animal sans connexion (fiche-animal-sans-connexion.md et ses écrans) :
// joue les critères 1, 2, 4, 5, 6, 7, 8, 9 et 10, et le cas « autre compte
// connecté dans le nouvel onglet », avec des comptes fictifs et une connexion
// par mot de passe.
//
// Prérequis : npm run build, une base migrée (DATABASE_URL), Chromium de Playwright.
//
// Usage : npm run check:fiche-sans-connexion
//
// Le script crée trois comptes clients fictifs vérifiés, sans 2FA
// (fiche-cnx-<a|b|c>-<aléa>@example.test), et un chien pour A et B, dans la
// base DATABASE_URL (uniquement si elle est sur localhost), puis les supprime
// avec les animaux créés pendant le contrôle.
//
// Le script lance lui-même `next start` (port PORT, 3101 par défaut) puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3101 node scripts/check-fiche-sans-connexion.mjs
// (limite de connexions par adresse IP : un serveur neuf par passage).
// Chromium précis : PLAYWRIGHT_CHROMIUM_PATH=/chemin/vers/chrome
// Captures : CAPTURE_DIR=/dossier → <cas>-<langue>-<largeur>.png et planche-fiche-connexion.png
// Relevé complet : REPORT_JSON=/chemin/releve.json
// Toute requête hors localhost est bloquée ; les écritures vers /api/bookings
// et /api/stripe reçoivent une réponse 200 factice, /api/uploadthing une
// réponse 403 factice. Les écritures vers /api/pets vont à la base locale.
//
// Non joué ici : critère 3 (Google, Apple, double authentification).

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT) || 3101;
const HEIGHTS = { 320: 568, 390: 844 };
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const captureDir = process.env.CAPTURE_DIR;
const reportPath = process.env.REPORT_JSON;
const FAKE_WRITE_ROUTES = /\/api\/(bookings|stripe)(\/|\?|$)/;
const BOOKING_DRAFT_KEY = "resadog_booking_draft_v1";

// Textes T1 à T4 de la règle, tels quels.
const TEXTS = {
  T1: {
    fr: "Connectez-vous ou créez un compte pour remplir la fiche de votre compagnon.",
    en: "Sign in or create an account to fill in your companion's profile.",
    es: "Inicie sesión o cree una cuenta para rellenar la ficha de su compañero.",
    de: "Melden Sie sich an oder erstellen Sie ein Konto, um das Profil Ihres Tieres auszufüllen.",
  },
  T2: {
    fr: "Vous n'êtes plus connecté. Votre saisie reste sur cette page, gardez-la ouverte. Connectez-vous dans un nouvel onglet, puis revenez valider ici.",
    en: "You are no longer signed in. What you typed is still on this page, so keep it open. Sign in in a new tab, then come back and submit here.",
    es: "Ya no tiene la sesión iniciada. Lo que ha escrito sigue en esta página, manténgala abierta. Inicie sesión en una pestaña nueva y vuelva aquí para validar.",
    de: "Sie sind nicht mehr angemeldet. Lassen Sie diese Seite geöffnet, dann bleiben Ihre Eingaben erhalten. Melden Sie sich in einem neuen Tab an und speichern Sie anschließend hier.",
  },
  T3: {
    fr: "Me connecter (nouvel onglet)",
    en: "Sign in (new tab)",
    es: "Iniciar sesión (pestaña nueva)",
    de: "Anmelden (neuer Tab)",
  },
  T4: {
    fr: "Impossible d'ouvrir cette fiche.",
    en: "We can't open this profile.",
    es: "No se puede abrir esta ficha.",
    de: "Dieses Profil kann nicht geöffnet werden.",
  },
  signInTitle: { fr: "Se connecter", en: "Sign in", es: "Iniciar sesión", de: "Anmelden" },
};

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

// Comptes et animaux fictifs, dans une base locale seulement ; renvoie leur suppression.
async function createTestData() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL manquant.");
  const host = new URL(databaseUrl).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    throw new Error(`Données fictives refusées : la base ${host} n'est pas locale.`);
  }
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  // Limites de connexion comptées en base : compteurs de l'adresse locale remis
  // à zéro (une douzaine de connexions par passage, limite à 20 par quart d'heure).
  const resetLoopbackLimits = () =>
    db.query(`DELETE FROM "RateLimitBucket" WHERE key = ANY($1)`, [
      ["login", "preflight"].flatMap((kind) =>
        ["::1", "127.0.0.1", "::ffff:127.0.0.1", "unknown"].map((ip) => `rate-limit:${kind}-ip:${ip}`)),
    ]);
  await resetLoopbackLimits();
  const run = crypto.randomUUID().slice(0, 8);
  const accounts = {};
  for (const key of ["a", "b", "c"]) {
    const id = `fiche-cnx-${key}-${run}`;
    const password = crypto.randomBytes(18).toString("base64url");
    await db.query(
      `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
       VALUES ($1, $2, now(), $3, 'CLIENT', $4, now())`,
      [id, `${id}@example.test`, `Client fictif ${key.toUpperCase()}`, await bcrypt.hash(password, 10)],
    );
    accounts[key] = { id, email: `${id}@example.test`, password };
  }
  for (const [key, name] of [["a", "Rex"], ["b", "Bella"]]) {
    accounts[key].petId = `${accounts[key].id}-chien`;
    await db.query(
      `INSERT INTO "Pet" (id, name, species, breed, "birthDate", weight, gender, "spayedNeutered",
         "medicalInfo", medications, "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact",
         "ownerId", "updatedAt")
       VALUES ($1, $2, 'DOG', 'Labrador', '2020-05-01', 28, 'MALE', true,
         'Aucune', 'Aucun', 'Calme', 'Deux repas', 'Clinique fictive', 'Contact fictif', $3, now())`,
      [accounts[key].petId, name, accounts[key].id],
    );
  }
  const ids = Object.values(accounts).map((account) => account.id);
  return {
    accounts,
    db,
    remove: async () => {
      await db.query(`DELETE FROM "Pet" WHERE "ownerId" = ANY($1)`, [ids]);
      await db.query(`DELETE FROM "User" WHERE id = ANY($1)`, [ids]);
      await db.query(`DELETE FROM "RateLimitBucket" WHERE key LIKE $1`, [`%fiche-cnx-_-${run}%`]);
      await resetLoopbackLimits();
      await db.end();
    },
  };
}

const failures = [];
const criteria = {};
function check(criterion, condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} [${criterion}] ${message}${details ? ` (${details})` : ""}`);
  (criteria[criterion] ??= []).push({ ok: Boolean(condition), message, details: details || undefined });
  if (!condition) failures.push(`[${criterion}] ${message}`);
}

async function sessionCookies(browser, { email, password }) {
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

// Contexte de navigateur : langue, largeur, réseau limité à localhost.
async function newContext(browser, { locale = "fr", width = 390, cookies = null } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: `${locale}-${locale.toUpperCase()}`,
  });
  const log = { petWrites: [], fakeWrites: [], blocked: [] };
  await context.route("**/*", (route) => {
    const request = route.request();
    const { hostname, pathname } = new URL(request.url());
    if (hostname !== "localhost" && hostname !== "127.0.0.1") {
      log.blocked.push(request.url());
      return route.abort();
    }
    const method = request.method();
    if (method !== "GET" && method !== "HEAD") {
      if (FAKE_WRITE_ROUTES.test(pathname)) {
        log.fakeWrites.push(`${method} ${pathname}`);
        return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      }
      if (/\/api\/pets(\/|$)/.test(pathname)) log.petWrites.push(`${method} ${pathname}`);
    }
    if (pathname.startsWith("/api/uploadthing")) {
      return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "simulé" }) });
    }
    return route.continue();
  });
  // Langue choisie (même mécanisme que le sélecteur), bannière cookies écartée.
  await context.addInitScript((lang) => {
    localStorage.setItem("la-patte-doree-language", lang);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
  }, locale);
  if (cookies) await context.addCookies(cookies);
  return { context, log };
}

async function waitForLocale(page, locale) {
  await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  // Traduction du DOM terminée : plus aucune modification pendant 400 ms.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        let timer = setTimeout(done, 400);
        const observer = new MutationObserver(() => {
          clearTimeout(timer);
          timer = setTimeout(done, 400);
        });
        function done() {
          observer.disconnect();
          resolve();
        }
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
  );
}

const FORM = "main form";
const SUBMIT = "main form > div:last-child button[type=submit]";
const NOTICE = "[data-session-lost]";

async function waitForForm(page) {
  await page.waitForSelector(SUBMIT, { timeout: 20_000 });
}

async function signInViaForm(page, { email, password }) {
  await page.waitForSelector("#email", { timeout: 15_000 });
  // Formulaire hydraté : sinon le clic recharge la page sans se connecter.
  await page.waitForFunction(() => Object.keys(document.querySelector("#email")).some((key) => key.startsWith("__reactProps")), null, { timeout: 15_000 });
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click("main form button[type=submit]");
}

async function signOutViaMenu(page) {
  await page.goto(`${baseUrl}/dashboard`, { waitUntil: "networkidle" });
  await page.locator("header[data-app-nav] button[aria-expanded]").click();
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });
}

// Valeurs du formulaire (français), dans l'ordre du DOM.
const TEXTAREAS = ["medicalInfo", "medications", "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact"];
async function fillPet(page, values) {
  const textInputs = page.locator(`${FORM} input:not([type=date]):not([type=number])`);
  if (values.species) await page.getByRole("button", { name: values.species === "CAT" ? "Chat" : "Chien", exact: true }).click();
  if (values.name !== undefined) await textInputs.nth(0).fill(values.name);
  if (values.breed !== undefined) await textInputs.nth(1).fill(values.breed);
  if (values.birthDate !== undefined) await page.locator(`${FORM} input[type=date]`).fill(values.birthDate);
  if (values.weight !== undefined) await page.locator(`${FORM} input[type=number]`).fill(values.weight);
  if (values.gender) await page.getByRole("button", { name: values.gender === "FEMALE" ? "Femelle" : "Mâle", exact: true }).click();
  if (values.spayedNeutered !== undefined) await page.getByRole("button", { name: values.spayedNeutered ? "Oui" : "Non", exact: true }).click();
  for (const [index, field] of TEXTAREAS.entries()) {
    if (values[field] !== undefined) await page.locator(`${FORM} textarea`).nth(index).fill(values[field]);
  }
}

async function readPet(page) {
  return page.evaluate((textareas) => {
    const form = document.querySelector("main form");
    const texts = [...form.querySelectorAll("input:not([type=date]):not([type=number])")];
    const active = (labels) => [...form.querySelectorAll("button")].find((button) =>
      labels.includes(button.textContent.trim()) && /border-orange-500|bg-orange-50|bg-gray-950|bg-orange-600/.test(button.className))?.textContent.trim() ?? null;
    return {
      name: texts[0]?.value,
      breed: texts[1]?.value,
      birthDate: form.querySelector("input[type=date]")?.value,
      weight: form.querySelector("input[type=number]")?.value,
      species: active(["Chien", "Chat"]),
      textareas: Object.fromEntries(textareas.map((field, index) => [field, form.querySelectorAll("textarea")[index]?.value])),
    };
  }, TEXTAREAS);
}

// Marqueurs posés sur les nœuds du formulaire : s'ils disparaissent, le
// formulaire a été démonté ou remplacé. L'indicateur de chargement est guetté.
async function watchForm(page) {
  await page.evaluate(() => {
    const form = document.querySelector("main form");
    form.__ficheMarqueur = "intact";
    form.querySelector("textarea").__ficheMarqueur = "intact";
    window.__ficheRemplacements = [];
    new MutationObserver(() => {
      if (document.querySelector("main form") !== form) window.__ficheRemplacements.push("formulaire remplacé");
      if (document.querySelector("div[role=status].min-h-screen")) window.__ficheRemplacements.push("chargement affiché");
    }).observe(document.body, { subtree: true, childList: true });
  });
}

async function formState(page) {
  return page.evaluate(() => {
    const form = document.querySelector("main form");
    return {
      formIntact: form?.__ficheMarqueur === "intact" && form.querySelector("textarea")?.__ficheMarqueur === "intact",
      replacements: [...new Set(window.__ficheRemplacements ?? [])],
      scrollY: Math.round(window.scrollY),
    };
  });
}

async function returnToTab(page) {
  await page.bringToFront();
  // Retour sur l'onglet : Chromium sans écran n'envoie pas toujours ces événements.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function pageText(page) {
  return page.evaluate(() => document.body.innerText);
}

async function countPets(db, ownerIds, name) {
  // Date de naissance relue en texte (colonne sans fuseau horaire).
  const { rows } = await db.query(
    `SELECT *, to_char("birthDate", 'YYYY-MM-DD') AS "birthDay" FROM "Pet" WHERE "ownerId" = ANY($1) AND name = $2`,
    [ownerIds, name],
  );
  return rows;
}

// Mesures d'un écran : textes, largeur, encadré T2 au-dessus de la barre.
async function measureScreen(page) {
  return page.evaluate(() => {
    const round = (value) => Math.round(value);
    const rect = (element) => {
      if (!element) return null;
      const { top, bottom, left, right } = element.getBoundingClientRect();
      return { top: round(top), bottom: round(bottom), left: round(left), right: round(right) };
    };
    const notice = document.querySelector("[data-session-lost]");
    const link = notice?.querySelector("a");
    const bar = document.querySelector("main form > div:last-child");
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      h1: document.querySelector("main h1")?.textContent.trim() ?? null,
      subtitle: document.querySelector("main h1 + p")?.textContent.trim() ?? null,
      notice: notice ? { text: notice.querySelector("p")?.textContent.trim(), rect: rect(notice) } : null,
      link: link ? {
        text: link.textContent.trim(),
        href: link.getAttribute("href"),
        target: link.getAttribute("target"),
        rel: link.getAttribute("rel"),
        rect: rect(link),
        overflow: link.scrollWidth > link.clientWidth,
      } : null,
      bar: rect(bar),
      hasForm: Boolean(document.querySelector("main form")),
      backLink: [...document.querySelectorAll("main a")].find((a) => a.getAttribute("href") === "/pets")?.textContent.trim() ?? null,
    };
  });
}

async function capture(page, name) {
  if (!captureDir) return null;
  const file = path.join(captureDir, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

const report = { baseUrl, criteria, screens: [], untestedLocally: [] };
let testData = null;
let server = null;
let browser = null;

try {
  testData = await createTestData();
  const { accounts, db } = testData;
  if (!externalBaseUrl) server = await startServer();
  browser = await chromium.launch({ executablePath: chromiumPath() });
  if (captureDir) fs.mkdirSync(captureDir, { recursive: true });
  const cookiesA = await sessionCookies(browser, accounts.a);
  check("préalable", Boolean(cookiesA), "connexion du compte A par l'API");
  if (!cookiesA) throw new Error("connexion impossible");

  // Critères 1 et 7 : /pets/new sans session, aucun champ, connexion avec T1, puis Retour.
  {
    const { context, log } = await newContext(browser);
    await context.addInitScript(() => {
      new MutationObserver(() => {
        if (location.pathname.startsWith("/pets") && document.querySelector("main form input, main form textarea")) {
          sessionStorage.setItem("fiche-champ-vu", location.pathname);
        }
      }).observe(document, { subtree: true, childList: true });
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await page.goto(`${baseUrl}/pets/new`);
    await page.waitForURL((url) => url.pathname === "/auth/signin", { timeout: 15_000 });
    await waitForLocale(page, "fr");
    const url = new URL(page.url());
    const screen = await measureScreen(page);
    check(1, url.searchParams.get("callbackUrl") === "/pets/new" && url.searchParams.get("motif") === "animal",
      "arrivée sur /auth/signin?callbackUrl=/pets/new&motif=animal", url.search);
    check(1, screen.h1 === TEXTS.signInTitle.fr && screen.subtitle === TEXTS.T1.fr, "titre « Se connecter » et T1", `${screen.h1} | ${screen.subtitle}`);
    const fieldSeen = await page.evaluate(() => sessionStorage.getItem("fiche-champ-vu"));
    check(1, !fieldSeen, "aucun champ de la fiche affiché avant la connexion", fieldSeen ?? "");
    await page.goBack();
    await page.waitForTimeout(2500);
    const afterBack = new URL(page.url());
    check(7, afterBack.pathname === "/", "Retour depuis la connexion : page précédente (/), sans nouvelle redirection", afterBack.pathname);
    await page.goForward();
    await page.waitForTimeout(1500);
    check(7, new URL(page.url()).pathname === "/auth/signin", "Avancer revient sur la connexion, sans boucle", new URL(page.url()).pathname);
    check(1, log.petWrites.length === 0, "aucune écriture vers /api/pets", log.petWrites.join(", "));
    await context.close();
  }

  // Critère 2 : /pets/new?returnTo=/booking, connexion, création, retour sur /booking avec la simulation intacte.
  {
    const { context, log } = await newContext(browser);
    const page = await context.newPage();
    const draft = {
      simCounts: { adultDog: 2, puppy: 0, adultCat: 1, kitten: 0 },
      isSimulationManual: true,
      serviceType: "DAY_CARE",
      startDate: "2027-03-10",
      endDate: "2027-03-12",
      startTime: "08:00",
      endTime: "18:00",
      visitSlots: [],
      serviceAddress: "",
      promoCode: "",
      notes: "Simulation fictive du contrôle",
      step: 1,
    };
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [BOOKING_DRAFT_KEY, JSON.stringify(draft)]);
    await page.goto(`${baseUrl}/pets/new?returnTo=/booking`);
    await page.waitForURL((url) => url.pathname === "/auth/signin", { timeout: 15_000 });
    const signinUrl = new URL(page.url());
    check(2, signinUrl.searchParams.get("callbackUrl") === "/pets/new?returnTo=/booking", "callbackUrl garde ?returnTo=/booking", signinUrl.search);
    await signInViaForm(page, accounts.a);
    await page.waitForURL((url) => url.pathname === "/pets/new", { timeout: 20_000 });
    await waitForForm(page);
    check(2, new URL(page.url()).searchParams.get("returnTo") === "/booking", "retour sur la fiche avec returnTo=/booking", page.url());
    const name = `Retour-${crypto.randomUUID().slice(0, 6)}`;
    await fillPet(page, {
      species: "DOG", name, breed: "Beagle", birthDate: "2022-02-02", weight: "12", gender: "MALE", spayedNeutered: false,
      medicalInfo: "Aucune connue", medications: "Aucun", behaviorNotes: "Joueur", feedingSchedule: "Deux repas",
      vetInfo: "Clinique fictive", emergencyContact: "Contact fictif",
    });
    await page.click(SUBMIT);
    await page.waitForURL((url) => url.pathname === "/booking", { timeout: 20_000 });
    await page.waitForTimeout(1500);
    const stored = JSON.parse(await page.evaluate((key) => sessionStorage.getItem(key), BOOKING_DRAFT_KEY) || "null");
    const same = stored && ["serviceType", "startDate", "endDate", "notes"].every((key) => stored[key] === draft[key])
      && JSON.stringify(stored.simCounts) === JSON.stringify(draft.simCounts);
    check(2, same, "« Créer le profil » ramène à /booking avec la simulation intacte", JSON.stringify(stored));
    const created = await countPets(db, [accounts.a.id], name);
    check(2, created.length === 1, "un animal créé pour le compte A", `${created.length}`);
    check(2, log.fakeWrites.length === 0, "aucune écriture vers /api/bookings ni /api/stripe", log.fakeWrites.join(", "));
    await context.close();
  }

  // Critère 4 : /pets/<id>/edit sans session, connexion, retour sur la fiche remplie.
  {
    const { context } = await newContext(browser);
    const page = await context.newPage();
    await page.goto(`${baseUrl}/pets/${accounts.a.petId}/edit`);
    await page.waitForURL((url) => url.pathname === "/auth/signin", { timeout: 15_000 });
    const signinUrl = new URL(page.url());
    check(4, signinUrl.searchParams.get("callbackUrl") === `/pets/${accounts.a.petId}/edit` && signinUrl.searchParams.get("motif") === "animal",
      "connexion avec callbackUrl de la fiche et motif=animal", signinUrl.search);
    await signInViaForm(page, accounts.a);
    await page.waitForURL((url) => url.pathname === `/pets/${accounts.a.petId}/edit`, { timeout: 20_000 });
    await waitForForm(page);
    const values = await readPet(page);
    check(4, values.name === "Rex" && values.breed === "Labrador" && values.birthDate === "2020-05-01" && values.weight === "28",
      "retour sur la fiche, champs remplis", JSON.stringify(values));
    await context.close();
  }

  // Critère 5 : fiche d'un autre compte ou inexistante : T4, aucun formulaire.
  for (const [label, petId] of [["fiche du compte B", accounts.b.petId], ["identifiant inexistant", `inexistant-${crypto.randomUUID()}`]]) {
    const { context, log } = await newContext(browser, { cookies: cookiesA });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/pets/${petId}/edit`, { waitUntil: "networkidle" });
    await page.waitForSelector("main h1", { timeout: 15_000 });
    await waitForLocale(page, "fr");
    const screen = await measureScreen(page);
    const text = await pageText(page);
    check(5, screen.h1 === TEXTS.T4.fr && !screen.hasForm, `${label} : T4, aucun formulaire`, `${screen.h1}`);
    check(5, screen.backLink === "Retour aux animaux" && !/Carnet santé|Modifier /.test(text), `${label} : « Retour aux animaux », ni « Modifier… » ni « Carnet santé »`);
    check(5, log.petWrites.length === 0, `${label} : aucune écriture`);
    await context.close();
  }

  // Critère 6 : déconnexion dans un second onglet, clic : T2, saisie intacte ;
  // reconnexion dans l'autre onglet, retour, clic : un seul animal créé avec toutes les valeurs.
  {
    const { context, log } = await newContext(browser, { cookies: cookiesA });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/pets/new`, { waitUntil: "networkidle" });
    await waitForForm(page);
    await waitForLocale(page, "fr");
    const name = `Minou-${crypto.randomUUID().slice(0, 6)}`;
    const firstHalf = { species: "CAT", name, breed: "Européen", medicalInfo: "Aucune connue", behaviorNotes: "Câlin, craint l'aspirateur" };
    const secondHalf = {
      birthDate: "2021-04-02", weight: "4.5", gender: "FEMALE", spayedNeutered: true, medications: "Aucun",
      feedingSchedule: "Croquettes matin et soir", vetInfo: "Clinique fictive des Lilas", emergencyContact: "Voisine fictive",
    };
    await fillPet(page, firstHalf);
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
    await watchForm(page);
    const before = await formState(page);

    const other = await context.newPage();
    await signOutViaMenu(other);
    await returnToTab(page);
    await page.waitForSelector(NOTICE, { timeout: 10_000 }).catch(() => null);
    const passive = await formState(page);
    check(6, Boolean(await page.$(NOTICE)), "déconnexion dans l'autre onglet : T2 apparaît sans clic");
    check(6, passive.formIntact && passive.replacements.length === 0, "formulaire ni démonté ni remplacé, pas de chargement", passive.replacements.join(", "));
    check(6, passive.scrollY === before.scrollY, "pas de défilement à la détection au retour", `${before.scrollY} → ${passive.scrollY}`);
    check(6, new URL(page.url()).pathname === "/pets/new", "aucune redirection", page.url());

    await fillPet(page, secondHalf);
    await page.click(SUBMIT);
    await page.waitForTimeout(1200);
    const afterClick = await measureScreen(page);
    const text = await pageText(page);
    const values = await readPet(page);
    check(6, afterClick.notice?.text === TEXTS.T2.fr && afterClick.link?.text === TEXTS.T3.fr, "clic sans session : T2 et T3");
    check(6, !/Profil incomplet|Non authentifié/.test(text), "ni « Profil incomplet » ni « Non authentifié »");
    check(6, log.petWrites.length === 0, "rien n'est envoyé sans session", log.petWrites.join(", "));
    check(6, values.name === name && values.breed === "Européen" && values.species === "Chat" && values.birthDate === "2021-04-02"
      && values.textareas.behaviorNotes === firstHalf.behaviorNotes && values.textareas.emergencyContact === secondHalf.emergencyContact,
      "saisie intacte après le clic", JSON.stringify(values));
    check(6, afterClick.notice && afterClick.notice.rect.top >= 0 && afterClick.notice.rect.bottom <= afterClick.bar.top,
      "T2 amené à l'écran, au-dessus de la barre d'actions", JSON.stringify({ notice: afterClick.notice?.rect, bar: afterClick.bar }));
    check(6, afterClick.link?.href === "/auth/signin" && afterClick.link?.target === "_blank" && afterClick.link?.rel === "noopener",
      "T3 : /auth/signin sans callbackUrl, nouvel onglet", JSON.stringify(afterClick.link));

    await other.goto(`${baseUrl}/auth/signin`, { waitUntil: "networkidle" });
    await signInViaForm(other, accounts.a);
    await other.waitForURL((url) => url.pathname === "/dashboard", { timeout: 20_000 });
    await returnToTab(page);
    await page.waitForSelector(NOTICE, { state: "detached", timeout: 10_000 }).catch(() => null);
    check(6, !(await page.$(NOTICE)), "reconnexion : T2 disparaît au retour sur l'onglet");
    check(6, log.petWrites.length === 0, "rien n'est envoyé tout seul au retour");
    const kept = await formState(page);
    check(6, kept.formIntact && kept.replacements.length === 0, "formulaire toujours le même après la reconnexion", kept.replacements.join(", "));
    await page.click(SUBMIT);
    await page.waitForURL((url) => url.pathname === "/pets", { timeout: 20_000 });
    const rows = await countPets(db, [accounts.a.id, accounts.b.id, accounts.c.id], name);
    const pet = rows[0];
    check(6, rows.length === 1 && log.petWrites.length === 1, "un seul animal créé, un seul envoi", `${rows.length} en base, envois : ${log.petWrites.join(", ")}`);
    check(6, pet && pet.ownerId === accounts.a.id && pet.species === "CAT" && pet.breed === "Européen" && pet.gender === "FEMALE"
      && pet.spayedNeutered === true && Number(pet.weight) === 4.5 && pet.birthDay === "2021-04-02"
      && pet.medicalInfo === firstHalf.medicalInfo && pet.behaviorNotes === firstHalf.behaviorNotes && pet.medications === secondHalf.medications
      && pet.feedingSchedule === secondHalf.feedingSchedule && pet.vetInfo === secondHalf.vetInfo && pet.emergencyContact === secondHalf.emergencyContact,
      "toutes les valeurs enregistrées, au nom du compte A", pet ? JSON.stringify({ ...pet, createdAt: undefined, updatedAt: undefined, birthDate: undefined }) : "");
    await context.close();
  }

  // Autre compte connecté dans le nouvel onglet : rien n'est envoyé, T2, saisie gardée.
  {
    const { context, log } = await newContext(browser, { cookies: cookiesA });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/pets/new`, { waitUntil: "networkidle" });
    await waitForForm(page);
    await waitForLocale(page, "fr");
    const name = `Autre-${crypto.randomUUID().slice(0, 6)}`;
    await fillPet(page, {
      species: "DOG", name, breed: "Caniche", birthDate: "2019-09-09", weight: "7", gender: "MALE", spayedNeutered: true,
      medicalInfo: "Aucune connue", medications: "Aucun", behaviorNotes: "Calme", feedingSchedule: "Un repas",
      vetInfo: "Clinique fictive", emergencyContact: "Contact fictif",
    });
    await watchForm(page);
    const other = await context.newPage();
    await signOutViaMenu(other);
    await other.goto(`${baseUrl}/auth/signin`, { waitUntil: "networkidle" });
    await signInViaForm(other, accounts.b);
    await other.waitForURL((url) => url.pathname === "/dashboard", { timeout: 20_000 });
    await returnToTab(page);
    await page.waitForSelector(NOTICE, { timeout: 10_000 }).catch(() => null);
    check("autre compte", Boolean(await page.$(NOTICE)), "compte B connecté dans l'autre onglet : T2 au retour");
    await page.click(SUBMIT);
    await page.waitForTimeout(1500);
    const values = await readPet(page);
    const text = await pageText(page);
    check("autre compte", log.petWrites.length === 0, "clic : rien n'est envoyé sous le compte B", log.petWrites.join(", "));
    check("autre compte", Boolean(await page.$(NOTICE)) && !/Profil incomplet|Non authentifié/.test(text), "clic : T2 seul");
    check("autre compte", values.name === name && values.breed === "Caniche", "saisie gardée à l'écran");
    check("autre compte", (await countPets(db, [accounts.a.id, accounts.b.id], name)).length === 0, "aucun animal créé en base");

    // Modification : même refus.
    const edit = await context.newPage();
    await edit.goto(`${baseUrl}/pets/${accounts.b.petId}/edit`, { waitUntil: "networkidle" });
    await waitForForm(edit);
    await edit.locator(`${FORM} input`).first().fill("Bella modifiée");
    await watchForm(edit);
    await signOutViaMenu(other);
    await other.goto(`${baseUrl}/auth/signin`, { waitUntil: "networkidle" });
    await signInViaForm(other, accounts.a);
    await other.waitForURL((url) => url.pathname === "/dashboard", { timeout: 20_000 });
    await returnToTab(edit);
    await edit.click(SUBMIT);
    await edit.waitForTimeout(1500);
    const { rows: bella } = await db.query(`SELECT name FROM "Pet" WHERE id = $1`, [accounts.b.petId]);
    check("autre compte", Boolean(await edit.$(NOTICE)) && !log.petWrites.some((write) => write.startsWith("PUT")),
      "modification (fiche de B, compte A connecté ensuite) : T2, aucun PUT", log.petWrites.join(", "));
    check("autre compte", bella[0]?.name === "Bella", "fiche de B inchangée en base", bella[0]?.name);
    await edit.close();

    // Le compte du départ (A) est de nouveau connecté : T2 disparaît, un seul envoi, au nom de A.
    await returnToTab(page);
    await page.waitForSelector(NOTICE, { state: "detached", timeout: 10_000 }).catch(() => null);
    check("autre compte", !(await page.$(NOTICE)), "compte du départ reconnecté : T2 disparaît");
    await page.click(SUBMIT);
    await page.waitForURL((url) => url.pathname === "/pets", { timeout: 20_000 });
    const rows = await countPets(db, [accounts.a.id, accounts.b.id], name);
    check("autre compte", rows.length === 1 && rows[0].ownerId === accounts.a.id, "puis un seul animal, au nom du compte du départ",
      `${rows.length} ; ${rows[0]?.ownerId}`);
    await context.close();
  }

  // Critère 8 : client connecté, aucun passage par la connexion au chargement.
  for (const target of ["/pets/new", `/pets/${accounts.a.petId}/edit`]) {
    const { context } = await newContext(browser, { cookies: cookiesA });
    const page = await context.newPage();
    const visited = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
    });
    await page.goto(`${baseUrl}${target}`, { waitUntil: "networkidle" });
    await waitForForm(page);
    await page.waitForTimeout(1000);
    check(8, !visited.some((pathname) => pathname.startsWith("/auth")), `${target} : formulaire, jamais la connexion`, visited.join(" → "));
    await context.close();
  }

  // Critère 9 : callbackUrl externe : arrivée sur /dashboard du site.
  for (const callbackUrl of ["https://exemple.invalid/x", "//exemple.invalid/x", "/\\exemple.invalid/x", "/\\\\exemple.invalid", "javascript:alert(1)", "%2F%2Fexemple.invalid"]) {
    const { context, log } = await newContext(browser);
    const page = await context.newPage();
    await page.goto(`${baseUrl}/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`, { waitUntil: "networkidle" });
    const signupHref = await page.locator("main a[href^='/auth/signup']").getAttribute("href");
    await signInViaForm(page, accounts.c);
    await page.waitForURL((url) => url.pathname === "/dashboard", { timeout: 20_000 }).catch(() => null);
    const final = new URL(page.url());
    const shown = await page.locator("main [role=alert]").allTextContents();
    check(9, final.origin === baseUrl && final.pathname === "/dashboard" && !log.blocked.some((url) => url.includes("exemple.invalid")),
      `callbackUrl ${JSON.stringify(callbackUrl)} : /dashboard du site`, [page.url(), ...shown].join(" ; "));
    check(9, signupHref === "/auth/signup", `callbackUrl ${JSON.stringify(callbackUrl)} : « Créer un compte » sans retour externe`, signupHref);
    await context.close();
  }
  {
    const { context } = await newContext(browser, { cookies: cookiesA });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/pets/new?returnTo=${encodeURIComponent("//exemple.invalid")}`, { waitUntil: "networkidle" });
    await waitForForm(page);
    const back = await page.locator("main a").first().getAttribute("href");
    check(9, back === "/pets", "returnTo externe sur la fiche : repli /pets", back);
    await context.close();
  }

  // Critère 10 et captures : T1 à T4 dans les 4 langues ; écrans A à D à 320 et 390 px.
  const shots = [];
  const screenPlan = [
    ...["fr", "en", "es", "de"].flatMap((locale) => [{ locale, width: 390 }]),
    ...["fr", "de", "es"].flatMap((locale) => [{ locale, width: 320 }]),
  ];
  const seen = new Set();
  for (const { locale, width } of screenPlan) {
    const key = `${locale}-${width}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const capturable = ["fr", "de"].includes(locale);

    // A : chargement (lecture de la session retardée).
    if (capturable) {
      const { context } = await newContext(browser, { locale, width, cookies: cookiesA });
      let delayed = false;
      await context.route("**/api/auth/session", async (route) => {
        if (!delayed) {
          delayed = true;
          await new Promise((resolve) => setTimeout(resolve, 4000));
        }
        return route.continue();
      });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/pets/new`);
      await page.waitForSelector("div[role=status].min-h-screen", { timeout: 10_000 });
      await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 15_000 }).catch(() => null);
      const loader = await page.evaluate(() => {
        const element = document.querySelector("div[role=status].min-h-screen");
        return { label: element?.getAttribute("aria-label"), form: Boolean(document.querySelector("main form")) };
      });
      shots.push({ cas: "A", locale, width, file: await capture(page, `A-${locale}-${width}`), loader });
      report.screens.push({ cas: "A", locale, width, ...loader });
      check(10, !loader.form, `A ${locale.toUpperCase()} ${width} : chargement seul, sans formulaire`, loader.label);
      await context.close();
    }

    // B : connexion avec motif=animal.
    if (capturable || width === 390) {
      const { context } = await newContext(browser, { locale, width });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/auth/signin?callbackUrl=%2Fpets%2Fnew&motif=animal`, { waitUntil: "networkidle" });
      await waitForLocale(page, locale);
      const screen = await measureScreen(page);
      report.screens.push({ cas: "B", locale, width, ...screen });
      check(10, screen.h1 === TEXTS.signInTitle[locale] && screen.subtitle === TEXTS.T1[locale], `B ${locale.toUpperCase()} ${width} : titre et T1`, `${screen.h1} | ${screen.subtitle}`);
      check(10, screen.scrollWidth <= width, `B ${locale.toUpperCase()} ${width} : pas de débordement`, `scrollWidth ${screen.scrollWidth}`);
      if (capturable) shots.push({ cas: "B", locale, width, file: await capture(page, `B-${locale}-${width}`) });
      await context.close();
    }

    // C : session perdue, clic sur « Créer le profil ».
    {
      const { context, log } = await newContext(browser, { locale, width, cookies: cookiesA });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/pets/new`, { waitUntil: "networkidle" });
      await waitForForm(page);
      await waitForLocale(page, locale);
      // Champs obligatoires du navigateur remplis, sexe et stérilisation non
      // choisis : profil incomplet, T2 doit passer avant « Profil incomplet ».
      await fillPet(page, {
        name: "Rex", breed: "Labrador", birthDate: "2020-05-01", weight: "28", medicalInfo: "Aucune connue",
        medications: "Aucun", behaviorNotes: "Calme", feedingSchedule: "Deux repas", vetInfo: "Clinique fictive", emergencyContact: "Contact fictif",
      });
      await context.clearCookies();
      await page.click(SUBMIT);
      await page.waitForSelector(NOTICE, { timeout: 10_000 });
      await page.waitForTimeout(1200);
      await waitForLocale(page, locale);
      const screen = await measureScreen(page);
      report.screens.push({ cas: "C", locale, width, ...screen });
      const whole = screen.notice && screen.notice.rect.top >= 0 && screen.notice.rect.bottom <= screen.bar.top
        && screen.link.rect.bottom <= screen.bar.top;
      check(10, screen.notice?.text === TEXTS.T2[locale] && screen.link?.text === TEXTS.T3[locale], `C ${locale.toUpperCase()} ${width} : T2 et T3`);
      check(10, whole, `C ${locale.toUpperCase()} ${width} : T2 et T3 entiers au-dessus de la barre d'actions`,
        JSON.stringify({ encadre: screen.notice?.rect, lien: screen.link?.rect, barre: screen.bar }));
      check(10, screen.scrollWidth <= width && !screen.link?.overflow, `C ${locale.toUpperCase()} ${width} : pas de débordement`, `scrollWidth ${screen.scrollWidth}`);
      check(10, log.petWrites.length === 0, `C ${locale.toUpperCase()} ${width} : rien n'est envoyé`);
      check("session avant profil incomplet", !(await page.$("div[role=alert].bg-red-50")),
        `C ${locale.toUpperCase()} ${width} : profil incomplet sans session, T2 seul (pas « Profil incomplet »)`);
      if (capturable || locale === "es") shots.push({ cas: "C", locale, width, file: await capture(page, `C-${locale}-${width}`) });
      await context.close();
    }

    // D : fiche impossible à ouvrir.
    if (capturable || width === 390) {
      const { context } = await newContext(browser, { locale, width, cookies: cookiesA });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/pets/inexistant-${crypto.randomUUID()}/edit`, { waitUntil: "networkidle" });
      await page.waitForSelector("main h1", { timeout: 15_000 });
      await waitForLocale(page, locale);
      const screen = await measureScreen(page);
      report.screens.push({ cas: "D", locale, width, ...screen });
      check(10, screen.h1 === TEXTS.T4[locale] && !screen.hasForm, `D ${locale.toUpperCase()} ${width} : T4, sans formulaire`, screen.h1);
      check(10, screen.scrollWidth <= width, `D ${locale.toUpperCase()} ${width} : pas de débordement`, `scrollWidth ${screen.scrollWidth}`);
      if (capturable) shots.push({ cas: "D", locale, width, file: await capture(page, `D-${locale}-${width}`) });
      await context.close();
    }
  }

  // Planche des captures.
  if (captureDir && shots.some((shot) => shot.file)) {
    const context = await browser.newContext({ viewport: { width: 1800, height: 1000 } });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    const order = ["A", "B", "C", "D"];
    const cells = shots
      .filter((shot) => shot.file)
      .sort((a, b) => order.indexOf(a.cas) - order.indexOf(b.cas) || a.locale.localeCompare(b.locale) || a.width - b.width)
      .map((shot) => `<figure><img src="data:image/png;base64,${fs.readFileSync(shot.file).toString("base64")}" style="width:${shot.width}px"><figcaption>${shot.cas} · ${shot.locale.toUpperCase()} · ${shot.width}</figcaption></figure>`)
      .join("");
    await page.setContent(`<style>body{margin:16px;font:14px system-ui;display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}figure{margin:0}img{display:block;border:1px solid #ccc}figcaption{text-align:center;padding:4px}</style>${cells}`);
    await page.screenshot({ path: path.join(captureDir, "planche-fiche-connexion.png"), fullPage: true });
    await context.close();
  }

  report.untestedLocally.push(
    "Critère 3 : connexion Google ou Apple (fournisseurs externes, bloqués hors localhost) et double authentification (compte avec 2FA non créé par ce contrôle).",
  );
} finally {
  await browser?.close();
  if (server) {
    server.kill("SIGTERM");
    console.log(`Serveur next start (port ${PORT}) arrêté.`);
  }
  if (testData) {
    await testData.remove();
    console.log("Comptes et animaux fictifs supprimés.");
  }
}

const summary = Object.fromEntries(
  Object.entries(criteria).map(([criterion, results]) => [criterion, `${results.filter((result) => result.ok).length}/${results.length}`]),
);
console.table(summary);
if (reportPath) {
  fs.writeFileSync(reportPath, `${JSON.stringify({ ...report, summary }, null, 2)}\n`);
  console.log(`Relevé : ${reportPath}`);
}

if (failures.length > 0) {
  console.error(`\n${failures.length} vérification(s) en échec.`);
  process.exit(1);
}
console.log("\nFiche animal sans connexion OK.");
