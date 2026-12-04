import type { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

// Resend n'est jamais appelé : seul le contenu des e-mails est vérifié.
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import { isLocale, localeNames, supportedLocales, translateFrenchText } from "@/lib/i18n";
import { loadTranslator } from "@/lib/i18n-client";
import { getInterfaceLocale } from "@/lib/route-locale";
import { getStripeCheckoutLocale } from "@/lib/stripe/checkout";
import {
  PAYMENT_PLAN_LOCALES,
  getBalanceMandateLabel,
  getBalanceMandateRequiredError,
  getCheckoutSubmitMessage,
  getDepositConfirmationSection,
  getDepositLineItemDetail,
  getPaymentPlanSummary,
  toPaymentPlanLocale,
} from "@/lib/payment-plan-text";
import {
  formatGermanLegalVersion,
  GERMAN_ATTENDANCE_SUMMARY,
  GERMAN_DEPOSIT_CANCELLATION_SUMMARY,
  GERMAN_FULL_CANCELLATION_SUMMARY,
  GERMAN_LEGAL_CONSENT,
  GERMAN_PREMIUM_POSTPONEMENT,
  GERMAN_REPLY_NOTE,
} from "@/lib/booking-legal-de";
import { buildGoogleReviewEmail, buildPaymentPlanEmail } from "@/lib/email";
import { deDictionary, untranslatedDeSources } from "@/lib/i18n.de";

const terms = { depositAmount: 90, balanceAmount: 210, balanceDueDate: "2027-04-19" };
const GERMAN_POINTER = "Hinweis: Die englische Version dieser Nachricht finden Sie weiter unten.";

const requestWithLocale = (locale: string) =>
  ({ cookies: { get: (name: string) => (name === "site-locale" ? { value: locale } : undefined) } }) as unknown as NextRequest;

describe("langue allemande (DE)", () => {
  it("est une langue d'interface, choisie depuis la page /de/", () => {
    expect(supportedLocales).toContain("de");
    expect(isLocale("de")).toBe(true);
    expect(localeNames.de).toBe("Deutsch");
    expect(getInterfaceLocale("de")).toBe("de");
    expect(getInterfaceLocale("nl")).toBe("en");
  });

  it("fixe à la main les termes clés", () => {
    const keyTerms: Record<string, string> = {
      Acompte: "Anzahlung",
      Solde: "Restzahlung",
      CGV: "AGB",
      "Garde chien": "Hundebetreuung",
      "Garde chat": "Katzenbetreuung",
      "Garderie de jour": "Tagesbetreuung",
      Hébergement: "Übernachtung bei der Tiersitterin",
      Promenade: "Gassirunde",
      "Visite à domicile": "Hausbesuch",
      Annulation: "Stornierung",
    };
    for (const [source, expected] of Object.entries(keyTerms)) {
      expect(translateFrenchText(source, "de"), source).toBe(expected);
    }
  });

  it("traduit les étapes du tunnel de réservation", () => {
    const bookingStrings = [
      "1. Compagnon & Service",
      "2. Dates & Disponibilités",
      "3. Récapitulatif",
      "Nouvelle Réservation ✨",
      "Simulation & disponibilités en accès libre",
      "Détail du prix",
      "Payer et Confirmer 💳",
    ];
    for (const source of bookingStrings) {
      expect(translateFrenchText(source, "de"), source).not.toBe(source);
    }
  });

  it("charge le même dictionnaire côté client, et rien ne change en français", async () => {
    const de = await loadTranslator("de");
    for (const sample of ["Hébergement familial", "Réserver une garde | La Patte Dorée", "Annulation"]) {
      expect(de(sample)).toBe(translateFrenchText(sample, "de"));
    }
    expect(translateFrenchText("Hébergement familial", "fr")).toBe("Hébergement familial");
  });

  it("rédige acompte, solde et autorisation de prélèvement en allemand", () => {
    expect(toPaymentPlanLocale("de")).toBe("de");
    const mandate = getBalanceMandateLabel(terms, "de");
    // Intl sépare montant et symbole par une espace insécable (\s la couvre).
    expect(mandate).toMatch(/Restzahlung von 210,00\s€/);
    expect(mandate).toContain("am 19.04.2027");
    expect(mandate).toContain("kostenlos stornieren");

    const summary = getPaymentPlanSummary(terms, "de");
    expect(summary.title).toMatch(/^Zahlung in zwei Raten: 90,00\s€ \+ 210,00\s€$/);
    expect(summary.lines.join(" ")).toMatch(/Anzahlung von 90,00\s€ \(30 %\)/);
    expect(summary.lines.join(" ")).toMatch(/Kostenlose Stornierung bis spätestens 7 Tage vor Beginn/);

    expect(getCheckoutSubmitMessage(terms, "de")).toMatch(/Anzahlung von 90,00\s€/);
    expect(getDepositLineItemDetail(terms, "de")).toMatch(/Gesamtbetrag von 300,00\s€/);
    expect(getBalanceMandateRequiredError("de")).toContain("Abbuchungsermächtigung");
    // Le français ne bouge pas.
    expect(getBalanceMandateLabel(terms, "fr")).toContain("le 19/04/2027");
  });

  it("garde des textes juridiques allemands simples, sans tiret long", () => {
    const texts = [
      GERMAN_REPLY_NOTE,
      GERMAN_FULL_CANCELLATION_SUMMARY,
      GERMAN_DEPOSIT_CANCELLATION_SUMMARY,
      GERMAN_ATTENDANCE_SUMMARY,
      GERMAN_PREMIUM_POSTPONEMENT,
      GERMAN_LEGAL_CONSENT.before,
      GERMAN_LEGAL_CONSENT.terms("MM Services"),
      GERMAN_LEGAL_CONSENT.version("13. September 2026"),
      GERMAN_LEGAL_CONSENT.after,
    ];
    for (const text of texts) expect(text).not.toMatch(/[—–]/);
    expect(GERMAN_REPLY_NOTE).toBe("Mégane antwortet auf Französisch oder Englisch.");
    expect(GERMAN_LEGAL_CONSENT.terms("MM Services")).toContain("AGB");
    expect(formatGermanLegalVersion("2026-09-13")).toBe("13. September 2026");
  });

  it("ouvre Stripe Checkout en allemand", () => {
    expect(getStripeCheckoutLocale(requestWithLocale("de"))).toBe("de");
    expect(getStripeCheckoutLocale(requestWithLocale("nl"))).toBe("auto");
  });

  it("e-mails : pas de version allemande, une ligne en tête de la partie anglaise", () => {
    expect(PAYMENT_PLAN_LOCALES).toEqual(["fr", "en", "es"]);

    const review = buildGoogleReviewEmail("Anna", "Bello");
    expect(review.text.split(GERMAN_POINTER)).toHaveLength(2);
    expect(review.text.indexOf(GERMAN_POINTER)).toBeGreaterThan(review.text.indexOf("ENGLISH"));
    expect(review.html).toContain(`<p lang="de"`);
    expect(review.html.indexOf(GERMAN_POINTER)).toBeGreaterThan(review.html.indexOf(`<section lang="en">`));

    const sections = Object.fromEntries(
      PAYMENT_PLAN_LOCALES.map((locale) => [locale, getDepositConfirmationSection({ ...terms, depositCapturedDate: "2026-11-27" }, locale)])
    ) as Record<(typeof PAYMENT_PLAN_LOCALES)[number], ReturnType<typeof getDepositConfirmationSection>>;
    const plan = buildPaymentPlanEmail({ subject: "Test", userName: "Anna", sections, url: "http://localhost/dashboard" });
    expect(plan.text.split(GERMAN_POINTER)).toHaveLength(2);
    expect(plan.text.indexOf(GERMAN_POINTER)).toBeGreaterThan(plan.text.indexOf("ENGLISH"));
    expect(plan.text.indexOf(GERMAN_POINTER)).toBeLessThan(plan.text.indexOf("ESPAÑOL"));
    expect(plan.html.split(GERMAN_POINTER)).toHaveLength(2);
  });

  it("ne traduit jamais les chaînes techniques (slugs, chemins SVG, classes, cookies, codes)", async () => {
    // Relevées par la relecture de La Patte Dorée (de-corrections-relecture-2.md).
    const reported = [
      "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
      "M9 5l7 7-7 7",
      "nav-pill-desktop",
      "nav-pill-mobile",
      "round",
      "__stripe_mid / __stripe_sid",
      "next-auth.session-token",
      "site-locale",
      "visite-chat-domicile-77",
      "pension-chien-77",
      "garde-chien-77",
      "Statut: PAST_DUE",
      "Stripe",
    ];
    const de = await loadTranslator("de");
    for (const source of [...reported, ...untranslatedDeSources]) {
      expect(translateFrenchText(source, "de"), source).toBe(source);
      expect(de(source), source).toBe(source);
    }
    // Garde-fou pour les prochains catalogues générés : toute clé en forme de
    // slug, d'identifiant ou de chemin SVG reste identique en allemand.
    const technicalKey = (key: string) =>
      /^M\d/.test(key) || (/^[a-z0-9_.-]+$/.test(key) && /[-_]|\w\.\w/.test(key)) || /^__|^[a-z]+\.[a-z-]+\.[a-z-]+$/.test(key);
    const translated = Object.entries(deDictionary).filter(([key, value]) => technicalKey(key) && value !== key);
    expect(translated).toEqual([]);
  });
});
