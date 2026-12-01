"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isLocale, type Locale, translateFrenchText } from "@/lib/i18n";
import type { RouteLocale } from "@/lib/route-locale";
import { translateSiteChrome } from "@/lib/site-chrome-i18n";

type LanguageContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (value: string) => string;
  /** Langue de l'en-tête et du pied de page, rendus traduits dès le HTML serveur. */
  chromeLocale: RouteLocale;
  /** Traduit un libellé de l'en-tête ou du pied de page (src/lib/site-chrome-i18n.ts). */
  ct: (value: string) => string;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);
const STORAGE_KEY = "la-patte-doree-language";
const COOKIE_NAME = "site-locale";
const ignoredParents = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE"]);

type TextSnapshot = { source: string; rendered: string };
type AttributeSnapshot = Record<string, TextSnapshot>;

// French is the default. Another locale is only used after an explicit choice
// (language switcher), persisted in localStorage + the site-locale cookie.
function storedLocale(): Locale | null {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return isLocale(stored) ? stored : null;
}

// Sur une page dont l'URL porte la langue (/en/..., /es/...), routeLocale
// prime : la préférence enregistrée n'est pas restaurée au montage, mais un
// changement manuel de langue ensuite reste possible.
export function LanguageProvider({
  children,
  initialLocale,
  routeLocale = "fr",
}: {
  children: React.ReactNode;
  initialLocale: Locale;
  routeLocale?: RouteLocale;
}) {
  const [locale, updateLocale] = useState<Locale>(initialLocale);
  const [chromeLocale, setChromeLocale] = useState<RouteLocale>(routeLocale === "fr" ? initialLocale : routeLocale);
  const textSnapshots = useRef(new WeakMap<Text, TextSnapshot>());
  const attributeSnapshots = useRef(new WeakMap<Element, AttributeSnapshot>());
  const titleSnapshot = useRef<TextSnapshot | null>(null);

  const setLocale = useCallback((nextLocale: Locale) => {
    window.localStorage.setItem(STORAGE_KEY, nextLocale);
    document.cookie = `${COOKIE_NAME}=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
    updateLocale(nextLocale);
    setChromeLocale(nextLocale);
  }, []);

  useLayoutEffect(() => {
    if (routeLocale !== "fr") return;
    const stored = storedLocale();
    if (stored && stored !== locale) {
      updateLocale(stored);
      setChromeLocale(stored);
    }
    // Only restore once. Subsequent language changes are user initiated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    document.documentElement.lang = locale;

    const translateTextNode = (node: Text) => {
      if (!node.parentElement || ignoredParents.has(node.parentElement.tagName) || node.parentElement.closest("[data-no-translate]")) return;
      const current = node.nodeValue ?? "";
      let snapshot = textSnapshots.current.get(node);
      if (!snapshot || current !== snapshot.rendered) snapshot = { source: current, rendered: current };
      const rendered = translateFrenchText(snapshot.source, locale);
      snapshot.rendered = rendered;
      textSnapshots.current.set(node, snapshot);
      if (current !== rendered) node.nodeValue = rendered;
    };

    const translateAttributes = (element: Element) => {
      if (element.closest("[data-no-translate]")) return;
      const attributes = ["placeholder", "aria-label", "title", "alt"];
      const snapshots = attributeSnapshots.current.get(element) ?? {};
      for (const name of attributes) {
        const current = element.getAttribute(name);
        if (current === null) continue;
        let snapshot = snapshots[name];
        if (!snapshot || current !== snapshot.rendered) snapshot = { source: current, rendered: current };
        const rendered = translateFrenchText(snapshot.source, locale);
        snapshot.rendered = rendered;
        snapshots[name] = snapshot;
        if (current !== rendered) element.setAttribute(name, rendered);
      }
      attributeSnapshots.current.set(element, snapshots);
    };

    const translateTree = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) {
        translateTextNode(root as Text);
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
      if (root.nodeType === Node.ELEMENT_NODE) translateAttributes(root as Element);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        if (node.nodeType === Node.TEXT_NODE) translateTextNode(node as Text);
        else translateAttributes(node as Element);
        node = walker.nextNode();
      }
    };

    const translateTitle = () => {
      const currentTitle = document.title;
      if (!titleSnapshot.current || currentTitle !== titleSnapshot.current.rendered) {
        titleSnapshot.current = { source: currentTitle, rendered: currentTitle };
      }
      const translatedTitle = translateFrenchText(titleSnapshot.current.source, locale);
      titleSnapshot.current.rendered = translatedTitle;
      if (document.title !== translatedTitle) document.title = translatedTitle;
    };

    translateTree(document.body);
    translateTitle();

    const observer = new MutationObserver((mutations) => {
      observer.disconnect();
      for (const mutation of mutations) {
        if (mutation.type === "characterData") translateTree(mutation.target);
        else if (mutation.type === "attributes") translateAttributes(mutation.target as Element);
        else mutation.addedNodes.forEach(translateTree);
      }
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title", "alt"] });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title", "alt"] });
    const headObserver = new MutationObserver(() => {
      headObserver.disconnect();
      translateTitle();
      headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
    });
    headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      headObserver.disconnect();
    };
  }, [locale]);

  const value = useMemo<LanguageContextValue>(() => ({
    locale,
    setLocale,
    t: (text) => translateFrenchText(text, locale),
    chromeLocale,
    ct: (text) => translateSiteChrome(text, chromeLocale),
  }), [locale, setLocale, chromeLocale]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used inside LanguageProvider");
  return context;
}
