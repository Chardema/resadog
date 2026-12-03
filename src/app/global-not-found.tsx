import type { Metadata } from "next";
import { SiteShell } from "@/app/_components/SiteShell";
import NotFound, { metadata as notFoundMetadata } from "@/app/(site)/not-found";
import { getSiteUrl } from "@/lib/seo";

// Le site a plusieurs layouts racine ((site), (en), (admin)) : une URL qui ne
// correspond à aucune route est servie par cette page, avec la même coquille
// (<html lang="fr">, en-tête, pied de page) et les mêmes métadonnées que la 404
// du site français (noindex, aucun canonical).
export const metadata: Metadata = { metadataBase: new URL(getSiteUrl()), ...notFoundMetadata };

export default function GlobalNotFound() {
  return (
    <SiteShell routeLocale="fr" initialLocale="fr">
      <NotFound />
    </SiteShell>
  );
}
