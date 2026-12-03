import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine de l'administration (/admin/...) : jamais de Google Analytics (ni
// bootstrap du consentement, ni gtag.js, ni bandeau cookies), pour ne pas
// mesurer les sessions internes. Une navigation depuis le site public vers
// /admin recharge la page : aucun gtag déjà chargé ne peut suivre la visite.
export const metadata: Metadata = {
  ...getRootMetadata("fr"),
  robots: { index: false, follow: false },
};

export default function AdminRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <SiteShell routeLocale="fr" initialLocale="fr" googleTag={false}>
      {children}
    </SiteShell>
  );
}
