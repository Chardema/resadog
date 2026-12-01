import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";

// /auth/ n'est pas bloqué : Google doit pouvoir lire le noindex de ces pages
// (en-tête X-Robots-Tag, next.config.ts) pour les retirer de son index. Une URL
// bloquée ici reste indexable sans contenu dès qu'elle reçoit des liens.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin/",
        "/dashboard",
        "/history",
        "/pets",
        "/profile",
        "/avis/",
      ],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
