// Recalcul du code promo sur la page de réservation (brief coupon-recalcul,
// parties 3, 5, 7, 8 et 15), joué dans le navigateur à 390 px :
// - M-A1 (montant mis à jour), M-A2 (code plus utilisé), M-A3 (code de
//   nouveau utilisé) après un changement de dates, ancien total barré ;
// - M-B (code désappliqué, raison traduite, code gardé, version courte collée
//   à la barre, « Voir la raison » → champ) ;
// - M-C (409 PRICE_CHANGED) et offre 1re réservation (409) : « Voir le
//   nouveau total » → titre du récapitulatif, puis de nouveau « Payer » ;
// - M-D (code tapé non validé : rien n'est envoyé, focus dans le champ) ;
// - M-E (calcul en cours : bouton grisé par aria-disabled) ;
// - M-F (401, 429, 500, réseau, 400 « Code et montant requis » : code gardé,
//   « Réessayer ») ;
// - plafonnement (message de succès, sans bandeau) ;
// - dix changements rapides : un seul appel ; réponse d'une demande
//   remplacée ignorée ; code et total envoyés à /api/bookings ;
// - coupon automatique : silencieux au chargement, M-B s'il était appliqué,
//   pas de nouvel essai ensuite.
//
// Un compte client fictif (un chien) et des codes fictifs sont créés dans une
// base locale seulement, puis supprimés. Le navigateur ne sort jamais de
// localhost ; toute écriture vers /api/bookings ou /api/stripe reçoit une
// réponse simulée : aucune réservation n'est créée, aucun paiement lancé.
// 409, 429, 5xx et panne réseau sont des réponses interceptées.
//
//   COUPON_RECALC_BASE_URL=http://localhost:3105 DATABASE_URL=postgresql://…@127.0.0.1:…/… \
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/chemin/vers/chromium \
//   npm run check:coupon-recalcul
// COUPON_RECALC_LOCALES=fr,de (par défaut fr,en,es,de) ; COUPON_CAPTURES_DIR :
// captures 390 × 844 de chaque état et de la barre allemande à 320, 360, 375
// et 390 px, planches et mesures (mesures.json).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";
import { pickDatesQuick, pickDatesSeries, pickDay, waitForCalendar } from "./calendrier-dates.mjs";

const baseUrl = process.env.COUPON_RECALC_BASE_URL || "http://localhost:3000";
const databaseUrl = process.env.DATABASE_URL;
const LOCAL = ["localhost", "127.0.0.1"];
if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}
if (!databaseUrl || !LOCAL.includes(new URL(databaseUrl).hostname)) {
  console.error("DATABASE_URL doit désigner une base locale (compte et codes fictifs).");
  process.exit(1);
}
const LOCALES = (process.env.COUPON_RECALC_LOCALES || "fr,en,es,de").split(",").map((locale) => locale.trim()).filter(Boolean);
const capturesDir = process.env.COUPON_CAPTURES_DIR || "";
if (capturesDir) fs.mkdirSync(capturesDir, { recursive: true });

