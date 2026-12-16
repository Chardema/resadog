// Boutons de l'étape « Quand ? » de /booking (sans compte) pour l'hébergement,
// la garde à domicile et la garderie, en FR, EN, ES et DE.
//
// À 320 × 568 et 390 × 844, pour chaque bouton du planning (dates rapides,
// durée, horaires pratiques, heure de dépôt et de reprise) :
// - scrollWidth ≤ clientWidth ;
// - aucun « … » (text-overflow: ellipsis sur le bouton ou dans le bouton) ;
// - aucun mot coupé : chaque mot tient sur une seule ligne ;
// - le texte reste dans la boîte du bouton ;
// - cible d'au moins 44 × 44 px ;
// la page ne défile pas en largeur, et le planning a les mêmes marges que
// celui de la garderie (largeur de l'écran moins 2 × 16 px).
// Boutons de durée (« périodes de 24 h », « journées ») : nom accessible
// calculé par Chromium « 2 journées » (nombre, espace, unité), jamais
// « 2journées ».
//
// À 640, 768 et 1024 px (FR) : la carte blanche de l'étape, le cadre gris et
// la carte du planning gardent leur style (fond, bordure, coins, marges,
// ombre). Avec
// REFERENCE=fichier.json, leurs positions et tailles sont aussi comparées à un
// relevé fait avant (RECORD=fichier.json sur l'ancien build) ; la hauteur est
// comparée hors boutons de durée, seuls à changer de disposition.
//
// Usage :
//   npm run build
//   npm run check:boutons-duree
// Le script lance lui-même `next start -p 3106` (PORT=… pour un autre port)
// puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3101 npm run check:boutons-duree
// Le navigateur ne charge rien en dehors de localhost, et toute écriture vers
// /api/bookings ou /api/stripe est interceptée. CHROMIUM_PATH=… pour un autre
// Chromium que celui attendu par playwright-core.

import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT || 3106);
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const LOCAL = ["localhost", "127.0.0.1"];
if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}

export const LOCALES = ["fr", "en", "es", "de"];
const BROWSER_LOCALES = { fr: "fr-FR", en: "en-GB", es: "es-ES", de: "de-DE" };
export const SERVICES = ["BOARDING", "HOUSE_SITTING", "DAY_CARE"];
export const SMALL_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
];
export const LARGE_VIEWPORTS = [
  { width: 640, height: 900 },
  { width: 768, height: 1024 },
  { width: 1024, height: 900 },
];
// Tolérance d'arrondi des boîtes (px).
const EPSILON = 0.5;
const MIN_TARGET = 44;
// Largeur minimale d'une case du calendrier quand 7 colonnes de 44 px ne tiennent pas.
const MIN_DAY_CELL_WIDTH = 32;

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

function day(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
}

// Section du planning : repérée par ses boutons de durée (les champs de date
// n'existent plus quand le calendrier public est affiché).
const PLANNING_SECTION = "[data-no-translate] > section label + div.grid.grid-cols-3";

const DRAFTS = {
  BOARDING: { startDate: day(20), endDate: day(22), startTime: "10:00", endTime: "10:00" },
  HOUSE_SITTING: { startDate: day(20), endDate: day(21), startTime: "09:30", endTime: "19:30" },
  DAY_CARE: { startDate: day(20), endDate: day(20), startTime: "08:00", endTime: "18:00" },
};

/**
 * Ouvre l'étape « Quand ? » d'un service (simulation sans compte). Exportée
 * pour les captures ; browserLocale règle le format de l'heure du navigateur.
 */
export async function openDateStep(browser, locale, viewport, serviceType, { browserLocale } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: viewport.width < 640,
    hasTouch: viewport.width < 640,
    locale: browserLocale || BROWSER_LOCALES[locale],
  });
  // Rien hors de localhost, aucune écriture vers les réservations ni Stripe.
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!LOCAL.includes(url.hostname)) return route.abort();
    if (request.method() !== "GET" && /^\/api\/(bookings|stripe)/.test(url.pathname)) return route.abort();
    return route.continue();
  });
  await context.addInitScript(([value, draft]) => {
    localStorage.setItem("la-patte-doree-language", value);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
    document.cookie = `site-locale=${value}; path=/`;
    if (!sessionStorage.getItem("resadog_booking_draft_v1")) sessionStorage.setItem("resadog_booking_draft_v1", JSON.stringify(draft));
  }, [locale, { isSimulationManual: true, serviceType, ...DRAFTS[serviceType], visitSlots: [], step: 2 }]);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  await page.waitForSelector(PLANNING_SECTION, { timeout: 20_000 });
  // Calendrier chargé (ou repli sur les champs de date) : la mise en page est stable.
  await page.waitForSelector("[data-calendar-state]:not([data-calendar-state=loading])", { timeout: 20_000 });
  if (locale !== "fr") {
    await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 20_000 });
  }
  await page.waitForTimeout(600);
  await markPlanning(page);
  return { page, context };
}

