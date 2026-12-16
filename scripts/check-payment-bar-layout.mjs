// Étape de paiement du tunnel de réservation, sur téléphone, à 320, 360, 375
// et 390 px, en FR, EN, ES et DE :
// - barre fixe du bas : le badge de disponibilité, le libellé du total, le
//   montant et le bouton ne se recouvrent pas, et le bouton reste entièrement
//   visible et cliquable ; libellés attendus (bouton, total, onglet 3), bouton
//   et libellé du total sur deux lignes au plus, sans texte ni mot coupé ni montant
//   tronqué ;
// - bouton de paiement : libellé contrasté à 4,5:1 au moins (WCAG AA), qu'il
//   soit désactivé (conditions non cochées) ou actif ;
// - onglets d'étapes : même largeur, texte dans l'onglet, onglets sans
//   recouvrement, numéro sur la ligne du premier mot, coche entièrement visible ;
// - bouton de paiement du formulaire (bas de l'étape 3) et bouton « Retour » :
//   dans le cadre blanc, libellé attendu sur deux lignes au plus, sans mot
//   coupé ni texte tronqué ; note « Un doute sur ce tarif ? » dans le cadre ;
// - boutons de paiement (barre et formulaire) annoncés désactivés (attribut
//   disabled) tant que les conditions ne sont pas cochées ;
// - bas de page défilé jusqu'au bout : aucun texte ni lien sous la barre, avec
//   le compte client et sans compte (pied de page affiché) ;
// - badge « Indisponible » (le plus long, DE « Nicht verfügbar ») : réponse de
//   /api/availability/check interceptée (créneau indisponible), mêmes écarts
//   sans recouvrement, badge sur une ligne et non coupé.
//
// À lancer contre un serveur local (`next start`) avec une base de test :
//   PAYMENT_BAR_BASE_URL=http://127.0.0.1:3105 \
//   PAYMENT_BAR_EMAIL=client@example.test PAYMENT_BAR_PASSWORD=... \
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/chemin/vers/chromium \
//   npm run check:payment-bar
// Le compte client doit avoir un animal au profil complet et vérifié. Le
// navigateur ne sort jamais de localhost, et toute requête d'écriture vers
// /api/bookings ou /api/stripe est interceptée : aucun paiement n'est lancé.
import { chromium } from "playwright-core";

const baseUrl = process.env.PAYMENT_BAR_BASE_URL || "http://127.0.0.1:3000";
const email = process.env.PAYMENT_BAR_EMAIL;
const password = process.env.PAYMENT_BAR_PASSWORD;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
if (!email || !password) {
  console.error("PAYMENT_BAR_EMAIL et PAYMENT_BAR_PASSWORD sont requis.");
  process.exit(1);
}
if (!["localhost", "127.0.0.1"].includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}

const LOCALES = ["fr", "en", "es", "de"];
const WIDTHS = [320, 360, 375, 390];
const BAR = "div.fixed.inset-x-0.bottom-0";
const PAY_BUTTON = `${BAR} button[class*="bg-green-"]`;
const FORM_BUTTON = 'form button[type="submit"][class*="bg-green-"]';
const MIN_CONTRAST = 4.5;
// Libellés attendus (DE relus : bouton de commande, même libellé dans la barre
// et dans le formulaire, à faire valider par un juriste, voir
// src/lib/i18n.de.ts). L'onglet 3 est comparé sans l'espace insécable qui suit
// le numéro.
const DE_PAY = "Zahlungspflichtig buchen";
const EXPECTED = {
  fr: { button: "Payer & confirmer", formButton: "Payer & confirmer 💳", label: "Total estimé", step3: "3. Récapitulatif", unavailable: "Indisponible" },
  en: { button: "Pay & confirm", formButton: "Pay and Confirm 💳", label: "Estimated total", step3: "3. Summary", unavailable: "Unavailable" },
  es: { button: "Pagar y confirmar", formButton: "Pagar y confirmar 💳", label: "Total estimado", step3: "3. Resumen", unavailable: "No disponible" },
  de: { button: DE_PAY, formButton: `${DE_PAY} 💳`, label: "Geschätzte Gesamtsumme", step3: "3. Übersicht", unavailable: "Nicht verfügbar" },
};