const BAR = "div.fixed.inset-x-0.bottom-0";
const BAR_BUTTON = `${BAR} > div.mx-auto > div.shrink-0 > *`;
const PROMO_DARK = "input.w-24.uppercase";
const PROMO_LIGHT = "#promo-code-light";
// Textes attendus (src/lib/coupon-messages.ts), espaces insécables comparées
// comme des espaces.
const TEXT = {
  fr: { promoCode: "Code promo", pay: "Payer & confirmer", checkNewTotal: "Voir le nouveau total", calculating: "Calcul du prix…", chooseDeparture: "Choisissez votre départ", awaitingHint: "Arrivée choisie. Touchez maintenant le jour du départ.", priceToCheck: "Prix à vérifier", recalcFailed: "Nous n'avons pas pu recalculer le prix.", retry: "Réessayer", seeReason: "Voir la raison", clickOk: "Cliquez sur « OK » pour appliquer votre code.", updated: "Mis à jour",
    a1: (b, a, c) => `Le prix est passé de ${b} à ${a}. Votre code ${c} s'applique toujours.`, a2: (b, a, c) => `Le prix est passé de ${b} à ${a}. Votre code ${c} n'est plus utilisé, car une autre remise est plus avantageuse. Il n'est pas consommé.`, a3: (b, a, c) => `Le prix est passé de ${b} à ${a}. Votre code ${c} s'applique maintenant.`,
    mbFull: (c, min) => `Votre code ${c} ne s'applique plus à cette réservation. Un montant minimum de ${min} est requis. Le prix affiché est celui sans le code.`, mbShort: (c) => `Code ${c} non appliqué. Le prix est sans le code.`, mc: (t) => `Le prix a changé : le total est maintenant de ${t}.`, capped: (t) => `Réduction plafonnée à ${t}.`, notUsed: (c) => `Le code ${c} n’est pas utilisé pour cette réservation. Il n’est donc pas consommé.` },
  en: { promoCode: "Promo code", pay: "Pay & confirm", checkNewTotal: "Check the new total", calculating: "Calculating the price…", chooseDeparture: "Choose departure date", awaitingHint: "Arrival selected. Now tap your departure date.", priceToCheck: "Price to check", recalcFailed: "We could not recalculate the price.", retry: "Try again", seeReason: "See the reason", clickOk: "Click “OK” to apply your code.", updated: "Updated",
    a1: (b, a, c) => `The price went from ${b} to ${a}. Your code ${c} still applies.`, a2: (b, a, c) => `The price went from ${b} to ${a}. Your code ${c} is no longer used because another discount is better. It has not been used up.`, a3: (b, a, c) => `The price went from ${b} to ${a}. Your code ${c} now applies.`,
    mbFull: (c, min) => `Your code ${c} no longer applies to this booking. A minimum booking amount of ${min} is required. The price shown is the price without the code.`, mbShort: (c) => `Code ${c} not applied. The price is shown without the code.`, mc: (t) => `The price has changed: the total is now ${t}.`, capped: (t) => `Discount capped at ${t}.`, notUsed: (c) => `The code ${c} is not used for this booking. It has therefore not been used up.` },
  es: { promoCode: "Código promocional", pay: "Pagar y confirmar", checkNewTotal: "Ver el nuevo total", calculating: "Calculando el precio…", chooseDeparture: "Elija el día de salida", awaitingHint: "Llegada elegida. Ahora toque el día de salida.", priceToCheck: "Precio por comprobar", recalcFailed: "No hemos podido recalcular el precio.", retry: "Reintentar", seeReason: "Ver el motivo", clickOk: "Pulse «OK» para aplicar su código.", updated: "Actualizado",
    a1: (b, a, c) => `El precio ha pasado de ${b} a ${a}. Su código ${c} sigue aplicándose.`, a2: (b, a, c) => `El precio ha pasado de ${b} a ${a}. Su código ${c} ya no se usa porque otro descuento es más ventajoso. No se ha consumido.`, a3: (b, a, c) => `El precio ha pasado de ${b} a ${a}. Su código ${c} se aplica ahora.`,
    mbFull: (c, min) => `Su código ${c} ya no se aplica a esta reserva. Se requiere un importe mínimo de ${min}. El precio mostrado es el precio sin el código.`, mbShort: (c) => `Código ${c} no aplicado. El precio se muestra sin el código.`, mc: (t) => `El precio ha cambiado: el total es ahora de ${t}.`, capped: (t) => `Descuento limitado a ${t}.`, notUsed: (c) => `El código ${c} no se usa en esta reserva. Por lo tanto, no se consume.` },
  de: { promoCode: "Gutscheincode", pay: "Zahlungspflichtig buchen", checkNewTotal: "Gesamtsumme prüfen", calculating: "Preis wird berechnet …", chooseDeparture: "Wählen Sie den Abholtag", awaitingHint: "Ankunft gewählt. Tippen Sie jetzt auf den Abholtag.", priceToCheck: "Preis nicht aktuell", recalcFailed: "Der Preis konnte nicht neu berechnet werden.", retry: "Erneut versuchen", seeReason: "Grund anzeigen", clickOk: "Klicken Sie auf „OK“, um Ihren Code anzuwenden.", updated: "Aktualisiert",
    a1: (b, a, c) => `Der Preis hat sich von ${b} auf ${a} geändert. Ihr Code ${c} gilt weiterhin.`, a2: (b, a, c) => `Der Preis hat sich von ${b} auf ${a} geändert. Ihr Code ${c} wird nicht mehr verwendet, weil ein anderer Rabatt für Sie günstiger ist. Er wird dabei nicht verbraucht.`, a3: (b, a, c) => `Der Preis hat sich von ${b} auf ${a} geändert. Ihr Code ${c} wird jetzt angewendet.`,
    mbFull: (c, min) => `Ihr Code ${c} gilt für diese Buchung nicht mehr. Dieser Code gilt erst ab einem Buchungswert von ${min}. Der angezeigte Preis gilt ohne Code.`, mbShort: (c) => `Code ${c} nicht angewendet. Der Preis gilt ohne Code.`, mc: (t) => `Der Preis hat sich geändert: Die Gesamtsumme beträgt jetzt ${t}.`, capped: (t) => `Rabatt auf ${t} begrenzt.`, notUsed: (c) => `Der Code ${c} wird für diese Buchung nicht verwendet. Er wird daher nicht verbraucht.` },
};
// Montants au format de chaque langue (formatEuroAmount).
const EUR = {
  fr: (v) => `${v.toLocaleString("fr-FR", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }).replace(/ /g, " ")} €`,
  en: (v) => `${v.toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })} €`,
  es: (v) => `${v.toLocaleString("es-ES", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })} €`,
  de: (v) => `${v.toLocaleString("de-DE", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })} €`,
};
const plain = (text) => (text ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();

const failures = [];
function check(condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} ${message}${details && !condition ? ` (${details})` : ""}`);
  if (!condition) failures.push(message);
}

// Pension d'un chien, arrivée un vendredi (pas d'offre semaine) dans plus de
// 60 jours, à 18 h : 45 € par période de 24 h.
function fridayKey(offset) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  while (date.getUTCDay() !== 5) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
const START = fridayKey(70);
const plusDays = (key, days) => {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const db = new pg.Client({ connectionString: databaseUrl });
const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
const created = { users: [], coupons: [] };

async function createCoupon(label, discountType, discountValue, email, minAmount = null) {
  const id = `recalcul-${label}-${crypto.randomUUID()}`;
  const code = `CR${label}${suffix}`;
  await db.query(
    `INSERT INTO "Coupon" (id, code, description, "discountType", "discountValue", "minAmount", "restrictedTo", "applicableServices", "updatedAt")
     VALUES ($1, $2, 'Contrôle local du recalcul', $3, $4, $5, ARRAY[$6], ARRAY[]::"ServiceType"[], now())`,
    [id, code, discountType, discountValue, minAmount, email],
  );
  created.coupons.push(id);
  return { id, code };
}

async function createClient(label, autoCouponLabel) {
  const id = `recalcul-${label}-${crypto.randomUUID()}`;
  const email = `${id}@example.test`;
  const password = crypto.randomBytes(18).toString("base64url");
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "updatedAt")
     VALUES ($1, $2, now(), 'Client fictif', 'CLIENT', $3, now())`,
    [id, email, await bcrypt.hash(password, 10)],
  );
  created.users.push(id);
  await db.query(
    `INSERT INTO "Pet" (id, name, species, breed, "birthDate", "birthDateProofUrl", "birthDateVerifiedAt", weight, gender, "spayedNeutered",
       "medicalInfo", medications, "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact", "ownerId", "updatedAt")
     VALUES ($1, 'Biscuit', 'DOG', 'Beagle', '2021-03-01', 'https://example.test/preuve.pdf', now(), 12, 'MALE', true,
       'Aucune', 'Aucun', 'Calme', 'Matin et soir', 'Vétérinaire fictif', 'Contact fictif', $2, now())`,
    [`${id}-chien`, id],
  );
  const client = { id, email, password };
  if (autoCouponLabel) {
    client.auto = await createCoupon(autoCouponLabel, "PERCENTAGE", 10, email, 150);
    await db.query(`UPDATE "User" SET "autoApplyCouponId" = $1 WHERE id = $2`, [client.auto.id, id]);
  }
  return client;
}

// Chaque scénario se connecte de nouveau et valide des codes : compteurs du
// compte fictif et de l'adresse locale (connexion, disponibilités) remis à
// zéro dans la base locale.
async function resetRateLimit(client) {
  await db.query(
    `DELETE FROM "RateLimitBucket" WHERE key LIKE $1 OR ((key LIKE 'rate-limit:login-ip:%' OR key LIKE 'rate-limit:availability-check:%') AND (key LIKE '%:127.0.0.1' OR key LIKE '%::1'))`,
    [`%${client.id}%`],
  ).catch(() => {});
}

