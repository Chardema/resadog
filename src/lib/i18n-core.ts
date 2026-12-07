// Cœur du traducteur client (texte français → EN/ES/DE), sans aucun
// dictionnaire : importable partout sans alourdir le JavaScript des visiteurs
// français. Les dictionnaires sont dans src/lib/i18n.en.ts, i18n.es.ts et
// i18n.de.ts.

export const supportedLocales = ["fr", "en", "es", "de"] as const;

export type Locale = (typeof supportedLocales)[number];

export const localeNames: Record<Locale, string> = {
  fr: "Français",
  en: "English",
  es: "Español",
  de: "Deutsch",
};

export function isLocale(value: string | null | undefined): value is Locale {
  return supportedLocales.includes(value as Locale);
}

export type Translator = (value: string) => string;

const WORD_CHAR_RE = /[\p{L}\p{N}]/u;
const NON_PARTIAL_SOURCES = new Set([
  "de",
  "De",
  "du",
  "des",
  "au",
  "aux",
  "ou",
  "ou à",
  "et",
  "et la",
  "à",
  "en",
  "par",
  "pour",
  "sur",
  "dans",
  "avec",
  "sans",
  "sous",
  "vers",
  "chez",
  "mais",
  "donc",
  "or",
  "ni",
  "car",
  // « Patte » (singulier de « Pattes », allemand seulement) : jamais dans « La Patte Dorée ».
  "Patte",
  "enter",
  "exit",
  "ghost",
  "green",
  "amber",
  "icon",
  "name",
  "none",
  "round",
  "service",
  "sm",
  "true",
  "wait",
]);

function isWordChar(char: string | undefined): boolean {
  return Boolean(char && WORD_CHAR_RE.test(char));
}

/**
 * Pas d'espace avant les deux-points en anglais, en espagnol et en allemand, y
 * compris dans les fragments que le code assemble avec un libellé français
 * (« Your selection : », « Address : »).
 */
export function removeSpaceBeforeColon(value: string): string {
  return value.replace(/[ \u00a0\u202f]+:/g, ":");
}

/**
 * Typographie allemande appliquée à tout texte affiché en allemand : pas
 * d'espace avant les deux-points, montants « 13,80 € » au lieu de « 13.80€ ».
 */
export function applyGermanTypography(value: string): string {
  return removeSpaceBeforeColon(value)
    .replace(/(\d)\.(\d{2})(?=[ \u00a0\u202f]?€)/g, "$1,$2")
    .replace(/(\d)[ \u202f]?€/g, "$1\u00a0€");
}

/**
 * Règle commune au français, à l'anglais et à l'espagnol : l'espace (normale
 * ou fine) déjà écrite entre un nombre et « € », « % » ou une durée devient
 * insécable (« 35 € », « 10 % », « 24 h », « De 10 h 01 », « 30 min »,
 * « 60 mín. »). Aucune espace n'est ajoutée : « €10 », « 10% » et « 10:30 »
 * restent tels quels.
 * Les espaces autour du signe « × » deviennent aussi insécables
 * (« 2 × 45 € », « 2 visites × 24 € ») ; une lettre « x » ne change pas.
 * Après « × », la durée traduite reste d'un seul tenant (« 2 × 1 hour »,
 * « 2 × 1 hora »).
 * React découpe « +{montant} € » en plusieurs nœuds texte : une espace en
 * début de nœud devant « € », « % », « h » ou « min » devient aussi insécable.
 */
export function keepNumbersWithUnits(value: string): string {
  return value
    .replace(/[ \u202f]×/g, "\u00a0×")
    .replace(/×[ \u202f]/g, "×\u00a0")
    .replace(/(×\u00a0\d+)[ \u202f](?=(?:hours?|horas?)(?![\p{L}\p{N}]))/gu, "$1\u00a0")
    .replace(/(\d)[ \u202f]([€%])/g, "$1\u00a0$2")
    .replace(/^[ \u202f]+([€%])/, "\u00a0$1")
    .replace(/(\d|^)[ \u202f](h|min|mín)(?![\p{L}\p{N}])/gu, "$1\u00a0$2")
    .replace(/(\d\u00a0h|^\u00a0h)[ \u202f](?=\d|$)/g, "$1\u00a0");
}

/**
 * Typographie française appliquée à l'affichage (LanguageProvider) à tout le
 * texte de la page, y compris les phrases écrites avec une espace normale :
 * - règle commune keepNumbersWithUnits (« 35 € », « 10 % », « 10 h 01 ») ;
 * - espace insécable ajoutée avant « € » et « % » collés (« 9,99€ », « 10% ») ;
 * - durées collées écrites à la française : « 24h » → « 24 h », « 10h30 » → « 10 h 30 » ;
 * - vrai signe moins devant un pourcentage ou un montant (« −10 % », « −9 € ») ;
 * - espace insécable avant « ? », « ! », « : » et « ; » quand une espace y est
 *   déjà écrite (« Prêt à passer Premium ? ») ; « 20:00 », « https:// » et
 *   « 16:9 » n'ont pas d'espace et ne changent pas.
 * Le texte source (et donc les clés des dictionnaires) ne change pas.
 */
