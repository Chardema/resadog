import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine des pages en allemand (/de/...) : <html lang="de">, en-tête, pied de page
// et JSON-LD LocalBusiness dans cette langue dès le HTML serveur.
export const metadata: Metadata = getRootMetadata("de");

export default function GermanLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <SiteShell routeLocale="de">{children}</SiteShell>;
}
