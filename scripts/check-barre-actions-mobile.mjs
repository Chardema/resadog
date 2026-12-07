// La barre d'actions collante des fiches animal (/pets/new, /pets/[id]/edit)
// reste entière au-dessus de la navigation du bas du mobile, et chacun de ses
// boutons reçoit le toucher en son centre, en cours de défilement comme en bas
// de page, de 320 à 390 px, en français et en allemand, client connecté.
//
// Prérequis : npm run build, une base migrée (DATABASE_URL), Chromium de Playwright.
//
// Usage : npm run check:barre-actions-mobile
//
// Le script crée un compte client fictif vérifié, sans 2FA
// (barre-actions-<aléa>@example.test), et un chien complet à son nom, dans la
// base DATABASE_URL (uniquement si elle est sur localhost), puis les supprime.
//
// Le script lance lui-même `next start` (port PORT, 3101 par défaut) puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3101 node scripts/check-barre-actions-mobile.mjs
// Chromium précis : PLAYWRIGHT_CHROMIUM_PATH=/chemin/vers/chrome
// Largeurs : WIDTHS=320,375,390,768 (768 : la navigation du bas doit être absente)
// Langues : LOCALES=fr,de
// Captures du viewport : CAPTURE_DIR=/dossier CAPTURE_SUFFIX=apres
//   → barre-<new|edit>-<langue>-<largeur>-<defilement|bas>-<suffixe>.png
// Relevé complet : REPORT_JSON=/chemin/releve.json
// Toute requête hors localhost est bloquée ; les écritures vers /api/pets,
// /api/bookings et /api/stripe reçoivent une réponse 200 factice.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT) || 3101;
const WIDTHS = (process.env.WIDTHS || "320,375,390").split(",").map(Number);
const LOCALES = (process.env.LOCALES || "fr,de").split(",");
// Hauteurs d'écran courantes pour chaque largeur.
const HEIGHTS = { 320: 568, 360: 640, 375: 667, 390: 844, 768: 1024 };
const MIN_GAP = 4;
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const captureDir = process.env.CAPTURE_DIR;
const captureSuffix = process.env.CAPTURE_SUFFIX || "apres";
const reportPath = process.env.REPORT_JSON;
const WRITE_ROUTES = /\/api\/(pets|bookings|stripe)(\/|\?|$)/;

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

// Client et chien fictifs, créés dans une base locale seulement ; renvoie leur suppression.
async function createTestData() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL manquant.");
  const host = new URL(databaseUrl).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    throw new Error(`Données fictives refusées : la base ${host} n'est pas locale.`);
  }
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const id = `barre-actions-${crypto.randomUUID()}`;
  const email = `${id}@example.test`;
  const password = crypto.randomBytes(18).toString("base64url");
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
     VALUES ($1, $2, now(), 'Client fictif', 'CLIENT', $3, now())`,
    [id, email, await bcrypt.hash(password, 10)],
  );
  const petId = `${id}-chien`;
  await db.query(
    `INSERT INTO "Pet" (id, name, species, breed, "birthDate", weight, gender, "spayedNeutered",
       "medicalInfo", medications, "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact",
       "ownerId", "updatedAt")
     VALUES ($1, 'Rex', 'DOG', 'Labrador', '2020-05-01', 28, 'MALE', true,
       'Aucune', 'Aucun', 'Calme', 'Deux repas', 'Clinique fictive', 'Contact fictif', $2, now())`,
    [petId, id],
  );
  return {
    email,
    password,
    petId,
    remove: async () => {
      await db.query(`DELETE FROM "User" WHERE id = $1`, [id]);
      await db.end();
    },
  };
}

const failures = [];
function check(condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} ${message}${details ? ` (${details})` : ""}`);
  if (!condition) failures.push(message);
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

