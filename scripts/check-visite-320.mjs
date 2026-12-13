// Planning d'une visite à domicile (/booking, étape « Quand ? », sans compte),
// à 320 × 568 et 390 × 844, en FR et DE :
// - document.documentElement.scrollWidth et body.scrollWidth ≤ largeur ;
// - chaque carte du planning (« Composer le planning », « Planning
//   sélectionné », carte d'un jour) : scrollWidth ≤ largeur de la fenêtre et
//   boîte dans l'écran ;
// - chaque champ (heure, durée, dates) et chaque bouton de ces cartes reste
//   dans sa carte et dans l'écran (on mesure les boîtes : un overflow: hidden
//   ne masque pas le défaut) ;
// - le texte des boutons et des libellés reste dans sa boîte (« Aujourd’hui »,
//   « Dieses Wochenende » des dates rapides) ;
// - avec « 3 passages », les trois heures du bloc « Composer le planning »
//   restent aussi dans la carte.
// Puis, pour la visite et la promenade en FR, EN, ES et DE aux mêmes tailles :
// la rangée « Retour » / « Voir le récapitulatif → » sous le planning reste
// dans la carte du formulaire et dans l'écran, et le texte de chaque bouton
// reste entier dans sa boîte (à la ligne si besoin).
//
// Usage :
//   npm run build
//   npm run check:visite-320
// Le script lance lui-même `next start -p 3102` puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3107 npm run check:visite-320
// Le navigateur ne charge rien en dehors de localhost, et toute écriture vers
// /api/bookings ou /api/stripe est interceptée. CHROMIUM_PATH=… pour un autre
// Chromium que celui attendu par playwright-core.

import { spawn } from "node:child_process";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = 3102;
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;
const LOCAL = ["localhost", "127.0.0.1"];
if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}

export const LOCALES = ["fr", "de"];
export const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
];
// Tolérance d'arrondi des boîtes (px).
const EPSILON = 0.5;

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

/**
 * Ouvre l'étape « Quand ? » d'une visite (simulation sans compte, deux jours
 * déjà au planning). Exportée pour les captures.
 */
export async function openVisitStep(browser, locale, viewport, serviceType = "DROP_IN") {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: viewport.width < 640,
    hasTouch: viewport.width < 640,
    locale: `${locale}-${locale.toUpperCase()}`,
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
  }, [locale, {
    isSimulationManual: true,
    serviceType,
    startDate: day(20),
    endDate: day(21),
    startTime: "09:00",
    endTime: "09:30",
    visitSlots: [
      { date: day(20), startTime: "09:00", duration: 30 },
      { date: day(21), startTime: "18:00", duration: 120 },
    ],
    step: 2,
  }]);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  await page.waitForSelector("section input[type=time]", { timeout: 20_000 });
  if (locale !== "fr") {
    await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 20_000 });
  }
  await page.waitForTimeout(600);
  return { page, context };
}

