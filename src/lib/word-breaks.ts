// Points de coupe des mots trop longs pour un écran de 320 px dans les titres
// et étiquettes : traits d'union conditionnels (U+00AD), invisibles quand le
// mot tient sur la ligne. Chaque coupe laisse au moins 4 lettres de chaque côté
// (« Familienhunde- / betreuung », jamais « …betreu- / ung » comme avec la
// césure automatique, qui reste désactivée : hyphens: manual). Un mot absent du
// texte ne change rien ; la recherche respecte la casse, « Hundebetreuung »
// ne touche donc pas « Familienhundebetreuung ». overflow-wrap: anywhere (classe
// de l'élément) reste le dernier recours.
//
// Points de coupe notés « | » ci-dessous.
// Appliqué au texte déjà traduit (t()), dans un élément data-no-translate :
// voir BreakableText. Vérifié par npm run check:public-width.
export const BREAK_POINTS = [
  // Allemand
  "Familien|hunde|betreuung",
  "Hunde|betreuung",
  "Tages|betreuung",
  "Haus|tier|betreuung",
  "Familien|alternative",
  "Familien|atmo|sphäre",
  "personali|sierte",
  "Nach|betreuung",
  "Beloh|nungen",
  "Automa|tische",
  "Betreuungs|angebote",
  "Gesundheits|akte",
  "Medizi|nische",
  "Informa|tionen",
  // Français, anglais, espagnol
  "récom|penses",
  "automatique|ment",
  "automática|mente",
  "automati|cally",
  "Recom|pensas",
  "person|nalisé",
  "person|alised",
  "environ|ment",
  "segui|miento",
  "persona|lizado",
  "Infor|mación",
];

export function withWordBreaks(text: string) {
  return keepTrailingEmoji(keepPlaceNamesTogether(BREAK_POINTS.reduce(
    (result, word) => result.replaceAll(word.replaceAll("|", ""), word.replaceAll("|", "\u00ad")),
    text,
  )));
}

// Émoji final accroché au dernier mot par une espace insécable : « New
// Reservation ✨ » ne laisse jamais « ✨ » seul sur la dernière ligne.
export function keepTrailingEmoji(text: string) {
  return text.replace(/[ \u202f]+(?=\p{Extended_Pictographic}\ufe0f?$)/u, "\u00a0");
}

// Noms de lieux jamais coupés à leurs traits d'union (« Bussy- /
// Saint-Georges ») : mot-joint (U+2060) de part et d'autre de chaque trait
// d'union. Pas de trait d'union insécable (U+2011) : Geist ne l'a pas (aucun
// sous-ensemble chargé), Safari le prendrait dans une autre police. Appliqué
// au texte visible seulement (BreakableText, nœuds texte du LanguageProvider),
// jamais aux métadonnées, URL ni JSON-LD.
export const PLACE_NAMES = ["Bussy-Saint-Georges", "Bussy-St-Georges"];

// Noms insécables : ceux de PLACE_NAMES, plus « Marne-la-Vallée », qui n'entre
// pas dans PLACE_NAMES (hasPlaceName lui donnerait les tailles de titre de
// Bussy-Saint-Georges) ; sa page a ses propres tailles sous 640 px
// (MARNE_LA_VALLEE_TITLE_SIZE, MARNE_LA_VALLEE_H2_SIZE).
export const UNBREAKABLE_PLACE_NAMES = [...PLACE_NAMES, "Marne-la-Vallée"];

export function keepPlaceNamesTogether(text: string) {
  return UNBREAKABLE_PLACE_NAMES.reduce((result, name) => result.replaceAll(name, name.replaceAll("-", "\u2060-\u2060")), text);
}

// Titre contenant un nom de lieu : « Bussy-Saint-Georges » d'un seul tenant
// mesure 10,7 em en Geist gras ; la taille suit la largeur de l'écran (marges
// déduites) pour qu'il tienne sur une ligne dès 320 px, puis reste à la
// taille d'origine : h1 2.25rem (text-4xl) dès 440 px, h2 1.875rem
// (text-3xl) dès 417 px, h2 de l'encadré « Réserver » (marges px-6 + p-6)
// 1.5rem (text-2xl) dès 340 px. Le h2 reste toujours au moins 2,5 px sous le
// h1 (22 px contre 24,9 px à 320, 26,6 contre 30 à 375) ; l'encadré, plafonné
// à 24 px, aussi. Vérifié par npm run check:public-width.
export const PLACE_NAME_TITLE_SIZE = "text-[length:min(2.25rem,calc(9.2vw_-_4.5px))]";
export const PLACE_NAME_H2_SIZE = "text-[length:min(1.875rem,calc(8.2vw_-_4.2px))]";
export const PLACE_NAME_BOX_H2_SIZE = "text-[length:min(1.5rem,calc(9.2vw_-_7px))]";

export function hasPlaceName(text: string) {
  return PLACE_NAMES.some((name) => text.includes(name));
}

// /garde-animaux-marne-la-vallee sous 640 px (décision Design) : « Marne-la-
// Vallée, » d'un seul tenant mesure 300 px en 36 px pour 272 px utiles à 320 ;
// h1 à 32 px (267 px), h2 de 30 px à 28 px pour garder 4 px sous le h1.
// leading-9 garde l'interligne de text-3xl (36 px). Dès 640 px, rien ne
// change (sm:text-5xl, sm:text-3xl). Les h2 de 24 px restent tels quels.
export const MARNE_LA_VALLEE_SLUG = "garde-animaux-marne-la-vallee";
export const MARNE_LA_VALLEE_TITLE_SIZE = "text-[2rem]";
export const MARNE_LA_VALLEE_H2_SIZE = "text-[1.75rem] leading-9 sm:text-3xl";