async function openForm(browser, width, locale, url, cookies) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHTS[width] ?? 667 },
    deviceScaleFactor: 2,
    isMobile: width < 768,
    hasTouch: width < 768,
    locale: `${locale}-${locale.toUpperCase()}`,
  });
  const writes = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    const { hostname, pathname } = new URL(request.url());
    if (hostname !== "localhost" && hostname !== "127.0.0.1") return route.abort();
    if (request.method() !== "GET" && request.method() !== "HEAD" && WRITE_ROUTES.test(pathname)) {
      writes.push(`${request.method()} ${pathname}`);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pet: { id: "factice" } }) });
    }
    return route.continue();
  });
  // Langue choisie (même mécanisme que le sélecteur), bannière cookies écartée.
  await context.addInitScript((lang) => {
    localStorage.setItem("la-patte-doree-language", lang);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
  }, locale);
  await context.addCookies(cookies);
  const page = await context.newPage();
  await page.goto(`${baseUrl}${url}`, { waitUntil: "networkidle" });
  await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 15_000 });
  await page.waitForSelector("main form > div:last-child button[type=submit]", { timeout: 15_000 });
  if (width < 768) await page.waitForSelector("nav.fixed.bottom-0", { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  // Traduction du DOM terminée : plus aucune modification pendant 500 ms.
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
  return { context, page, writes };
}

// « defilement » : milieu du formulaire au milieu de l'écran ; « bas » : fin de page.
async function scrollTo(page, position) {
  await page.evaluate((where) => {
    const form = document.querySelector("main form");
    const { top, bottom } = form.getBoundingClientRect();
    const y = where === "bas"
      ? document.scrollingElement.scrollHeight
      : window.scrollY + (top + bottom) / 2 - window.innerHeight / 2;
    window.scrollTo({ top: y, behavior: "instant" });
  }, position);
  await page.waitForTimeout(150);
}

function measure(page) {
  return page.evaluate(() => {
    const rect = (element) => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const round = (value) => Math.round(value * 10) / 10;
    const roundRect = (r) => r && Object.fromEntries(Object.entries(r).map(([key, value]) => [key, round(value)]));
    const intersection = (a, b) =>
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
      * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const bar = document.querySelector("main form > div:last-child");
    const nav = [...document.querySelectorAll("nav.fixed.bottom-0")].find((element) => element.getBoundingClientRect().height > 0);
    const navRect = nav ? rect(nav) : null;
    const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const label = (element) => element.getAttribute("aria-label")
      || `${element.tagName.toLowerCase()}.${String(element.className).split(" ").slice(0, 4).join(".")}`;
    // Éléments fixes visibles hors de la barre (navigation, sélecteur de langue, bouton de signalement…).
    const fixedElements = [...document.body.querySelectorAll("*")].filter((element) => {
      if (getComputedStyle(element).position !== "fixed" || element.contains(bar)) return false;
      const { width, height } = element.getBoundingClientRect();
      return width > 0 && height > 0 && getComputedStyle(element).visibility !== "hidden";
    });
    const barRect = rect(bar);
    const stickyBottom = parseFloat(getComputedStyle(bar).bottom);
    const buttons = [...bar.querySelectorAll("button")].map((button) => {
      const r = rect(button);
      const area = r.width * r.height;
      const underNav = navRect ? intersection(r, navRect) : 0;
      const overlays = fixedElements
        .map((element) => ({ element, px: intersection(r, rect(element)) }))
        .filter(({ px }) => px > 0)
        .map(({ element, px }) => ({ label: label(element), px: Math.round(px), percent: round((px / area) * 100) }));
      const offScreen = area - intersection(r, viewport);
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = y >= 0 && y < window.innerHeight ? document.elementFromPoint(x, y) : null;
      const hitTarget = !hit ? "hors écran"
        : button.contains(hit) ? "bouton"
        : nav?.contains(hit) ? "navigation"
        : label(fixedElements.find((element) => element.contains(hit)) ?? hit);
      return {
        text: button.textContent.trim(),
        type: button.type,
        rect: roundRect(r),
        coveredByNavPx: Math.round(underNav),
        coveredByNavPercent: round((underNav / area) * 100),
        coveredBy: overlays,
        coveredPercent: round(Math.min(100, overlays.reduce((sum, overlay) => sum + overlay.percent, 0))),
        offScreenPercent: round((offScreen / area) * 100),
        centerHit: hitTarget,
      };
    });
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scrollY: Math.round(window.scrollY),
      maxScrollY: Math.round(document.scrollingElement.scrollHeight - window.innerHeight),
      barClass: bar.className,
      barRect: roundRect(barRect),
      barStuck: Math.abs(barRect.bottom - (window.innerHeight - stickyBottom)) < 1,
      stickyBottomPx: round(stickyBottom),
      nav: navRect ? roundRect(navRect) : null,
      gapAboveNav: navRect ? round(navRect.top - barRect.bottom) : null,
      buttons,
    };
  });
}

// Clic Playwright sans force sur chaque bouton, en essai (vérifie que le bouton
// reçoit le clic ; Playwright fait défiler la page s'il est recouvert, ce qui
// est relevé), puis vrai clic sur le bouton d'envoi (écriture interceptée).
async function tryClicks(page, writes) {
  const results = [];
  const buttons = page.locator("main form > div:last-child button");
  const count = await buttons.count();
  const start = await page.evaluate(() => window.scrollY);
  const restore = () => page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), start);
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const submit = (await button.getAttribute("type")) === "submit";
    await restore();
    const before = await scrollY();
    let error = null;
    try {
      await button.click({ timeout: 3000, trial: true });
    } catch (caught) {
      error = caught.message.split("\n").find((line) => /intercepts pointer events/.test(line))?.trim() || caught.message.split("\n")[0];
    }
    const result = { type: submit ? "submit" : "button", clicked: !error, scrolledByPlaywright: (await scrollY()) - before, error };
    if (submit) {
      await restore();
      const writesBefore = writes.length;
      try {
        await button.click({ timeout: 3000 });
        result.realClick = true;
      } catch {
        result.realClick = false;
      }
      await page.waitForTimeout(400);
      result.interceptedWrites = writes.slice(writesBefore);
    }
    results.push(result);
  }
  return results;
}