export function applyFrenchTypography(value: string): string {
  return keepNumbersWithUnits(
    value
      .replace(/(^|[\s(«])-(?=\d+(?:,\d+)?[ \u00a0\u202f]?[%€])/g, "$1−")
      .replace(/(^|[^\p{L}\p{N}])(\d{1,2})h(\d{2})?(?![\p{L}\p{N}])/gu, (_, before: string, hours: string, minutes?: string) =>
        `${before}${hours}\u00a0h${minutes ? `\u00a0${minutes}` : ""}`
      )
      .replace(/(\d)([€%])/g, "$1\u00a0$2")
  ).replace(/ (?=[?!:;])/g, "\u00a0");
}

/**
 * Typographie anglaise et espagnole : pas d'espace avant les deux-points, et
 * la règle commune des nombres (« 90 € », « 10 h », « 30 min » sans coupure).
 */
export function applyEnglishSpanishTypography(value: string): string {
  return keepNumbersWithUnits(removeSpaceBeforeColon(value));
}

const localeTypography: Partial<Record<Locale, Translator>> = {
  en: applyEnglishSpanishTypography,
  es: applyEnglishSpanishTypography,
  de: applyGermanTypography,
};

/**
 * Traducteur pour un dictionnaire (texte français → langue cible). Les entrées
 * longues sont essayées avant les fragments courts ; un texte n'est traduit
 * que si tous ses mots sont couverts. `locale` ajoute la typographie de la
 * langue (deux-points et espaces insécables des nombres en anglais et en
 * espagnol, deux-points et montants en allemand).
 */
export function createTranslator(dictionary: Record<string, string>, locale?: Locale): Translator {
  const translate = createDictionaryTranslator(dictionary);
  const typography = locale ? localeTypography[locale] : undefined;
  return typography ? (value) => (value.trim() ? typography(translate(value)) : value) : translate;
}

function createDictionaryTranslator(dictionary: Record<string, string>): Translator {
  const orderedEntries = Object.entries(dictionary)
    .filter(([source]) => source.length >= 2 && !NON_PARTIAL_SOURCES.has(source))
    .sort(([a], [b]) => b.length - a.length);

  return (value: string) => {
    if (!value.trim()) return value;

    const leading = value.match(/^\s*/)?.[0] ?? "";
    const trailing = value.match(/\s*$/)?.[0] ?? "";
    const core = value.slice(leading.length, value.length - trailing.length || undefined);
    const exact = Object.hasOwn(dictionary, core) ? dictionary[core] : undefined;
    if (exact) return `${leading}${exact}${trailing}`;

    const matches: Array<{ start: number; end: number; source: string; replacement: string }> = [];
    for (const [source, replacement] of orderedEntries) {
      const startsWithWord = isWordChar(source[0]);
      const endsWithWord = isWordChar(source[source.length - 1]);
      let start = core.indexOf(source);
      while (start !== -1) {
        const end = start + source.length;
        const prevChar = start > 0 ? core[start - 1] : undefined;
        const nextChar = end < core.length ? core[end] : undefined;
        const hasValidStartBoundary = !startsWithWord || !isWordChar(prevChar);
        const hasValidEndBoundary = !endsWithWord || !isWordChar(nextChar);
        const overlapsLongerMatch = matches.some((match) => start < match.end && end > match.start);
        if (hasValidStartBoundary && hasValidEndBoundary && !overlapsLongerMatch) {
          matches.push({ start, end, source, replacement });
          start = core.indexOf(source, end);
        } else {
          start = core.indexOf(source, start + 1);
        }
      }
    }

    if (matches.length === 0) return value;

    matches.sort((a, b) => a.start - b.start);

    let unmatched = "";
    let checkCursor = 0;
    for (const match of matches) {
      unmatched += " " + core.slice(checkCursor, match.start);
      checkCursor = match.end;
    }
    unmatched += " " + core.slice(checkCursor);

    const allowedUnmatchedTokens =
      /^(min|mins|h|hr|hrs|j|kg|km|max|ttc|ht|rer|tgv|a4|acaced|siren|siret|bussy|saint|georges|st|disneyland|paris|disney|val|europe|marne|vallée|chessy|serris|coupvray|montévrain|magny|hongre|bailly|romainvilliers|seine|patte|dorée)$/i;
    const unmatchedWords = (unmatched.match(/\p{L}{2,}/gu) ?? []).filter(
      (word) => !allowedUnmatchedTokens.test(word)
    );

    if (unmatchedWords.length > 0) {
      return value;
    }

    let cursor = 0;
    let translated = "";
    for (const match of matches) {
      translated += core.slice(cursor, match.start);
      translated += match.replacement;
      cursor = match.end;
    }
    translated += core.slice(cursor);
    return `${leading}${translated}${trailing}`;
  };
}