// Repère la racine du planning, sa carte, le cadre gris et les boutons de
// durée par des attributs data-check-*, de la même façon avant et après le
// changement de classes.
function markPlanning(page) {
  return page.evaluate(() => {
    const root = [...document.querySelectorAll("div[data-no-translate]")].find((element) => element.querySelector(":scope > section label + div.grid.grid-cols-3"));
    if (!root) return;
    root.setAttribute("data-check-root", "");
    root.parentElement.setAttribute("data-check-frame", "");
    root.closest("form")?.parentElement.setAttribute("data-check-outer", "");
    const card = root.querySelector(":scope > section");
    card.setAttribute("data-check-card", "");
    for (const button of card.querySelectorAll("label + div.grid.grid-cols-3 > button")) button.setAttribute("data-check-duration", "");
  });
}

function measureSmall(page) {
  return page.evaluate(([epsilon, minTarget, minDayWidth]) => {
    const root = document.querySelector("[data-check-root]");
    const card = document.querySelector("[data-check-card]");
    const durationButtons = [...document.querySelectorAll("[data-check-duration]")];
    const width = window.innerWidth;
    const problems = [];
    if (!root || !card) return { width, problems: ["planning introuvable"], buttons: [] };
    const text = (element) => element.textContent.replace(/\s+/g, " ").trim();
    const buttons = [...root.querySelectorAll("button")].filter((button) => button.getBoundingClientRect().width > 0);
    const report = buttons.map((button) => {
      const box = button.getBoundingClientRect();
      const label = text(button);
      const entry = {
        text: label,
        duration: durationButtons.includes(button),
        width: Math.round(box.width * 10) / 10,
        height: Math.round(box.height * 10) / 10,
        scrollWidth: button.scrollWidth,
        clientWidth: button.clientWidth,
        lines: 0,
      };
      if (button.scrollWidth > button.clientWidth) problems.push(`« ${label} » : scrollWidth ${button.scrollWidth} > clientWidth ${button.clientWidth}`);
      // Cases du calendrier : à 320 px, 7 colonnes de 44 px (308 px) ne
      // tiennent pas dans les 288 px utiles du planning. On y exige 44 px de
      // haut, une case qui remplit sa colonne jusqu'à 44 px, au moins
      // minDayWidth de large (au-dessus des 24 px du critère WCAG 2.5.8) et
      // aucun chevauchement entre cases voisines (vérifié plus bas).
      const dayCell = button.closest("[role='grid'] td");
      if (dayCell) {
        const cellWidth = dayCell.getBoundingClientRect().width;
        const fillsCell = box.width >= Math.min(minTarget, cellWidth) - epsilon;
        if (box.height < minTarget - epsilon || box.width < minDayWidth - epsilon || !fillsCell) problems.push(`« ${label} » (case du calendrier) : cible ${Math.round(box.width)} × ${Math.round(box.height)}, colonne ${Math.round(cellWidth)} px`);
      } else if (box.height < minTarget - epsilon || box.width < minTarget - epsilon) problems.push(`« ${label} » : cible ${Math.round(box.width)} × ${Math.round(box.height)} < ${minTarget} px`);
      if (box.right > width + epsilon || box.left < -epsilon) problems.push(`« ${label} » sort de l'écran (${Math.round(box.left)} à ${Math.round(box.right)})`);
      for (const element of [button, ...button.querySelectorAll("*")]) {
        const style = getComputedStyle(element);
        if (style.textOverflow === "ellipsis") problems.push(`« ${label} » : text-overflow: ellipsis sur ${element.tagName.toLowerCase()}`);
      }
      if (/…/.test(label)) problems.push(`« ${label} » contient « … »`);
      const lineTops = new Set();
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const value = node.nodeValue;
        if (!value.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const textBox = range.getBoundingClientRect();
        if (textBox.width > 0 && (textBox.left < box.left - epsilon || textBox.right > box.right + epsilon)) {
          problems.push(`texte « ${value.trim()} » sort de « ${label} » (${Math.round(textBox.left)} à ${Math.round(textBox.right)}, bouton ${Math.round(box.left)} à ${Math.round(box.right)})`);
        }
        for (const rect of range.getClientRects()) if (rect.width > 0) lineTops.add(Math.round(rect.top));
        // Un mot sur une seule ligne : suite sans espace sécable (« 24 h »
        // avec insécable compte pour un mot). Coupure permise seulement après
        // le trait d'union d'un mot composé (« Demi-/journée ») ; « 24-hour »
        // et « 08:00–13:00 » restent d'un seul tenant.
        for (const match of value.matchAll(/[^ \t\n\r]+?(?:(?<=\p{L}-)|(?=[ \t\n\r]|$))/gu)) {
          const word = document.createRange();
          word.setStart(node, match.index);
          word.setEnd(node, match.index + match[0].length);
          const tops = new Set([...word.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
          if (tops.size > 1) problems.push(`« ${label} » : mot « ${match[0]} » coupé sur ${tops.size} lignes`);
        }
      }
      entry.lines = lineTops.size;
      return entry;
    });
    const dayButtons = buttons.filter((button) => button.closest("[role='grid'] td"));
    for (let i = 0; i < dayButtons.length; i++) {
      const a = dayButtons[i].getBoundingClientRect();
      for (let j = i + 1; j < dayButtons.length; j++) {
        const b = dayButtons[j].getBoundingClientRect();
        if (a.left < b.right - epsilon && b.left < a.right - epsilon && a.top < b.bottom - epsilon && b.top < a.bottom - epsilon) problems.push(`cases « ${text(dayButtons[i])} » et « ${text(dayButtons[j])} » se chevauchent`);
      }
    }
    if (durationButtons.length !== 3) problems.push(`${durationButtons.length} bouton(s) de durée au lieu de 3`);
    const cardBox = card.getBoundingClientRect();
    const htmlScrollWidth = document.documentElement.scrollWidth;
    if (htmlScrollWidth > width) problems.push(`page : scrollWidth ${htmlScrollWidth} > ${width}`);
    // Mêmes marges que la garderie : seule la marge de la page (16 px de
    // chaque côté) entoure le planning.
    const contentWidth = card.clientWidth - parseFloat(getComputedStyle(card).paddingLeft) - parseFloat(getComputedStyle(card).paddingRight);
    if (contentWidth < width - 32 - epsilon) problems.push(`carte du planning : ${contentWidth} px utiles au lieu de ${width - 32}`);
    return {
      width,
      htmlScrollWidth,
      card: { left: Math.round(cardBox.left), width: Math.round(cardBox.width), contentWidth },
      buttons: report,
      problems,
    };
  }, [EPSILON, MIN_TARGET, MIN_DAY_CELL_WIDTH]);
}

/** Nom accessible des boutons de durée calculé par Chromium (arbre d'accessibilité). */
async function durationNames(page) {
  const client = await page.context().newCDPSession(page);
  const { root } = await client.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await client.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "[data-check-duration]" });
  const names = [];
  for (const nodeId of nodeIds) {
    const { nodes } = await client.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false });
    names.push(nodes[0]?.name?.value ?? "");
  }
  await client.detach();
  return names;
}