// Séjour en pension de 3 nuits, environ trois mois plus tard.
function draft() {
  const start = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 3 * 24 * 60 * 60 * 1000);
  const day = (date) => date.toISOString().slice(0, 10);
  return {
    isSimulationManual: false,
    serviceType: "BOARDING",
    startDate: day(start),
    endDate: day(end),
    startTime: "18:00",
    endTime: "10:00",
    step: 3,
  };
}

async function signIn(context) {
  const page = await context.newPage();
  const csrf = await page.request.get(`${baseUrl}/api/auth/csrf`);
  const { csrfToken } = await csrf.json();
  await page.request.post(`${baseUrl}/api/auth/callback/credentials`, {
    form: { csrfToken, email, password, callbackUrl: `${baseUrl}/booking` },
    maxRedirects: 0,
  });
  await page.close();
  const cookies = await context.cookies();
  if (!cookies.some((cookie) => cookie.name.includes("session-token"))) {
    throw new Error("Connexion du compte client de test impossible.");
  }
}

async function openBooking(context, locale, width, unavailable = false) {
  const page = await context.newPage();
  if (unavailable) {
    await page.route("**/api/availability/check**", (route) => {
      const startDate = new URL(route.request().url()).searchParams.get("startDate");
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: false, unavailableDates: [startDate] }) });
    });
  }
  await page.setViewportSize({ width, height: width === 375 ? 667 : 844 });
  await page.addInitScript(
    ([locale, draft]) => {
      localStorage.setItem("la-patte-doree-language", locale);
      localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
      document.cookie = `site-locale=${locale}; path=/`;
      sessionStorage.setItem("resadog_booking_draft_v1", JSON.stringify(draft));
    },
    [locale, draft()]
  );
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  return page;
}

// `unavailable` : la vérification de disponibilité répond « indisponible »
// (réponse interceptée, aucune donnée modifiée) pour afficher le badge rouge.
async function openPaymentStep(context, locale, width, { unavailable = false } = {}) {
  const page = await openBooking(context, locale, width, unavailable);
  // Attend le badge de disponibilité et le bouton de paiement (hors simulation).
  await page.waitForFunction(
    ([bar, button, badge]) => {
      const element = document.querySelector(bar);
      return Boolean(element?.querySelector(badge) && document.querySelector(button));
    },
    [BAR, PAY_BUTTON, unavailable ? "span.rounded-full.bg-red-100" : "span.rounded-full.bg-emerald-100"],
    { timeout: 20000 }
  );
  await page.waitForTimeout(500);
  return page;
}

