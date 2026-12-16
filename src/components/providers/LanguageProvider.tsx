"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyFrenchTypography, isLocale, type Locale, type Translator } from "@/lib/i18n-core";
import { loadTranslator } from "@/lib/i18n-client";
import type { RouteLocale } from "@/lib/route-locale";
import { translateSiteChrome } from "@/lib/site-chrome-i18n";
import { keepPlaceNamesTogether } from "@/lib/word-breaks";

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
const ignoredParents = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "TEXTAREA"]);

type TextSnapshot = { source: string; rendered: string };
type LoadedTranslator = { locale: Locale; translate: Translator };
type AttributeSnapshot = Record<string, TextSnapshot>;

const observedAttributes = ["placeholder", "aria-label", "title", "alt"];
const HYDRATION_RETRY_MS = 50;
const HYDRATION_RETRY_LIMIT = 200;

// React marque chaque nœud qu'il a hydraté (ou créé) d'une propriété
// « __reactFiber$… ». Une frontière <Suspense> du HTML serveur peut être
// hydratée après le premier passage du LanguageProvider : modifier son texte
// avant ferait échouer l'hydratation (« Hydration failed because the server
// rendered text didn't match the client »). Sans marque trouvée sur <body>
// (rendu par React), tout est considéré comme hydraté.
function createHydrationCheck(): (node: Node) => boolean {
  const marker = Object.keys(document.body).find((key) => key.startsWith("__reactFiber$"));
  if (!marker) return () => true;
  // Le contenu d'un dangerouslySetInnerHTML n'est jamais hydraté nœud par
  // nœud : son élément parent, lui, l'est.
  return (node) => marker in node || Boolean(node.parentElement && marker in node.parentElement);
}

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
  const [loadedTranslator, setLoadedTranslator] = useState<LoadedTranslator | null>(null);
  const translate = locale === "fr" ? null : loadedTranslator?.locale === locale ? loadedTranslator.translate : null;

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

  // Le dictionnaire de la langue choisie n'est téléchargé qu'à ce moment-là :
  // un visiteur français n'en charge aucun.
  useEffect(() => {
    if (locale === "fr") return;
    let cancelled = false;
    loadTranslator(locale)
      .then((nextTranslate) => {
        if (!cancelled) setLoadedTranslator({ locale, translate: nextTranslate });
      })
      .catch(() => {
        // Échec réseau : la page reste en français, sans erreur bloquante.
      });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  useLayoutEffect(() => {
    document.documentElement.lang = chromeLocale;

    // Dictionnaire pas encore chargé : la page reste telle quelle.
    if (!translate && locale !== "fr") return;
    // En français, aucune traduction : seule la typographie (espaces
    // insécables avant « € », « % », « ? », « ! », « : », « ; » et dans les
    // durées, « −10 % ») est appliquée, y compris aux textes déjà passés par
    // t() (data-no-translate).
    const translateText = translate ?? applyFrenchTypography;
    const skipped = (element: Element) => Boolean(translate && element.closest("[data-no-translate]"));
    // Le HTML serveur garde ses espaces normales ; un nœud pas encore hydraté
    // est mis de côté puis repris dès que React l'a hydraté.
    const isHydrated = createHydrationCheck();
    const waitingForHydration = new Set<Node>();
    let retryTimer: number | undefined;
    let retries = 0;

    // Texte visible seulement (pas les attributs ni le titre de l'onglet) :
    // noms de lieux d'un seul tenant (keepPlaceNamesTogether), y compris dans
    // un texte déjà traduit (data-no-translate).
    const translateTextNode = (node: Text) => {
      if (!node.parentElement || ignoredParents.has(node.parentElement.tagName)) return;
      const current = node.nodeValue ?? "";
      const isSkipped = skipped(node.parentElement);
      if (isSkipped && keepPlaceNamesTogether(current) === current) return;
      if (!isHydrated(node)) {
        waitForHydration(node);
        return;
      }
      if (isSkipped) {
        node.nodeValue = keepPlaceNamesTogether(current);
        return;
      }
      let snapshot = textSnapshots.current.get(node);
      if (!snapshot || current !== snapshot.rendered) snapshot = { source: current, rendered: current };
      const rendered = keepPlaceNamesTogether(translateText(snapshot.source));
      snapshot.rendered = rendered;
      textSnapshots.current.set(node, snapshot);
      if (current !== rendered) node.nodeValue = rendered;
    };

    const translateAttributes = (element: Element) => {
      if (skipped(element)) return;
      if (!isHydrated(element)) {
        if (observedAttributes.some((name) => element.hasAttribute(name))) waitForHydration(element);
        return;
      }
      const snapshots = attributeSnapshots.current.get(element) ?? {};
      for (const name of observedAttributes) {
        const current = element.getAttribute(name);
        if (current === null) continue;
        let snapshot = snapshots[name];
        if (!snapshot || current !== snapshot.rendered) snapshot = { source: current, rendered: current };
        const rendered = translateText(snapshot.source);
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
      const translatedTitle = translateText(titleSnapshot.current.source);
      titleSnapshot.current.rendered = translatedTitle;
      if (document.title !== translatedTitle) document.title = translatedTitle;
    };

    // Description de la page (balises meta), comme le titre de l'onglet. Les
    // moteurs et les aperçus de lien lisent le HTML du serveur, en français.
    const translateMetaDescriptions = () => {
      document.head
        .querySelectorAll('meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]')
        .forEach((element) => {
          const current = element.getAttribute("content");
          if (current === null) return;
          const snapshots = attributeSnapshots.current.get(element) ?? {};
          let snapshot = snapshots.content;
          if (!snapshot || current !== snapshot.rendered) snapshot = { source: current, rendered: current };
          const rendered = translateText(snapshot.source);
          snapshot.rendered = rendered;
          snapshots.content = snapshot;
          attributeSnapshots.current.set(element, snapshots);
          if (current !== rendered) element.setAttribute("content", rendered);
        });
    };

    const observeBody = () => observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: observedAttributes });
    const observer = new MutationObserver((mutations) => {
      observer.disconnect();
      for (const mutation of mutations) {
        if (mutation.type === "characterData") translateTree(mutation.target);
        else if (mutation.type === "attributes") translateAttributes(mutation.target as Element);
        else mutation.addedNodes.forEach(translateTree);
      }
      observeBody();
    });

    // L'hydratation ne modifie pas le DOM (aucune mutation observée) : les
    // nœuds mis de côté sont vérifiés toutes les 50 ms, pendant 10 s au plus
    // après le dernier nœud mis de côté.
    function waitForHydration(node: Node) {
      if (!waitingForHydration.has(node)) retries = 0;
      waitingForHydration.add(node);
      if (retryTimer === undefined) retryTimer = window.setTimeout(retryHydrated, HYDRATION_RETRY_MS);
    }
    function retryHydrated() {
      retryTimer = undefined;
      observer.disconnect();
      for (const node of [...waitingForHydration]) {
        if (!node.isConnected) waitingForHydration.delete(node);
        else if (isHydrated(node)) {
          waitingForHydration.delete(node);
          if (node.nodeType === Node.TEXT_NODE) translateTextNode(node as Text);
          else translateAttributes(node as Element);
        }
      }
      observeBody();
      if (waitingForHydration.size > 0 && ++retries < HYDRATION_RETRY_LIMIT) {
        retryTimer = window.setTimeout(retryHydrated, HYDRATION_RETRY_MS);
      }
    }

    translateTree(document.body);
    translateTitle();
    translateMetaDescriptions();
    observeBody();
    const headObserver = new MutationObserver(() => {
      headObserver.disconnect();
      translateTitle();
      translateMetaDescriptions();
      headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
    });
    headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      headObserver.disconnect();
      window.clearTimeout(retryTimer);
    };
  }, [locale, translate, chromeLocale]);

  const value = useMemo<LanguageContextValue>(() => ({
    locale,
    setLocale,
    t: (text) => (translate ? translate(text) : text),
    chromeLocale,
    ct: (text) => translateSiteChrome(text, chromeLocale),
  }), [locale, setLocale, translate, chromeLocale]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used inside LanguageProvider");
  return context;
}