function measureLarge(page) {
  return page.evaluate(() => {
    const card = document.querySelector("[data-check-card]");
    const frame = document.querySelector("[data-check-frame]");
    const outer = document.querySelector("[data-check-outer]");
    const durationButtons = [...document.querySelectorAll("[data-check-duration]")];
    if (!card || !frame || !outer) return null;
    const durationGrid = durationButtons[0]?.parentElement;
    const shape = (element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        left: Math.round(box.left * 10) / 10,
        top: Math.round((box.top + window.scrollY) * 10) / 10,
        width: Math.round(box.width * 10) / 10,
        height: Math.round(box.height * 10) / 10,
        style: {
          backgroundColor: style.backgroundColor,
          borderWidth: style.borderTopWidth,
          borderColor: style.borderTopColor,
          borderRadius: style.borderTopLeftRadius,
          padding: style.padding,
          boxShadow: style.boxShadow,
        },
      };
    };
    return { outer: shape(outer), frame: shape(frame), card: shape(card), durationGridHeight: durationGrid ? Math.round(durationGrid.getBoundingClientRect().height * 10) / 10 : 0 };
  });
}

// Carte blanche de l'étape, cadre gris et carte du planning à partir de
// 640 px (fond et marges intérieures de la carte blanche : comparés au relevé).
const EXPECTED_STYLE = {
  outer: { borderWidth: "1px", borderRadius: "40px" },
  frame: { borderRadius: "24px", padding: "24px" },
  card: { borderWidth: "1px", borderRadius: "16px", padding: "20px" },
};

