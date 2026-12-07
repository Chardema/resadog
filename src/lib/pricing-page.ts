import { DOG_24_HOUR_RATE, DOG_DAY_CARE_RATE, getServiceDisplayPrice } from "@/lib/pricing";

// Méta-description de /tarifs. Les montants sont lus dans la grille
// (src/lib/pricing.ts) ; la traduction allemande (i18n.de.ts) suit le même
// gabarit.
const dropIn = getServiceDisplayPrice("DROP_IN");

/** Visite la moins chère (chien ou chat), pour « visites (dès … €) ». */
export const PRICING_PAGE_VISIT_FROM = Math.min(dropIn.dogPrice, dropIn.catPrice);

export const PRICING_PAGE_DESCRIPTION = `Tarifs clairs de garde chien et chat à Bussy-Saint-Georges (77), près de Disneyland Paris : hébergement 24 h (${DOG_24_HOUR_RATE} €), garderie (${DOG_DAY_CARE_RATE} €), visites (dès ${PRICING_PAGE_VISIT_FROM} €).`;
