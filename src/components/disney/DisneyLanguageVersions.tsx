import Link from "next/link";
import { DISNEY_LANGUAGE_VERSIONS } from "@/lib/disney-pages";
import type { RouteLocale } from "@/lib/route-locale";
import { DISNEY_PAGE_PATHS } from "@/lib/seo";
import { cn } from "@/lib/utils";

// Liens vers les 5 versions de la page Disneyland Paris (🇫🇷 FR · 🇬🇧 EN · …).
// Rendu côté serveur : visible et explorable sans JavaScript.
export function DisneyLanguageVersions({ current, label }: { current: RouteLocale; label: string }) {
  return (
    <nav aria-label={label} data-no-translate className="mb-5">
      <ul className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
        {DISNEY_LANGUAGE_VERSIONS.map((version) => {
          const isCurrent = version.locale === current;
          return (
            <li key={version.locale}>
              <Link
                href={DISNEY_PAGE_PATHS[version.locale]}
                hrefLang={version.locale}
                lang={version.locale}
                title={version.name}
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 transition-colors",
                  isCurrent
                    ? "border-gray-950 bg-gray-950 text-white"
                    : "border-orange-200 bg-white text-gray-700 hover:bg-orange-50 hover:text-orange-800"
                )}
              >
                <span aria-hidden="true">{version.flag}</span>
                {version.short}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