async function cleanup() {
  for (const id of created.users) {
    await db.query(`DELETE FROM "RateLimitBucket" WHERE key LIKE $1`, [`%${id}%`]).catch(() => {});
    await db.query(`DELETE FROM "User" WHERE id = $1`, [id]);
  }
  for (const id of created.coupons) await db.query(`DELETE FROM "Coupon" WHERE id = $1`, [id]);
}

// Contexte connecté, page de réservation à l'étape 2 (pension de `nights`
// nuits). `ctl` : réponses simulées modifiables pendant le scénario.
async function openBooking(browser, client, locale, nights, { auto = null } = {}) {
  await resetRateLimit(client);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ctl = { validate: null, auto, bookings: [], stripe: [], validateCalls: 0, bookingResponse: null };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!LOCAL.includes(url.hostname)) return route.abort();
    if (url.pathname === "/api/user/first-booking-offer") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ eligible: false, reason: null }) });
    }
    if (url.pathname === "/api/coupons/auto" && ctl.auto) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ctl.auto) });
    }
    if (url.pathname === "/api/coupons/validate" && request.method() === "POST") {
      ctl.validateCalls += 1;
      if (ctl.validate) return ctl.validate(route, request);
      return route.continue();
    }
    // Aucune écriture vers les réservations ni Stripe : réponses simulées.
    if (request.method() !== "GET" && /^\/api\/bookings/.test(url.pathname)) {
      ctl.bookings.push(request.postDataJSON());
      const response = ctl.bookingResponse ?? { status: 503, body: { error: "Contrôle local : aucune réservation créée." } };
      return route.fulfill({ status: response.status, contentType: "application/json", body: JSON.stringify(response.body) });
    }
    if (request.method() !== "GET" && /^\/api\/stripe/.test(url.pathname)) {
      ctl.stripe.push(request.postDataJSON());
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Contrôle local : aucun paiement." }) });
    }
    return route.continue();
  });
  const page = await context.newPage();
  const { csrfToken } = await (await page.request.get(`${baseUrl}/api/auth/csrf`)).json();
  await page.request.post(`${baseUrl}/api/auth/callback/credentials`, {
    form: { csrfToken, email: client.email, password: client.password, callbackUrl: `${baseUrl}/booking` },
    maxRedirects: 0,
  });
  if (!(await context.cookies()).some((cookie) => cookie.name.includes("session-token"))) {
    throw new Error("Connexion du compte client fictif impossible.");
  }
  await page.addInitScript(([locale, draft]) => {
    localStorage.setItem("la-patte-doree-language", locale);
    localStorage.setItem("la-patte-doree-google-consent-v2", "rejected");
    document.cookie = `site-locale=${locale}; path=/`;
    if (!sessionStorage.getItem("resadog_booking_draft_v1")) sessionStorage.setItem("resadog_booking_draft_v1", JSON.stringify(draft));
  }, [locale, {
    isSimulationManual: false,
    serviceType: "BOARDING",
    startDate: START,
    endDate: plusDays(START, nights),
    startTime: "18:00",
    endTime: "18:00",
    promoCode: "",
    step: 2,
  }]);
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });
  await page.locator(PROMO_DARK).waitFor({ timeout: 20000 });
  await page.waitForFunction((bar) => /€/.test(document.querySelector(`${bar} p[data-no-translate]`)?.textContent ?? ""), BAR, { timeout: 20000 });
  await page.waitForTimeout(300);
  return { context, page, ctl };
}

const barAmount = (page) => page.locator(`${BAR} p[data-no-translate]`).first().textContent().then(plain);
const bannerText = (page) => page.locator(`${BAR} [data-coupon-banner]`).first().textContent().then(plain).catch(() => "");
const bannerKind = (page) => page.locator(`${BAR} [data-coupon-banner]`).first().getAttribute("data-coupon-banner", { timeout: 500 }).catch(() => null);

async function applyCode(page, code, selector = PROMO_DARK) {
  await page.locator(selector).fill(code);
  const response = page.waitForResponse((r) => r.url().includes("/api/coupons/validate"));
  await page.locator(selector).locator("xpath=following-sibling::button").click();
  await response;
  await page.waitForTimeout(300);
}

async function setNights(page, nights) {
  // Arrivée puis nouveau départ cliqués dans le calendrier, sans laisser
  // l'état intermédiaire « 1 nuit » déclencher sa propre revalidation.
  await pickDatesQuick(page, START, plusDays(START, nights));
}

// Changement de dates puis réponse de la revalidation (400 ms après).
async function setNightsAndWait(page, nights) {
  const response = page.waitForResponse((r) => r.url().includes("/api/coupons/validate"), { timeout: 10000 });
  await setNights(page, nights);
  await response;
  await page.waitForTimeout(300);
}

async function gotoStep(page, step) {
  await page.waitForFunction((n) => {
    const tab = [...document.querySelectorAll("button")].find((button) => new RegExp(`^\\s*${n}\\.`).test(button.textContent));
    return tab && !tab.disabled;
  }, step, { timeout: 15000 });
  await page.locator("button", { hasText: new RegExp(`^\\s*${step}\\.`) }).first().click();
  await page.waitForTimeout(step === 3 ? 700 : 500);
}

async function acceptConditions(page) {
  await page.locator("#legal-checkbox").check();
  const mandate = page.locator("#balance-mandate-checkbox");
  if (await mandate.count()) await mandate.check();
}

// Mesures : bouton de la barre, texte coupé dans la barre et les messages,
// largeur de la page.
async function measure(page) {
  return page.evaluate(([bar, barButton]) => {
    const button = document.querySelector(barButton);
    const width = window.innerWidth;
    const clipped = [];
    const scope = [document.querySelector(bar), ...document.querySelectorAll("[data-coupon-banner], [role='alert'], #promo-code-message-light, #promo-code-message-dark")].filter(Boolean);
    for (const root of scope) {
      for (const element of [root, ...root.querySelectorAll("*")]) {
        if (!element.textContent.trim() || element.closest("[inert]")) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const style = getComputedStyle(element);
        const overflow = element.scrollWidth > element.clientWidth + 1 && style.overflow !== "visible";
        if (rect.left < -0.5 || rect.right > width + 0.5 || overflow) clipped.push(`${element.tagName.toLowerCase()} « ${element.textContent.trim().slice(0, 40)} »`);
      }
    }
    return {
      buttonWidth: button ? Math.round(button.getBoundingClientRect().width) : null,
      buttonText: button?.textContent.trim() ?? "",
      pageScrollWidth: document.documentElement.scrollWidth,
      viewport: width,
      clipped: [...new Set(clipped)],
    };
  }, [BAR, BAR_BUTTON]);
}

