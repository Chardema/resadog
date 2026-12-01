import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { SiteShell } from "@/app/_components/SiteShell";
import { isLocale } from "@/lib/i18n";
import { isGoogleConsentRequiredRegion } from "@/lib/google-consent";
import { getRootMetadata } from "@/lib/seo";

// Racine du site français (sans préfixe de langue). Les pages /en/... ont leur
// propre racine (src/app/(en)/layout.tsx) et l'administration aussi
// (src/app/(admin)/layout.tsx, sans Google Analytics).
export const metadata: Metadata = getRootMetadata("fr");

export default async function SiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieLocale = (await cookies()).get("site-locale")?.value;
  const initialLocale = isLocale(cookieLocale) ? cookieLocale : "fr";
  const countryCode = (await headers()).get("x-vercel-ip-country");
  const promptForGoogleConsent = isGoogleConsentRequiredRegion(countryCode);

  return (
    <SiteShell routeLocale="fr" initialLocale={initialLocale} promptForGoogleConsent={promptForGoogleConsent}>
      {children}
    </SiteShell>
  );
}
