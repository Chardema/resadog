import {
  CAT_VISIT_ADDITIONAL_RATE,
  getServiceDisplayPrice,
  getServiceDisplayPriceForDuration,
  HOUSE_SITTING_DURATION_TIERS,
  LONG_BOARDING_DISCOUNT_RATE,
  LONG_BOARDING_MIN_PERIODS,
  YOUNG_ANIMAL_SURCHARGE,
} from "@/lib/pricing";

// Tarifs affichés dans l'encart des pages locales et repris en Offer dans
// leur JSON-LD. Tous les montants viennent de src/lib/pricing.ts.

export type LocalSeoPriceKey =
  | "dogBoarding"
  | "catBoarding"
  | "dogDayCare"
  | "catDayCare"
  | "dogVisit"
  | "catVisit"
  | "catVisitTwoHours"
  | "additionalCat"
  | "dogWalk"
  | "dogWalkTwoHours"
  | "dogHouseSitting"
  | "catHouseSitting"
  | "longStayDiscount"
  | "puppySurcharge";

export type LocalSeoPriceItem = {
  key: LocalSeoPriceKey;
  /** Libellé affiché (français, traduit côté client). */
  label: string;
  /** Valeur affichée. */
  value: string;
  /** Prestation réservable (Offer JSON-LD) ou simple règle tarifaire. */
  offer?: { name: string; price?: number; minPrice?: number; maxPrice?: number; unitText: string };
};

function houseSittingRange(species: "DOG" | "CAT") {
  const prices = HOUSE_SITTING_DURATION_TIERS.map((tier) => tier.prices[species]);
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export function getLocalSeoPriceItem(key: LocalSeoPriceKey): LocalSeoPriceItem {
  const boarding = getServiceDisplayPrice("BOARDING");
  const dayCare = getServiceDisplayPrice("DAY_CARE");
  const dropIn = getServiceDisplayPrice("DROP_IN");
  const walking = getServiceDisplayPrice("DOG_WALKING");
  const visitMinutes = dropIn.durationMinutes || 30;
  const walkMinutes = walking.durationMinutes || 30;

  switch (key) {
    case "dogBoarding":
      return {
        key,
        label: "Hébergement chien",
        value: `${boarding.dogPrice} € / période de 24 h`,
        offer: { name: "Hébergement familial chien", price: boarding.dogPrice, unitText: "période de 24 h" },
      };
    case "catBoarding":
      return {
        key,
        label: "Hébergement chat",
        value: `${boarding.catPrice} € / période de 24 h`,
        offer: { name: "Hébergement familial chat", price: boarding.catPrice, unitText: "période de 24 h" },
      };
    case "dogDayCare":
      return {
        key,
        label: "Garderie chien",
        value: `${dayCare.dogPrice} € / jusqu’à 10 h`,
        offer: { name: "Garderie de jour chien", price: dayCare.dogPrice, unitText: "jour, jusqu'à 10 h" },
      };
    case "catDayCare":
      return {
        key,
        label: "Garderie chat",
        value: `${dayCare.catPrice} € / jusqu’à 10 h`,
        offer: { name: "Garderie de jour chat", price: dayCare.catPrice, unitText: "jour, jusqu'à 10 h" },
      };
    case "dogVisit":
      return {
        key,
        label: "Visite chien",
        value: `${dropIn.dogPrice} € / ${visitMinutes} min`,
        offer: { name: "Visite à domicile chien", price: dropIn.dogPrice, unitText: `${visitMinutes} min` },
      };
    case "catVisit":
      return {
        key,
        label: "Visite chat",
        value: `${dropIn.catPrice} € / ${visitMinutes} min`,
        offer: { name: "Visite à domicile chat", price: dropIn.catPrice, unitText: `${visitMinutes} min` },
      };
    case "catVisitTwoHours": {
      const price = getServiceDisplayPriceForDuration("DROP_IN", "CAT", 120);
      return {
        key,
        label: "Visite 2 h chat",
        value: price ? `${price} €` : "Sur demande",
        ...(price ? { offer: { name: "Visite à domicile chat (2 h)", price, unitText: "120 min" } } : {}),
      };
    }
    case "additionalCat":
      return {
        key,
        label: "Chat supplémentaire (au-delà de 2)",
        value: `+${CAT_VISIT_ADDITIONAL_RATE} € / visite`,
      };
    case "dogWalk":
      return {
        key,
        label: "Promenade chien",
        value: `${walking.dogPrice} € / ${walkMinutes} min`,
        offer: { name: "Promenade chien", price: walking.dogPrice, unitText: `${walkMinutes} min` },
      };
    case "dogWalkTwoHours": {
      const price = getServiceDisplayPriceForDuration("DOG_WALKING", "DOG", 120);
      return {
        key,
        label: "Promenade chien 2 h",
        value: price ? `${price} €` : "Sur demande",
        ...(price ? { offer: { name: "Promenade chien (2 h)", price, unitText: "120 min" } } : {}),
      };
    }
    case "dogHouseSitting": {
      const { min, max } = houseSittingRange("DOG");
      return {
        key,
        label: "Garde à votre domicile (chien)",
        value: `${min} à ${max} € / jour`,
        offer: { name: "Garde au domicile du client (chien)", minPrice: min, maxPrice: max, unitText: "jour" },
      };
    }
    case "catHouseSitting": {
      const { min, max } = houseSittingRange("CAT");
      return {
        key,
        label: "Garde à votre domicile (chat)",
        value: `${min} à ${max} € / jour`,
        offer: { name: "Garde au domicile du client (chat)", minPrice: min, maxPrice: max, unitText: "jour" },
      };
    }
    case "longStayDiscount":
      return {
        key,
        label: `Long séjour (dès ${LONG_BOARDING_MIN_PERIODS} périodes)`,
        value: `-${LONG_BOARDING_DISCOUNT_RATE * 100} %`,
      };
    case "puppySurcharge":
      return {
        key,
        label: "Chiot de moins d’un an",
        value: `+${YOUNG_ANIMAL_SURCHARGE} € / période`,
      };
  }
}

export function getLocalSeoPriceItems(keys: readonly LocalSeoPriceKey[]): LocalSeoPriceItem[] {
  return keys.map(getLocalSeoPriceItem);
}
