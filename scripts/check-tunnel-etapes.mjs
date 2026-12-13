// Changement d'étape du tunnel de réservation (/booking), en visiteur, à 320
// et 390 px en FR, ES, EN et DE : à chaque passage 1 → 2 → 3 puis 3 → 2 → 1,
// par la barre du bas, les onglets d'étape, les boutons de l'étape et
// « Retour », le titre de la nouvelle étape est dans la fenêtre, juste sous
// l'en-tête fixe (haut du titre entre le bas de l'en-tête et 80 px plus bas),
// et c'est lui qui a le focus. Avant chaque passage, la page est au bas de
// l'étape (pied de page). Aucun saut ni focus au premier affichage ni à la
// restauration du brouillon ; avec prefers-reduced-motion, pas de défilement
// animé ; au bureau (1280 px), même règle.
//
// Puis le récapitulatif d'une visite à domicile de dernière minute (moins de
// 24 h) : « 1 × 16 € » et 16 € sur la ligne, sous-total 16 €, supplément de
// dernière minute 10 € sur sa propre ligne, total 26 € ; avec 3 passages :
// « 3 × 16 € », 48 €, total 58 €.
//
// À lancer contre un serveur local (`next start`) :
//   TUNNEL_ETAPES_BASE_URL=http://localhost:3110 \
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/chemin/vers/chromium \
//   npm run check:tunnel-etapes
// TUNNEL_ETAPES_LOCALES=fr,de limite les langues des parcours ;
// TUNNEL_ETAPES_CAPTURES=/dossier enregistre les captures et le relevé.
// Aucun compte ni base : parcours en visiteur. Le navigateur ne sort jamais
// de localhost et toute écriture vers /api/bookings ou /api/stripe est
// interceptée.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const baseUrl = process.env.TUNNEL_ETAPES_BASE_URL || "http://localhost:3000";
const capturesDir = process.env.TUNNEL_ETAPES_CAPTURES || "";
const LOCAL = ["localhost", "127.0.0.1"];
if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}

const LOCALES = (process.env.TUNNEL_ETAPES_LOCALES || "fr,es,en,de").split(",").map((locale) => locale.trim()).filter(Boolean);
const WIDTHS = [320, 390];
const HEIGHTS = { 320: 568, 390: 844, 1280: 900 };
const BAR = "div.fixed.inset-x-0.bottom-0";
const TITLE = 'form h2[tabindex="-1"]';
const BACK = /^(Retour|Back|Atrás|Zurück)$/;
const MAX_GAP = 80;
// Étape 1 : bouton de la page et bouton de la barre du bas, par langue.
const STEP1_PAGE = { fr: "Continuer vers les dates", en: "Continue to dates", es: "Continuar a las fechas", de: "Weiter zu den Terminen" };
const STEP1_BAR = { fr: "Choisir les dates →", en: "Choose dates →", es: "Elegir fechas →", de: "Termine wählen →" };
const CANCEL = /^(Annuler|Cancel|Cancelar|Abbrechen)$/;

