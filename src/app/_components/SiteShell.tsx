import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import "@/app/globals.css";
import { SessionProvider } from "@/components/providers/SessionProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { BetaBanner } from "@/components/layout/BetaBanner";
import { CookieConsent } from "@/components/layout/CookieConsent";
import { AppNav } from "@/components/layout/AppNav";
import { Footer } from "@/components/layout/Footer";
import { JsonLd } from "@/components/seo/JsonLd";
import { TwoFactorGuard } from "@/components/auth/TwoFactorGuard";
import type { Locale } from "@/lib/i18n-core";
import { getGoogleConsentBootstrap } from "@/lib/google-analytics";
import { getInterfaceLocale, type RouteLocale } from "@/lib/route-locale";
import { getLocalBusinessJsonLd } from "@/lib/seo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

type SiteShellProps = {
  children: React.ReactNode;
  /** Langue portée par l'URL (/en/... → en) ; « fr » pour le site sans préfixe. */
  routeLocale: RouteLocale;
  /** Langue d'interface au premier rendu ; par défaut celle de la route. */
  initialLocale?: Locale;
  /** Consentement Google et gtag.js : désactivés sur l'administration. */
  googleTag?: boolean;
};

// Coquille commune aux layouts racine (src/app/(site), (en), (admin)…). Chaque
// racine connaît sa langue sans lire cookies() ni headers(), ce qui donne un
// <html lang> correct dès le HTML serveur. Placée sous src/app (dossier privé
// _components) pour que le Script beforeInteractive y reste autorisé.
export function SiteShell({
  children,
  routeLocale,
  initialLocale = getInterfaceLocale(routeLocale),
  googleTag = true,
}: SiteShellProps) {
  const htmlLang = routeLocale === "fr" ? initialLocale : routeLocale;

  return (
    <html lang={htmlLang} className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="antialiased flex flex-col min-h-screen">
        <JsonLd data={getLocalBusinessJsonLd(routeLocale)} />
        <LanguageProvider initialLocale={initialLocale} routeLocale={routeLocale}>
          <SessionProvider>
            <TwoFactorGuard />
            <AppNav />
            <div className="flex-1">{children}</div>
            <BetaBanner />
            {/* Bandeau proposé à tout nouveau visiteur (consentement requis par défaut). */}
            {googleTag && <CookieConsent promptOnFirstVisit />}
            <Footer />
            <LanguageSwitcher />
          </SessionProvider>
        </LanguageProvider>
        {googleTag && (
          <Script
            id="google-consent-default"
            strategy="beforeInteractive"
            dangerouslySetInnerHTML={{ __html: getGoogleConsentBootstrap() }}
          />
        )}
      </body>
    </html>
  );
}
