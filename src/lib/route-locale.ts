// Langue d'une page déduite de son URL, sans cookie ni en-tête de requête.
// Module pur (aucun import) : utilisable dans les layouts racine, les
// composants client (usePathname), le sitemap et les tests.
//
// Chaque langue préfixée a sa propre racine de layout (src/app/(en),
// src/app/(es)…), qui rend <html lang> dès le HTML serveur. Le reste du site,
// sans préfixe, est en français (src/app/(site)).

export const ROUTE_LOCALES = ["fr", "en", "es", "de", "nl"] as const;

export type RouteLocale = (typeof ROUTE_LOCALES)[number];

const PREFIXED_ROUTE_LOCALES: readonly RouteLocale[] = ["en", "es", "de", "nl"];

export function isRouteLocale(value: string | null | undefined): value is RouteLocale {
  return ROUTE_LOCALES.includes(value as RouteLocale);
}

/** `/en/...` → `en`, `/es/...` → `es`, `/de/...` → `de`, `/nl/...` → `nl`, sinon `fr`. */
export function getLocaleFromPathname(pathname: string | null | undefined): RouteLocale {
  const firstSegment = (pathname ?? "").split(/[/?#]/)[1]?.toLowerCase();
  return PREFIXED_ROUTE_LOCALES.find((locale) => locale === firstSegment) ?? "fr";
}

/**
 * Langue de l'interface applicative (tunnel de réservation, espace client),
 * traduite en FR/EN/ES seulement : les visiteurs des pages DE et NL
 * réservent en anglais.
 */
export function getInterfaceLocale(locale: RouteLocale): "fr" | "en" | "es" {
  return locale === "de" || locale === "nl" ? "en" : locale;
}

export const OPEN_GRAPH_LOCALES: Record<RouteLocale, string> = {
  fr: "fr_FR",
  en: "en_GB",
  es: "es_ES",
  de: "de_DE",
  nl: "nl_NL",
};
