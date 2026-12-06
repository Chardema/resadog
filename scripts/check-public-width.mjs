// Largeur des pages publiques sur mobile, à 320, 360, 375 et 390 px.
//
// 1. Pages entières : accueil, /tarifs, /booking (étape 1, sans compte),
//    /legal/cgv, /concept, /a-propos, pages de service (src/app/(site)/(local-seo))
//    en FR, EN, ES et DE (langue choisie comme par le sélecteur), et pages
//    Disneyland Paris de chaque langue (/de/…, /en/…, /es/…, /nl/…, et la page
//    française de service). L'allemand passe en premier. Critères :
//    - document.documentElement.scrollWidth ≤ largeur ;
//    - aucun élément visible ni aucun texte dont la boîte dépasse le bord droit
//      de l'écran, même si un overflow: hidden le masque (on mesure les boîtes,
//      pas seulement scrollWidth). Exceptions : contenu d'une zone à défilement
//      horizontal (overflow-x: auto/scroll) qui tient elle-même dans l'écran, et
//      décor sans texte (aria-hidden, ou position absolue sans texte ni image) ;
//    - un mot coupé en fin de ligne (trait d'union conditionnel ou
//      overflow-wrap: anywhere) garde au moins 4 lettres de chaque côté.
// 2. Haut de l'accueil (FR, EN, ES, DE, et NL sur /nl/hondenopvang-disneyland-parijs) :
//    titre, texte et boutons dans la zone de contenu (marge px-6).
//
// Pas de page FAQ ni de page d'avis publique : les FAQ sont des sections des
// pages ci-dessus, /avis/[token] redirige vers Google.
//
// Usage :
//   npm run build
//   npm run check:public-width            (alias : npm run check:home-width)
//   LOCALES=de npm run check:public-width  (une partie des langues)
//   PAGES=/tarifs,/booking npm run check:public-width
//
// Le script lance lui-même `next start -p 3102` puis l'arrête à la fin.
// Pour viser un serveur déjà démarré : BASE_URL=http://localhost:3101 npm run check:public-width
// Le navigateur ne charge rien en dehors de localhost. CHROMIUM_PATH=… pour
// un autre Chromium que celui attendu par playwright-core.