function measure(page) {
  return page.evaluate((epsilon) => {
    const width = window.innerWidth;
    const problems = [];
    const sections = [...document.querySelectorAll("section")].filter((section) => section.querySelector("input[type=time]"));
    const cards = [
      ...sections,
      ...sections.flatMap((section) => [...section.querySelectorAll("div.rounded-xl.border")].filter((card) => card.querySelector("input[type=time]"))),
    ];
    const describe = (element) =>
      `${element.tagName.toLowerCase()}${element.getAttribute("aria-label") ? `[${element.getAttribute("aria-label")}]` : ""}${element.id ? `#${element.id}` : ""}`;
    const cardReport = cards.map((card) => {
      const rect = card.getBoundingClientRect();
      if (card.scrollWidth > width) problems.push(`carte ${describe(card)} : scrollWidth ${card.scrollWidth} > ${width}`);
      if (card.scrollWidth > card.clientWidth) problems.push(`carte ${describe(card)} : scrollWidth ${card.scrollWidth} > clientWidth ${card.clientWidth}`);
      if (rect.left < -epsilon || rect.right > width + epsilon) problems.push(`carte ${describe(card)} hors de l'écran (${Math.round(rect.left)} à ${Math.round(rect.right)})`);
      for (const field of card.querySelectorAll("input, select, button")) {
        const box = field.getBoundingClientRect();
        if (box.width === 0) continue;
        if (box.left < rect.left - epsilon || box.right > rect.right + epsilon) {
          problems.push(`${describe(field)} sort de la carte (${Math.round(box.left)} à ${Math.round(box.right)}, carte ${Math.round(rect.left)} à ${Math.round(rect.right)})`);
        }
        if (box.right > width + epsilon) problems.push(`${describe(field)} sort de l'écran (bord droit ${Math.round(box.right)} > ${width})`);
      }
      return { card: describe(card), scrollWidth: card.scrollWidth, clientWidth: card.clientWidth, left: Math.round(rect.left), right: Math.round(rect.right) };
    });
    // Texte des boutons et libellés : dans sa boîte (un mot trop long déborde
    // sur le bouton voisin sans changer la boîte du bouton).
    for (const section of sections) {
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.nodeValue.trim()) continue;
        const holder = node.parentElement.closest("button, label, p, h3");
        if (!holder) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        const box = holder.getBoundingClientRect();
        if (text.width > 0 && (text.left < box.left - epsilon || text.right > box.right + epsilon)) {
          problems.push(`texte « ${node.nodeValue.trim()} » sort de ${describe(holder)} (${Math.round(text.left)} à ${Math.round(text.right)}, boîte ${Math.round(box.left)} à ${Math.round(box.right)})`);
        }
      }
    }
    const fields = sections.flatMap((section) =>
      [...section.querySelectorAll("input[type=time], select")].map((field) => {
        const box = field.getBoundingClientRect();
        return { field: describe(field), left: Math.round(box.left), top: Math.round(box.top), width: Math.round(box.width) };
      })
    );
    const htmlScrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body.scrollWidth;
    if (htmlScrollWidth > width) problems.push(`page : scrollWidth ${htmlScrollWidth} > ${width}`);
    if (bodyScrollWidth > width) problems.push(`body : scrollWidth ${bodyScrollWidth} > ${width}`);
    if (sections.length < 2) problems.push(`${sections.length} carte(s) du planning trouvée(s) au lieu de 2`);
    return { width, htmlScrollWidth, bodyScrollWidth, cards: cardReport, fields, problems };
  }, EPSILON);
}

// Rangée « Retour » / « Voir le récapitulatif → » de l'étape : boutons dans la
// carte du formulaire et dans l'écran, texte entier dans chaque bouton. Sous
// 768 px, la rangée ne porte que « Retour » : « Voir le récapitulatif → » est
// dans la barre du bas (hors carte, mais dans l'écran, texte entier).
export const ROW_LOCALES = ["fr", "en", "es", "de"];
export const ROW_SERVICES = ["DROP_IN", "DOG_WALKING"];
export function measureStepButtons(page) {
  return page.evaluate((epsilon) => {
    const width = window.innerWidth;
    const problems = [];
    const back = [...document.querySelectorAll("form button")].find((button) => /^(Retour|Back|Atrás|Zurück)$/.test(button.textContent.trim()) && button.getBoundingClientRect().width > 0);
    if (!back) return { problems: ["bouton « Retour » introuvable"], buttons: [] };
    const row = back.parentElement;
    const card = row.closest("form").parentElement.getBoundingClientRect();
    // « Voir le récapitulatif → » est dans un bloc avec la phrase qui peut le suivre.
    const rowButtons = [...row.querySelectorAll(":scope > button, :scope > div > button")].filter((button) => button.getBoundingClientRect().width > 0);
    const mobile = width < 768;
    const bottomBar = [...document.querySelectorAll("div.fixed.inset-x-0.bottom-0")].find((bar) => bar.getBoundingClientRect().width > 0);
    const barButtons = mobile && bottomBar ? [...bottomBar.querySelectorAll("button")].filter((button) => button.getBoundingClientRect().width > 0 && /^(Voir le récapitulatif|View summary|Ver el resumen|Zur Übersicht)/.test(button.textContent.trim())) : [];
    if (mobile && rowButtons.length !== 1) problems.push(`${rowButtons.length} bouton(s) dans la rangée sous 768 px au lieu de 1 (« Retour »)`);
    const buttons = [...rowButtons, ...barButtons].map((button) => {
      const box = button.getBoundingClientRect();
      const label = button.textContent.trim();
      if (!barButtons.includes(button) && (box.left < card.left - epsilon || box.right > card.right + epsilon)) problems.push(`« ${label} » sort de la carte (${Math.round(box.left)} à ${Math.round(box.right)}, carte ${Math.round(card.left)} à ${Math.round(card.right)})`);
      if (box.right > width + epsilon) problems.push(`« ${label} » sort de l'écran (bord droit ${Math.round(box.right)} > ${width})`);
      if (button.scrollWidth > button.clientWidth) problems.push(`« ${label} » : scrollWidth ${button.scrollWidth} > clientWidth ${button.clientWidth}`);
      const range = document.createRange();
      range.selectNodeContents(button);
      const lines = [...range.getClientRects()].filter((rect) => rect.width > 0);
      for (const rect of lines) {
        if (rect.left < box.left - epsilon || rect.right > box.right + epsilon) problems.push(`texte de « ${label} » hors du bouton (${Math.round(rect.left)} à ${Math.round(rect.right)}, bouton ${Math.round(box.left)} à ${Math.round(box.right)})`);
      }
      const tops = new Set(lines.map((rect) => Math.round(rect.top)));
      return { label, left: Math.round(box.left), right: Math.round(box.right), width: Math.round(box.width), height: Math.round(box.height), lines: tops.size };
    });
    if (buttons.length < 2) problems.push(`${buttons.length} bouton(s) dans la rangée et la barre du bas au lieu de 2`);
    return { problems, buttons };
  }, EPSILON);
}

