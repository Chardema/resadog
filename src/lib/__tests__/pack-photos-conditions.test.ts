import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import CGVPage from "@/app/(site)/legal/cgv/page";
import PrivacyPolicyPage from "@/app/(site)/legal/confidentialite/page";
import { supportedLocales, type Locale } from "@/lib/i18n-core";
import { PHOTO_PACK_PRICE_CENTS } from "@/lib/photo-pack";
import { PHOTO_PACK_LEGAL } from "@/lib/photo-pack-legal";

const language = vi.hoisted(() => ({ locale: "fr" }));

vi.mock("next/link", async () => {
  const react = await import("react");
  return {
    default: ({ href, children }: { href: string; children?: ReactNode }) => react.createElement("a", { href }, children),
  };
});
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ locale: language.locale }) }));

const render = (page: () => ReactNode, active: boolean, locale: Locale = "fr") => {
  vi.stubEnv("PACK_PHOTOS_ACTIVE", active ? "true" : "");
  language.locale = locale;
  return renderToStaticMarkup(createElement(page));
};

afterEach(() => vi.unstubAllEnvs());

describe("pack photos : conditions publiées avec l’option seulement", () => {
  it("option éteinte : ni les CGV ni la confidentialité n’en parlent", () => {
    for (const locale of supportedLocales) {
      for (const page of [CGVPage, PrivacyPolicyPage]) {
        expect(render(page, false, locale)).not.toMatch(/pack photos|photo pack|pack de fotos|fotopaket|SwissTransfer/i);
      }
    }
  });

  it("option active : articles 5, 5 bis et 6 des CGV", () => {
    const html = render(CGVPage, true);
    expect(html).toContain("option décrite à l’article 5 bis.");
    expect(html.indexOf("5. Tarifs")).toBeLessThan(html.indexOf(PHOTO_PACK_LEGAL.fr.title));
    expect(html.indexOf(PHOTO_PACK_LEGAL.fr.title)).toBeLessThan(html.indexOf("6. Fidélité"));
    expect(html).toContain("ne donne pas de Pattes et n’est pas réduit par l’avantage Premium.");
    expect(html).not.toContain(PHOTO_PACK_LEGAL.en.title);
  });

  it("option active : SwissTransfer et conservation, sans annoncer de stockage des photos par le site", () => {
    const html = render(PrivacyPolicyPage, true);
    expect(html).toContain("SwissTransfer (Infomaniak, Suisse)");
    expect(html).toContain("Le site ne stocke pas les photos");
  });

  it("traduction sous le français, qui fait foi", () => {
    for (const locale of ["en", "es", "de"] as const) {
      const content = PHOTO_PACK_LEGAL[locale];
      const cgv = render(CGVPage, true, locale);
      expect(cgv).toContain(PHOTO_PACK_LEGAL.fr.title);
      expect(cgv).toContain(content.title);
      expect(cgv).toContain(content.prevails);
      expect(render(PrivacyPolicyPage, true, locale)).toContain(content.prevails);
    }
  });

  it("chaque langue a les mêmes paragraphes et le prix du code", () => {
    for (const locale of supportedLocales) {
      const content = PHOTO_PACK_LEGAL[locale];
      expect(content.conditions).toHaveLength(PHOTO_PACK_LEGAL.fr.conditions.length);
      expect(`${content.tariff[0].text} ${content.conditions[1].text}`).toContain(String(PHOTO_PACK_PRICE_CENTS / 100));
    }
  });
});
