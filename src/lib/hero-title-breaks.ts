// Points de coupe des mots longs du titre de l'accueil traduit : traits
// d'union conditionnels (U+00AD), invisibles quand le mot tient sur la ligne.
// « Familienhundebetreuung » ne se coupe qu'en « Familien- / hundebetreuung »
// ou « Familienhunde- / betreuung », jamais « …betreu- / ung » comme avec la
// césure automatique. Un mot absent du titre ne change rien : le titre
// allemand relu (« Familiäre Betreuung für Hunde & Katzen … ») n'a plus de
// mot long, la liste reste pour un titre futur. overflow-wrap: anywhere
// (classe du titre) reste le dernier recours.
const TITLE_BREAK_POINTS = ["Familien­hunde­betreuung"];

export function withTitleBreaks(title: string) {
  return TITLE_BREAK_POINTS.reduce(
    (text, word) => text.replaceAll(word.replaceAll("­", ""), word),
    title,
  );
}
