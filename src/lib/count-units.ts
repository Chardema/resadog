// Unité affichée après un nombre (« 1 jour x 45 € », « 2 jours x 45 € ») :
// singulier jusqu'à 1, pluriel au-delà, comme en français. Le texte reste en
// français ; le traducteur remplace ensuite le mot entier (« jour » → « Tag »,
// « jours » → « Tage »). Ne jamais coller un « s » au mot (passage{"s"}) : le
// navigateur traduit chaque morceau séparément (« Besuch » + « s »).
const SINGULAR_BY_PLURAL: Record<string, string> = {
  jours: "jour",
  "périodes de 24 h": "période de 24 h",
  visites: "visite",
  promenades: "promenade",
  passages: "passage",
  chats: "chat",
};

/** `pluralUnit` au pluriel français : « jours », « visites »… */
export function countUnit(pluralUnit: string, count: number): string {
  if (count > 1) return pluralUnit;
  return SINGULAR_BY_PLURAL[pluralUnit] ?? pluralUnit;
}