const measurements = [];
const capturesByState = {};
async function capture(page, state, locale, { width = 390, scrollTo = null, name = null } = {}) {
  if (width !== 390) await page.setViewportSize({ width, height: 844 });
  if (scrollTo) await page.locator(scrollTo).first().evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(250);
  const result = await measure(page);
  const fileName = name ?? `coupon-${state}-${locale}-${width}.png`;
  check(result.clipped.length === 0, `${locale} ${state} ${width} px : rien de coupé`, result.clipped.join(", "));
  check(result.pageScrollWidth <= result.viewport, `${locale} ${state} ${width} px : largeur de la page ${result.pageScrollWidth} ≤ ${result.viewport}`);
  check(result.buttonWidth === null || result.buttonWidth >= 118, `${locale} ${state} ${width} px : bouton de la barre ${result.buttonWidth} px ≥ 118`);
  if (capturesDir) {
    await page.screenshot({ path: path.join(capturesDir, fileName) });
    measurements.push({ file: fileName, ...result });
    if (width === 390 && !name) (capturesByState[state] ??= []).push({ locale, file: fileName });
  }
  if (width !== 390) await page.setViewportSize({ width: 390, height: 844 });
}

// Ordinateur (1280 × 900) : bandeau au-dessus de la rangée Retour / Payer, au
// moins 12 px entre les deux, bandeau et boutons visibles ensemble (revue
// Design de bc559ad). Captures coupon-<état>-etape<n>-<langue>-1280.png.
const BANNER_SLOT = "div.md\\:block.empty\\:hidden";
async function desktopGap(page, state, step, locale) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(400);
  await page.evaluate((slot) => {
    const filled = [...document.querySelectorAll(slot)].find((element) => element.querySelector("[data-coupon-banner]"));
    filled?.scrollIntoView({ block: "center" });
  }, BANNER_SLOT);
  await page.waitForTimeout(250);
  const result = await page.evaluate((slot) => {
    const filled = [...document.querySelectorAll(slot)].find((element) => element.querySelector("[data-coupon-banner]"));
    if (!filled?.nextElementSibling) return null;
    const banner = filled.querySelector("[data-coupon-banner]").getBoundingClientRect();
    const row = filled.nextElementSibling.getBoundingClientRect();
    return { gap: Math.round((row.top - banner.bottom) * 10) / 10, visible: banner.top >= 0 && row.bottom <= window.innerHeight };
  }, BANNER_SLOT);
  const label = `${locale} ${state} étape ${step} 1280 px`;
  check(result !== null, `${label} : bandeau au-dessus de la rangée de boutons`);
  if (result) {
    check(result.gap >= 12, `${label} : écart bandeau / boutons ${result.gap} px ≥ 12`, `${result.gap} px`);
    check(result.visible, `${label} : bandeau et boutons visibles ensemble`);
  }
  if (capturesDir) {
    const file = `coupon-${state}-etape${step}-${locale}-1280.png`;
    await page.screenshot({ path: path.join(capturesDir, file) });
    measurements.push({ file, ...result });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
}

// Sans bandeau, le conteneur ne prend aucune place (aucun espace vide).
async function desktopNoBanner(page, step, locale) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(400);
  const hidden = await page.evaluate((slot) => [...document.querySelectorAll(slot)].every((element) => element.childElementCount > 0 || getComputedStyle(element).display === "none"), BANNER_SLOT);
  check(hidden, `${locale} étape ${step} 1280 px : sans bandeau, aucun espace vide au-dessus des boutons`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
}

// --- Scénarios -------------------------------------------------------------

