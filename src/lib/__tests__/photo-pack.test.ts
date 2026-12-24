import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildFinanceReport, DEFAULT_FINANCE_SETTINGS, toPhotoPackFinanceSource, type FinanceSource } from "@/lib/finance";
import {
  getDeliveryDeadline, getLinkExpiry, getPhotoPackDisplay, getPhotoPackIneligibility, getReminderDaysLeft, getResendDeadlineKey,
  isPhotoPackDownloadable, isPhotoPackEnabled, isPhotoPackMetadata, isPhotoPackRefundDue, parseDelivery, parseResendRequest, parseTransferLink, PHOTO_PACK_NAMES, PHOTO_PACK_PRICE_CENTS, photoPackPath, type PhotoPackDisplay, type PhotoPackView,
} from "@/lib/photo-pack";
import { buildPhotoPackEmailBlock, buildPhotoPackEmailContent, type PhotoPackEmailKind } from "@/lib/photo-pack-emails";
import { PHOTO_PACK_TEXTS, photoPackPrice, photoPackText } from "@/lib/photo-pack-texts";
import type { Locale } from "@/lib/i18n-core";

const language = vi.hoisted(() => ({ locale: "fr" }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ t: (text: string) => text, locale: language.locale }) }));

const LOCALES: Locale[] = ["fr", "en", "es", "de"];
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const NOW = new Date("2027-03-10T10:00:00Z");
const STAY = { endDate: "2027-03-12", endTime: "17:00" };

describe("réglage et éligibilité", () => {
  it("fermé par défaut", () => {
    expect(isPhotoPackEnabled({})).toBe(false);
    expect(isPhotoPackEnabled({ PACK_PHOTOS_ACTIVE: "1" })).toBe(false);
    expect(isPhotoPackEnabled({ PACK_PHOTOS_ACTIVE: "true" })).toBe(true);
  });

  it("hébergement et garderie, avant la fin de la garde", () => {
    const booking = { clientId: "moi", status: "PENDING", serviceType: "BOARDING", ...STAY, payment: { stripePaymentId: "pi_x" }, photoPack: null };
    const check = (change = {}, now = NOW) => getPhotoPackIneligibility({ ...booking, ...change }, "moi", now);
    expect(check()).toBeNull();
    expect(check({ serviceType: "DAY_CARE", status: "IN_PROGRESS" })).toBeNull();
    for (const serviceType of ["DROP_IN", "DOG_WALKING", "HOUSE_SITTING"]) expect(check({ serviceType })).toBe("SERVICE");
    for (const status of ["CANCELLED", "EXPIRED", "CANCELLING"]) expect(check({ status })).toBe("BOOKING_STATUS");
    expect(check({ status: "ACCEPTING" })).toBe("NOT_READY");
    expect(check({ payment: null })).toBe("NOT_READY");
    expect(check({ clientId: "autre" })).toBe("NOT_FOUND");
    expect(getPhotoPackIneligibility(null, "moi", NOW)).toBe("NOT_FOUND");
    // Fin de garde à 17 h, heure de Paris.
    expect(check({}, new Date("2027-03-12T15:59:00Z"))).toBeNull();
    expect(check({}, new Date("2027-03-12T16:00:00Z"))).toBe("STAY_ENDED");
    for (const status of ["AUTHORIZED", "PAID", "DELIVERED", "RELEASED", "REFUNDED"]) expect(check({ photoPack: { status } })).toBe("ALREADY_TAKEN");
    for (const status of ["CHECKOUT_OPEN", "REMOVED"]) expect(check({ photoPack: { status } })).toBeNull();
  });

  it("états calculés et délai de livraison de 72 h", () => {
    const end = new Date("2027-03-12T16:00:00Z");
    expect(getPhotoPackDisplay({ status: "PAID" }, STAY, NOW)).toBe("PAID");
    expect(getPhotoPackDisplay({ status: "PAID" }, STAY, end)).toBe("PREPARING");
    expect(getPhotoPackDisplay({ status: "DELIVERED", linkExpiresAt: end }, STAY, NOW)).toBe("DELIVERED");
    expect(getPhotoPackDisplay({ status: "DELIVERED", linkExpiresAt: end }, STAY, end)).toBe("LINK_EXPIRED");
    expect(getPhotoPackDisplay({ status: "REMOVED", removalReason: "ABANDONED" }, STAY, NOW)).toBe("NONE");
    expect(getDeliveryDeadline(STAY).getTime() - end.getTime()).toBe(72 * 3600_000);
    expect(isPhotoPackMetadata({ type: "photo_pack" })).toBe(true);
    expect(isPhotoPackMetadata({ type: "booking" })).toBe(false);
  });
});

