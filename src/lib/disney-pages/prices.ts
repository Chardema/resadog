import { getServiceDisplayPrice } from "@/lib/pricing";

// Prix des Offer JSON-LD des pages Disney étrangères, lus dans la grille.
export const getDayCarePrice = () => getServiceDisplayPrice("DAY_CARE").dogPrice;
export const getBoardingPrice = () => getServiceDisplayPrice("BOARDING").dogPrice;
