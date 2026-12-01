import type { MetadataRoute } from "next";
import { filterAboutPageRoutes } from "@/lib/about-page";
import {
  absoluteUrl,
  DISNEY_PAGE_PATHS,
  getDisneyHreflangAlternates,
  getSeoLastModified,
  localSeoPages,
} from "@/lib/seo";

type SitemapRoute = {
  path: string;
  priority: number;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
};

const publicRoutes: SitemapRoute[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/tarifs", priority: 0.9, changeFrequency: "weekly" },
  { path: "/a-propos", priority: 0.6, changeFrequency: "monthly" },
  { path: "/concept", priority: 0.55, changeFrequency: "monthly" },
  { path: "/subscriptions", priority: 0.55, changeFrequency: "monthly" },
];

// Versions étrangères de la page Disneyland Paris (la version française est
// une page locale ci-dessous).
const internationalDisneyRoutes: SitemapRoute[] = (["en", "es", "de", "nl"] as const).map((locale) => ({
  path: DISNEY_PAGE_PATHS[locale],
  priority: 0.95,
  changeFrequency: "weekly",
}));

const disneyPaths = new Set<string>(Object.values(DISNEY_PAGE_PATHS));

export default function sitemap(): MetadataRoute.Sitemap {
  const toEntry = (route: SitemapRoute): MetadataRoute.Sitemap[number] => ({
    url: absoluteUrl(route.path),
    lastModified: new Date(getSeoLastModified(route.path)),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
    // hreflang réciproques entre les 5 versions de la page Disneyland Paris.
    ...(disneyPaths.has(route.path) ? { alternates: { languages: getDisneyHreflangAlternates() } } : {}),
  });

  return [
    // /a-propos n'est listée qu'une fois sa photo et son texte renseignés.
    ...filterAboutPageRoutes(publicRoutes).map(toEntry),
    ...internationalDisneyRoutes.map(toEntry),
    ...localSeoPages.map((page) =>
      toEntry({
        path: page.path,
        priority: page.slug === "garde-chien-disneyland-paris" ? 0.95 : 0.9,
        changeFrequency: page.slug === "garde-chien-disneyland-paris" ? "weekly" : "monthly",
      })
    ),
  ];
}