async function scenarioPriceUpdated(browser, client, codes, locale) {
  const t = TEXT[locale];
  const euro = EUR[locale];
  // M-A1 : 2 → 4 nuits avec 10 % (81 € → 162 €).
  {
    const { context, page, ctl } = await openBooking(browser, client, locale, 2);
    check(await page.locator('[aria-live="polite"].sr-only').count() === 1, `${locale} : zone aria-live polie présente dès le chargement`);
    await applyCode(page, codes.pct10.code);
    check(plain(await barAmount(page)) === plain(euro(81)), `${locale} : code appliqué, barre ${euro(81)}`, await barAmount(page));
    const callsBefore = ctl.validateCalls;
    // Dix changements rapides (60 ms d'écart, dans la page) : un seul appel, 400 ms après le dernier.
    await pickDatesSeries(page, START, Array.from({ length: 10 }, (_, i) => plusDays(START, 3 + (i % 2))), 60);
    await page.waitForTimeout(150);
    check(ctl.validateCalls === callsBefore, `${locale} : aucun appel pendant la série de changements`, String(ctl.validateCalls - callsBefore));
    check(plain(await page.locator(`${BAR}`).textContent()).includes(plain(t.calculating)), `${locale} : M-E « ${t.calculating} » dans la barre pendant l'attente`);
    await page.waitForResponse((r) => r.url().includes("/api/coupons/validate"));
    await page.waitForTimeout(500);
    check(ctl.validateCalls === callsBefore + 1, `${locale} : dix changements rapides, un seul appel`, String(ctl.validateCalls - callsBefore));
    check(plain(await bannerText(page)) === plain(t.a1(euro(81), euro(162), codes.pct10.code)), `${locale} : M-A1`, await bannerText(page));
    check(plain(await barAmount(page)) === plain(euro(162)), `${locale} : barre au nouveau total ${euro(162)}`);
    await desktopGap(page, "MA1", 2, locale);
    // Récapitulatif : ancien total barré et « Mis à jour ».
    await gotoStep(page, 3);
    check(plain(await page.locator("s").filter({ hasText: "€" }).first().textContent()) === plain(euro(81)), `${locale} : ancien total barré dans le récapitulatif`);
    check((await page.getByText(t.updated, { exact: true }).count()) >= 1, `${locale} : pastille « ${t.updated} »`);
    check(await bannerKind(page) === "PRICE_UPDATED", `${locale} : M-A reste à l'étape 3`);
    await acceptConditions(page);
    // Ligne de remise : libellé écrit dans la langue, code non traduit.
    check(plain(await page.locator("[data-discount-label]").textContent()) === `${t.promoCode} ${codes.pct10.code}`, `${locale} : ligne de remise « ${t.promoCode} ${codes.pct10.code} »`, await page.locator("[data-discount-label]").textContent());
    if (capturesDir && locale !== "fr") await capture(page, "ligne-remise", locale, { scrollTo: "[data-discount-label]", name: `coupon-ligne-remise-${locale}-390.png` });
    if (locale === "es") {
      const dates = page.locator('p.text-orange-700:has-text("Fechas")').first();
      check(/^Fechas: \d+ \S+ al \d+ \S+$/.test(plain(await dates.textContent().catch(() => ""))), "es : « Fechas: » dans le détail du prix", await dates.textContent().catch(() => ""));
      if (capturesDir) await capture(page, "recap-fechas", locale, { scrollTo: 'p.text-orange-700:has-text("Fechas")', name: "coupon-recap-fechas-es-390.png" });
    }
    await capture(page, "MA1", locale, { scrollTo: "#recap-total" });
    if (locale === "de") for (const width of [320, 360, 375, 390]) await capture(page, "MA", locale, { width, name: `coupon-barre-MA-de-${width}.png` });
    // La croix ferme le bandeau ; l'ancien total barré reste.
    await page.locator(`${BAR} [data-coupon-banner] button[aria-label]`).click();
    check(await bannerKind(page) === null, `${locale} : la croix ferme M-A`);
    await desktopNoBanner(page, 3, locale);
    check(await page.locator("s").filter({ hasText: "€" }).count() >= 1, `${locale} : ancien total barré gardé après la croix`);
    // Paiement : code validé et total affiché envoyés.
    await page.locator(BAR_BUTTON).click();
    await page.waitForTimeout(800);
    const sent = ctl.bookings.at(-1);
    check(sent?.promoCode === codes.pct10.code && sent?.expectedTotal === 162, `${locale} : /api/bookings reçoit le code validé et expectedTotal 162`, JSON.stringify(sent && { promoCode: sent.promoCode, expectedTotal: sent.expectedTotal }));
    check(ctl.stripe.length === 0, `${locale} : aucun appel Stripe après le refus simulé`);
    await context.close();
  }
  // M-A2 puis M-A3 : 5 % ; 3 nuits (128,25 €) → 15 nuits (long séjour, 607,50 €) → 3 nuits.
  {
    const { context, page } = await openBooking(browser, client, locale, 3);
    await applyCode(page, codes.pct5.code);
    await setNightsAndWait(page, 15);
    check(plain(await bannerText(page)) === plain(t.a2(euro(128.25), euro(607.5), codes.pct5.code)), `${locale} : M-A2 (code plus utilisé)`, await bannerText(page));
    check(await page.locator(`${BAR} [data-coupon-banner]`).evaluate((element) => element.className.includes("bg-blue-50")), `${locale} : M-A2 en bleu d'information`);
    await gotoStep(page, 3);
    await acceptConditions(page);
    check(plain(await page.locator("p.bg-blue-50").textContent()).includes(plain(t.notUsed(codes.pct5.code))), `${locale} : avis bleu traduit sous le récapitulatif`);
    await capture(page, "MA2", locale, { scrollTo: "p.bg-blue-50" });
    await gotoStep(page, 2);
    await setNightsAndWait(page, 3);
    check(plain(await bannerText(page)) === plain(t.a3(euro(607.5), euro(128.25), codes.pct5.code)), `${locale} : M-A3 (code de nouveau utilisé)`, await bannerText(page));
    await gotoStep(page, 3);
    await capture(page, "MA3", locale, { scrollTo: "#recap-total" });
    // Non retenu → non retenu : pas de bandeau.
    await gotoStep(page, 2);
    await setNightsAndWait(page, 15);
    await setNightsAndWait(page, 16);
    check(await bannerKind(page) === null, `${locale} : non retenu → non retenu, aucun bandeau`);
    await context.close();
  }
  // Client lent : arrivée recliquée (1 nuit le temps du choix), pause, puis
  // départ. Aucune revalidation pendant la pause, un seul bandeau à la fin.
  {
    const { context, page, ctl } = await openBooking(browser, client, locale, 2);
    await applyCode(page, codes.pct10.code);
    const callsBefore = ctl.validateCalls;
    await pickDay(page, START);
    await page.waitForTimeout(1500);
    check(ctl.validateCalls === callsBefore, `${locale} : arrivée seule, aucune revalidation pendant 1,5 s`, String(ctl.validateCalls - callsBefore));
    check(await bannerKind(page) === null, `${locale} : arrivée seule, aucun bandeau de prix`, await bannerText(page));
    // Aucun calcul ne tourne : la barre dit ce qui manque, l'aide du calendrier aussi.
    check(plain(await page.locator(`${BAR}`).textContent()).includes(plain(t.chooseDeparture)), `${locale} : arrivée seule, « ${t.chooseDeparture} » dans la barre (aucun total d'une nuit avec le code)`, await page.locator(`${BAR}`).textContent());
    check(!plain(await page.locator(`${BAR}`).textContent()).includes(plain(t.calculating)), `${locale} : arrivée seule, pas de « ${t.calculating} » sans calcul en cours`);
    check(plain(await page.locator('[data-calendar-hint="awaiting-end"]').textContent()) === plain(t.awaitingHint), `${locale} : arrivée seule, aide « ${t.awaitingHint} »`, await page.locator('[data-calendar-hint]').first().textContent());
    const response = page.waitForResponse((r) => r.url().includes("/api/coupons/validate"), { timeout: 10000 });
    await pickDay(page, plusDays(START, 4));
    await response;
    await page.waitForTimeout(800);
    check(ctl.validateCalls === callsBefore + 1, `${locale} : départ choisi, un seul appel`, String(ctl.validateCalls - callsBefore));
    check(plain(await bannerText(page)) === plain(t.a1(euro(81), euro(162), codes.pct10.code)), `${locale} : un seul bandeau, de 2 à 4 nuits`, await bannerText(page));
    check(plain(await barAmount(page)) === plain(euro(162)), `${locale} : barre au total de 4 nuits ${euro(162)}`, await barAmount(page));
    check(await page.locator('[data-calendar-hint="awaiting-end"]').count() === 0, `${locale} : départ choisi, l'aide d'attente disparaît`);
    await context.close();
  }
}

