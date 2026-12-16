import { isHourlyServiceType } from "@/lib/services";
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