describe("lien de transfert", () => {
  it.each([
    "https://www.swisstransfer.com/d/abc", "https://swisstransfer.com/d/abc", "  https://www.swisstransfer.com/d/abc?x=1  ",
  ])("accepte %s", (link) => expect(parseTransferLink(link)).toBe(new URL(link.trim()).href));

  it.each([
    "http://www.swisstransfer.com/d/abc", "https://swisstransfer.com.exemple.test/d/abc", "https://exemple.test/?u=swisstransfer.com",
    "https://swisstransfer.com@exemple.test/d", "https://moi@swisstransfer.com/d", "https://@swisstransfer.com/d", "https://swisstransfer.com:443/d",
    "https://swisstransfer.com:8443/d", "https://fauxswisstransfer.com/d", "https://sub.swisstransfer.com/d", "https://swisstransfer.com./d",
    "https://swisstransfer.com\\@exemple.test/d", "https://swіsstransfer.com/d", "javascript:alert(1)", "//swisstransfer.com/d", "swisstransfer.com/d",
    "https://www.swisstransfer.com/d/a b", "https://www.swisstransfer.com/d/a\nb", `https://www.swisstransfer.com/d/${"a".repeat(300)}`, "", null, 12, {},
  ])("refuse %s", (link) => expect(parseTransferLink(link)).toBeNull());

  it("lien toujours valable quinze jours, jusqu'à la fin du jour à Paris, changement d'heure compris", () => {
    expect(getLinkExpiry(NOW).toISOString()).toBe("2027-03-25T22:59:00.000Z");
    expect(getLinkExpiry(new Date("2027-03-20T10:00:00Z")).toISOString()).toBe("2027-04-04T21:59:00.000Z");
  });

  it("deux contrôles exigés à la livraison, pas au remplacement", () => {
    const input = { link: "https://swisstransfer.com/d/abc", hasPassword: "oui" };
    expect(parseDelivery(input, true)).toEqual({ ok: false, error: "CHECKS" });
    expect(parseDelivery({ ...input, sharpPhotosConfirmed: true, noGpsConfirmed: "true" }, true)).toEqual({ ok: false, error: "CHECKS" });
    expect(parseDelivery({ ...input, sharpPhotosConfirmed: true, noGpsConfirmed: true }, true)).toMatchObject({ ok: true, hasPassword: false });
    expect(parseDelivery(input, false)).toMatchObject({ ok: true });
  });

  it("nouveau lien : demande faite dans le mois suivant l'expiration", () => {
    expect(["2027-03-25", "2027-01-31", "2028-01-31", "2026-12-15"].map(getResendDeadlineKey)).toEqual(["2027-04-25", "2027-02-28", "2028-02-29", "2027-01-15"]);
    const expiresAt = getLinkExpiry(NOW);
    const ask = (day: unknown, now = "2027-06-01T10:00:00Z") => parseResendRequest(day, expiresAt, new Date(now));
    expect(["2027-03-24", "2027-03-25", "2027-04-25", "2027-04-26", "2027-02-30", "", undefined].map((day) => ask(day)))
      .toEqual([null, "2027-03-25", "2027-04-25", null, null, null, null]);
    // Jamais dans le futur.
    expect(ask("2027-04-10", "2027-04-09T10:00:00Z")).toBeNull();
  });

  it("rappel à trois jours, rattrapé jusqu'à la veille, même après un remboursement", () => {
    const pack = { status: "DELIVERED", deliveredAt: NOW, linkExpiresAt: getLinkExpiry(NOW), reminderSentAt: null };
    const on = (day: string, change = {}) => getReminderDaysLeft({ ...pack, ...change }, new Date(`${day}T08:00:00Z`));
    expect(["21", "22", "23", "24", "25", "26"].map((day) => on(`2027-03-${day}`))).toEqual([null, 3, 2, 1, null, null]);
    expect(on("2027-03-22", { reminderSentAt: NOW })).toBeNull();
    expect(on("2027-03-22", { status: "REFUNDED" })).toBe(3);
    expect(on("2027-03-22", { status: "REFUNDED", deliveredAt: null })).toBeNull();
  });

  it("téléchargeable jusqu'à la date, remboursé après la livraison compris", () => {
    const pack = { deliveredAt: NOW, linkExpiresAt: getLinkExpiry(NOW) };
    for (const status of ["DELIVERED", "REFUNDED"]) {
      expect(isPhotoPackDownloadable({ ...pack, status }, NOW)).toBe(true);
      expect(isPhotoPackDownloadable({ ...pack, status }, pack.linkExpiresAt)).toBe(false);
    }
    expect(isPhotoPackDownloadable({ status: "REFUNDED", deliveredAt: null, linkExpiresAt: null }, NOW)).toBe(false);
    expect(isPhotoPackDownloadable({ ...pack, status: "PAID" }, NOW)).toBe(false);
  });

  it("remboursement dû après 72 h, même si la livraison a lieu en retard", () => {
    const deadline = getDeliveryDeadline(STAY);
    const before = new Date(deadline.getTime() - 1);
    const later = new Date(deadline.getTime() + 1);
    expect(isPhotoPackRefundDue({ status: "PAID" }, STAY, before)).toBe(false);
    expect(isPhotoPackRefundDue({ status: "PAID" }, STAY, deadline)).toBe(true);
    expect(isPhotoPackRefundDue({ status: "DELIVERED", deliveredAt: before }, STAY, later)).toBe(false);
    expect(isPhotoPackRefundDue({ status: "DELIVERED", deliveredAt: later }, STAY, later)).toBe(true);
    for (const status of ["REFUNDED", "AUTHORIZED", "RELEASED", "REMOVED"]) expect(isPhotoPackRefundDue({ status, deliveredAt: later }, STAY, later)).toBe(false);
  });
});