import { spawn } from "node:child_process";
import { readdirSync, existsSync } from "node:fs";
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
export const HOME_PAGES = [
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

  const result = await page.evaluate((width) => {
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
      // Largeur demandée, pas window.innerWidth : sur mobile, une page trop
      // large élargit la fenêtre de mise en page (326 px pour 320).
      viewport: width,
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
  }, width);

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

// Défauts listés, non corrigés : il faudrait changer la mise en page (pas
// seulement couper un mot). Affichés « connu », sans faire échouer le test ;
// STRICT=1 les compte comme des défauts. `selector` : zone de la page,
// `word` : mot coupé.
export const KNOWN_ISSUES = [
  {
    id: "badges-accueil",
    path: "/",
    // 4 badges sous le haut de l'accueil (2 colonnes sur mobile) : 42 px de texte à côté
    // de l'icône à 320 px ; les libellés sortent des cartes dans les 4 langues, et de
    // l'écran en allemand (« Bewertung 5,0 / 5 », « Siehe Kundenrezensionen → »).
    selector: "main > section:first-of-type > .grid-cols-2",
  },
  {
    id: "carte-accueil-entorno",
    path: "/",
    // Carte du haut de l'accueil, espagnol 320 px : « Entorno » (7 lettres) ne tient pas
    // à côté du badge « Desde 35 € » et n'a pas de coupe à 4 lettres de chaque côté.
    word: "Entorno",
  },
  {
    id: "onglets-reservation",
    path: "/booking",
    // Onglets d'étapes du tunnel (PR #54, vérifiés par check:payment-bar) : césure
    // automatique (hyphens: auto) ; « Récapitula- / tif », « Summa- / ry », « Resu- / men ».
    selector: "span.hyphens-auto",
  },
  {
    id: "cartes-concept",
    path: "/concept",
    // « Gratuit ou Premium ? », allemand 320 px : cartes p-8 dans un bloc p-8, 142 px
    // de texte pour deux colonnes (« Treuepunkte verdient » | « 1 Euro = 2 Treuepunkte »).
    selector: ".rounded-\\[3rem\\] .grid",
  },
];

const LOCALE_ORDER = ["de", "fr", "en", "es", "nl"];
const SITE_LOCALES = ["de", "fr", "en", "es"];

// Pages listées depuis le code : pages Disney traduites (src/app/(xx)/xx/<page>)
// et pages de service françaises (src/app/(site)/(local-seo)/<page>).
export function listPublicPages(root = process.cwd()) {
  const appDir = path.join(root, "src/app");
  const pages = [];
  for (const pathname of ["/", "/tarifs", "/booking", "/legal/cgv", "/concept", "/a-propos"]) {
    for (const locale of SITE_LOCALES) pages.push({ locale, path: pathname });
  }
  const localSeoDir = path.join(appDir, "(site)/(local-seo)");
  for (const slug of readdirSync(localSeoDir).sort()) {
    if (!existsSync(path.join(localSeoDir, slug, "page.tsx"))) continue;
    for (const locale of SITE_LOCALES) pages.push({ locale, path: `/${slug}` });
  }
  for (const locale of ["de", "en", "es", "nl"]) {
    const dir = path.join(appDir, `(${locale})`, locale);
    if (!existsSync(dir)) continue;
    for (const slug of readdirSync(dir).sort()) {
      if (existsSync(path.join(dir, slug, "page.tsx"))) pages.push({ locale, path: `/${locale}/${slug}`, routeLocale: true });
    }
  }
  return pages.sort((a, b) => LOCALE_ORDER.indexOf(a.locale) - LOCALE_ORDER.indexOf(b.locale));
}

export async function openPage(browser, { locale, path: pagePath, routeLocale }, width, { refuseCookies = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 667 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: locale === "nl" ? "nl-NL" : `${locale}-${locale.toUpperCase()}`,
  });
  await context.route("**/*", (route) => {
    const { hostname } = new URL(route.request().url());
    return hostname === "localhost" || hostname === "127.0.0.1" ? route.continue() : route.abort();
  });
  if (!routeLocale) {
    // Même mécanisme que le sélecteur de langue (LanguageProvider).
    await context.addInitScript((value) => {
      window.localStorage.setItem("la-patte-doree-language", value);
    }, locale);
  }
  if (refuseCookies) {
    await context.addInitScript(() => {
      window.localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
    });
  }
  const page = await context.newPage();
  await page.goto(`${baseUrl}${pagePath}`, { waitUntil: "networkidle" });
  // Pages traduites par le sélecteur : attendre la langue choisie. Les pages dont
  // l'URL porte la langue sont rendues dans cette langue dès le serveur.
  if (!routeLocale) await page.waitForFunction((value) => document.documentElement.lang === value, locale, { timeout: 15_000 });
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
        setTimeout(done, 8000);
      }),
  );
  return { page, context };
}

