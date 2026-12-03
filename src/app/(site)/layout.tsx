import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine du site français (sans préfixe de langue). Les pages /en/... ont leur
// propre racine (src/app/(en)/layout.tsx) et l'administration aussi
// (src/app/(admin)/layout.tsx, sans Google Analytics).
//
// Aucun cookies() ni headers() ici : les pages publiques restent statiques et
// servies depuis le cache (ISR). Le HTML est toujours rendu en français ; une
// autre langue choisie par le visiteur est restaurée côté client
// (localStorage) par le LanguageProvider. Le bandeau de consentement Google
// s'affiche à tout nouveau visiteur, quel que soit son pays.
export const metadata: Metadata = getRootMetadata("fr");

export default function SiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <SiteShell routeLocale="fr">{children}</SiteShell>;
}