function measure(page) {
  return page.evaluate(([bar, payButton]) => {
    const root = document.querySelector(bar);
    const parts = {
      label: root.querySelector("span.uppercase"),
      badge: root.querySelector("span.rounded-full"),
      amount: root.querySelector("p[data-no-translate]"),
      button: document.querySelector(payButton),
    };
    const box = Object.fromEntries(Object.entries(parts).map(([key, element]) => [key, element.getBoundingClientRect()]));
    // Écart entre deux boîtes : vertical si elles sont sur des lignes
    // différentes, sinon horizontal. Négatif = recouvrement.
    const gap = (a, b) => {
      const dy = Math.max(b.top - a.bottom, a.top - b.bottom);
      const dx = Math.max(b.left - a.right, a.left - b.right);
      return Math.round(dy >= 0 ? dy : dx);
    };
    // Lignes d'un texte (sommets distincts de ses rectangles).
    const lines = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
    };
    // Texte plus large que sa boîte (débordement ou montant tronqué).
    const clipped = (element) => element.scrollWidth > element.clientWidth;
    // Marge horizontale (px) entre la ligne de texte la plus large et la zone
    // de contenu du bouton (négatif = texte plus large que le bouton).
    const textMargin = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const content = rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = new Map();
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        const top = Math.round(r.top);
        const [left, right] = lines.get(top) ?? [r.left, r.right];
        lines.set(top, [Math.min(left, r.left), Math.max(right, r.right)]);
      }
      const widest = Math.max(0, ...[...lines.values()].map(([left, right]) => right - left));
      return Math.round((content - widest) * 10) / 10;
    };
    // Mot réparti sur deux lignes (coupure à l'intérieur d'un mot).
    const splitWords = (element) => {
      const split = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const match of node.nodeValue.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const tops = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
          if (tops.size > 1) split.push(match[0]);
        }
      }
      return split;
    };
    const button = box.button;
    const inset = 6;
    const points = [
      [button.left + button.width / 2, button.top + button.height / 2],
      [button.left + inset, button.top + inset],
      [button.right - inset, button.top + inset],
      [button.left + inset, button.bottom - inset],
      [button.right - inset, button.bottom - inset],
    ];
    return {
      button: parts.button.textContent.trim(),
      label: parts.label.textContent.trim(),
      buttonWidth: Math.round(button.width),
      buttonLines: lines(parts.button),
      buttonClipped: clipped(parts.button),
      buttonSplitWords: splitWords(parts.button),
      buttonMargin: textMargin(parts.button),
      labelLines: lines(parts.label),
      labelClipped: clipped(parts.label),
      amountClipped: clipped(parts.amount),
      badge: parts.badge.textContent.trim(),
      badgeWidth: Math.round(box.badge.width),
      badgeLines: lines(parts.badge),
      badgeClipped: clipped(parts.badge) || box.badge.right > window.innerWidth,
      badgeButton: gap(box.badge, button),
      labelButton: gap(box.label, button),
      amountButton: gap(box.amount, button),
      badgeLabel: gap(box.badge, box.label),
      badgeAmount: gap(box.badge, box.amount),
      buttonVisible: button.left >= 0 && button.right <= window.innerWidth && button.bottom <= window.innerHeight,
      buttonOnTop: points.every(([x, y]) => parts.button.contains(document.elementFromPoint(x, y))),
      buttonEnabled: !parts.button.disabled,
      barHeight: Math.round(root.getBoundingClientRect().height),
    };
  }, [BAR, PAY_BUTTON]);
}

// Bas de l'étape 3 : bouton de paiement du formulaire, bouton « Retour » et
// note « Un doute sur ce tarif ? », comparés au cadre blanc du formulaire (sa
// zone de contenu, sans la marge intérieure) et à l'écran.
async function measureForm(page) {
  await page.evaluate((formButton) => document.querySelector(formButton).scrollIntoView({ block: "center" }), FORM_BUTTON);
  await page.waitForTimeout(300);
  return page.evaluate((formButton) => {
    const button = document.querySelector(formButton);
    const back = button.parentElement.querySelector('button[type="button"]');
    const note = [...document.querySelectorAll("form p.text-amber-800")][0];
    const frame = button.closest("form").parentElement;
    const style = getComputedStyle(frame);
    const frameRect = frame.getBoundingClientRect();
    const inner = {
      left: frameRect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      right: frameRect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
    };
    const lines = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size;
    };
    const splitWords = (element) => {
      const split = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const match of node.nodeValue.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const tops = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top)));
          if (tops.size > 1) split.push(match[0]);
        }
      }
      return split;
    };
    // Marge horizontale (px) entre la ligne de texte la plus large et la zone
    // de contenu du bouton (négatif = texte plus large que le bouton).
    const textMargin = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const content = rect.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = new Map();
      for (const r of range.getClientRects()) {
        if (r.width === 0) continue;
        const top = Math.round(r.top);
        const [left, right] = lines.get(top) ?? [r.left, r.right];
        lines.set(top, [Math.min(left, r.left), Math.max(right, r.right)]);
      }
      const widest = Math.max(0, ...[...lines.values()].map(([left, right]) => right - left));
      return Math.round((content - widest) * 10) / 10;
    };
    // Débordement hors du cadre (px, positif = dépasse) : boîte et texte.
    const overflow = (element) => {
      const rect = element.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = [...range.getClientRects()].filter((r) => r.width > 0);
      const left = Math.min(rect.left, ...text.map((r) => r.left));
      const right = Math.max(rect.right, ...text.map((r) => r.right));
      return Math.round(Math.max(inner.left - left, right - inner.right, 0 - left, right - window.innerWidth) * 10) / 10;
    };
    const rect = button.getBoundingClientRect();
    const inset = 6;
    const points = [
      [rect.left + rect.width / 2, rect.top + rect.height / 2],
      [rect.left + inset, rect.top + inset],
      [rect.right - inset, rect.top + inset],
      [rect.left + inset, rect.bottom - inset],
      [rect.right - inset, rect.bottom - inset],
    ];
    return {
      text: button.textContent.trim(),
      buttonWidth: Math.round(rect.width),
      buttonHeight: Math.round(rect.height),
      margin: textMargin(button),
      frameWidth: Math.round(inner.right - inner.left),
      overflow: overflow(button),
      backOverflow: overflow(back),
      lines: lines(button),
      clipped: button.scrollWidth > button.clientWidth,
      splitWords: splitWords(button),
      onTop: points.every(([x, y]) => button.contains(document.elementFromPoint(x, y))),
      disabled: button.disabled,
      note: note ? note.textContent.trim() : null,
      noteOverflow: note ? overflow(note) : null,
    };
  }, FORM_BUTTON);
}