const failures = [];
const report = { baseUrl, runs: [], recaps: [], captures: [] };
function check(condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} ${message}${details ? ` (${details})` : ""}`);
  if (!condition) failures.push(message);
}

// Date et heure de Paris, décalées de `hours`.
function paris(hours = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(Date.now() + hours * 3600 * 1000));
  const get = (type) => parts.find((part) => part.type === type).value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
}

// Premier passage dans moins de 24 h (dernière minute), les autres plus tard.
function visitSlots(count) {
  const now = paris();
  const first = now.hour >= 9 ? { date: paris(24).date, startTime: "09:00" } : { date: now.date, startTime: "10:00" };
  const later = (days) => ({ date: paris(24 * days).date, startTime: "09:00" });
  return [first, later(5), later(6)].slice(0, count).map((slot) => ({ ...slot, duration: 30 }));
}

function draft(slots) {
  return {
    simCounts: { adultDog: 1, puppy: 0, adultCat: 0, kitten: 0 },
    isSimulationManual: true,
    serviceType: "DROP_IN",
    startDate: slots[0].date,
    endDate: slots[slots.length - 1].date,
    startTime: slots[0].startTime,
    endTime: "09:30",
    serviceAddress: "12 rue Fictive, 77700 Serris",
    visitSlots: slots,
    step: 1,
  };
}

async function openBooking(browser, { locale, width, slots, reducedMotion = "no-preference" }) {
  const context = await browser.newContext({ viewport: { width, height: HEIGHTS[width] }, reducedMotion });
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!LOCAL.includes(url.hostname)) return route.abort();
    if (request.method() !== "GET" && /^\/api\/(bookings|stripe)/.test(url.pathname)) return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  await page.addInitScript(([locale, value]) => {
    localStorage.setItem("la-patte-doree-language", locale);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
    document.cookie = `site-locale=${locale}; path=/`;
    if (!sessionStorage.getItem("resadog_booking_draft_v1")) sessionStorage.setItem("resadog_booking_draft_v1", JSON.stringify(value));
  }, [locale, draft(slots)]);
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  await page.waitForSelector(TITLE, { timeout: 20000 });
  await page.waitForTimeout(400);
  return { context, page };
}

const currentStep = (page) => page.evaluate(() => {
  const tabs = [...document.querySelectorAll('nav.grid.grid-cols-3 button')];
  return tabs.findIndex((tab) => tab.getAttribute("aria-current") === "step") + 1;
});

// Position du titre de l'étape, bas de l'en-tête et élément actif, une fois
// le défilement terminé.
async function measure(page) {
  await page.waitForFunction((selector) => {
    const title = document.querySelector(selector);
    return title && !title.__ancien && document.activeElement === title;
  }, TITLE, { timeout: 10000 });
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const y = await page.evaluate(() => window.scrollY);
    if (y === last) break;
    last = y;
    await page.waitForTimeout(150);
  }
  return page.evaluate((selector) => {
    const title = document.querySelector(selector);
    const bar = document.querySelector("header[data-app-nav]")?.firstElementChild;
    return {
      top: Math.round(title.getBoundingClientRect().top),
      header: Math.round(bar.getBoundingClientRect().bottom),
      focused: document.activeElement === title,
      focusVisible: title.matches(":focus-visible"),
      text: title.textContent.trim(),
      scrollY: Math.round(window.scrollY),
    };
  }, TITLE);
}

async function scrollToBottom(page) {
  await page.evaluate(() => {
    const title = document.querySelector('form h2[tabindex="-1"]');
    if (title) title.__ancien = true;
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await page.waitForTimeout(150);
}

async function clickVisible(page, locator) {
  const count = await locator.count();
  for (let i = 0; i < count; i++) {
    if (await locator.nth(i).isVisible()) return locator.nth(i).click();
  }
  throw new Error("Aucun bouton visible");
}

// Moyens de passer d'une étape à l'autre.
const MOVES = {
  barre: (page) => clickVisible(page, page.locator(`${BAR} button`)),
  onglet: (page, target) => page.locator("nav.grid.grid-cols-3 button").nth(target - 1).click(),
  retour: (page) => clickVisible(page, page.locator("form button", { hasText: BACK })),
};

// Retouche B (13/12) : sous 768 px, l'étape 1 n'a qu'un bouton pour avancer,
// « Choisir les dates → » dans la barre du bas, et « Annuler » reste dans la
// page ; à partir de 768 px, seul le bouton de la page.
async function checkStep1Buttons(page, run) {
  const visible = async (locator) => {
    let n = 0;
    for (let i = 0; i < await locator.count(); i++) if (await locator.nth(i).isVisible()) n++;
    return n;
  };
  const inPage = await visible(page.locator("form button", { hasText: STEP1_PAGE[run.locale] }));
  const inBar = await visible(page.locator(`${BAR} button`, { hasText: STEP1_BAR[run.locale] }));
  const cancel = await visible(page.locator("form button", { hasText: CANCEL }));
  const mobile = run.width < 768;
  const ok = cancel === 1 && (mobile ? inPage === 0 && inBar === 1 : inPage === 1 && inBar === 0);
  check(ok, `${run.name} étape 1 : un seul bouton pour avancer (${mobile ? "barre du bas" : "page"}), « Annuler » dans la page`, `page ${inPage}, barre ${inBar}, annuler ${cancel}`);
}

async function move(page, run, how, target, label) {
  await scrollToBottom(page);
  if (how === "bouton") {
    // Bouton de l'étape : le dernier bouton plein de la carte (étapes 1 et 2).
    // Sous 768 px, les étapes 1 et 2 n'ont plus de bouton dans la carte : celui de la barre du bas
    // (sinon le dernier bouton plein visible peut être un autre bouton de la carte, qui n'avance pas).
    const button = page.locator("form button.bg-gray-900:visible").last();
    if (run.width >= 768 && await button.count()) await button.click();
    else await MOVES.barre(page);
  } else {
    await MOVES[how](page, target);
  }
  const m = await measure(page);
  const step = await currentStep(page);
  const ok = step === target && m.focused && m.top >= m.header && m.top <= m.header + MAX_GAP;
  check(ok, `${run.name} ${label} : étape ${target}, titre sous l'en-tête et focus`, `top ${m.top}, en-tête ${m.header}, focus ${m.focused}, étape ${step}`);
  run.moves.push({ label, how, target, step, ...m, ok });
  return m;
}

async function capture(page, name) {
  if (!capturesDir) return;
  const file = path.join(capturesDir, `${name}.png`);
  await page.screenshot({ path: file });
  report.captures.push(path.basename(file));
}

