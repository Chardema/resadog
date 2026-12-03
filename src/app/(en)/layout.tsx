import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import { getRootMetadata } from "@/lib/seo";

// Racine des pages anglaises (/en/...) : <html lang="en">, en-tête, pied de
// page et JSON-LD LocalBusiness en anglais dès le HTML serveur, sans lire
// cookies() ni headers().
export const metadata: Metadata = getRootMetadata("en");

export default function EnglishLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <SiteShell routeLocale="en">{children}</SiteShell>;
}