function compareLarge(key, measured, reference) {
  const problems = [];
  for (const part of ["outer", "frame", "card"]) {
    for (const [property, value] of Object.entries(EXPECTED_STYLE[part])) {
      if (measured[part].style[property] !== value) problems.push(`${part} : ${property} ${measured[part].style[property]} au lieu de ${value}`);
    }
    if (measured[part].style.backgroundColor === "rgba(0, 0, 0, 0)") problems.push(`${part} : plus de fond`);
    if (part !== "frame" && measured[part].style.boxShadow === "none") problems.push(`${part} : plus d'ombre`);
  }
  if (reference) {
    const before = reference[key];
    if (!before) {
      problems.push(`pas de relevé de référence pour ${key}`);
    } else {
      for (const part of ["outer", "frame", "card"]) {
        for (const property of ["left", "width"]) {
          if (Math.abs(measured[part][property] - before[part][property]) > 1) problems.push(`${part} : ${property} ${measured[part][property]} au lieu de ${before[part][property]}`);
        }
        // Seuls les boutons de durée changent de hauteur au-dessus de la carte.
        const expectedHeight = before[part].height + (measured.durationGridHeight - before.durationGridHeight);
        if (Math.abs(measured[part].height - expectedHeight) > 1) problems.push(`${part} : hauteur ${measured[part].height} au lieu de ${expectedHeight} (relevé ${before[part].height}, boutons de durée ${before.durationGridHeight} → ${measured.durationGridHeight})`);
        if (Math.abs(measured[part].top - before[part].top) > 1) problems.push(`${part} : haut ${measured[part].top} au lieu de ${before[part].top}`);
        for (const [property, value] of Object.entries(before[part].style)) {
          if (measured[part].style[property] !== value) problems.push(`${part} : ${property} ${measured[part].style[property]} au lieu de ${value}`);
        }
      }
    }
  }
  return problems;
}

async function main() {
  const server = externalBaseUrl ? null : await startServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const record = process.env.RECORD;
  const reference = process.env.REFERENCE ? JSON.parse(readFileSync(process.env.REFERENCE, "utf8")) : null;
  const recorded = {};
  const report = { small: {}, large: {} };
  let failures = 0;
  let total = 0;
  let buttonCount = 0;
  try {
    for (const locale of record ? [] : ["de", "fr", "en", "es"]) {
      for (const serviceType of SERVICES) {
        for (const viewport of SMALL_VIEWPORTS) {
          total += 1;
          const { page, context } = await openDateStep(browser, locale, viewport, serviceType);
          const result = await measureSmall(page);
          const names = await durationNames(page);
          for (const name of names) {
            if (!/^\d+ \S/.test(name)) result.problems.push(`nom accessible « ${name} » : nombre et unité non séparés`);
          }
          result.durationNames = names;
          buttonCount += result.buttons.length;
          const label = `${locale.toUpperCase()} ${serviceType} ${viewport.width} × ${viewport.height}`;
          report.small[label] = result;
          const durations = result.buttons.filter((button) => button.duration);
          const summary = `${result.buttons.length} boutons, carte ${result.card.contentWidth} px utiles, durée ${durations.map((button) => `${button.width}×${button.height}`).join(" ")}, noms ${names.map((name) => `« ${name} »`).join(" ")}`;
          if (result.problems.length > 0) {
            failures += 1;
            console.error(`✗ ${label} (${summary})\n  ${result.problems.join("\n  ")}`);
          } else {
            console.log(`✓ ${label} (${summary})`);
          }
          await context.close();
        }
      }
    }
    for (const serviceType of SERVICES) {
      for (const viewport of LARGE_VIEWPORTS) {
        const locale = "fr";
        const key = `${locale} ${serviceType} ${viewport.width}`;
        const { page, context } = await openDateStep(browser, locale, viewport, serviceType);
        const measured = await measureLarge(page);
        await context.close();
        if (record) {
          recorded[key] = measured;
          console.log(`relevé ${key}`);
          continue;
        }
        total += 1;
        report.large[key] = measured;
        const problems = measured ? compareLarge(key, measured, reference) : ["planning introuvable"];
        const summary = measured ? `carte de l'étape ${measured.outer.width} × ${measured.outer.height}, cadre ${measured.frame.width} × ${measured.frame.height}, carte ${measured.card.width} × ${measured.card.height}` : "";
        if (problems.length > 0) {
          failures += 1;
          console.error(`✗ ${key} (${summary})\n  ${problems.join("\n  ")}`);
        } else {
          console.log(`✓ ${key} (${summary}${reference ? ", identique au relevé" : ""})`);
        }
      }
    }
  } finally {
    await browser.close();
    server?.kill("SIGTERM");
  }
  if (record) {
    writeFileSync(record, `${JSON.stringify(recorded, null, 2)}\n`);
    console.log(`\nRelevé écrit dans ${record}.`);
    return;
  }
  if (process.env.REPORT) writeFileSync(process.env.REPORT, `${JSON.stringify(report, null, 2)}\n`);
  if (failures > 0) {
    console.error(`\nBoutons de durée : ${failures}/${total} cas en échec.`);
    process.exit(1);
  }
  console.log(`\nBoutons de durée : ${total}/${total} cas conformes (${buttonCount} boutons mesurés à 320 et 390 px).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