describe("textes et e-mails", () => {
  it("quatre langues remplies, mêmes montants et dates, sans tiret long", () => {
    // Le nom de l'animal peut remplacer un pronom dans une langue.
    const names = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].filter((name) => name !== "{animal}").sort();
    for (const [key, texts] of Object.entries(PHOTO_PACK_TEXTS)) {
      expect(texts, key).toHaveLength(4);
      for (const text of texts) {
        expect(text.trim(), key).not.toBe("");
        expect(text, key).not.toMatch(/[–—]/);
        expect(names(text), key).toEqual(names(texts[0]));
      }
    }
  });

  it("nom et prix viennent des constantes, montant au format du site", () => {
    expect(PHOTO_PACK_PRICE_CENTS).toBe(2500);
    for (const locale of LOCALES) {
      expect(photoPackText(locale, "name")).toBe(PHOTO_PACK_NAMES[locale]);
      expect(photoPackPrice(2500, locale)).toMatch(/^25\s€$/);
    }
    for (const texts of Object.values(PHOTO_PACK_TEXTS)) for (const text of texts) expect(text).not.toMatch(/25\s*€|€\s*25/);
    expect(photoPackText("fr", "pageTitle", { animal: "Oslo" })).toBe("Pack photos d’Oslo");
  });

  it("chaque e-mail : quatre langues complètes, aucun lien de transfert", () => {
    const input = { petName: "Biscuit", amountCents: 2500, serviceType: "BOARDING", startDate: "2027-03-10", endDate: "2027-03-12", linkExpiresOn: "2027-03-20", daysLeft: 3 };
    for (const kind of ["PAID", "DELIVERED", "REMINDER", "REFUNDED_MINIMUM", "REFUNDED_OTHER", "REFUNDED_CANCELLED", "REMOVED"] satisfies PhotoPackEmailKind[]) {
      const email = buildPhotoPackEmailContent(kind, input);
      const all = JSON.stringify(email);
      expect(all, kind).not.toMatch(/\{\w+\}|undefined|swisstransfer\.com|https?:/i);
      for (const section of [email.sections.fr, email.sections.en, email.sections.es, email.german]) {
        expect(section.title).not.toBe("");
        expect(section.paragraphs.every(Boolean)).toBe(true);
      }
    }
    expect(buildPhotoPackEmailContent("REMINDER", { ...input, daysLeft: 1 }).subject).toBe("Votre lien pour les photos de Biscuit expire demain / Your link to Biscuit’s photos expires tomorrow");
    for (const kind of ["REFUNDED_MINIMUM", "REFUNDED_OTHER", "REFUNDED_CANCELLED"] satisfies PhotoPackEmailKind[]) {
      expect(JSON.stringify(buildPhotoPackEmailContent(kind, input).sections.fr)).not.toContain("téléchargeables");
      expect(JSON.stringify(buildPhotoPackEmailContent(kind, { ...input, downloadable: true }).sections.fr)).toMatch(/restent téléchargeables jusqu’au 20\smars\s2027/);
    }
    for (const locale of LOCALES) expect(JSON.stringify(buildPhotoPackEmailBlock(locale, "Biscuit", 2500))).not.toMatch(/\{\w+\}/);
    expect(photoPackPath("abc", true)).toBe("/dashboard/bookings/abc/pack-photos?depuis=email");
  });
});

