import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine des pages privées de suivi (/suivi) et des liens de l'alerte de
// disponibilité (/alerte/...) : comme l'administration, jamais
// de Google Analytics ni d'autre mesure (ni consentement, ni gtag.js, ni
// bandeau cookies), et jamais d'indexation (C33). Une navigation depuis le
// site public recharge la page : aucun gtag déjà chargé ne suit la visite.
export const metadata: Metadata = {
  ...getRootMetadata("fr"),
  robots: { index: false, follow: false },
};

export default function TrackingRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <SiteShell routeLocale="fr" initialLocale="fr" googleTag={false}>
      {children}
    </SiteShell>
  );
}
