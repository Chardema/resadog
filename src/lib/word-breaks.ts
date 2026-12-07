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
  return BREAK_POINTS.reduce(
    (result, word) => result.replaceAll(word.replaceAll("|", ""), word.replaceAll("|", "\u00ad")),
    text,
  );
}
