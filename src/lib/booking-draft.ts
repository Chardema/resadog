// Simulation de /booking gardée dans le navigateur.
//
// - Onglet (sessionStorage) : tout, adresse et instructions comprises, comme
//   avant ; lu en premier.
// - Copie (localStorage) : écrite seulement s'il y a au moins une date, sans
//   le contenu de l'adresse ni des instructions (deux oui/non à la place),
//   valable 7 jours après le dernier changement. Lue si l'onglet n'a pas de
//   simulation.
// Les deux sont effacées après une réservation réussie et à toute
// déconnexion volontaire. Prix, disponibilités et code promo sont toujours
// recalculés ou revalidés par la page : rien de tout cela n'est gardé.

import { isHourlyServiceType } from "@/lib/services";

export const BOOKING_DRAFT_STORAGE_KEY = "resadog_booking_draft_v1";
export const BOOKING_DRAFT_COPY_KEY = "resadog_booking_copy_v1";
export const BOOKING_DRAFT_COPY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type DraftVisitSlot = { date: string; startTime: string; duration: number };
export type DraftSimCounts = { adultDog: number; puppy: number; adultCat: number; kitten: number };
export type DraftDayCarePickup = Record<string, "PARK_DAY" | "PARK_CLOSING" | "CUSTOM">;

/** Simulation telle que la page l'enregistre dans l'onglet. */
export type BookingDraft = {
  simCounts: DraftSimCounts;
  isSimulationManual: boolean;
  serviceType: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  visitSlots: DraftVisitSlot[];
  dayCarePickup: DraftDayCarePickup;
  serviceAddress: string;
  promoCode: string;
  notes: string;
  step: number;
  // Oui/non « adresse saisie » et « instructions saisies » : restent à oui
  // tant que le champ repris vide n'a pas été rempli.
  addressEntered: boolean;
  notesEntered: boolean;
};

/** Copie de plusieurs jours : jamais le contenu de l'adresse ni des instructions. */
export type BookingDraftCopy = Omit<BookingDraft, "serviceAddress" | "notes"> & { savedAt: number };

const DAY_CARE_PICKUP_CHOICES = new Set(["PARK_DAY", "PARK_CLOSING", "CUSTOM"]);

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Dates choisies du service : passages pour visites et promenades, début sinon. */
export function getDraftDates(draft: Pick<BookingDraft, "serviceType" | "startDate" | "visitSlots">): string[] {
  if (isHourlyServiceType(draft.serviceType)) {
    return draft.visitSlots.map((slot) => slot.date).filter(Boolean).sort();
  }
  return draft.startDate ? [draft.startDate] : [];
}

/** Simulation = au moins une date choisie (début ou premier passage). */
export function hasSimulationDate(draft: Pick<BookingDraft, "serviceType" | "startDate" | "visitSlots">): boolean {
  return getDraftDates(draft).length > 0;
}

/** Première date avant aujourd'hui (clés « AAAA-MM-JJ »). */
export function isFirstDatePassed(
  draft: Pick<BookingDraft, "serviceType" | "startDate" | "visitSlots">,
  todayKey: string
): boolean {
  const [first] = getDraftDates(draft);
  return Boolean(first) && first < todayKey;
}

export function toDraftCopy(draft: BookingDraft, now: number): BookingDraftCopy {
  // L'adresse et les instructions ne sortent jamais de l'onglet.
  const { serviceAddress, notes, ...rest } = draft;
  void serviceAddress;
  void notes;
  return { ...rest, savedAt: now };
}

const isString = (value: unknown): value is string => typeof value === "string";

/** Lecture défensive d'un brouillon (onglet ou copie) ; null si illisible. */
export function parseDraft(raw: string | null): (Partial<BookingDraft> & { savedAt?: number }) | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const value = parsed as Record<string, unknown>;
    const draft: Partial<BookingDraft> & { savedAt?: number } = {};
    if (value.simCounts && typeof value.simCounts === "object") draft.simCounts = value.simCounts as DraftSimCounts;
    if (typeof value.isSimulationManual === "boolean") draft.isSimulationManual = value.isSimulationManual;
    for (const key of ["serviceType", "startDate", "endDate", "startTime", "endTime", "serviceAddress", "promoCode", "notes"] as const) {
      if (isString(value[key])) draft[key] = value[key] as string;
    }
    if (Array.isArray(value.visitSlots)) {
      draft.visitSlots = value.visitSlots
        .filter((slot): slot is Record<string, unknown> => Boolean(slot) && typeof slot === "object")
        .map((slot) => ({
          date: isString(slot.date) ? slot.date : "",
          startTime: isString(slot.startTime) ? slot.startTime : "",
          duration: typeof slot.duration === "number" ? slot.duration : 0,
        }));
    }
    if (value.dayCarePickup && typeof value.dayCarePickup === "object" && !Array.isArray(value.dayCarePickup)) {
      draft.dayCarePickup = Object.fromEntries(
        Object.entries(value.dayCarePickup as Record<string, unknown>).filter(
          (entry): entry is [string, "PARK_DAY" | "PARK_CLOSING" | "CUSTOM"] =>
            isString(entry[1]) && DAY_CARE_PICKUP_CHOICES.has(entry[1])
        )
      );
    }
    if (value.step === 1 || value.step === 2 || value.step === 3) draft.step = value.step;
    if (typeof value.addressEntered === "boolean") draft.addressEntered = value.addressEntered;
    if (typeof value.notesEntered === "boolean") draft.notesEntered = value.notesEntered;
    if (typeof value.savedAt === "number" && Number.isFinite(value.savedAt)) draft.savedAt = value.savedAt;
    return draft;
  } catch {
    return null;
  }
}