describe("écran client", async () => {
  const { PhotoPackCard } = await import("@/components/photo-pack/PhotoPackCard");
  const base: PhotoPackView = {
    bookingId: "resa-test", display: "NONE", canAdd: true, notReady: false, checking: false, declined: false, accepted: false, priceCents: 2500,
    petName: "Biscuit", serviceType: "BOARDING", startDate: "2027-03-10", endDate: "2027-03-12", careCents: 9000, deliveryBefore: "2027-03-15T16:00:00Z",
    linkExpiresOn: null, canDownload: false, resend: "POSSIBLE", hasPassword: false, refundReason: null, invoiceUrl: null,
  };
  const render = (change: Partial<PhotoPackView>, variant: "CONFIRMATION" | "HISTORY" | "PAGE" = "PAGE", locale: Locale = "fr") => {
    language.locale = locale;
    return renderToStaticMarkup(createElement(PhotoPackCard, { view: { ...base, ...change }, variant, placement: "HISTORY" }));
  };

  it("une seule case, obligatoire, décochée, liée à son étiquette ; bouton inactif tant qu'elle l'est", () => {
    for (const accepted of [false, true]) {
      const html = render({ accepted });
      const boxes: string[] = html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
      expect(boxes).toHaveLength(1);
      expect(boxes[0]).toContain("required");
      expect(boxes[0]).not.toContain("checked");
      const id = boxes[0]!.match(/id="([^"]+)"/)![1];
      expect(html).toContain(`<label for="${id}"`);
      expect(html).toContain(photoPackText("fr", "consent", { prix: photoPackPrice(2500, "fr") }));
      expect(html).toMatch(/<button type="button" disabled=""/);
    }
  });

  it("boutons et liens d'au moins 44 px", () => {
    for (const html of [render({}, "CONFIRMATION"), render({}), render({ display: "DELIVERED", canAdd: false, linkExpiresOn: "2027-03-20", invoiceUrl: "https://facture.example.test/x" })]) {
      for (const tag of html.match(/<(?:button|a) [^>]*>/g) ?? []) expect(tag).toMatch(/min-h-(11|12|14)/);
    }
  });

  it("livré : nouvel onglet, date affichée, jamais l'adresse du transfert", () => {
    const html = render({ display: "DELIVERED", canAdd: false, linkExpiresOn: "2027-03-20" });
    expect(html).toMatch(/href="\/api\/bookings\/resa-test\/photo-pack\/telecharger" target="_blank" rel="noopener noreferrer"/);
    expect(html).toContain("20 mars 2027");
    expect(html).not.toContain("swisstransfer.com");
  });

  it("lien vers l'article 5 bis près de la case, sans changer son texte", () => {
    for (const locale of LOCALES) {
      const html = render({}, "PAGE", locale);
      expect(html).toMatch(/<\/label><a href="\/legal\/cgv#pack-photos" target="_blank" rel="noopener noreferrer"/);
      expect(html).toContain(photoPackText(locale, "readTerms"));
    }
    expect(read("src/app/(site)/legal/cgv/page.tsx")).toContain('id="pack-photos"');
  });

  it("remboursé après la livraison : bouton et date limite", () => {
    for (const locale of LOCALES) {
      const html = render({ display: "REFUNDED", canAdd: false, canDownload: true, linkExpiresOn: "2027-03-20" }, "PAGE", locale);
      expect(html).toContain("/photo-pack/telecharger");
      expect(html).not.toMatch(/\{\w+\}/);
    }
    expect(render({ display: "REFUNDED", canAdd: false, canDownload: true, linkExpiresOn: "2027-03-20" })).toMatch(/restent téléchargeables jusqu’au 20\smars\s2027/);
  });

  it("lien expiré : nouveau lien proposé seulement s'il est encore prévu", () => {
    const expired = (resend: PhotoPackView["resend"]) => render({ display: "LINK_EXPIRED", canAdd: false, linkExpiresOn: "2027-03-20", resend });
    expect(expired("POSSIBLE")).toContain("Mégane vous en renvoie un");
    expect(expired("USED")).toContain("déjà été donné");
    expect(expired("TOO_LATE")).toContain("Ce délai est passé");
    for (const resend of ["USED", "TOO_LATE"] as const) expect(expired(resend)).not.toContain("Mégane vous en renvoie un");
  });

  it("expiré, remboursé avant livraison, libéré ou en préparation : aucun bouton de téléchargement", () => {
    for (const display of ["LINK_EXPIRED", "REFUNDED", "RELEASED", "PREPARING", "PAID", "REQUESTED"] satisfies PhotoPackDisplay[]) {
      for (const locale of LOCALES) {
        const html = render({ display, canAdd: false, linkExpiresOn: "2027-03-20" }, "PAGE", locale);
        expect(html, display).not.toContain("telecharger");
        expect(html, display).not.toMatch(/\{\w+\}/);
      }
    }
  });
});

