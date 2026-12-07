// Montants des milliers à l'étape 3 du tunnel de réservation, en FR, EN, ES
// et DE, lus dans le texte affiché (390 px) : barre du bas, total à payer,
// encart Premium, phrase « Le tarif personnalisé reste à … » et message du
// code promo. Règle : FR « 1 121,50 € » (espace insécable U+00A0, jamais
// l'espace fine U+202F), DE « 1.121,50 € », EN « 1,121.50 € », ES
// « 1121,50 € » (es-ES : virgule, pas de séparateur à 4 chiffres) ; Pattes
// avec le même séparateur : « 1 121 », « 1.121 », « 1,121 », « 1121 ».
//
// Deux comptes clients fictifs de 5 chiens, créés dans une base locale
// seulement puis supprimés, promenade de 15 sorties :
// - 30 min (1 125 €) et un code de 3,50 € : 1 121,50 €, avec Premium 1 105 €
//   (−16,50 €) ;
// - 60 min (1 230 €) et un tarif personnalisé à 1 121,50 €, que Premium ne
//   bat pas (« Le tarif personnalisé reste à 1 121,50 € »).
// Aucun prix n'est modifié : seuls des comptes et des codes fictifs sont créés.
//
// À lancer contre un serveur local (`next start`) branché sur cette base :
//   TUNNEL_AMOUNTS_BASE_URL=http://localhost:3104 DATABASE_URL=postgresql://…@127.0.0.1:…/… \
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE=/chemin/vers/chromium \
//   npm run check:tunnel-amounts
// Le navigateur ne sort jamais de localhost, toute requête d'écriture vers
// /api/bookings ou /api/stripe est interceptée, et l'offre 1re réservation
// est mise hors jeu (réponse interceptée) pour que le code soit retenu.
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import pg from "pg";
import { chromium } from "playwright-core";

const baseUrl = process.env.TUNNEL_AMOUNTS_BASE_URL || "http://localhost:3000";
const databaseUrl = process.env.DATABASE_URL;
const LOCAL = ["localhost", "127.0.0.1"];
if (!LOCAL.includes(new URL(baseUrl).hostname)) {
  console.error("Ce contrôle ne tourne que sur un serveur local.");
  process.exit(1);
}
if (!databaseUrl || !LOCAL.includes(new URL(databaseUrl).hostname)) {
  console.error("DATABASE_URL doit désigner une base locale (comptes fictifs).");
  process.exit(1);
}

const NBSP = " ";
const EXPECTED = {
  fr: { total: `1${NBSP}121,50${NBSP}€`, premium: `1${NBSP}105${NBSP}€`, saving: `16,50${NBSP}€`, paws: `1${NBSP}121`, premiumPaws: `2${NBSP}210`, keptPaws: `2${NBSP}243`, wrong: /1121,50|1105 €| |\b(1121|2210|2243) Pattes/ },
  en: { total: `1,121.50${NBSP}€`, premium: `1,105${NBSP}€`, saving: `16.50${NBSP}€`, paws: "1,121", premiumPaws: "2,210", keptPaws: "2,243", wrong: /1121[.,]50|1105 €|1,121,50|\b(1121|2210|2243)\b/ },
  es: { total: `1121,50${NBSP}€`, premium: `1105${NBSP}€`, saving: `16,50${NBSP}€`, paws: "1121", premiumPaws: "2210", keptPaws: "2243", wrong: /1[ .,  ]121[.,]50|1121\.50|16\.50|1[ .,  ](121|210|243)\b/ },
  de: { total: `1.121,50${NBSP}€`, premium: `1.105${NBSP}€`, saving: `16,50${NBSP}€`, paws: "1.121", premiumPaws: "2.210", keptPaws: "2.243", wrong: /1121[.,]50|1105 €| / },
};
const BAR = "div.fixed.inset-x-0.bottom-0";
const WALKS = 15;

const failures = [];
function check(condition, message, details = "") {
  console.log(`${condition ? "OK  " : "FAIL"} ${message}${details ? ` (${details})` : ""}`);
  if (!condition) failures.push(message);
}