/** Parcourt la page jusqu'en bas (animations à l'apparition), puis mesure toutes les boîtes. */
export async function scanPage(page, width, known = []) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    window.scrollTo(0, 0);
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  return page.evaluate(
    ({ width, minLetters, known }) => {
      const limit = width + 0.5;
      // Défaut listé (KNOWN_ISSUES) : élément dans la zone donnée, ou mot donné.
      const knownOf = (element, word) =>
        known.find((item) => (item.selector && element.closest(item.selector)) || (item.word && item.word === word))?.id ?? null;
      const styleOf = (element) => getComputedStyle(element);
      const hidden = (element) => {
        for (let node = element; node; node = node.parentElement) {
          const style = styleOf(node);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return true;
          if (node.getAttribute("aria-hidden") === "true" && !node.textContent.trim()) return true;
        }
        return false;
      };
      // Zone à défilement horizontal voulu qui tient dans l'écran : son contenu est accessible.
      const inScroller = (element) => {
        for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
          const { overflowX } = styleOf(node);
          if ((overflowX === "auto" || overflowX === "scroll") && node.getBoundingClientRect().right <= limit) return true;
        }
        return false;
      };
      const hasContent = (element) =>
        element.textContent.trim() || element.matches("img, svg, video, input, select, textarea, button") || element.querySelector("img, video, input, select, textarea");
      const decor = (element) => {
        if (hasContent(element)) return false;
        for (let node = element; node && node !== document.body; node = node.parentElement) {
          if (node.getAttribute("aria-hidden") === "true") return true;
          if (["absolute", "fixed"].includes(styleOf(node).position)) return true;
        }
        return false;
      };
      const describe = (element) => {
        const className = (element.className?.baseVal ?? element.className ?? "").toString();
        return `${element.tagName.toLowerCase()}${className ? `.${className.trim().split(/\s+/).slice(0, 6).join(".")}` : ""}`;
      };
      // Cadre visible le plus proche : fond opaque, bordure, ou overflow non visible.
      const frameOf = (element) => {
        for (let node = element; node && node !== document.body; node = node.parentElement) {
          const style = styleOf(node);
          if (style.display === "inline" || style.display === "contents") continue;
          const background = style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
          const border = parseFloat(style.borderRightWidth) > 0;
          if (background || border || style.overflowX !== "visible" || style.backgroundImage !== "none") return node;
        }
        return null;
      };
      const offenders = [];
      const spills = [];
      for (const element of document.body.querySelectorAll("*")) {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || rect.right <= limit) continue;
        if (hidden(element) || inScroller(element) || decor(element)) continue;
        // Seulement l'élément le plus profond : ses parents dépassent à cause de lui.
        const child = [...element.children].some((item) => item.getBoundingClientRect().right > limit && !hidden(item) && !decor(item));
        if (child) continue;
        offenders.push({ what: describe(element), right: rect.right, text: element.textContent.trim().slice(0, 60), known: knownOf(element) });
      }
      const cuts = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.data.trim() || !node.parentElement || hidden(node.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
        const right = Math.max(...rects.map((rect) => rect.right));
        if (rects.length && right > limit && !inScroller(node.parentElement)) {
          offenders.push({ what: `texte dans ${describe(node.parentElement)}`, right, text: node.data.trim().slice(0, 60), known: knownOf(node.parentElement) });
        } else if (rects.length && !inScroller(node.parentElement)) {
          // Texte qui sort de son cadre (carte, bouton, badge : fond, bordure ou
          // overflow) sans atteindre le bord de l'écran.
          // Texte tronqué volontairement (…, classe truncate) : pas un défaut.
          const frame = frameOf(node.parentElement);
          if (frame && styleOf(frame).textOverflow !== "ellipsis" && right > frame.getBoundingClientRect().right + 0.5) {
            spills.push({ what: `texte dans ${describe(node.parentElement)}, cadre ${describe(frame)}`, right, frameRight: frame.getBoundingClientRect().right, text: node.data.trim().slice(0, 60), known: knownOf(node.parentElement) });
          }
        }
        // Mots coupés en fin de ligne (lettres et traits d'union conditionnels).
        for (const match of node.data.matchAll(/[\p{L}­]+/gu)) {
          const word = match[0];
          if (word.replaceAll("­", "").length < 2) continue;
          const wordRange = document.createRange();
          wordRange.setStart(node, match.index);
          wordRange.setEnd(node, match.index + word.length);
          const lineTops = [...new Set([...wordRange.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)))];
          if (lineTops.length < 2) continue;
          const tops = [];
          for (let index = 0; index < word.length; index += 1) {
            const charRange = document.createRange();
            charRange.setStart(node, match.index + index);
            charRange.setEnd(node, match.index + index + 1);
            const rect = [...charRange.getClientRects()].filter((item) => item.width > 0).at(-1);
            tops.push(word[index] === "­" || !rect ? null : rect.top);
          }
          const letters = [...word].map((ch, index) => ({ ch, top: tops[index] })).filter((item) => item.ch !== "­" && item.top !== null);
          const lineHeight = parseFloat(styleOf(node.parentElement).fontSize) / 2;
          for (let index = 1; index < letters.length; index += 1) {
            if (letters[index].top - letters[index - 1].top > lineHeight) {
              const text = letters.map((item) => item.ch).join("");
              cuts.push({ word: text, before: index, after: letters.length - index, at: `${text.slice(0, index)}- / ${text.slice(index)}`, where: describe(node.parentElement), known: knownOf(node.parentElement, text) });
            }
          }
        }
      }
      const overflowOf = (items) => Math.max(0, Math.ceil(Math.max(width, ...items.map((item) => item.right)) - width - 0.5));
      const scrollWidth = document.documentElement.scrollWidth;
      offenders.sort((a, b) => b.right - a.right);
      const round = (value) => Math.round(value * 10) / 10;
      const shortCuts = cuts.filter((cut) => cut.before < minLetters || cut.after < minLetters);
      return {
        lang: document.documentElement.lang,
        scrollWidth,
        overflow: Math.max(overflowOf(offenders.filter((item) => !item.known)), scrollWidth - width),
        knownOverflow: overflowOf(offenders.filter((item) => item.known)),
        offenders: offenders.filter((item) => !item.known).slice(0, 6).map((item) => ({ ...item, right: round(item.right) })),
        knownOffenders: offenders.filter((item) => item.known).slice(0, 3).map((item) => ({ ...item, right: round(item.right) })),
        spills: spills.map((item) => ({ ...item, right: round(item.right), frameRight: round(item.frameRight) })),
        cuts,
        shortCuts,
      };
    },
    { width, minLetters: MIN_LETTERS_AROUND_CUT, known },
  );
}

