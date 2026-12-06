// Largeur du haut de l'accueil sur mobile : le titre, le texte et les boutons
// du bloc principal restent dans l'écran à 320, 360, 375 et 390 px, en FR, EN,
// ES et DE (accueil /, langue choisie comme par le sélecteur) et en NL (page
// /nl/hondenopvang-disneyland-parijs, l'accueil n'existant pas en néerlandais).
//
// Usage :
//   npm run build
//   node scripts/check-home-width.mjs
//
// Le script lance lui-même `next start -p 3102` puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3101 node scripts/check-home-width.mjs
// Le navigateur ne charge rien en dehors de localhost. CHROMIUM_PATH=… pour
// un autre Chromium que celui attendu par playwright-core.

import { spawn } from "node:child_process";
import path from "node:path";

async function loadChromium() {
  for (const name of ["playwright-core", "@playwright/test", "playwright"]) {
    try {
      const mod = await import(name);
      return mod.chromium ?? mod.default.chromium;
    } catch {
      // Essai suivant.
    }
  }
  console.error("Playwright introuvable : npm i -D @playwright/test@1.65");
  process.exit(1);
}

const PORT = 3102;
const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const baseUrl = externalBaseUrl || `http://localhost:${PORT}`;

export const WIDTHS = [320, 360, 375, 390];
export const PAGES = [
  { locale: "fr", path: "/" },
  { locale: "en", path: "/" },
  { locale: "es", path: "/" },
  { locale: "de", path: "/" },
  { locale: "nl", path: "/nl/hondenopvang-disneyland-parijs" },
];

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

/**
 * Ouvre la page dans la langue voulue et renvoie les bords du haut de page.
 * Exportée pour les captures : `page` reste ouverte si keepOpen.
 */
export async function measureHero(browser, { locale, path: pagePath }, width, { keepOpen = false, refuseCookies = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 667 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: locale === "nl" ? "nl-NL" : `${locale}-${locale.toUpperCase()}`,
  });
  // Rien hors de localhost : ni Google, ni Stripe, ni la production.
  await context.route("**/*", (route) => {
    const { hostname } = new URL(route.request().url());
    return hostname === "localhost" || hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  if (pagePath === "/") {
    // Même mécanisme que le sélecteur de langue (LanguageProvider).
    await context.addInitScript((value) => {
      window.localStorage.setItem("la-patte-doree-language", value);
    }, locale);
  }
  if (refuseCookies) {
    // Captures : bandeau cookies déjà refusé, pour voir le haut de page.
    await context.addInitScript(() => {
      window.localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
    });
  }
  const page = await context.newPage();
  await page.goto(`${baseUrl}${pagePath}`, { waitUntil: "networkidle" });
  if (pagePath === "/" && locale !== "fr") {
    await page.waitForFunction(
      (value) => document.documentElement.lang === value && !document.querySelector("main h1")?.textContent?.startsWith("Garde familiale"),
      locale,
      { timeout: 15_000 },
    );
  }
  await page.evaluate(() => document.fonts.ready);

  const result = await page.evaluate(() => {
    const textRight = (element) => {
      if (!element) return null;
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
      if (rects.length === 0) return null;
      return {
        left: Math.round(Math.min(...rects.map((rect) => rect.left))),
        right: Math.round(Math.max(...rects.map((rect) => rect.right))),
      };
    };
    const boxRight = (elements) => {
      const rects = elements.map((element) => element.getBoundingClientRect()).filter((rect) => rect.width > 0);
      if (rects.length === 0) return null;
      return {
        left: Math.round(Math.min(...rects.map((rect) => rect.left))),
        right: Math.round(Math.max(...rects.map((rect) => rect.right))),
      };
    };
    const h1 = document.querySelector("main h1");
    const column = h1?.parentElement;
    const paragraphs = column ? [...column.querySelectorAll(":scope > p")] : [];
    const texts = paragraphs.map(textRight).filter(Boolean);
    // Grille texte + carte (empilées sur mobile).
    const heroRoot = column?.parentElement?.classList.contains("grid") ? column.parentElement : null;
    const firstFold = (element) => element.getBoundingClientRect().top < window.innerHeight;
    return {
      lang: document.documentElement.lang,
      h1Lang: h1 ? h1.closest("[lang]")?.getAttribute("lang") ?? null : null,
      title: h1?.textContent?.trim() ?? "",
      viewport: window.innerWidth,
      h1Text: textRight(h1),
      h1Box: h1 ? boxRight([h1]) : null,
      text: texts.length
        ? { left: Math.min(...texts.map((t) => t.left)), right: Math.max(...texts.map((t) => t.right)) }
        : null,
      buttons: column ? boxRight([...column.querySelectorAll("a")].filter(firstFold)) : null,
      column: column ? boxRight([column]) : null,
      // Tout le haut de page, carte de droite comprise (empilée sous le texte sur mobile).
      hero: heroRoot
        ? boxRight([heroRoot, ...heroRoot.querySelectorAll("*")].filter((element) => getComputedStyle(element).position !== "absolute"))
        : null,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    };
  });

  if (!keepOpen) await context.close();
  return keepOpen ? { result, page, context } : { result };
}

// Marge du conteneur (px-6) : le bloc reste dans la zone de contenu, pas
// seulement dans l'écran (à 390 px, 382 > 366 sortait déjà de la marge).
const PAGE_MARGIN = 24;

export function overflowOf(result) {
  const edges = [result.h1Text, result.h1Box, result.text, result.buttons, result.column].filter(Boolean);
  const right = Math.max(...edges.map((edge) => edge.right));
  const left = Math.min(...edges.map((edge) => edge.left));
  // Le reste du haut de page (carte, fonds pleine largeur de la page NL) : dans l'écran.
  const hero = result.hero ?? { left: 0, right: 0 };
  return Math.max(
    0,
    right - (result.viewport - PAGE_MARGIN),
    PAGE_MARGIN - left,
    hero.right - result.viewport,
    -hero.left,
    result.scrollWidth - result.viewport,
  );
}

async function main() {
  const chromium = await loadChromium();
  const server = externalBaseUrl ? null : await startServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const failures = [];
  try {
    for (const target of PAGES) {
      for (const width of WIDTHS) {
        const { result } = await measureHero(browser, target, width);
        const overflow = overflowOf(result);
        const fmt = (edge) => (edge ? `${edge.left}–${edge.right}` : "—");
        console.log(
          `${overflow ? "FAIL" : "OK  "} ${target.locale} ${width} px  lang=${result.lang}  titre ${fmt(result.h1Text)}  ` +
            `texte ${fmt(result.text)}  boutons ${fmt(result.buttons)}  colonne ${fmt(result.column)}  haut de page ${fmt(result.hero)}  scrollWidth ${result.scrollWidth}`,
        );
        if (overflow) failures.push(`${target.locale} ${width} px : dépasse de ${overflow} px`);
      }
    }
  } finally {
    await browser.close();
    server?.kill("SIGTERM");
  }
  if (failures.length) {
    console.log(`\n${failures.length} dépassement(s) :\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`\nAucun dépassement (${PAGES.length} langues × ${WIDTHS.length} largeurs).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