// Bouton de paiement de la barre et du formulaire annoncés désactivés :
// attribut disabled (ou aria-disabled="true").
function announcedDisabled(page) {
  return page.evaluate(
    (selectors) =>
      selectors.map((selector) => {
        const element = document.querySelector(selector);
        return Boolean(element && (element.disabled || element.getAttribute("aria-disabled") === "true"));
      }),
    [PAY_BUTTON, FORM_BUTTON]
  );
}

// Contraste du libellé du bouton de paiement sur son fond, opacité du bouton
// comprise, posé sur le fond de la barre (lui-même sur fond blanc).
function measureContrast(page) {
  return page.evaluate(([bar, payButton]) => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const rgba = (css) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000";
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = ([r, g, b, a], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
    const mix = (top, under, alpha) => over([...top, alpha], under);
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const button = document.querySelector(payButton);
    const style = getComputedStyle(button);
    const barBackground = over(rgba(getComputedStyle(document.querySelector(bar)).backgroundColor), [255, 255, 255]);
    const buttonBackground = over(rgba(style.backgroundColor), barBackground);
    const text = over(rgba(style.color), buttonBackground);
    const opacity = Number(style.opacity);
    const finalBackground = mix(buttonBackground, barBackground, opacity);
    const finalText = mix(text, barBackground, opacity);
    const [light, dark] = [luminance(finalBackground), luminance(finalText)].sort((a, b) => b - a);
    const hex = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
    return {
      disabled: button.disabled,
      ratio: Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100,
      text: hex(finalText),
      background: hex(finalBackground),
    };
  }, [BAR, PAY_BUTTON]);
}

