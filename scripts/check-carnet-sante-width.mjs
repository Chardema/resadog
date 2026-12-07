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
//   morceau, « Dr. Dr », « kilos », tiret long, français restant hors du français) ;
// - libellé et valeur (Identification, derniers vaccins, titre et bouton,
//   texte d'un vaccin et sa poubelle) : 12 px au moins entre les deux textes
//   sur une même ligne ;
// - poubelle des vaccins : cible de 44 × 44 px au moins, nom accessible ;
// - âge : 3 lignes au plus sous 375 px, 2 à partir de 375 px, aucun chiffre
//   seul sur sa ligne ; libellés des tuiles collés au bas, alignés ;
// - contraste d'au moins 4,5:1 (couleur calculée sur le fond réel) pour les
//   sous-lignes des alertes et les libellés 12 px des tuiles ;
// - onglet médical en mode édition (sans enregistrer) : placeholders traduits ;
//   boîte de confirmation de suppression (refusée, rien n'est supprimé) dans
//   la langue de la page.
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
// et /api/stripe aussi, et toute écriture vers /api/pets (le mode édition
// n'est jamais enregistré, la suppression d'un vaccin est refusée).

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
  /Electronic chip/, /Reminder date/, /historial medico/, /Elektronische Chipnummer/,
];
// Placeholders de l'onglet médical et boîte de confirmation, par langue.
const FRENCH_PLACEHOLDERS = ["Poulet, acariens...", "Antiparasitaire mensuel..."];
const CONFIRM_TEXT = {
  fr: "Supprimer ce vaccin ?",
  de: "Diese Impfung löschen?",
  en: "Delete this vaccine?",
  es: "¿Eliminar esta vacuna?",
};
const MIN_GAP = 12;
const MIN_TARGET = 44;
const MIN_CONTRAST = 4.5;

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
    if (/^\/api\/pets(\/|$)/.test(url.pathname) && route.request().method() !== "GET") return route.abort();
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

