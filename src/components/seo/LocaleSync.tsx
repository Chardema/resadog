"use client";

import { useEffect } from "react";
import Link, { type LinkProps } from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Locale } from "@/lib/i18n-core";

const STORAGE_KEY = "la-patte-doree-language";

// <html lang> et la langue de l'interface viennent du layout racine de la page
// (src/app/(en)/layout.tsx…), dès le HTML serveur. LocaleSync mémorise en plus
// cette langue pour la suite de la visite (réservation, espace client), sauf
// si le visiteur a déjà choisi une langue : son choix n'est jamais écrasé.
export function LocaleSync({ locale }: { locale: Locale }) {
  const { setLocale } = useLanguage();

  useEffect(() => {
    if (window.localStorage.getItem(STORAGE_KEY) === null) setLocale(locale);
  }, [locale, setLocale]);

  return null;
}

type LocaleBookingLinkProps = LinkProps & {
  locale: Locale;
  className?: string;
  children: React.ReactNode;
};

export function LocaleBookingLink({
  locale,
  onClick,
  children,
  ...props
}: LocaleBookingLinkProps) {
  const { setLocale } = useLanguage();

  return (
    <Link
      {...props}
      onClick={(e) => {
        const storedLocale =
          typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
        if (locale === "fr" || storedLocale !== "fr") {
          setLocale(locale);
          document.documentElement.lang = locale;
        }
        onClick?.(e);
      }}
    >
      {children}
    </Link>
  );
}
