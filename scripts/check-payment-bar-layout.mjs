// Barre fixe du bas (téléphone) à l'étape de paiement du tunnel de réservation :
// à 320, 360, 375 et 390 px, en FR, EN, ES et DE, le badge de disponibilité,
// le libellé du total, le montant et le bouton ne se recouvrent pas, et le
// bouton reste entièrement visible et cliquable.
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

async function openPaymentStep(context, locale, width) {
  const page = await context.newPage();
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
  // Attend le badge de disponibilité et le bouton de paiement (hors simulation).
  await page.waitForFunction(
    (bar) => {
      const element = document.querySelector(bar);
      return Boolean(element?.querySelector("span.rounded-full.bg-emerald-100") && element.querySelector("button.bg-green-600"));
    },
    BAR,
    { timeout: 20000 }
  );
  await page.waitForTimeout(500);
  return page;
}

function measure(page) {
  return page.evaluate((bar) => {
    const root = document.querySelector(bar);
    const parts = {
      label: root.querySelector("span.uppercase"),
      badge: root.querySelector("span.rounded-full"),
      amount: root.querySelector("p[data-no-translate]"),
      button: root.querySelector("button.bg-green-600"),
    };
    const box = Object.fromEntries(Object.entries(parts).map(([key, element]) => [key, element.getBoundingClientRect()]));
    // Écart entre deux boîtes : vertical si elles sont sur des lignes
    // différentes, sinon horizontal. Négatif = recouvrement.
    const gap = (a, b) => {
      const dy = Math.max(b.top - a.bottom, a.top - b.bottom);
      const dx = Math.max(b.left - a.right, a.left - b.right);
      return Math.round(dy >= 0 ? dy : dx);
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
      badgeButton: gap(box.badge, button),
      labelButton: gap(box.label, button),
      amountButton: gap(box.amount, button),
      badgeLabel: gap(box.badge, box.label),
      badgeAmount: gap(box.badge, box.amount),
      buttonVisible: button.left >= 0 && button.right <= window.innerWidth && button.bottom <= window.innerHeight,
      buttonOnTop: points.every(([x, y]) => parts.button.contains(document.elementFromPoint(x, y))),
      buttonEnabled: !parts.button.disabled,
    };
  }, BAR);
}

const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext();
await context.route("**/*", (route) => {
  const { hostname, pathname } = new URL(route.request().url());
  if (!["localhost", "127.0.0.1"].includes(hostname)) return route.abort();
  if (/^\/api\/(bookings|stripe)/.test(pathname) && route.request().method() !== "GET") {
    return route.fulfill({ status: 418, body: "{}" });
  }
  return route.continue();
});

const rows = [];
const failures = [];
try {
  await signIn(context);
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const page = await openPaymentStep(context, locale, width);
      // Coche les conditions (et le mandat de solde s'il est demandé) pour
      // tester le bouton actif, sans cliquer dessus.
      await page.locator("#legal-checkbox").check();
      const mandate = page.locator("#balance-mandate-checkbox");
      if (await mandate.count()) await mandate.check();
      const result = await measure(page);
      let trialClick = true;
      try {
        await page.locator(`${BAR} button.bg-green-600`).click({ trial: true, timeout: 3000 });
      } catch {
        trialClick = false;
      }
      await page.close();
      rows.push({ locale, width, ...result, trialClick });
      const gaps = ["badgeButton", "labelButton", "amountButton", "badgeLabel", "badgeAmount"];
      for (const key of gaps) {
        if (result[key] < 0) failures.push(`${locale} ${width} px : ${key} = ${result[key]} px`);
      }
      if (!result.buttonVisible) failures.push(`${locale} ${width} px : bouton hors de l'écran`);
      if (!result.buttonEnabled) failures.push(`${locale} ${width} px : bouton resté désactivé`);
      if (!result.buttonOnTop || !trialClick) failures.push(`${locale} ${width} px : bouton recouvert`);
    }
  }
} finally {
  await browser.close();
}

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
  }))
);
if (failures.length > 0) {
  console.error(`Barre de paiement : ${failures.length} défaut(s)\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`Barre de paiement OK : ${rows.length} combinaisons (langue × largeur).`);
