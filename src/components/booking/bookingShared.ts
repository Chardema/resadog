import { BOARDING_MAX_PETS, isHourlyServiceType, type AppServiceType } from "@/lib/services";
import { BOOKING_DATE_LOCALES } from "@/lib/booking-locale-format";
import type { VisitSlot } from "./types";

export const isHourlyService = isHourlyServiceType;
export const defaultVisitDuration = () => 30;
export const defaultVisitTime = "09:00";
export const boardingDefaultTime = "18:00";

export const sortVisitSlots = (slots: VisitSlot[]) =>
  [...slots].sort((a, b) => `${a.date || "9999-99-99"}T${a.startTime || "99:99"}`.localeCompare(`${b.date || "9999-99-99"}T${b.startTime || "99:99"}`));

export const localeCodes = BOOKING_DATE_LOCALES;
export type LocaleCode = (typeof localeCodes)[keyof typeof localeCodes];

export const getValidVisitSlots = (slots: VisitSlot[]) =>
  sortVisitSlots(slots.filter((slot) => slot.date));

export const getUniqueVisitDates = (slots: VisitSlot[]) =>
  [...new Set(getValidVisitSlots(slots).map((slot) => slot.date))];

export type ServiceOption = {
  value: AppServiceType;
  name: string;
  unit: string;
  description: string;
  icon: string;
  maxHours?: number;
  maxPets: number;
};

export const serviceTypes: ServiceOption[] = [
  {
    value: "BOARDING",
    name: "Hébergement",
    unit: "période de 24 h",
    description: "Votre compagnon vit avec nous, avec nuit et accès canapé inclus. Le tarif suit des périodes réelles de 24 h à partir de l’arrivée.",
    icon: "🏠",
    maxHours: 24,
    maxPets: BOARDING_MAX_PETS,
  },
  {
    value: "HOUSE_SITTING",
    name: "Garde à votre domicile",
    unit: "garde",
    description: "Une présence prolongée chez vous, sur une ou plusieurs journées sans nuitée : repas, sorties, compagnie, surveillance et respect de la routine habituelle.",
    icon: "🛏️",
    maxHours: 24,
    maxPets: 3,
  },
  {
    value: "DAY_CARE",
    name: "Garderie de jour au domicile du pet-sitter",
    unit: "jour",
    description: "Déposez votre compagnon le matin et récupérez-le le soir. Repas, jeux, repos et promenades selon ses habitudes. Soumise à disponibilité et à compatibilité avec les animaux déjà présents.",
    icon: "☀️",
    maxHours: 24,
    maxPets: 3,
  },
  {
    value: "DROP_IN",
    name: "Visite à votre domicile",
    unit: "visite",
    description: "Un passage ponctuel chez vous pour les repas, la litière, les soins simples, les sorties et un moment de présence.",
    icon: "🚪",
    maxPets: 99,
  },
  {
    value: "DOG_WALKING",
    name: "Promenade",
    unit: "promenade",
    description: "Balade de 30 min dans le quartier.",
    icon: "🐾",
    maxPets: 99,
  },
];

export const formatVisitDuration = (duration: number) => {
  if (duration === 60) return "1 h";
  if (duration === 90) return "1 h 30";
  if (duration === 120) return "2 h";
  return `${duration} min`;
};