// Onglets « 1. … », « 2. … », « 3. … » en haut du tunnel.
async function measureSteps(page) {
  await page.evaluate(() => {
    document.querySelector('button[aria-current="step"]').closest("nav").scrollIntoView({ block: "center" });
  });
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    const nav = document.querySelector('button[aria-current="step"]').closest("nav");
    const tabs = [...nav.querySelectorAll(":scope > button")];
    const contentBox = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        left: rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
        right: rect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
        top: rect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop),
        bottom: rect.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom),
      };
    };
    const results = tabs.map((tab) => {
      const box = contentBox(tab);
      const textNodes = [];
      const walker = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) textNodes.push(walker.currentNode);
      const text = textNodes.map((node) => node.nodeValue).join("");
      // Débordement horizontal du texte hors de la zone de contenu de l'onglet
      // (px). La hauteur des glyphes dépasse la ligne (leading-tight) : le
      // vertical n'est pas mesuré.
      let textOverflow = 0;
      const lineTops = new Set();
      for (const node of textNodes) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width === 0) continue;
          lineTops.add(Math.round(rect.top));
          textOverflow = Math.max(textOverflow, box.left - rect.left, rect.right - box.right);
        }
      }
      // Le numéro (« 1. ») et le premier mot sur la même ligne.
      let numberWithWord = false;
      const first = textNodes[0];
      const match = first?.nodeValue.match(/^(\s*\d+\.)[\s ]+(\S)/);
      if (match) {
        const top = (start, end) => {
          const range = document.createRange();
          range.setStart(first, start);
          range.setEnd(first, end);
          return Math.round(range.getClientRects()[0].top);
        };
        const wordStart = match[0].length - 1;
        numberWithWord = top(match[1].length - 1, match[1].length) === top(wordStart, wordStart + 1);
      }
      const icon = tab.querySelector("svg");
      let iconVisible = null;
      if (icon) {
        const rect = icon.getBoundingClientRect();
        const inside = rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && rect.top >= box.top - 0.5 && rect.bottom <= box.bottom + 0.5;
        const corners = [[rect.left + 1, rect.top + 1], [rect.right - 1, rect.top + 1], [rect.left + 1, rect.bottom - 1], [rect.right - 1, rect.bottom - 1]];
        iconVisible = inside && corners.every(([x, y]) => icon.contains(document.elementFromPoint(x, y)));
      }
      const rect = tab.getBoundingClientRect();
      return { text, left: rect.left, right: rect.right, width: rect.width, textOverflow: Math.round(textOverflow), lines: lineTops.size, numberWithWord, iconVisible };
    });
    const navRect = nav.getBoundingClientRect();
    const widths = results.map((result) => result.width);
    return {
      lang: document.documentElement.lang,
      tabs: results,
      gaps: results.slice(1).map((result, index) => Math.round(result.left - results[index].right)),
      outside: Math.round(Math.max(navRect.left - results[0].left, results[2].right - Math.min(navRect.right, window.innerWidth))),
      widthSpread: Math.round((Math.max(...widths) - Math.min(...widths)) * 10) / 10,
    };
  });
}

// Défile jusqu'en bas et mesure l'écart entre le dernier texte ou lien visible
// et le haut de la barre fixe (négatif = caché sous la barre).
async function measureBottom(page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  return page.evaluate((bar) => {
    const barTop = document.querySelector(bar).getBoundingClientRect().top;
    const fixedAncestor = (element) => {
      for (let node = element; node && node !== document.body; node = node.parentElement) {
        const position = getComputedStyle(node).position;
        if (position === "fixed" || position === "sticky") return true;
      }
      return false;
    };
    const visible = (element) => {
      const style = getComputedStyle(element);
      return style.visibility !== "hidden" && Number(style.opacity) > 0;
    };
    let lowest = -Infinity;
    let lowestText = "";
    const consider = (rect, label) => {
      if (rect.width <= 1 || rect.height <= 1) return;
      if (rect.bottom > lowest) {
        lowest = rect.bottom;
        lowestText = label;
      }
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!node.nodeValue.trim() || !parent || ["SCRIPT", "STYLE", "NOSCRIPT"].includes(parent.tagName)) continue;
      if (fixedAncestor(parent) || !visible(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) consider(rect, node.nodeValue.trim().slice(0, 40));
    }
    for (const element of document.querySelectorAll("a, button, input, img")) {
      if (fixedAncestor(element) || !visible(element)) continue;
      consider(element.getBoundingClientRect(), element.textContent.trim().slice(0, 40) || element.tagName);
    }
    return {
      gap: Math.round(barTop - lowest),
      barHeight: Math.round(window.innerHeight - barTop),
      last: lowestText,
      footer: Boolean(document.querySelector("footer")),
    };
  }, BAR);
}

const browser = await chromium.launch({ executablePath, headless: true });
const guard = (route) => {
  const { hostname, pathname } = new URL(route.request().url());
  if (!["localhost", "127.0.0.1"].includes(hostname)) return route.abort();
  if (/^\/api\/(bookings|stripe)/.test(pathname) && route.request().method() !== "GET") {
    return route.fulfill({ status: 418, body: "{}" });
  }
  return route.continue();
};
const context = await browser.newContext();
await context.route("**/*", guard);
const visitorContext = await browser.newContext();
await visitorContext.route("**/*", guard);