// Mise en page de l'onglet affiché : écarts libellé / valeur, poubelle,
// lignes de l'âge, libellés des tuiles, contrastes.
function measureLayout(page) {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    const textRects = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
    };
    const short = (element) => element.innerText.replace(/\s+/g, " ").trim().slice(0, 40);
    // Plus petit écart horizontal entre deux textes posés sur une même ligne
    // (null : la valeur est passée à la ligne).
    const textGap = (first, second) => {
      let gap = null;
      for (const a of textRects(first)) {
        for (const b of textRects(second)) {
          const sameLine = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
          if (sameLine) gap = Math.min(gap ?? Infinity, Math.round(b.left - a.right));
        }
      }
      return gap;
    };
    const pairs = [
      ...[...main.querySelectorAll('[class*="grid-cols-[auto_1fr]"]')].map((row) => [row.children[0], row.children[1]]),
      ...[...main.querySelectorAll(".border-b.border-gray-50")].map((row) => [row.children[0], row.children[1]]),
      ...[...main.querySelectorAll(".flex-wrap.justify-between:not(.border-b)")].map((row) => [row.children[0], row.children[1]]),
    ].map(([first, second]) => ({ label: short(first), value: short(second), gap: textGap(first, second) }));

    const trash = [...main.querySelectorAll("button[aria-label]")].map((button) => {
      // Cible : la boîte du bouton ; écart : du texte à l'icône visible.
      const box = button.getBoundingClientRect();
      const icon = textRects(button)[0];
      const text = button.parentElement.children[0];
      const right = Math.max(...textRects(text).map((rect) => rect.right));
      return { name: button.getAttribute("aria-label"), width: Math.round(box.width), height: Math.round(box.height), gap: Math.round(icon.left - right) };
    });

    // Lignes de l'âge, reconstituées caractère par caractère.
    const tiles = [...main.querySelectorAll(".grid-cols-2 > div")].filter((tile) => tile.children.length === 3);
    let age = null;
    const ageValue = tiles[1]?.querySelector("p.text-lg");
    if (ageValue) {
      const node = ageValue.firstChild;
      const lines = [];
      let top = null;
      for (let index = 0; index < node.length; index += 1) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        if (top === null || rect.top > top + 4) {
          lines.push("");
          top = rect.top;
        }
        lines[lines.length - 1] += node.data[index];
      }
      const style = getComputedStyle(ageValue);
      age = { text: node.data, lines: lines.map((line) => line.trim()), fontSize: style.fontSize, fontWeight: style.fontWeight };
    }
    const labels = tiles.map((tile) => {
      const label = tile.lastElementChild;
      const tileBox = tile.getBoundingClientRect();
      const labelBox = label.getBoundingClientRect();
      return { text: short(label), top: Math.round(tileBox.top), bottom: Math.round(labelBox.bottom), fromBottom: Math.round(tileBox.bottom - labelBox.bottom) };
    });

    // Contraste : couleur calculée (canvas → sRGB) avec l'opacité des
    // ancêtres, posée sur les fonds réels empilés jusqu'au premier opaque.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const rgba = (color) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000";
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top, bottom) => top.slice(0, 3).map((value, index) => value * top[3] + bottom[index] * (1 - top[3])).concat(1);
    const luminance = ([r, g, b]) =>
      [r, g, b].map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const hex = (color) => `#${color.slice(0, 3).map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
    const contrast = (element, what) => {
      const layers = [];
      let opacity = 1;
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        opacity *= Number(style.opacity);
        const background = rgba(style.backgroundColor);
        if (background[3] > 0) layers.push(background);
        if (background[3] === 1) break;
      }
      let background = [255, 255, 255, 1];
      for (const layer of layers.reverse()) background = over(layer, background);
      const color = rgba(getComputedStyle(element).color);
      const text = over([color[0], color[1], color[2], color[3] * opacity], background);
      const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a);
      return { what, text: short(element), color: getComputedStyle(element).color, opacity, rendered: hex(text), background: hex(background), ratio: Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100 };
    };
    const contrasts = [
      ...[...main.querySelectorAll(".bg-red-50 p.text-sm, .bg-amber-50 p.text-sm")].map((element) => contrast(element, "alerte")),
      ...tiles.map((tile) => contrast(tile.lastElementChild, "tuile")),
    ];
    return { pairs, trash, age, labels, contrasts };
  });
}

// Défauts de mise en page d'un onglet.
function layoutFailures(layout, width) {
  const found = [];
  for (const pair of layout.pairs) {
    if (pair.gap !== null && pair.gap < MIN_GAP) found.push(`« ${pair.label} » et « ${pair.value} » à ${pair.gap} px`);
  }
  for (const item of layout.trash) {
    if (item.width < MIN_TARGET || item.height < MIN_TARGET) found.push(`poubelle de ${item.width} × ${item.height} px`);
    if (item.gap < MIN_GAP) found.push(`poubelle à ${item.gap} px du texte`);
    if (!item.name) found.push("poubelle sans nom accessible");
  }
  if (layout.age) {
    const maxLines = width < 375 ? 3 : 2;
    if (layout.age.lines.length > maxLines) found.push(`âge sur ${layout.age.lines.length} lignes (${layout.age.lines.join(" / ")})`);
    if (layout.age.lines.some((line) => /^\d+$/.test(line))) found.push(`chiffre seul dans l'âge (${layout.age.lines.join(" / ")})`);
    if (layout.age.fontSize !== "18px" || layout.age.fontWeight !== "700") found.push(`âge en ${layout.age.fontSize} / ${layout.age.fontWeight}`);
  }
  const rows = Map.groupBy(layout.labels, (label) => label.top);
  for (const row of rows.values()) {
    if (new Set(row.map((label) => label.bottom)).size > 1) found.push(`libellés non alignés (${row.map((label) => `${label.text} ${label.bottom}`).join(", ")})`);
  }
  for (const item of layout.contrasts) {
    if (item.ratio < MIN_CONTRAST) found.push(`contraste ${item.ratio}:1 « ${item.text} » (${item.rendered} sur ${item.background})`);
  }
  return found;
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
          const layout = await measureLayout(page);
          const layoutProblems = layoutFailures(layout, width);
          const ok = measures.scrollWidth <= width && !scan.overflow && !spills.length && !shortCuts.length && !cutTabs.length && measures.tabs.length === 3 && !refused.length && !layoutProblems.length;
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
          for (const problem of layoutProblems) {
            failures.push(`${label} : ${problem}`);
            console.log(`       ${problem}`);
          }
          if (layout.age) console.log(`       âge : ${layout.age.lines.length} ligne(s) « ${layout.age.lines.join(" / ")} »`);
          const extra = {};
          const shot = `sante-${animal}-${tab}-${locale}-${width}-${captureSuffix}.png`;
          if (captureDir && CAPTURE_WIDTHS.includes(width) && (locale !== "fr" || width === 390)) {
            await page.screenshot({ path: path.join(captureDir, shot), fullPage: true });
          }
          // Boîte de confirmation : relevée puis refusée, rien n'est supprimé.
          if (tab === "vaccins" && layout.trash.length && width === WIDTHS[0]) {
            const dialog = new Promise((resolve) =>
              page.once("dialog", async (box) => {
                await box.dismiss();
                resolve(box.message());
              }),
            );
            await page.locator("main button[aria-label]").first().click();
            extra.confirm = await dialog;
            console.log(`       confirmation : « ${extra.confirm} »`);
            if (extra.confirm !== CONFIRM_TEXT[locale]) failures.push(`${label} : confirmation « ${extra.confirm} »`);
          }
          // Mode édition de l'onglet médical (jamais enregistré) : placeholders.
          if (tab === "medical" && animal === "chat" && width === WIDTHS[0]) {
            await page.locator("main .flex-wrap.justify-between > button").click();
            await settle(page);
            extra.placeholders = await page.evaluate(() => [...document.querySelectorAll("main [placeholder]")].map((field) => field.getAttribute("placeholder")));
            console.log(`       placeholders : ${extra.placeholders.join(" | ")}`);
            const french = locale === "fr" ? [] : extra.placeholders.filter((value) => FRENCH_PLACEHOLDERS.includes(value));
            for (const value of french) failures.push(`${label} : placeholder non traduit « ${value} »`);
            if (captureDir && locale !== "fr" && width === 320) {
              // Champs vidés dans le navigateur seulement (jamais enregistrés) :
              // la capture montre les placeholders.
              for (const field of await page.locator('main textarea, main input[placeholder]:not([type="date"])').all()) await field.fill("");
              await settle(page);
              await page.evaluate(() => window.scrollTo(0, 0));
              await page.screenshot({ path: path.join(captureDir, `sante-chat-medical-edition-${locale}-${width}-${captureSuffix}.png`), fullPage: true });
            }
          }
          if (captureDir) report.push({ capture: CAPTURE_WIDTHS.includes(width) ? shot : null, locale, animal, tab, width, scrollWidth: measures.scrollWidth, tabs: measures.tabs, layout, ...extra, text });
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