async function scenarioCouponRemoved(browser, client, codes, locale) {
  const t = TEXT[locale];
  const euro = EUR[locale];
  const { context, page, ctl } = await openBooking(browser, client, locale, 4);
  await applyCode(page, codes.min.code);
  await setNightsAndWait(page, 2);
  check(await bannerKind(page) === "COUPON_REMOVED", `${locale} : M-B court dans la barre`);
  check(plain(await page.locator(`${BAR} [data-coupon-banner] div[aria-hidden="true"]`).textContent()) === plain(t.mbShort(codes.min.code)), `${locale} : texte de M-B court, non annoncé (aria-hidden)`);
  check(plain(await page.locator('[role="alert"]').filter({ hasText: codes.min.code }).first().textContent()) === plain(t.mbFull(codes.min.code, euro(150))), `${locale} : M-B complet avec la raison traduite (role="alert")`, await page.locator('[role="alert"]').filter({ hasText: codes.min.code }).first().textContent());
  check(await page.locator(PROMO_DARK).inputValue() === codes.min.code, `${locale} : code gardé dans le champ`);
  check(plain(await barAmount(page)) === plain(euro(90)), `${locale} : prix sans le code (90)`);
  await gotoStep(page, 3);
  await acceptConditions(page);
  check(await page.locator(PROMO_LIGHT).inputValue() === codes.min.code, `${locale} : code gardé à l'étape 3`);
  await desktopGap(page, "MB", 3, locale);
  await capture(page, "MB-complet", locale, { scrollTo: PROMO_LIGHT });
  await capture(page, "MB-court", locale, { scrollTo: "#recap-total" });
  if (locale === "de") for (const width of [320, 360, 375, 390]) await capture(page, "MB-court", locale, { width, name: `coupon-barre-MB-court-de-${width}.png` });
  // « Voir la raison » → champ du code.
  const seeReason = page.locator(`${BAR} [data-coupon-banner] button`);
  check(plain(await seeReason.textContent()) === plain(t.seeReason), `${locale} : lien « ${t.seeReason} »`);
  check((await seeReason.boundingBox()).height >= 44, `${locale} : « ${t.seeReason} » sur 44 px de haut`);
  await seeReason.click();
  await page.waitForTimeout(400);
  check(await page.evaluate(() => document.activeElement?.id) === "promo-code-light", `${locale} : « ${t.seeReason} » met le focus dans le champ`);
  // Paiement actif sans le code : le code refusé n'est pas envoyé.
  await page.locator(BAR_BUTTON).click();
  await page.waitForTimeout(800);
  const sent = ctl.bookings.at(-1);
  check(sent && !("promoCode" in sent) && sent.expectedTotal === 90, `${locale} : code désappliqué jamais envoyé, expectedTotal 90`, JSON.stringify(sent));
  // Pas de nouvelle tentative : retour à 4 nuits, aucun appel.
  const calls = ctl.validateCalls;
  await gotoStep(page, 2);
  await setNights(page, 4);
  await page.waitForTimeout(900);
  check(ctl.validateCalls === calls, `${locale} : après M-B, aucune revalidation automatique`);
  await context.close();
}

async function scenarioConflicts(browser, client, codes, locale) {
  const t = TEXT[locale];
  const euro = EUR[locale];
  for (const conflict of ["PRICE_CHANGED", "FIRST_BOOKING_OFFER_CHANGED"]) {
    const { context, page, ctl } = await openBooking(browser, client, locale, 2);
    await applyCode(page, codes.pct10.code);
    await gotoStep(page, 3);
    await acceptConditions(page);
    ctl.bookingResponse = conflict === "PRICE_CHANGED"
      ? { status: 409, body: { code: "PRICE_CHANGED", newTotal: 81, error: "Le prix a changé : le total est maintenant de 81 €." } }
      : { status: 409, body: { code: "FIRST_BOOKING_OFFER_CHANGED", firstBookingEligible: false, error: "L'offre de première réservation ne s'applique plus : vérifiez le nouveau total, puis validez à nouveau." } };
    await page.locator(BAR_BUTTON).click();
    await page.waitForTimeout(1200);
    check(ctl.stripe.length === 0, `${locale} ${conflict} : rien n'est créé ni payé`);
    check(await bannerKind(page) === conflict, `${locale} ${conflict} : un seul message collé à la barre`);
    if (conflict === "PRICE_CHANGED") {
      check(plain(await bannerText(page)) === plain(t.mc(euro(81))), `${locale} : texte de M-C`, await bannerText(page));
      check(await page.locator(".ring-amber-400").count() === 1, `${locale} : récapitulatif entouré en doré`);
      await capture(page, "MC", locale, { scrollTo: "#recap-total" });
      await desktopGap(page, "MC", 3, locale);
      if (locale === "de") for (const width of [320, 360, 375, 390]) await capture(page, "MC", locale, { width, name: `coupon-barre-MC-de-${width}.png` });
    }
    check(plain(await page.locator(BAR_BUTTON).textContent()) === plain(t.checkNewTotal), `${locale} ${conflict} : bouton « ${t.checkNewTotal} »`);
    const bookingsBefore = ctl.bookings.length;
    await page.locator(BAR_BUTTON).click();
    await page.waitForTimeout(900);
    check(await page.evaluate(() => document.activeElement?.tagName === "H3" && document.activeElement.tabIndex === -1), `${locale} ${conflict} : focus sur le titre du récapitulatif`);
    check(ctl.bookings.length === bookingsBefore, `${locale} ${conflict} : l'appui ne crée rien`);
    check(plain(await page.locator(BAR_BUTTON).textContent()) === plain(t.pay), `${locale} ${conflict} : la barre redevient « ${t.pay} »`);
    await context.close();
  }
  // Coupon refusé à la création (400 avec reasonCode) : M-B, pas d'erreur générique.
  const { context, page, ctl } = await openBooking(browser, client, locale, 2);
  await applyCode(page, codes.pct10.code);
  await gotoStep(page, 3);
  await acceptConditions(page);
  ctl.bookingResponse = { status: 400, body: { error: "Ce code promo a expiré", reasonCode: "COUPON_EXPIRED" } };
  await page.locator(BAR_BUTTON).click();
  await page.waitForTimeout(1000);
  check(await bannerKind(page) === "COUPON_REMOVED", `${locale} : 400 de /api/bookings avec reasonCode → M-B`);
  check(await page.locator(PROMO_LIGHT).inputValue() === codes.pct10.code, `${locale} : code gardé après le refus à la création`);
  await context.close();
}