describe("page de confirmation et intégrité", () => {
  it("ni confettis ni redirection quand le pack est proposé, conversion inchangée", () => {
    const page = read("src/app/(site)/booking/success/page.tsx");
    expect(page).toContain("const celebrate = photoPack === null;");
    expect(page).toMatch(/if \(!celebrate\) return;[\s\S]*confetti\(/);
    expect(page).not.toMatch(/router\.push|location\.(assign|href|replace)/);
    expect(page.match(/trackBookingConversion\(/g)).toHaveLength(1);
    expect(read("src/components/photo-pack/PhotoPackCard.tsx")).not.toMatch(/google-analytics|trackBookingConversion|gtag/);
  });

  it("revenus : paiement à part, sans effet sur la garde", () => {
    const booking = { clientName: "Client Factice", pets: ["Biscuit"], bookingStatus: "CONFIRMED", startsAt: "2027-03-10T00:00:00.000Z", endsAt: "2027-03-12T00:00:00.000Z" };
    const row = { id: "pack", bookingId: "resa", amountCents: 2500, stripePaymentIntentId: "pi_pack", capturedAt: NOW, refundedAt: null, createdAt: NOW, updatedAt: NOW };
    expect(toPhotoPackFinanceSource({ ...row, status: "PAID" }, booking)).toMatchObject({ kind: "PACK", serviceType: "Pack photos", amountCents: 2500, capturedCents: 2500, refundCents: 0, status: "SUCCEEDED" });
    expect(toPhotoPackFinanceSource({ ...row, status: "AUTHORIZED", capturedAt: null }, booking)).toMatchObject({ capturedCents: 0, status: "PROCESSING" });
    expect(toPhotoPackFinanceSource({ ...row, status: "REFUNDED", refundedAt: NOW }, booking)).toMatchObject({ capturedCents: 2500, refundCents: 2500, status: "REFUNDED" });
    const care: FinanceSource = {
      ...booking, id: "garde", bookingId: "resa", kind: "BOOKING", serviceType: "BOARDING", amountCents: 9000, capturedCents: 9000, refundCents: 0, status: "SUCCEEDED",
      paidAt: NOW.toISOString(), refundedAt: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), paymentIntentId: "pi_garde",
    };
    const events = (...sources: FinanceSource[]) => buildFinanceReport(sources, new Map(), DEFAULT_FINANCE_SETTINGS, NOW).events;
    const [alone] = events(care);
    const both = events(care, toPhotoPackFinanceSource({ ...row, status: "PAID" }, booking));
    expect(both.find((event) => event.sourceKind === "BOOKING")).toEqual(alone);
    expect(both.find((event) => event.sourceKind === "PACK")).toMatchObject({ kind: "CAPTURE", grossCents: 2500, serviceType: "Pack photos" });
  });

  it("aucun calcul de prix, de remise, d'acompte ou de fidélité ne connaît le pack", () => {
    for (const file of ["pricing", "booking-discounts", "coupon-pricing", "offers", "first-booking-offer", "payment-plan", "loyalty", "loyalty-ledger"]) {
      expect(read(`src/lib/${file}.ts`), file).not.toMatch(/photo-?pack|photoPack/i);
    }
  });

  it("aucun fichier stocké ni envoyé", () => {
    const files = ["src/lib/photo-pack-server.ts", "src/app/api/admin/bookings/[bookingId]/photo-pack/route.ts", "src/components/admin/PhotoPackTeamPanel.tsx"].map(read).join("\n");
    expect(files).not.toMatch(/uploadthing|@vercel\/blob|type="file"|formData\(|writeFile/i);
  });

  it("page du pack hors plan du site et non indexée", () => {
    expect(read("src/app/sitemap.ts")).not.toContain("pack-photos");
    expect(read("src/app/(site)/dashboard/bookings/[id]/pack-photos/page.tsx")).toContain("index: false");
  });

  it("migration additive, protégée et réversible", () => {
    const root = join(process.cwd(), "prisma/migrations");
    const dir = join(root, readdirSync(root).find((entry) => entry.endsWith("_add_photo_pack"))!);
    const sql = readFileSync(join(dir, "migration.sql"), "utf8");
    const down = readFileSync(join(dir, "down.sql"), "utf8");
    expect(sql).not.toMatch(/\bDROP\b|TRUNCATE|DELETE FROM|ALTER COLUMN|ALTER TYPE/);
    for (const table of ["PhotoPack", "PhotoPackLinkReplacement", "PhotoPackEvent"]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`);
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
      expect(down).toContain(`DROP TABLE IF EXISTS "${table}"`);
    }
    const terms = join(root, readdirSync(root).find((entry) => entry.endsWith("_add_photo_pack_terms"))!);
    const added = readFileSync(join(terms, "migration.sql"), "utf8").split("\n").filter((line) => line && !line.startsWith("--"));
    expect(added).toHaveLength(3);
    for (const line of added) expect(line).toMatch(/^ALTER TABLE "PhotoPack\w*" ADD COLUMN IF NOT EXISTS "\w+" (TEXT|DATE);$/);
  });
});
