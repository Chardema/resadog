import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine des pages en néerlandais (/nl/...) : <html lang="nl">, en-tête, pied de page
// et JSON-LD LocalBusiness dans cette langue dès le HTML serveur.
export const metadata: Metadata = getRootMetadata("nl");

export default function DutchLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <SiteShell routeLocale="nl">{children}</SiteShell>;
}