// Texte du récapitulatif (étape 3) : ligne des passages, sous-total, supplément, total.
async function readRecap(page) {
  return page.evaluate(() => {
    const recap = document.querySelector("#recap-total")?.closest("div.space-y-4");
    const box = recap?.querySelector("div.rounded-2xl.bg-white\\/80");
    const lastMinute = [...(recap?.querySelectorAll("div.text-orange-700") ?? [])].find((row) => /\+/.test(row.textContent));
    const line = box?.querySelector("div.flex.items-start");
    return {
      line: line?.querySelector("p.text-gray-500")?.textContent.replace(/\s+/g, " ").trim() ?? "",
      lineAmount: line?.querySelector(":scope > span")?.textContent.replace(/\s+/g, " ").trim() ?? "",
      subtotal: box?.querySelector("div.border-t span:last-child")?.textContent.replace(/\s+/g, " ").trim() ?? "",
      lastMinute: lastMinute?.textContent.replace(/\s+/g, " ").trim() ?? "",
      total: document.querySelector("#recap-total strong")?.textContent.replace(/\s+/g, " ").trim() ?? "",
    };
  });
}

const amount = (value) => new RegExp(`(^|\\D)${value}\\s€`);

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
try {
  if (capturesDir) fs.mkdirSync(capturesDir, { recursive: true });

  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      // Trois parcours : barre puis Retour, onglets aller-retour, boutons de
      // l'étape puis Retour.
      for (const [forward, backward] of [["barre", "retour"], ["onglet", "onglet"], ["bouton", "retour"]]) {
        const run = { name: `${locale.toUpperCase()} ${width} ${forward}/${backward}`, locale, width, moves: [] };
        report.runs.push(run);
        const { context, page } = await openBooking(browser, { locale, width, slots: visitSlots(1) });
        try {
          const initial = await page.evaluate(() => ({ scrollY: window.scrollY, active: document.activeElement?.tagName }));
          check(initial.scrollY === 0 && initial.active !== "H2", `${run.name} premier affichage : ni saut ni focus`, `scrollY ${initial.scrollY}, actif ${initial.active}`);
          if (forward === "barre") await checkStep1Buttons(page, run);
          await move(page, run, forward, 2, "1 → 2");
          if (forward === "barre" && ((locale === "fr" && width === 320) || (locale === "de" && width === 390))) await capture(page, `etape-2-${locale}-${width}`);
          await move(page, run, forward, 3, "2 → 3");
          await move(page, run, backward, 2, "3 → 2");
          if (backward === "retour" && forward === "barre" && ((locale === "es" && width === 320) || (locale === "fr" && width === 390))) await capture(page, `retour-recap-${locale}-${width}`);
          await move(page, run, backward, 1, "2 → 1");

          if (forward === "barre") {
            // Restauration du brouillon (rechargement à l'étape 2) : ni saut ni focus.
            await move(page, run, "barre", 2, "1 → 2 avant rechargement");
            await page.reload({ waitUntil: "networkidle" });
            await page.waitForSelector(TITLE, { timeout: 20000 });
            await page.waitForTimeout(600);
            const restored = await page.evaluate((selector) => ({ scrollY: Math.round(window.scrollY), focused: document.activeElement === document.querySelector(selector) }), TITLE);
            const step = await currentStep(page);
            check(step === 2 && !restored.focused, `${run.name} brouillon restauré à l'étape 2 : pas de focus sur le titre`, `étape ${step}, scrollY ${restored.scrollY}`);
          }
        } finally {
          await context.close();
        }
      }
    }
  }

  // Clic souris : pas de contour ; clavier : contour visible (règle :focus-visible du site).
  {
    const { context, page } = await openBooking(browser, { locale: "fr", width: 390, slots: visitSlots(1) });
    const run = { name: "FR 390 clavier", locale: "fr", width: 390, moves: [] };
    report.runs.push(run);
    try {
      const mouse = await move(page, run, "onglet", 2, "1 → 2 souris");
      check(!mouse.focusVisible, "FR 390 clic souris : titre sans contour visible");
      await page.locator("nav.grid.grid-cols-3 button").nth(0).focus();
      await page.evaluate(() => { const title = document.querySelector('form h2[tabindex="-1"]'); if (title) title.__ancien = true; });
      await page.keyboard.press("Enter");
      const keyboard = await measure(page);
      check(keyboard.focused && keyboard.focusVisible, "FR 390 clavier (Entrée sur l'onglet 1) : titre focalisé, contour visible", `focus-visible ${keyboard.focusVisible}`);
      run.moves.push({ label: "2 → 1 clavier", ...keyboard });
    } finally {
      await context.close();
    }
  }

  // prefers-reduced-motion : position atteinte sans animation (aussitôt après le focus).
  {
    const { context, page } = await openBooking(browser, { locale: "fr", width: 390, slots: visitSlots(1), reducedMotion: "reduce" });
    try {
      await scrollToBottom(page);
      await clickVisible(page, page.locator(`${BAR} button`));
      await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector) && !document.activeElement.__ancien, TITLE, { timeout: 10000 });
      const m = await page.evaluate((selector) => {
        const title = document.querySelector(selector);
        return { top: Math.round(title.getBoundingClientRect().top), header: Math.round(document.querySelector("header[data-app-nav]").firstElementChild.getBoundingClientRect().bottom) };
      }, TITLE);
      check(m.top >= m.header && m.top <= m.header + MAX_GAP, "FR 390 prefers-reduced-motion : titre en place dès le focus (pas de défilement animé)", `top ${m.top}, en-tête ${m.header}`);
      report.runs.push({ name: "FR 390 reduced-motion", moves: [m] });
    } finally {
      await context.close();
    }
  }

  // Bureau : même règle (pas de régression).
  for (const locale of ["fr", "de"]) {
    const run = { name: `${locale.toUpperCase()} 1280 bureau`, locale, width: 1280, moves: [] };
    report.runs.push(run);
    const { context, page } = await openBooking(browser, { locale, width: 1280, slots: visitSlots(1) });
    try {
      await checkStep1Buttons(page, run);
      await move(page, run, "bouton", 2, "1 → 2");
      await move(page, run, "bouton", 3, "2 → 3");
      await move(page, run, "retour", 2, "3 → 2");
      await move(page, run, "onglet", 1, "2 → 1");
    } finally {
      await context.close();
    }
  }

  // Récapitulatif d'une visite de dernière minute : 1 et 3 passages.
  for (const [locale, width, count] of [["en", 390, 1], ["fr", 320, 1], ["es", 390, 1], ["de", 390, 1], ["fr", 390, 3], ["en", 390, 3]]) {
    const { context, page } = await openBooking(browser, { locale, width, slots: visitSlots(count) });
    try {
      await clickVisible(page, page.locator(`${BAR} button`));
      await page.waitForFunction(() => { const button = document.querySelector('div.fixed.inset-x-0.bottom-0 button'); return button && !button.disabled; }, null, { timeout: 20000 });
      await clickVisible(page, page.locator(`${BAR} button`));
      await page.waitForSelector("#recap-total", { timeout: 20000 });
      await page.waitForTimeout(800);
      const recap = await readRecap(page);
      const unit = 16;
      const lineTotal = 16 * count;
      const total = lineTotal + 10;
      const ok = new RegExp(`^${count} \\S+ × ${unit} €$`).test(recap.line)
        && amount(lineTotal).test(recap.lineAmount)
        && amount(lineTotal).test(recap.subtotal)
        && amount(10).test(recap.lastMinute)
        && amount(total).test(recap.total);
      check(ok, `Récapitulatif visite ${locale.toUpperCase()} ${width}, ${count} passage(s) : ${count} × 16 €, ${lineTotal} €, +10 €, total ${total} €`, JSON.stringify(recap));
      report.recaps.push({ locale, width, count, ...recap, ok });
      await page.locator("#recap-total").evaluate((element) => element.closest("div.space-y-4").querySelector("div.rounded-2xl.bg-white\\/80").scrollIntoView({ block: "start" }));
      await page.evaluate(() => window.scrollBy(0, -110));
      await page.waitForTimeout(300);
      if (count === 1 && ((locale === "en" && width === 390) || (locale === "fr" && width === 320))) await capture(page, `recap-visite-supplement-${locale}-${width}`);
      if (count === 3) await capture(page, `recap-3-visites-${locale}-${width}`);
    } finally {
      await context.close();
    }
  }

  // Phrase des Pattes en anglais (page concept).
  if (capturesDir) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.route("**/*", (route) => LOCAL.includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem("la-patte-doree-language", "en");
      localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
      document.cookie = "site-locale=en; path=/";
    });
    await page.goto(`${baseUrl}/concept`, { waitUntil: "networkidle" });
    const phrase = page.getByText("1 euro = 1 Paw point", { exact: true }).first();
    check(await phrase.count() > 0, "EN /concept : « 1 euro = 1 Paw point »");
    // Les blocs apparaissent au défilement : attente de la fin de l'animation.
    await phrase.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(1500);
    await capture(page, "pattes-en-390");
    await context.close();
  }
} finally {
  await browser.close();
  if (capturesDir) {
    report.failures = failures;
    fs.writeFileSync(path.join(capturesDir, "releve-tunnel-etapes.json"), `${JSON.stringify(report, null, 2)}\n`);
  }
}

if (failures.length) {
  console.error(`\n${failures.length} échec(s).`);
  process.exit(1);
}
console.log("\nChangement d'étape du tunnel : OK.");
