import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getLegalDocumentVersion, LEGAL_INFORMATION } from "@/lib/legal";
import { formatPremiumLegalVersion, PREMIUM_LEGAL_CONSENT, type PremiumConsentLocale } from "@/lib/premium-legal-consent";

const page = readFileSync(path.join(process.cwd(), "src/app/(site)/subscriptions/page.tsx"), "utf8");

// Assemble la phrase comme la page : avant + lien + version + date + après.
const sentence = (locale: PremiumConsentLocale, version: string) => {
  const consent = PREMIUM_LEGAL_CONSENT[locale];
  return `${consent.before} ${consent.terms(LEGAL_INFORMATION.commercialName)} ${consent.version} ${formatPremiumLegalVersion(version, locale)}${consent.after}`;
};

describe("Case CGV de /subscriptions traduite (fiche 11, Traduction · Relecture, 16/12)", () => {
  it("formate la date de version des CGV dans chaque langue", () => {
    expect(formatPremiumLegalVersion("2026-09-13", "en")).toBe("13 September 2026");
    expect(formatPremiumLegalVersion("2026-09-13", "es")).toBe("13 de septiembre de 2026");
    expect(formatPremiumLegalVersion("2026-09-13", "de")).toBe("13. September 2026");
    // Pas de décalage d'un jour selon le fuseau.
    expect(formatPremiumLegalVersion("2026-01-01", "en")).toBe("1 January 2026");
  });

  it("donne les phrases de la fiche mot pour mot", () => {
    const name = LEGAL_INFORMATION.commercialName;
    expect(sentence("en", "2026-09-13")).toBe(
      `I accept the Terms and Conditions of Sale of ${name} in the version dated 13 September 2026, the initial 3-month commitment billed at 9.99\u00a0€ per month (minimum total amount: 29.97\u00a0€), and I request immediate activation of Premium.`,
    );
    expect(sentence("es", "2026-09-13")).toBe(
      `Acepto las Condiciones generales de venta de ${name} en su versión del 13 de septiembre de 2026, el compromiso inicial de 3 meses facturado a 9,99\u00a0€ al mes (importe total mínimo: 29,97\u00a0€), y solicito la activación inmediata de Premium.`,
    );
    expect(sentence("de", "2026-09-13")).toBe(
      `Ich akzeptiere die AGB von ${name} in der Fassung vom 13. September 2026 sowie die Mindestlaufzeit von 3 Monaten, die mit 9,99\u00a0€ pro Monat berechnet wird (Mindestgesamtbetrag: 29,97\u00a0€), und beantrage die sofortige Aktivierung von Premium.`,
    );
  });

  it("garde chaque montant et « € » sur la même ligne (espace insécable, Design #95)", () => {
    for (const locale of ["en", "es", "de"] as const) {
      expect(PREMIUM_LEGAL_CONSENT[locale].after).not.toMatch(/\d €/);
      expect(PREMIUM_LEGAL_CONSENT[locale].after.match(/\d\u00a0€/g)).toHaveLength(2);
    }
  });

  it("utilise la version des CGV en vigueur", () => {
    expect(getLegalDocumentVersion()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(formatPremiumLegalVersion(getLegalDocumentVersion(), "en")).toMatch(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  });

  it("garde la phrase française et la case inchangées", () => {
    expect(page).toContain(
      "J&apos;accepte les <Link href=\"/legal/cgv\" target=\"_blank\" className=\"font-semibold text-orange-300 underline\">CGV de {LEGAL_INFORMATION.commercialName}</Link> dans leur version du {getLegalDocumentVersionLabel(latePickupEnabled)}, l&apos;engagement initial de 3 mois facturé 9,99 € par mois (montant minimum total : 29,97 €), et je demande l&apos;activation immédiate de Premium.",
    );
    expect(page).toContain('locale === "fr" ? (');
    expect(page).toContain("disabled={loading || subscriptionLoading || isPremium || !legalAccepted}");
    expect(page).toContain("checked={legalAccepted}");
  });

  it("signale sous la case, hors français, que les CGV n'existent qu'en français", () => {
    expect(PREMIUM_LEGAL_CONSENT.en.frenchOnly).toBe("The Terms and Conditions of Sale are available in French only.");
    expect(PREMIUM_LEGAL_CONSENT.es.frenchOnly).toBe("Las Condiciones generales de venta solo están disponibles en francés.");
    expect(PREMIUM_LEGAL_CONSENT.de.frenchOnly).toBe("Die AGB sind nur auf Französisch verfügbar.");
    expect(page).toContain('{locale !== "fr" && (');
    expect(page).toContain("<p data-no-translate lang={locale}");
    expect(page).toContain("{PREMIUM_LEGAL_CONSENT[locale].frenchOnly}");
  });

  it("n'envoie pas la phrase au traducteur automatique et marque la langue", () => {
    expect(page).toMatch(/<label data-no-translate className="mb-4 flex cursor-pointer/);
    expect(page).toContain("<span lang={locale}>");
    expect(page).toContain('<Link href="/legal/cgv" target="_blank"');
  });
});