const rows = [];
const formRows = [];
const stepRows = [];
const bottomRows = [];
const unavailableRows = [];
const failures = [];
try {
  await signIn(context);
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const page = await openPaymentStep(context, locale, width);
      const where = `${locale} ${width} px`;
      const expected = EXPECTED[locale];

      const steps = await measureSteps(page);
      stepRows.push({ locale, width, ...steps });
      if (steps.lang !== locale) failures.push(`${where} : <html lang="${steps.lang}">`);
      if (steps.outside > 0) failures.push(`${where} : onglets hors de l'écran (${steps.outside} px)`);
      if (steps.widthSpread > 1) failures.push(`${where} : onglets de largeurs différentes (${steps.widthSpread} px)`);
      steps.gaps.forEach((gap, index) => {
        if (gap < 0) failures.push(`${where} : onglets ${index + 1} et ${index + 2} se recouvrent (${gap} px)`);
      });
      steps.tabs.forEach((tab, index) => {
        if (tab.textOverflow > 0) failures.push(`${where} : onglet ${index + 1} « ${tab.text} » déborde de ${tab.textOverflow} px`);
        if (!tab.numberWithWord) failures.push(`${where} : onglet ${index + 1}, numéro seul sur sa ligne`);
        if (tab.iconVisible === false) failures.push(`${where} : coche de l'onglet ${index + 1} cachée ou coupée`);
      });
      if (steps.tabs.filter((tab) => tab.iconVisible !== null).length !== 2) {
        failures.push(`${where} : coches attendues sur les onglets 1 et 2`);
      }

      const disabledContrast = await measureContrast(page);
      const [barDisabled, formDisabled] = await announcedDisabled(page);
      if (!barDisabled) failures.push(`${where} : bouton de la barre non annoncé désactivé`);
      if (!formDisabled) failures.push(`${where} : bouton du formulaire non annoncé désactivé`);

      // Coche les conditions (et le mandat de solde s'il est demandé) pour
      // tester le bouton actif, sans cliquer dessus.
      await page.locator("#legal-checkbox").check();
      const mandate = page.locator("#balance-mandate-checkbox");
      if (await mandate.count()) await mandate.check();
      await page.waitForTimeout(300);
      const result = await measure(page);
      const enabledContrast = await measureContrast(page);
      let trialClick = true;
      try {
        await page.locator(PAY_BUTTON).click({ trial: true, timeout: 3000 });
      } catch {
        trialClick = false;
      }
      const form = await measureForm(page);
      formRows.push({ locale, width, ...form });
      if (form.text !== expected.formButton) failures.push(`${where} : bouton du formulaire « ${form.text} » au lieu de « ${expected.formButton} »`);
      if (form.overflow > 0) failures.push(`${where} : bouton du formulaire hors du cadre (${form.overflow} px)`);
      if (form.backOverflow > 0) failures.push(`${where} : bouton « Retour » hors du cadre (${form.backOverflow} px)`);
      if (form.lines > 2) failures.push(`${where} : bouton du formulaire sur ${form.lines} lignes`);
      if (form.clipped) failures.push(`${where} : libellé du bouton du formulaire plus large que le bouton`);
      if (form.splitWords.length) failures.push(`${where} : mot coupé dans le bouton du formulaire (${form.splitWords.join(", ")})`);
      if (!form.onTop) failures.push(`${where} : bouton du formulaire recouvert`);
      if (form.disabled) failures.push(`${where} : bouton du formulaire resté désactivé`);
      if (!form.note) failures.push(`${where} : note « Un doute sur ce tarif ? » absente`);
      else if (form.noteOverflow > 0) failures.push(`${where} : note hors du cadre (${form.noteOverflow} px)`);
      const bottom = await measureBottom(page);
      await page.close();
      rows.push({ locale, width, ...result, trialClick, disabledContrast, enabledContrast });
      bottomRows.push({ visitor: "client", locale, width, ...bottom });
      const gaps = ["badgeButton", "labelButton", "amountButton", "badgeLabel", "badgeAmount"];
      for (const key of gaps) {
        if (result[key] < 0) failures.push(`${where} : ${key} = ${result[key]} px`);
      }
      if (result.button !== expected.button) failures.push(`${where} : bouton « ${result.button} » au lieu de « ${expected.button} »`);
      if (result.label !== expected.label) failures.push(`${where} : libellé « ${result.label} » au lieu de « ${expected.label} »`);
      const step3 = steps.tabs[2].text.replace(/\u00a0/g, " ").trim();
      if (step3 !== expected.step3) failures.push(`${where} : onglet 3 « ${step3} » au lieu de « ${expected.step3} »`);
      if (result.buttonLines > 2) failures.push(`${where} : bouton sur ${result.buttonLines} lignes`);
      if (result.buttonClipped) failures.push(`${where} : libellé du bouton plus large que le bouton`);
      if (result.buttonSplitWords.length) failures.push(`${where} : mot coupé dans le bouton (${result.buttonSplitWords.join(", ")})`);
      if (result.labelLines > 2) failures.push(`${where} : libellé du total sur ${result.labelLines} lignes`);
      if (result.labelClipped) failures.push(`${where} : libellé du total coupé`);
      if (result.amountClipped) failures.push(`${where} : montant tronqué`);
      if (!result.buttonVisible) failures.push(`${where} : bouton hors de l'écran`);
      if (!result.buttonEnabled) failures.push(`${where} : bouton resté désactivé`);
      if (!result.buttonOnTop || !trialClick) failures.push(`${where} : bouton recouvert`);
      if (!disabledContrast.disabled) failures.push(`${where} : bouton actif avant d'avoir coché les conditions`);
      for (const [state, contrast] of [["désactivé", disabledContrast], ["actif", enabledContrast]]) {
        if (contrast.ratio < MIN_CONTRAST) {
          failures.push(`${where} : bouton ${state}, contraste ${contrast.ratio}:1 (${contrast.text} sur ${contrast.background})`);
        }
      }
      if (bottom.gap < 0) failures.push(`${where} : « ${bottom.last} » caché sous la barre (${bottom.gap} px)`);

      // Sans compte : le pied de page est affiché sous le tunnel.
      if (width === 320 || width === 375) {
        const visitor = await openBooking(visitorContext, locale, width);
        await visitor.waitForSelector(BAR);
        await visitor.waitForTimeout(500);
        const visitorBottom = await measureBottom(visitor);
        await visitor.close();
        bottomRows.push({ visitor: "sans compte", locale, width, ...visitorBottom });
        if (!visitorBottom.footer) failures.push(`${where}, sans compte : pied de page absent`);
        if (visitorBottom.gap < 0) {
          failures.push(`${where}, sans compte : « ${visitorBottom.last} » caché sous la barre (${visitorBottom.gap} px)`);
        }
      }
    }
  }

  // Badge « Indisponible » (créneau indisponible), conditions cochées.
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const page = await openPaymentStep(context, locale, width, { unavailable: true });
      const where = `${locale} ${width} px, indisponible`;
      await page.locator("#legal-checkbox").check();
      const mandate = page.locator("#balance-mandate-checkbox");
      if (await mandate.count()) await mandate.check();
      await page.waitForTimeout(300);
      const result = await measure(page);
      let trialClick = true;
      try {
        await page.locator(PAY_BUTTON).click({ trial: true, timeout: 3000 });
      } catch {
        trialClick = false;
      }
      await page.close();
      unavailableRows.push({ locale, width, ...result, trialClick });
      for (const key of ["badgeButton", "labelButton", "amountButton", "badgeLabel", "badgeAmount"]) {
        if (result[key] < 0) failures.push(`${where} : ${key} = ${result[key]} px`);
      }
      if (result.badge !== EXPECTED[locale].unavailable) failures.push(`${where} : badge « ${result.badge} » au lieu de « ${EXPECTED[locale].unavailable} »`);
      if (result.badgeLines > 1) failures.push(`${where} : badge sur ${result.badgeLines} lignes`);
      if (result.badgeClipped) failures.push(`${where} : badge coupé`);
      if (result.buttonLines > 2) failures.push(`${where} : bouton sur ${result.buttonLines} lignes`);
      if (result.buttonSplitWords.length) failures.push(`${where} : mot coupé dans le bouton (${result.buttonSplitWords.join(", ")})`);
      if (result.amountClipped) failures.push(`${where} : montant tronqué`);
      if (!result.buttonVisible) failures.push(`${where} : bouton hors de l'écran`);
      if (!result.buttonOnTop || !trialClick) failures.push(`${where} : bouton recouvert`);
    }
  }
} finally {
  await browser.close();
}