/** Mesures avec un passage par jour (état chargé), puis avec « 3 passages ». */
export async function checkVisit(page) {
  const oneVisit = await measure(page);
  // Boutons « 1 passage », « 2 passages », « 3 passages » (Rythme souhaité).
  const rhythm = page.locator("section div.grid.gap-2:not([aria-label]) > button[aria-pressed]");
  const threeVisits = rhythm.nth(2);
  await threeVisits.click();
  await page.waitForFunction(() => [...document.querySelectorAll("section")][0]?.querySelectorAll("input[type=time]").length >= 3, null, { timeout: 10_000 });
  const threeVisitsReport = await measure(page);
  await rhythm.first().click();
  return { oneVisit, threeVisits: threeVisitsReport };
}

async function main() {
  const server = externalBaseUrl ? null : await startServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  let failures = 0;
  let rowTotal = 0;
  try {
    for (const locale of LOCALES) {
      for (const viewport of VIEWPORTS) {
        const { page, context } = await openVisitStep(browser, locale, viewport);
        const { oneVisit, threeVisits } = await checkVisit(page);
        const problems = [
          ...oneVisit.problems.map((problem) => `1 passage : ${problem}`),
          ...threeVisits.problems.map((problem) => `3 passages : ${problem}`),
        ];
        const label = `${locale.toUpperCase()} ${viewport.width} × ${viewport.height}`;
        const summary = `page ${oneVisit.htmlScrollWidth}/${oneVisit.width}, cartes ≤ ${Math.max(...oneVisit.cards.map((card) => card.scrollWidth), ...threeVisits.cards.map((card) => card.scrollWidth))}`;
        if (problems.length > 0) {
          failures += 1;
          console.error(`✗ ${label} (${summary})\n  ${problems.join("\n  ")}`);
        } else {
          console.log(`✓ ${label} (${summary})`);
        }
        await context.close();
      }
    }
    for (const serviceType of ROW_SERVICES) {
      for (const locale of ROW_LOCALES) {
        for (const viewport of VIEWPORTS) {
          const { page, context } = await openVisitStep(browser, locale, viewport, serviceType);
          const { problems, buttons } = await measureStepButtons(page);
          const label = `Rangée ${serviceType} ${locale.toUpperCase()} ${viewport.width} × ${viewport.height}`;
          const summary = buttons.map((button) => `${button.label} ${button.width} × ${button.height}, ${button.lines} ligne(s)`).join(" ; ");
          rowTotal += 1;
          if (problems.length > 0) {
            failures += 1;
            console.error(`✗ ${label} (${summary})\n  ${problems.join("\n  ")}`);
          } else {
            console.log(`✓ ${label} (${summary})`);
          }
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    server?.kill("SIGTERM");
  }
  const total = LOCALES.length * VIEWPORTS.length + rowTotal;
  if (failures > 0) {
    console.error(`\nPlanning de la visite et rangée de boutons : ${failures}/${total} cas en échec.`);
    process.exit(1);
  }
  console.log(`\nPlanning de la visite et rangée de boutons : ${total}/${total} cas sans débordement.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
