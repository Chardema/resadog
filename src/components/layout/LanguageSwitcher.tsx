"use client";

import { usePathname, useRouter } from "next/navigation";
import { Languages } from "lucide-react";
import { localeNames, supportedLocales, type Locale } from "@/lib/i18n-core";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

const shortLabels: Record<Locale, string> = { fr: "FR", en: "EN", es: "ES" };

export function LanguageSwitcher({ inline = false }: { inline?: boolean }) {
  const { locale, setLocale } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();

  const handleSelectLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    if (nextLocale === "fr" && pathname === "/en/dog-boarding-disneyland-paris") {
      router.push("/garde-chien-disneyland-paris");
    } else if (nextLocale === "en" && pathname === "/garde-chien-disneyland-paris") {
      router.push("/en/dog-boarding-disneyland-paris");
    }
  };

  return (
    <div
      data-no-translate
      className={cn(
        "items-center gap-1 rounded-full border border-gray-200 bg-white/95 p-1.5 backdrop-blur-xl",
        inline
          ? "inline-flex shadow-sm"
          : "hidden md:flex fixed bottom-6 left-6 z-[55] shadow-xl shadow-gray-900/10"
      )}
      aria-label="Language / Langue / Idioma"
    >
      <Languages className="ml-1 mr-0.5 h-4 w-4 text-orange-600" aria-hidden="true" />
      {supportedLocales.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => handleSelectLocale(item)}
          aria-label={`${shortLabels[item]} – ${localeNames[item]}`}
          aria-pressed={locale === item}
          title={localeNames[item]}
          className={`min-h-9 rounded-full px-2.5 text-xs font-extrabold transition-colors sm:px-3 ${
            locale === item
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