async function scenarioUnvalidated(browser, client, codes, locale) {
  const t = TEXT[locale];
  const { context, page, ctl } = await openBooking(browser, client, locale, 2);
  // Étape 2 : M-D au départ du champ, pas à chaque frappe.
  await page.locator(PROMO_DARK).fill(codes.pct10.code);
  check(!(plain(await page.locator("#promo-code-message-dark").textContent()).includes(plain(t.clickOk))), `${locale} : M-D absent pendant la frappe`);
  // Le focus quitte le code promo pour la case du calendrier qui porte le focus clavier.
  await (await waitForCalendar(page)).locator('button[data-date][tabindex="0"]').focus();
  check(plain(await page.locator("#promo-code-message-dark").textContent()).includes(plain(t.clickOk)), `${locale} : M-D quand le champ perd le focus`);
  await gotoStep(page, 3);
  await acceptConditions(page);
  await page.locator(BAR_BUTTON).click();
  await page.waitForTimeout(700);
  check(ctl.bookings.length === 0 && ctl.stripe.length === 0, `${locale} : clic sur « Payer » avec un code non validé, rien n'est envoyé`);
  check(await page.evaluate(() => document.activeElement?.id) === "promo-code-light", `${locale} : focus dans le champ du code (M-D)`);
  check(plain(await page.locator("#promo-code-message-light").textContent()).includes(plain(t.clickOk)), `${locale} : M-D sous le champ`);
  await capture(page, "MD", locale, { scrollTo: PROMO_LIGHT });
  await context.close();
}

async function scenarioRecalcStates(browser, client, codes, locale) {
  const t = TEXT[locale];
  const euro = EUR[locale];
  const failures = {
    401: { status: 401, body: { error: "Vous devez être connecté" } },
    429: { status: 429, body: { error: "Trop de tentatives. Réessayez plus tard." } },
    500: { status: 500, body: { error: "Une erreur est survenue" } },
    "400 Code et montant requis": { status: 400, body: { error: "Code et montant requis" } },
    réseau: null,
  };
  const { context, page, ctl } = await openBooking(browser, client, locale, 2);
  await applyCode(page, codes.pct10.code);
  await gotoStep(page, 3);
  await acceptConditions(page);
  await gotoStep(page, 2);

  // M-E : réponse retenue ; étape 3 pendant le calcul.
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  ctl.validate = async (route) => { await held; return route.continue(); };
  await setNights(page, 4);
  await gotoStep(page, 3);
  const bar = page.locator(BAR_BUTTON);
  check(await bar.getAttribute("aria-disabled") === "true" && await bar.getAttribute("disabled") === null, `${locale} : M-E, « ${t.pay} » grisé par aria-disabled`);
  check(Boolean(await bar.getAttribute("aria-describedby")), `${locale} : M-E, raison visible liée au bouton (aria-describedby)`);
  check(plain(await page.locator("#coupon-price-status-bar").textContent()) === plain(t.calculating), `${locale} : M-E dans la barre`);
  check(plain(await page.locator("#coupon-price-status-recap").textContent()) === plain(t.calculating), `${locale} : M-E dans le récapitulatif`);
  check(plain(await page.locator('[aria-live="polite"].sr-only').textContent()) === plain(t.calculating), `${locale} : M-E annoncé (zone polie)`);
  await capture(page, "ME", locale, { scrollTo: "#recap-total" });
  // aria-disabled : le bouton reste focusable et cliquable, l'appui ne fait rien.
  await bar.click({ force: true });
  await page.waitForTimeout(300);
  check(ctl.bookings.length === 0, `${locale} : M-E, l'appui sur « ${t.pay} » ne crée rien`);
  ctl.validate = null;
  release();
  await page.waitForTimeout(1000);
  check(plain(await barAmount(page)) === plain(euro(162)), `${locale} : après M-E, nouveau total ${euro(162)}`);

  // M-F : chaque erreur garde le code, sans désappliquer.
  let night = 4;
  for (const [label, response] of Object.entries(failures)) {
    await gotoStep(page, 2);
    ctl.validate = (route) => response ? route.fulfill({ status: response.status, contentType: "application/json", body: JSON.stringify(response.body) }) : route.abort("failed");
    night = night === 4 ? 5 : 4;
    await setNights(page, night);
    await page.waitForTimeout(1000);
    check(await bannerKind(page) === "RECALC_FAILED", `${locale} : ${label} → M-F`);
    check(await page.locator('[role="alert"]').filter({ hasText: codes.pct10.code }).count() === 0 && await page.locator(PROMO_DARK).inputValue() === codes.pct10.code, `${locale} : ${label}, code gardé, pas de M-B`);
  }
  await gotoStep(page, 3);
  check(plain(await bannerText(page)).startsWith(plain(t.recalcFailed)), `${locale} : texte de M-F`);
  check(plain(await page.locator("#coupon-price-status-bar").textContent()).includes(plain(t.priceToCheck)), `${locale} : M-F, ancien total grisé et « ${t.priceToCheck} »`);
  check(await page.locator(BAR_BUTTON).getAttribute("aria-disabled") === "true", `${locale} : M-F, paiement grisé`);
  await capture(page, "MF", locale, { scrollTo: "#recap-total" });
  if (locale === "de") for (const width of [320, 360, 375, 390]) await capture(page, "MF", locale, { width, name: `coupon-barre-MF-de-${width}.png` });
  const retry = page.locator(`${BAR} [data-coupon-banner] button`);
  check((await retry.boundingBox()).height >= 44, `${locale} : « ${t.retry} » sur 44 px de haut`);
  ctl.validate = null;
  await retry.click();
  await page.waitForTimeout(1200);
  check(await page.locator(BAR_BUTTON).getAttribute("aria-disabled") === null, `${locale} : « ${t.retry} » relance le calcul, paiement de nouveau actif`);
  check(await bannerKind(page) === "PRICE_UPDATED", `${locale} : après « ${t.retry} », M-A`);

  // Réponse d'une demande remplacée : ignorée.
  await gotoStep(page, 2);
  let releaseOld;
  const oldHeld = new Promise((resolve) => { releaseOld = resolve; });
  let first = true;
  ctl.validate = async (route) => {
    if (first) {
      first = false;
      await oldHeld;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, coupon: { code: codes.pct10.code, description: null, discountType: "PERCENTAGE", discountValue: 10 }, originalAmount: 1, discountAmount: 0, finalAmount: 1, quantity: 1, capped: false, message: "x", messageCode: "COUPON_PERCENT", messageParams: { value: 10 }, acceptedToken: null }) });
    }
    return route.continue();
  };
  await setNights(page, 6);
  await page.waitForTimeout(550);
  await setNightsAndWait(page, 2);
  releaseOld();
  await page.waitForTimeout(800);
  check(plain(await barAmount(page)) === plain(euro(81)), `${locale} : réponse de la demande remplacée ignorée (total ${euro(81)})`, await barAmount(page));
  ctl.validate = null;
  await context.close();
}

