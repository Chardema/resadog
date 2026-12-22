"use client";

import { usePathname, useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import { localeNames, supportedLocales, type Locale } from "@/lib/i18n-core";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { DISNEY_PAGE_PATHS } from "@/lib/disney-paths";

const shortLabels: Record<Locale, string> = { fr: "FR", en: "EN", es: "ES", de: "DE" };
const disneyPaths = new Set<string>(Object.values(DISNEY_PAGE_PATHS));

export function LanguageSwitcher({ inline = false }: { inline?: boolean }) {
  const { chromeLocale, setLocale } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();
  const isDisneyPage = disneyPaths.has(pathname);

  // Sur une page Disneyland Paris, changer de langue ouvre la version de la
  // page dans cette langue (contenu natif) au lieu de traduire le texte.
  const handleSelectLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    const target = DISNEY_PAGE_PATHS[nextLocale];
    if (isDisneyPage && target !== pathname) router.push(target);
  };

  // Version courte pour l'en-tête sur ordinateur : une seule case, rien qui
  // flotte par-dessus le contenu de la page.
  if (!inline) {
    return (
      <select
        data-no-translate
        aria-label="Language / Langue / Idioma"
        value={chromeLocale}
        onChange={(event) => handleSelectLocale(event.target.value as Locale)}
        className="hidden min-h-11 cursor-pointer rounded-full border border-gray-200 bg-white px-2 text-xs font-extrabold text-gray-700 hover:text-orange-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600 lg:block"
      >
        {supportedLocales.map((item) => (
          <option key={item} value={item}>{shortLabels[item]}</option>
        ))}
      </select>
    );
  }

  return (
    <div
      data-no-translate
      className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white/95 p-1.5 shadow-sm backdrop-blur-xl"
      aria-label="Language / Langue / Idioma"
    >
      <Languages className="ml-1 mr-0.5 h-4 w-4 text-orange-600" aria-hidden="true" />
      {supportedLocales.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => handleSelectLocale(item)}
          aria-label={`${shortLabels[item]}, ${localeNames[item]}`}
          aria-pressed={chromeLocale === item}
          title={localeNames[item]}
          className={`min-h-9 rounded-full px-2.5 text-xs font-extrabold transition-colors sm:px-3 ${
            chromeLocale === item
              ? "bg-gray-950 text-white shadow-sm"
              : "text-gray-600 hover:bg-orange-50 hover:text-orange-700"
          }`}
        >
          {shortLabels[item]}
        </button>
      ))}
    </div>
  );
}
