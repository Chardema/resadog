import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine des pages en espagnol (/es/...) : <html lang="es">, en-tête, pied de page
// et JSON-LD LocalBusiness dans cette langue dès le HTML serveur.
export const metadata: Metadata = getRootMetadata("es");

export default function SpanishLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <SiteShell routeLocale="es">{children}</SiteShell>;
}
