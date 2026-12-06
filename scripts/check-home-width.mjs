// Largeur du haut de l'accueil sur mobile : le titre, le texte et les boutons
// du bloc principal restent dans l'écran à 320, 360, 375 et 390 px, en FR, EN,
// ES et DE (accueil /, langue choisie comme par le sélecteur) et en NL (page
// /nl/hondenopvang-disneyland-parijs, l'accueil n'existant pas en néerlandais).
// Un mot du titre coupé en fin de ligne garde au moins 4 lettres de chaque côté.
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
    // Lignes du titre, lettre par lettre : un mot coupé en fin de ligne
    // (« Familien- / hundebetreuung ») donne ses deux morceaux. Les traits
    // d'union conditionnels (U+00AD) ne comptent pas comme des lettres.
    const titleLayout = (() => {
      if (!h1) return { lines: [], cuts: [] };
      const chars = [];
      const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let index = 0; index < node.data.length; index += 1) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          // Dernier rectangle : à une coupe, Chrome rattache aussi le trait
          // d'union affiché en fin de ligne à la lettre qui ouvre la suivante.
          const rect = [...range.getClientRects()].filter((item) => item.width > 0).at(-1);
          chars.push({ ch: node.data[index], top: rect ? rect.top : null });
        }
      }
      const lineHeight = parseFloat(getComputedStyle(h1).fontSize) / 2;
      const lines = [];
      let lastTop = null;
      for (const { ch, top } of chars) {
        if (top !== null && (lastTop === null || top - lastTop > lineHeight)) {
          lines.push("");
          lastTop = top;
        }
        if (lines.length && ch !== "\u00ad") lines[lines.length - 1] += ch;
      }
      const cuts = [];
      let word = [];
      const flush = () => {
        for (let index = 1; index < word.length; index += 1) {
          if (word[index].line !== word[index - 1].line) {
            const text = word.map((item) => item.ch).join("");
            cuts.push({ word: text, before: index, after: word.length - index, at: `${text.slice(0, index)}- / ${text.slice(index)}` });
          }
        }
        word = [];
      };
      let line = -1;
      lastTop = null;
      for (const { ch, top } of chars) {
        if (top !== null && (lastTop === null || top - lastTop > lineHeight)) {
          line += 1;
          lastTop = top;
        }
        if (ch === "\u00ad") continue;
        if (/\p{L}/u.test(ch)) word.push({ ch, line });
        else flush();
      }
      flush();
      return { lines: lines.map((text) => text.trim()).filter(Boolean), cuts };
    })();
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
      titleLines: titleLayout.lines,
      titleCuts: titleLayout.cuts,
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

// Coupe d'un mot du titre en fin de ligne : au moins 4 lettres de chaque côté
// (« Familienhunde- / betreuung », jamais « Familienhundebetreu- / ung »).
export const MIN_LETTERS_AROUND_CUT = 4;

export function shortCutsOf(result) {
  return result.titleCuts.filter((cut) => cut.before < MIN_LETTERS_AROUND_CUT || cut.after < MIN_LETTERS_AROUND_CUT);
}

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
        const cuts = result.titleCuts.map((cut) => cut.at).join(", ");
        console.log(`     titre : ${result.titleLines.join(" / ")}${cuts ? `  (coupe : ${cuts})` : ""}`);
        for (const cut of shortCutsOf(result)) {
          failures.push(`${target.locale} ${width} px : titre coupé « ${cut.at} », moins de ${MIN_LETTERS_AROUND_CUT} lettres d'un côté`);
        }
      }
    }
  } finally {
    await browser.close();
    server?.kill("SIGTERM");
  }
  if (failures.length) {
    console.log(`\n${failures.length} défaut(s) :\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`\nAucun dépassement, aucune coupe de mot à moins de ${MIN_LETTERS_AROUND_CUT} lettres (${PAGES.length} langues × ${WIDTHS.length} largeurs).`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