async function runPool(items, size, worker) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await worker(queue.shift());
  }));
}

async function main() {
  const chromium = await loadChromium();
  const server = externalBaseUrl ? null : await startServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const locales = process.env.LOCALES ? process.env.LOCALES.split(",") : null;
  const onlyPaths = process.env.PAGES ? process.env.PAGES.split(",") : null;
  const strict = process.env.STRICT === "1";
  const failures = [];
  const knownSeen = new Map();
  try {
    // 1. Pages entières.
    const pages = listPublicPages().filter(
      (target) => (!locales || locales.includes(target.locale)) && (!onlyPaths || onlyPaths.includes(target.path)),
    );
    const jobs = pages.flatMap((target) => WIDTHS.map((width) => ({ target, width })));
    const results = new Map();
    await runPool(jobs, Number(process.env.CONCURRENCY || 4), async ({ target, width }) => {
      const key = `${target.locale} ${target.path} ${width}`;
      let opened = null;
      try {
        opened = await openPage(browser, target, width);
        const known = KNOWN_ISSUES.filter((item) => !strict && item.path === target.path);
        results.set(key, await scanPage(opened.page, width, known));
      } catch (error) {
        results.set(key, { error: error.message.split("\n")[0] });
      } finally {
        await opened?.context.close();
      }
    });
    for (const { target, width } of jobs) {
      const result = results.get(`${target.locale} ${target.path} ${width}`);
      const label = `${target.locale} ${target.path} ${width} px`;
      if (result.error) {
        console.log(`FAIL ${label}  ${result.error}`);
        failures.push(`${label} : ${result.error}`);
        continue;
      }
      const spills = result.spills.filter((item) => !item.known);
      const shortCuts = result.shortCuts.filter((cut) => !cut.known);
      const known = [...result.knownOffenders, ...result.spills, ...result.shortCuts].filter((item) => item.known);
      for (const item of known) knownSeen.set(item.known, [...(knownSeen.get(item.known) ?? []), label]);
      const status = result.overflow || shortCuts.length || spills.length ? "FAIL" : "OK  ";
      const cuts = result.cuts.map((cut) => cut.at).join(", ");
      console.log(
        `${status} ${label}  scrollWidth ${result.scrollWidth}${result.overflow ? `  dépasse de ${result.overflow} px` : ""}` +
          `${result.knownOverflow ? `  (connu : dépasse de ${result.knownOverflow} px)` : ""}` +
          `${known.length ? `  (connu : ${[...new Set(known.map((item) => item.known))].join(", ")})` : ""}${cuts ? `  (coupe : ${cuts})` : ""}`,
      );
      // Page dont l'URL porte la langue : <main lang> donne la langue du contenu ; en
      // néerlandais, l'en-tête et le pied de page (et donc <html lang>) sont en anglais.
      if (!target.routeLocale && result.lang !== target.locale) failures.push(`${label} : langue ${result.lang}`);
      if (result.overflow) {
        failures.push(`${label} : dépasse de ${result.overflow} px`);
        for (const item of result.offenders) console.log(`       ${item.right} px  ${item.what}  « ${item.text} »`);
      }
      for (const item of spills) {
        console.log(`       texte hors cadre : ${item.right} > ${item.frameRight} px  ${item.what}  « ${item.text} »`);
        failures.push(`${label} : texte hors de son cadre de ${Math.ceil(item.right - item.frameRight)} px « ${item.text} »`);
      }
      for (const cut of shortCuts) {
        console.log(`       mot coupé : ${cut.at}  ${cut.where}`);
        failures.push(`${label} : mot coupé « ${cut.at} », moins de ${MIN_LETTERS_AROUND_CUT} lettres d'un côté`);
      }
    }

    // 2. Haut de l'accueil : zone de contenu et coupe du titre.
    for (const target of HOME_PAGES.filter((item) => (!locales || locales.includes(item.locale)) && (!onlyPaths || onlyPaths.includes(item.path)))) {
      for (const width of WIDTHS) {
        const { result } = await measureHero(browser, target, width);
        const overflow = overflowOf(result);
        const fmt = (edge) => (edge ? `${edge.left}–${edge.right}` : "—");
        console.log(
          `${overflow ? "FAIL" : "OK  "} haut de l'accueil ${target.locale} ${width} px  titre ${fmt(result.h1Text)}  ` +
            `texte ${fmt(result.text)}  boutons ${fmt(result.buttons)}  colonne ${fmt(result.column)}  haut de page ${fmt(result.hero)}`,
        );
        if (overflow) failures.push(`haut de l'accueil ${target.locale} ${width} px : dépasse de ${overflow} px`);
        const cuts = result.titleCuts.map((cut) => cut.at).join(", ");
        console.log(`     titre : ${result.titleLines.join(" / ")}${cuts ? `  (coupe : ${cuts})` : ""}`);
        for (const cut of shortCutsOf(result)) {
          failures.push(`haut de l'accueil ${target.locale} ${width} px : titre coupé « ${cut.at} », moins de ${MIN_LETTERS_AROUND_CUT} lettres d'un côté`);
        }
      }
    }
    for (const [id, labels] of knownSeen) {
      console.log(`\nconnu, non corrigé (${id}) : ${[...new Set(labels)].join(" ; ")}`);
    }
    console.log(`\n${jobs.length} mesures de pages entières (${new Set(pages.map((item) => `${item.locale} ${item.path}`)).size} pages × langues, ${WIDTHS.length} largeurs).`);
  } finally {
    await browser.close();
    server?.kill("SIGTERM");
  }
  if (failures.length) {
    console.log(`\n${failures.length} défaut(s) :\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`Aucun dépassement, aucune coupe de mot à moins de ${MIN_LETTERS_AROUND_CUT} lettres.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