console.log("Barre de paiement (conditions cochées)");
console.table(
  rows.map((row) => ({
    langue: row.locale,
    largeur: row.width,
    "badge/bouton": row.badgeButton,
    "libellé/bouton": row.labelButton,
    "montant/bouton": row.amountButton,
    "badge/libellé": row.badgeLabel,
    "badge/montant": row.badgeAmount,
    cliquable: row.buttonOnTop && row.trialClick,
    bouton: row.button,
    "bouton px": row.buttonWidth,
    "marge texte": row.buttonMargin,
    "lignes bouton/libellé": `${row.buttonLines}/${row.labelLines}`,
    "hauteur barre": row.barHeight,
  }))
);
console.log("Bouton du formulaire, bas de l'étape 3 (débordement hors du cadre en px, positif = dépasse)");
console.table(
  formRows.map((row) => ({
    langue: row.locale,
    largeur: row.width,
    bouton: row.text,
    "bouton px": `${row.buttonWidth}×${row.buttonHeight}`,
    "marge texte": row.margin,
    "cadre px": row.frameWidth,
    lignes: row.lines,
    "hors cadre": row.overflow,
    "Retour hors cadre": row.backOverflow,
    "note hors cadre": row.noteOverflow,
    cliquable: row.onTop,
  }))
);
console.log(`Contraste du libellé du bouton (minimum ${MIN_CONTRAST}:1)`);
console.table(
  rows.map((row) => ({
    langue: row.locale,
    largeur: row.width,
    désactivé: `${row.disabledContrast.ratio}:1 (${row.disabledContrast.text} sur ${row.disabledContrast.background})`,
    actif: `${row.enabledContrast.ratio}:1 (${row.enabledContrast.text} sur ${row.enabledContrast.background})`,
  }))
);
console.log("Onglets d'étapes (débordement du texte en px, lignes, coche visible)");
console.table(
  stepRows.map((row) => ({
    langue: row.locale,
    largeur: row.width,
    largeurs: row.tabs.map((tab) => Math.round(tab.width)).join("/"),
    écarts: row.gaps.join("/"),
    ...Object.fromEntries(
      row.tabs.map((tab, index) => [
        `onglet ${index + 1}`,
        `${tab.textOverflow} px, ${tab.lines} l.${tab.numberWithWord ? "" : ", n° seul"}${tab.iconVisible === null ? "" : tab.iconVisible ? ", ✓" : ", ✓ cachée"}`,
      ])
    ),
  }))
);
console.log("Barre de paiement, créneau indisponible (écarts en px, négatif = recouvrement)");
console.table(
  unavailableRows.map((row) => ({
    langue: row.locale,
    largeur: row.width,
    badge: row.badge,
    "badge px": row.badgeWidth,
    "badge/bouton": row.badgeButton,
    "badge/montant": row.badgeAmount,
    "badge/libellé": row.badgeLabel,
    "libellé/bouton": row.labelButton,
    "montant/bouton": row.amountButton,
    cliquable: row.buttonOnTop && row.trialClick,
    "lignes bouton/libellé": `${row.buttonLines}/${row.labelLines}`,
    "hauteur barre": row.barHeight,
  }))
);
console.log("Bas de page défilé (écart entre le dernier texte ou lien et la barre)");
console.table(
  bottomRows.map((row) => ({
    compte: row.visitor,
    langue: row.locale,
    largeur: row.width,
    "hauteur barre": row.barHeight,
    écart: row.gap,
    "dernier élément": row.last,
  }))
);
if (failures.length > 0) {
  console.error(`Étape de paiement : ${failures.length} défaut(s)\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`Étape de paiement OK : ${rows.length} combinaisons (langue × largeur), ${unavailableRows.length} avec créneau indisponible, ${bottomRows.length} bas de page.`);