const day = (offset) => new Date(Date.now() + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Client fictif de 5 chiens au profil complet et vérifié, avec un code
// automatique réservé à son adresse ; renvoie ses identifiants.
async function createClient(db, label, discountType, discountValue) {
  const id = `montants-${label}-${crypto.randomUUID()}`;
  const email = `${id}@example.test`;
  const password = crypto.randomBytes(18).toString("base64url");
  const couponId = `${id}-code`;
  const code = `MONTANTS${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  await db.query(
    `INSERT INTO "Coupon" (id, code, description, "discountType", "discountValue", "restrictedTo", "applicableServices", "updatedAt")
     VALUES ($1, $2, 'Contrôle local des montants', $3, $4, ARRAY[$5], ARRAY[]::"ServiceType"[], now())`,
    [couponId, code, discountType, discountValue, email],
  );
  await db.query(
    `INSERT INTO "User" (id, email, "emailVerified", name, role, "passwordHash", "autoApplyCouponId", "updatedAt")
     VALUES ($1, $2, now(), 'Client fictif', 'CLIENT', $3, $4, now())`,
    [id, email, await bcrypt.hash(password, 10), couponId],
  );
  for (let i = 1; i <= 5; i++) {
    await db.query(
      `INSERT INTO "Pet" (id, name, species, breed, "birthDate", "birthDateProofUrl", "birthDateVerifiedAt", weight, gender, "spayedNeutered",
         "medicalInfo", medications, "behaviorNotes", "feedingSchedule", "vetInfo", "emergencyContact", "ownerId", "updatedAt")
       VALUES ($1, $2, 'DOG', 'Beagle', '2021-03-01', 'https://example.test/preuve.pdf', now(), 12, 'MALE', true,
         'Aucune', 'Aucun', 'Calme', 'Matin et soir', 'Vétérinaire fictif', 'Contact fictif', $3, now())`,
      [`${id}-chien-${i}`, `Chien${i}`, id],
    );
  }
  return { id, email, password, couponId };
}

async function deleteClient(db, client) {
  await db.query(`DELETE FROM "User" WHERE id = $1`, [client.id]);
  await db.query(`DELETE FROM "Coupon" WHERE id = $1`, [client.couponId]);
  await db.query(`DELETE FROM "RateLimitBucket" WHERE key LIKE $1`, [`%${client.id}%`]).catch(() => {});
}

// Étape 3 pour 5 chiens et 15 promenades de `duration` minutes.
async function openStep3(browser, client, locale, duration) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!LOCAL.includes(url.hostname)) return route.abort();
    if (request.method() !== "GET" && /^\/api\/(bookings|stripe)/.test(url.pathname)) return route.abort();
    if (url.pathname === "/api/user/first-booking-offer") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ eligible: false, reason: null }) });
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
    serviceType: "DOG_WALKING",
    startDate: day(90),
    endDate: day(90 + WALKS - 1),
    startTime: "10:00",
    endTime: "10:30",
    serviceAddress: "12 rue Fictive, 77700 Serris",
    visitSlots: Array.from({ length: WALKS }, (_, i) => ({ date: day(90 + i), startTime: "10:00", duration })),
    step: 1,
  }]);
  await page.goto(`${baseUrl}/booking`, { waitUntil: "networkidle" });

  // Étape 1 : le premier chien est choisi d'office, on ajoute les quatre autres.
  const card = (i) => page.locator("div.rounded-2xl.cursor-pointer", { has: page.locator(`span.font-bold:text-is("Chien${i}")`) }).first();
  await page.waitForFunction(() => [...document.querySelectorAll("div.rounded-2xl.cursor-pointer")].some((element) => element.textContent.includes("✅")), null, { timeout: 20000 });
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i <= 5; i++) {
      if (!(await card(i).textContent()).includes("✅")) {
        await card(i).click();
        await page.waitForTimeout(250);
      }
    }
  }
  const selected = await page.locator("div.rounded-2xl.cursor-pointer", { hasText: "✅" }).count();
  if (selected !== 5) throw new Error(`${selected} chiens choisis au lieu de 5`);

  // Étape 2, puis le code automatique (validé avec un seul chien au
  // chargement) est revalidé avec les cinq chiens.
  await page.locator(`${BAR} button`).first().click();
  const promo = page.locator("input.w-24.uppercase");
  await promo.waitFor({ timeout: 20000 });
  const validated = page.waitForResponse((response) => response.url().includes("/api/coupons/validate"));
  await promo.locator("xpath=following-sibling::button").click();
  await validated;
  // Message du code promo, affiché à l'étape 2 seulement.
  await page.waitForTimeout(500);
  const step2 = await readTunnel(page);

  // Onglet 3 dès que les étapes 1 et 2 sont valides.
  await page.waitForFunction(() => {
    const tab = [...document.querySelectorAll("button")].find((button) => /^\s*3\./.test(button.textContent));
    return tab && !tab.disabled;
  }, null, { timeout: 20000 });
  await page.locator("button", { hasText: /^\s*3\./ }).first().click();
  await page.waitForSelector(`${BAR} span.rounded-full.bg-emerald-100`, { timeout: 20000 });
  await page.waitForTimeout(800);
  return { page, context, step2Text: step2.text };
}

// Texte affiché, nœud par nœud (scripts exclus), et éléments clés.
function readTunnel(page) {
  return page.evaluate((bar) => {
    const lines = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (["SCRIPT", "STYLE", "NOSCRIPT"].includes(node.parentElement.tagName)) continue;
      if (node.nodeValue.trim()) lines.push(node.nodeValue.trim());
    }
    const grid = document.querySelector("div.grid.border-t");
    const cells = grid ? [...grid.querySelectorAll(":scope > div")].map((cell) => [...cell.querySelectorAll("p")].map((p) => p.textContent)) : [];
    return { text: lines.join("\n"), bar: document.querySelector(`${bar} p[data-no-translate]`)?.textContent ?? "", cells };
  }, BAR);
}

const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();
const clients = [];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
try {
  // 3,50 € / 15 sorties : le code fixe est compté par sortie (3,50 € au total).
  const withCode = await createClient(db, "code", "FIXED_AMOUNT", 3.5 / WALKS);
  const withCustomTotal = await createClient(db, "perso", "CUSTOM_TOTAL", 1121.5);
  clients.push(withCode, withCustomTotal);

  for (const [locale, expected] of Object.entries(EXPECTED)) {
    {
      const { page, context } = await openStep3(browser, withCode, locale, 30);
      const { text, bar, cells } = await readTunnel(page);
      check(bar === expected.total, `${locale} : barre du bas « ${expected.total} »`, JSON.stringify(bar));
      check(text.split("\n").filter((line) => line === expected.total).length >= 2, `${locale} : total à payer et « sans Premium » en « ${expected.total} »`);
      const [without, withPremium] = cells;
      check(without?.[1] === expected.total, `${locale} : encart Premium, sans Premium`, JSON.stringify(without));
      check(withPremium?.[1]?.startsWith(expected.premium) && withPremium[1].includes(expected.saving), `${locale} : encart Premium, avec Premium « ${expected.premium} » et « ${expected.saving} »`, JSON.stringify(withPremium));
      check(without?.[2]?.startsWith(expected.paws) && withPremium?.[2]?.startsWith(expected.premiumPaws), `${locale} : Pattes « ${expected.paws} » et « ${expected.premiumPaws} »`, JSON.stringify([without?.[2], withPremium?.[2]]));
      check(!expected.wrong.test(text), `${locale} : aucun montant d'un autre format`, text.match(expected.wrong)?.[0] ?? "");
      await context.close();
    }
    {
      const { page, context, step2Text } = await openStep3(browser, withCustomTotal, locale, 60);
      const { text, bar } = await readTunnel(page);
      check(bar === expected.total, `${locale} : tarif personnalisé, barre du bas « ${expected.total} »`, JSON.stringify(bar));
      // « Avec Premium : 2 243 Pattes. Le tarif personnalisé reste à … » (traduite).
      const kept = text.split("\n").find((line) => line.includes(expected.keptPaws) && line.includes(expected.total));
      check(Boolean(kept), `${locale} : phrase du tarif personnalisé conservé avec « ${expected.keptPaws} » et « ${expected.total} »`, kept ?? "");
      // « Tarif personnalisé appliqué : … » (texte de la langue, point final).
      const coupon = step2Text.split("\n").find((line) => line.replace(/\.$/, "").endsWith(expected.total) && line.includes(":"));
      check(Boolean(coupon), `${locale} : message du code promo avec « ${expected.total} »`, coupon ?? "");
      check(!expected.wrong.test(text + step2Text), `${locale} : tarif personnalisé, aucun montant d'un autre format (étapes 2 et 3)`, (text + step2Text).match(expected.wrong)?.[0] ?? "");
      await context.close();
    }
  }
} finally {
  await browser.close();
  for (const client of clients) await deleteClient(db, client);
  await db.end();
}

if (failures.length) {
  console.error(`\n${failures.length} contrôle(s) en échec.`);
  process.exit(1);
}
console.log("\nMontants du tunnel conformes dans les quatre langues.");
