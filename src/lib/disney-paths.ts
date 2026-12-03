import type { RouteLocale } from "@/lib/route-locale";

// Adresses des 5 versions de la page Disneyland Paris. Module sans dépendance :
// importable par les composants client (sélecteur de langue).
export const DISNEY_PAGE_PATHS = {
  fr: "/garde-chien-disneyland-paris",
  en: "/en/dog-boarding-disneyland-paris",
  es: "/es/guarderia-perros-disneyland-paris",
  de: "/de/hundebetreuung-disneyland-paris",
  nl: "/nl/hondenopvang-disneyland-parijs",
} as const satisfies Record<RouteLocale, string>;