function draftDatesOf(draft: Partial<BookingDraft>) {
  return {
    serviceType: draft.serviceType ?? "",
    startDate: draft.startDate ?? "",
    visitSlots: draft.visitSlots ?? [],
  };
}

/** Copie valable (moins de 7 jours, avec une date) ; une copie périmée ou illisible est effacée. */
export function readDraftCopy(storage: DraftStorage, now: number): BookingDraftCopy | null {
  const copy = parseDraft(safeGet(storage, BOOKING_DRAFT_COPY_KEY));
  const valid =
    copy &&
    typeof copy.savedAt === "number" &&
    copy.savedAt <= now &&
    now - copy.savedAt < BOOKING_DRAFT_COPY_TTL_MS &&
    hasSimulationDate(draftDatesOf(copy));
  if (!valid) {
    try {
      storage.removeItem(BOOKING_DRAFT_COPY_KEY);
    } catch {}
    return null;
  }
  // Jamais de contenu d'adresse ni d'instructions repris depuis la copie.
  const { serviceAddress, notes, ...rest } = copy;
  void serviceAddress;
  void notes;
  return rest as BookingDraftCopy;
}

// Stockage bloqué (navigation privée, réglages) : comme s'il était vide.
function safeGet(storage: DraftStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export type DraftSource = "tab" | "copy";

/**
 * Simulation à reprendre : l'onglet d'abord (s'il a une date), sinon la copie.
 * Un brouillon d'onglet sans date est rendu tel quel (comportement d'avant)
 * quand il n'y a pas de copie, mais ne compte pas comme une simulation.
 */
export function readBookingDraft(
  session: DraftStorage | null,
  local: DraftStorage | null,
  now: number
): { draft: Partial<BookingDraft> | null; source: DraftSource | null; hasSimulation: boolean } {
  const tab = session ? parseDraft(safeGet(session, BOOKING_DRAFT_STORAGE_KEY)) : null;
  if (tab && hasSimulationDate(draftDatesOf(tab))) return { draft: tab, source: "tab", hasSimulation: true };
  const copy = local ? readDraftCopy(local, now) : null;
  if (copy) return { draft: copy, source: "copy", hasSimulation: true };
  return { draft: tab, source: tab ? "tab" : null, hasSimulation: false };
}

/**
 * Écrit l'onglet, puis la copie s'il y a une date. La date d'enregistrement de
 * la copie ne change que si la simulation a changé (7 jours après le dernier
 * changement, pas après la dernière visite).
 */
export function saveBookingDraft(
  session: DraftStorage | null,
  local: DraftStorage | null,
  draft: BookingDraft,
  now: number
) {
  try {
    session?.setItem(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {}
  if (!local || !hasSimulationDate(draft)) return;
  try {
    const next = toDraftCopy(draft, now);
    const previous = parseDraft(local.getItem(BOOKING_DRAFT_COPY_KEY));
    const unchanged =
      previous &&
      typeof previous.savedAt === "number" &&
      previous.savedAt <= now &&
      now - previous.savedAt < BOOKING_DRAFT_COPY_TTL_MS &&
      sameContent(previous, next);
    if (!unchanged) local.setItem(BOOKING_DRAFT_COPY_KEY, JSON.stringify(next));
  } catch {}
}

function sameContent(a: Record<string, unknown>, b: Record<string, unknown>) {
  const content = (value: Record<string, unknown>) =>
    JSON.stringify(Object.entries(value).filter(([key]) => key !== "savedAt").sort(([x], [y]) => x.localeCompare(y)));
  return content(a) === content(b);
}

/** Efface l'onglet et la copie (réservation réussie, déconnexion volontaire). */
export function clearBookingDrafts() {
  if (typeof window === "undefined") return;
  for (const read of [() => window.sessionStorage, () => window.localStorage]) {
    try {
      const storage = read();
      storage.removeItem(BOOKING_DRAFT_STORAGE_KEY);
      storage.removeItem(BOOKING_DRAFT_COPY_KEY);
    } catch {}
  }
}

/** Stockage du navigateur, ou null s'il est bloqué (navigation privée, réglages). */
export function getBrowserStorage(kind: "session" | "local"): Storage | null {
  try {
    return kind === "session" ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Étape de reprise : première date passée, étape 2 ; adresse saisie mais
 * absente pour un service qui l'exige, étape 2 ; sinon l'étape enregistrée.
 */
export function resolveResumeStep({
  storedStep,
  firstDatePassed,
  addressMissing,
  serviceType,
}: {
  storedStep: number | undefined;
  firstDatePassed: boolean;
  addressMissing: boolean;
  serviceType: string;
}): number | undefined {
  if (firstDatePassed) return 2;
  if (addressMissing && isHourlyServiceType(serviceType)) return 2;
  return storedStep;
}

/**
 * Reprise après connexion ou inscription (/booking?reprise=1) d'une simulation
 * dont l'adresse n'a pas été conservée : le message T6a est amené sous
 * l'en-tête avec le focus. Seulement si la page s'ouvre à l'étape 2 avec
 * l'adresse (visite, promenade) et des dates gardées ; jamais hors reprise ni
 * quand l'adresse est reprise.
 */
export function shouldRevealAddressNotice({
  resuming,
  addressMissing,
  firstDatePassed,
  serviceType,
  openedStep,
}: {
  resuming: boolean;
  addressMissing: boolean;
  firstDatePassed: boolean;
  serviceType: string;
  openedStep: number | undefined;
}): boolean {
  return resuming && addressMissing && !firstDatePassed && isHourlyServiceType(serviceType) && openedStep === 2;
}
