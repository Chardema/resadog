const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Pendant la frappe de l'année, un champ date envoie « 0002-12-16 », puis « 0020-… », « 0202-… » :
// une année avant 2000 est une saisie incomplète, traitée comme une date absente.
const MIN_BOOKING_YEAR = 2000;

/** Date du calendrier réelle et complète (AAAA-MM-JJ, année 2000 ou après, jour existant). */
export const isCompleteDateKey = (dateKey: string) => {
  if (typeof dateKey !== "string" || !DATE_KEY_PATTERN.test(dateKey)) return false;
  const [year, month, day] = dateKey.split("-").map(Number);
  if (year < MIN_BOOKING_YEAR || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
};

export const dateKeyToLocalDate = (dateKey: string) => {
  if (!isCompleteDateKey(dateKey)) return new Date(Number.NaN);
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
};

export const localDateToDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const addCalendarDays = (dateKey: string, dayCount: number) => {
  const date = dateKeyToLocalDate(dateKey);
  if (Number.isNaN(date.getTime())) return "";
  date.setDate(date.getDate() + dayCount);
  return localDateToDateKey(date);
};

export const getTodayDateKey = (now = new Date(), timeZone = "Europe/Paris") => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

export const getCalendarDayDifference = (startDate: string, endDate: string) => {
  const start = dateKeyToLocalDate(startDate);
  const end = dateKeyToLocalDate(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
};

export const getInclusiveCalendarDayCount = (startDate: string, endDate: string) => {
  if (!isCompleteDateKey(startDate) || !isCompleteDateKey(endDate)) return 0;
  const diff = getCalendarDayDifference(startDate, endDate);
  return diff >= 0 ? diff + 1 : 0;
};

export const buildDateRange = (startDate: string, endDate: string) => {
  const dayCount = getCalendarDayDifference(startDate, endDate);
  if (!isCompleteDateKey(startDate) || !isCompleteDateKey(endDate) || dayCount < 0) return [];
  return Array.from({ length: dayCount + 1 }, (_, index) => addCalendarDays(startDate, index));
};

export const getNextWeekendRange = (fromDateKey: string) => {
  const fromDate = dateKeyToLocalDate(fromDateKey);
  if (Number.isNaN(fromDate.getTime())) return { startDate: "", endDate: "" };
  const daysUntilSaturday = (6 - fromDate.getDay() + 7) % 7;
  const startDate = addCalendarDays(fromDateKey, daysUntilSaturday);
  return { startDate, endDate: addCalendarDays(startDate, 1) };
};

export const isPositiveSameDayTimeRange = (startTime: string, endTime: string) => {
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return false;
  return endTime > startTime;
};

// Booking dates are UTC calendar keys; hours are Paris wall time, never server time.
export function parisAppointment(date: Date | string, time?: string | null): Date | null {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  if (typeof date !== "string" && Number.isNaN(date.getTime())) return null;
  const key = typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  if (!isCompleteDateKey(key)) return null;
  const target = Date.parse(`${key}T${time}:00Z`);
  if (!Number.isFinite(target)) return null;
  let instant = target;
  for (let n = 0; n < 3; n++) {
    const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    const wall = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    if (!Number.isFinite(wall)) return null;
    if (wall === target) return new Date(instant);
    instant += target - wall;
  }
  return null; // Non-existent hour at the daylight saving transition.
}