async function scenarioCapped(browser, client, codes, locale) {
  const t = TEXT[locale];
  const euro = EUR[locale];
  const { context, page } = await openBooking(browser, client, locale, 2);
  await applyCode(page, codes.capped.code);
  check(plain(await page.locator("#promo-code-message-dark").textContent()) === plain(t.capped(euro(18))), `${locale} : plafonnement, message de succès traduit`, await page.locator("#promo-code-message-dark").textContent());
  // Durée changée : le message suit le nouveau montant, jamais de M-B.
  await setNightsAndWait(page, 4);
  check(plain(await page.locator("#promo-code-message-dark").textContent()) === plain(t.capped(euro(36))), `${locale} : plafonnement recalculé avec la durée (${euro(36)})`);
  check(await bannerKind(page) !== "COUPON_REMOVED", `${locale} : plafonnement jamais M-B`);
  await setNightsAndWait(page, 2);
  await gotoStep(page, 3);
  await acceptConditions(page);
  // Bandeau M-A du changement de montant fermé : le message de succès seul.
  if (await bannerKind(page) === "PRICE_UPDATED") await page.locator(`${BAR} [data-coupon-banner] button[aria-label]`).click();
  check(plain(await page.locator("#promo-code-message-light").textContent()) === plain(t.capped(euro(18))), `${locale} : plafonnement à l'étape 3`);
  await capture(page, "plafonnement", locale, { scrollTo: PROMO_LIGHT });
  await context.close();
}

async function scenarioAuto(browser, autoClient, locale) {
  const code = autoClient.auto.code;
  // Cinq cas sans coupon : rien, champ vide.
  for (const reasonCode of ["NONE_ASSIGNED", "INACTIVE", "NOT_YET_VALID_OR_EXPIRED", "MAX_USES", "ACCOUNT_RESTRICTED"]) {
    const { context, page, ctl } = await openBooking(browser, autoClient, locale, 4, { auto: { autoCoupon: null, reasonCode } });
    await page.waitForTimeout(600);
    const state = { field: await page.locator(PROMO_DARK).inputValue(), calls: ctl.validateCalls, alerts: await page.locator('[role="alert"]').allTextContents() };
    check(state.field === "" && state.calls === 0 && state.alerts.every((text) => !text.trim()), `${locale} : coupon automatique ${reasonCode}, aucun message, champ vide`, JSON.stringify(state));
    await context.close();
  }
  // Refus avant toute application (90 € < 150 €) : silencieux, champ vide.
  {
    const { context, page, ctl } = await openBooking(browser, autoClient, locale, 2);
    await page.waitForTimeout(1200);
    check(ctl.validateCalls === 1, `${locale} : coupon automatique essayé une fois`, String(ctl.validateCalls));
    const state = { field: await page.locator(PROMO_DARK).inputValue(), alerts: await page.locator('[role="alert"]').allTextContents(), banner: await bannerKind(page) };
    check(state.field === "" && state.alerts.every((text) => !text.trim()) && state.banner === null, `${locale} : refus du coupon automatique jamais appliqué, silencieux, champ vide`, JSON.stringify(state));
    await context.close();
  }
  // Appliqué (180 €), puis refusé après un changement : M-B ; pas de nouvel essai.
  {
    const { context, page, ctl } = await openBooking(browser, autoClient, locale, 4);
    await page.waitForFunction((selector) => document.querySelector(selector)?.value, PROMO_DARK, { timeout: 10000 }).catch(() => {});
    check(await page.locator(PROMO_DARK).inputValue() === code, `${locale} : coupon automatique appliqué et écrit dans le champ`);
    await setNightsAndWait(page, 2);
    check(await bannerKind(page) === "COUPON_REMOVED" && await page.locator('[role="alert"]').filter({ hasText: code }).count() === 1, `${locale} : coupon automatique refusé après application → M-B`);
    const calls = ctl.validateCalls;
    await setNights(page, 4);
    await page.waitForTimeout(1200);
    check(ctl.validateCalls === calls && await page.locator(PROMO_DARK).inputValue() === code, `${locale} : après M-B, aucune nouvelle tentative automatique, code gardé`);
    await context.close();
  }
}

// Planche : les quatre langues d'un état côte à côte.
async function buildBoards(browser) {
  if (!capturesDir) return;
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } });
  await page.route("**/*", (route) => route.abort());
  for (const [state, items] of Object.entries(capturesByState)) {
    const cells = items.map(({ locale, file }) => {
      const data = fs.readFileSync(path.join(capturesDir, file)).toString("base64");
      return `<figure><figcaption>${locale.toUpperCase()} · ${file}</figcaption><img src="data:image/png;base64,${data}"></figure>`;
    }).join("");
    await page.setContent(`<!doctype html><html><body style="margin:0;padding:24px;background:#e9e2d8;font:14px system-ui"><h1 style="margin:0 0 16px">Coupon · ${state} · 390 × 844 (FR, EN, ES, DE)</h1><div style="display:flex;gap:16px">${cells}</div><style>figure{margin:0}figcaption{margin-bottom:6px;font-weight:600}img{width:390px;border:1px solid #c9bfb2;border-radius:8px}</style></body></html>`);
    await page.locator("body").screenshot({ path: path.join(capturesDir, `planche-coupon-${state}.png`) });
  }
  await page.close();
  fs.writeFileSync(path.join(capturesDir, "mesures.json"), JSON.stringify(measurements, null, 2));
}

await db.connect();
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
try {
  const client = await createClient("client");
  const autoClient = await createClient("auto", `AUTO`);
  const codes = {
    pct10: await createCoupon("PCT", "PERCENTAGE", 10, client.email),
    pct5: await createCoupon("CINQ", "PERCENTAGE", 5, client.email),
    min: await createCoupon("MIN", "PERCENTAGE", 10, client.email, 150),
    capped: await createCoupon("CAP", "FIXED_AMOUNT", 20, client.email),
  };
  for (const locale of LOCALES) {
    console.log(`\n=== ${locale.toUpperCase()} ===`);
    await scenarioPriceUpdated(browser, client, codes, locale);
    await scenarioCouponRemoved(browser, client, codes, locale);
    await scenarioConflicts(browser, client, codes, locale);
    await scenarioUnvalidated(browser, client, codes, locale);
    await scenarioRecalcStates(browser, client, codes, locale);
    await scenarioCapped(browser, client, codes, locale);
    await scenarioAuto(browser, autoClient, locale);
  }
  await buildBoards(browser);
} finally {
  await browser.close();
  await cleanup();
  await db.end();
}

if (failures.length) {
  console.error(`\n${failures.length} contrôle(s) en échec :\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("\nRecalcul du code promo conforme (M-A à M-F, plafonnement, coupon automatique).");