// Verdict au toucher : le centre du bouton reçoit-il le doigt, sans défilement ?
function verdict(m) {
  return m.buttons.map((button) => {
    if (button.centerHit !== "bouton") return "masqué, non cliquable";
    if (button.coveredBy.length > 0 || button.offScreenPercent > 0) return "partiellement masqué mais cliquable";
    return "cliquable";
  });
}

const rows = [];
const report = [];
let testData = null;
let server = null;
let browser = null;

try {
  testData = await createTestData();
  if (!externalBaseUrl) server = await startServer();
  browser = await chromium.launch({ executablePath: chromiumPath() });
  const cookies = await sessionCookies(browser, testData);
  check(Boolean(cookies), "connexion du compte client de test");
  if (!cookies) throw new Error("connexion impossible");
  if (captureDir) fs.mkdirSync(captureDir, { recursive: true });

  const pages = [
    { name: "new", url: "/pets/new" },
    { name: "edit", url: `/pets/${testData.petId}/edit` },
  ];
  for (const target of pages) {
    for (const locale of LOCALES) {
      for (const width of WIDTHS) {
        for (const position of ["defilement", "bas"]) {
          const { context, page, writes } = await openForm(browser, width, locale, target.url, cookies);
          await scrollTo(page, position);
          const m = await measure(page);
          if (captureDir) {
            await page.screenshot({ path: path.join(captureDir, `barre-${target.name}-${locale}-${width}-${position}-${captureSuffix}.png`) });
          }
          const clicks = await tryClicks(page, writes);
          const states = verdict(m);
          report.push({ page: target.name, locale, width, position, ...m, clicks, verdicts: states });
          const prefix = `${target.name} ${locale.toUpperCase()} ${width} px ${position}`;
          m.buttons.forEach((button, index) => {
            rows.push({
              page: target.name, locale, width, position, bouton: button.text,
              haut: button.rect.top, bas: button.rect.bottom, nav: m.nav?.top ?? "-",
              "sous nav": `${button.coveredByNavPx} px (${button.coveredByNavPercent} %)`,
              recouvert: button.coveredBy.map((overlay) => `${overlay.label} ${overlay.percent} %`).join(", ") || "-",
              centre: button.centerHit, clic: clicks[index]?.clicked ? (clicks[index].scrolledByPlaywright ? `oui après défilement ${clicks[index].scrolledByPlaywright} px` : "oui") : clicks[index] ? "non" : "-",
              envoi: clicks[index]?.interceptedWrites?.join(" ") || "-",
              verdict: states[index],
            });
          });
          if (width < 768) {
            check(Boolean(m.nav), `${prefix} : navigation du bas présente`);
            check(m.nav && m.barRect.bottom <= m.nav.top - MIN_GAP,
              `${prefix} : barre d'actions au-dessus de la navigation (≥ ${MIN_GAP} px)`,
              m.nav ? `barre ${m.barRect.bottom}, navigation ${m.nav.top}` : "");
          } else {
            check(!m.nav, `${prefix} : pas de navigation du bas`);
          }
          if (position === "defilement") check(m.barStuck, `${prefix} : barre collée en bas de l'écran`, `bottom ${m.stickyBottomPx} px`);
          m.buttons.forEach((button, index) => {
            check(button.coveredBy.length === 0 && button.offScreenPercent === 0,
              `${prefix} : « ${button.text} » entier à l'écran, rien par-dessus`,
              button.coveredBy.map((overlay) => `${overlay.label} ${overlay.px} px`).join(", "));
            check(button.centerHit === "bouton", `${prefix} : centre de « ${button.text} » = le bouton`, button.centerHit);
            if (clicks[index]) {
              check(clicks[index].clicked && !clicks[index].scrolledByPlaywright,
                `${prefix} : clic sur « ${button.text} » sans défilement`, clicks[index].error ?? "");
            }
          });
          await context.close();
        }
      }
    }
  }
} finally {
  await browser?.close();
  if (server) {
    server.kill("SIGTERM");
    console.log(`Serveur next start (port ${PORT}) arrêté.`);
  }
  if (testData) {
    await testData.remove();
    console.log("Client et chien fictifs supprimés.");
  }
}

console.table(rows);
if (reportPath) {
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Relevé : ${reportPath}`);
}

if (failures.length > 0) {
  console.error(`\n${failures.length} critère(s) en échec.`);
  process.exit(1);
}
console.log("\nBarre d'actions mobile OK.");
