import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BOOKING_DRAFT_COPY_KEY,
  BOOKING_DRAFT_COPY_TTL_MS,
  BOOKING_DRAFT_STORAGE_KEY,
  clearBookingDrafts,
  hasSimulationDate,
  isFirstDatePassed,
  readBookingDraft,
  resolveResumeStep,
  saveBookingDraft,
  type BookingDraft,
} from "@/lib/booking-draft";

// Règle B de inscription-retour-reservation.md : copie localStorage de 7 jours,
// sans le contenu de l'adresse ni des instructions.

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.has(key) ? (this.values.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

// Navigation privée de certains navigateurs : toute lecture ou écriture échoue.
const blockedStorage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

const NOW = Date.UTC(2026, 11, 7, 10, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

function draft(overrides: Partial<BookingDraft> = {}): BookingDraft {
  return {
    simCounts: { adultDog: 1, puppy: 1, adultCat: 0, kitten: 0 },
    isSimulationManual: false,
    serviceType: "DROP_IN",
    startDate: "",
    endDate: "",
    startTime: "09:00",
    endTime: "09:00",
    visitSlots: [{ date: "2026-12-20", startTime: "09:00", duration: 30 }],
    dayCarePickup: {},
    serviceAddress: "12 rue des Lilas, 77700 Serris",
    promoCode: "BIENVENUE",
    notes: "Allergique au poulet",
    step: 3,
    addressEntered: true,
    notesEntered: true,
    ...overrides,
  };
}

const readSource = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

describe("copie de la simulation", () => {
  it("n'écrit aucune copie sans date (test 6)", () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    saveBookingDraft(session, local, draft({ visitSlots: [{ date: "", startTime: "09:00", duration: 30 }] }), NOW);
    saveBookingDraft(session, local, draft({ serviceType: "BOARDING", startDate: "", visitSlots: [] }), NOW);
    expect(local.getItem(BOOKING_DRAFT_COPY_KEY)).toBeNull();
    // L'onglet garde tout, comme avant.
    expect(session.getItem(BOOKING_DRAFT_STORAGE_KEY)).not.toBeNull();
  });

  it("ne contient jamais l'adresse ni les instructions, seulement deux oui/non (test 9)", () => {
    const local = new MemoryStorage();
    saveBookingDraft(new MemoryStorage(), local, draft(), NOW);
    const raw = local.getItem(BOOKING_DRAFT_COPY_KEY) as string;
    expect(raw).not.toContain("Lilas");
    expect(raw).not.toContain("Serris");
    expect(raw).not.toContain("poulet");
    const copy = JSON.parse(raw);
    expect(copy).not.toHaveProperty("serviceAddress");
    expect(copy).not.toHaveProperty("notes");
    expect(copy).toMatchObject({
      serviceType: "DROP_IN",
      visitSlots: [{ date: "2026-12-20", startTime: "09:00", duration: 30 }],
      simCounts: { adultDog: 1, puppy: 1, adultCat: 0, kitten: 0 },
      promoCode: "BIENVENUE",
      step: 3,
      addressEntered: true,
      notesEntered: true,
      savedAt: NOW,
    });
  });

  it("l'onglet est lu d'abord ; sinon la copie, sans adresse ni instructions", () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    saveBookingDraft(session, local, draft(), NOW);
    const fromTab = readBookingDraft(session, local, NOW + 1000);
    expect(fromTab.source).toBe("tab");
    expect(fromTab.draft?.serviceAddress).toBe("12 rue des Lilas, 77700 Serris");

    const fromCopy = readBookingDraft(new MemoryStorage(), local, NOW + DAY);
    expect(fromCopy.source).toBe("copy");
    expect(fromCopy.hasSimulation).toBe(true);
    expect(fromCopy.draft).not.toHaveProperty("serviceAddress");
    expect(fromCopy.draft).not.toHaveProperty("notes");
    expect(fromCopy.draft?.addressEntered).toBe(true);
  });

  it("deux onglets : chacun garde sa simulation au rechargement (test 12)", () => {
    const local = new MemoryStorage();
    const tabA = new MemoryStorage();
    const tabB = new MemoryStorage();
    saveBookingDraft(tabA, local, draft({ visitSlots: [{ date: "2026-12-20", startTime: "09:00", duration: 30 }] }), NOW);
    saveBookingDraft(tabB, local, draft({ serviceType: "BOARDING", startDate: "2026-12-24", endDate: "2026-12-26", visitSlots: [] }), NOW + 1);
    expect(readBookingDraft(tabA, local, NOW + 2).draft?.serviceType).toBe("DROP_IN");
    expect(readBookingDraft(tabB, local, NOW + 2).draft?.serviceType).toBe("BOARDING");
  });

  it("copie de plus de 7 jours : rien n'est restauré, copie effacée (test 7)", () => {
    const local = new MemoryStorage();
    saveBookingDraft(new MemoryStorage(), local, draft(), NOW);
    expect(readBookingDraft(null, local, NOW + BOOKING_DRAFT_COPY_TTL_MS - 1).source).toBe("copy");
    const expired = readBookingDraft(null, local, NOW + BOOKING_DRAFT_COPY_TTL_MS);
    expect(expired).toEqual({ draft: null, source: null, hasSimulation: false });
    expect(local.getItem(BOOKING_DRAFT_COPY_KEY)).toBeNull();
    expect(BOOKING_DRAFT_COPY_TTL_MS).toBe(7 * DAY);
  });

  it("7 jours après le dernier changement : une visite sans changement ne prolonge pas", () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    saveBookingDraft(session, local, draft(), NOW);
    saveBookingDraft(session, local, draft(), NOW + 3 * DAY);
    expect(JSON.parse(local.getItem(BOOKING_DRAFT_COPY_KEY) as string).savedAt).toBe(NOW);
    // Un vrai changement repart de zéro ; changer l'adresse seule ne change pas la copie.
    saveBookingDraft(session, local, draft({ serviceAddress: "autre adresse" }), NOW + 4 * DAY);
    expect(JSON.parse(local.getItem(BOOKING_DRAFT_COPY_KEY) as string).savedAt).toBe(NOW);
    saveBookingDraft(session, local, draft({ step: 2 }), NOW + 5 * DAY);
    expect(JSON.parse(local.getItem(BOOKING_DRAFT_COPY_KEY) as string).savedAt).toBe(NOW + 5 * DAY);
  });

  it("copie illisible ou sans date : ignorée et effacée", () => {
    const local = new MemoryStorage();
    local.setItem(BOOKING_DRAFT_COPY_KEY, "{pas du json");
    expect(readBookingDraft(null, local, NOW).source).toBeNull();
    expect(local.getItem(BOOKING_DRAFT_COPY_KEY)).toBeNull();
    local.setItem(BOOKING_DRAFT_COPY_KEY, JSON.stringify({ ...draft({ visitSlots: [] }), savedAt: NOW }));
    expect(readBookingDraft(null, local, NOW).hasSimulation).toBe(false);
    // Date d'enregistrement dans le futur : refusée.
    local.setItem(BOOKING_DRAFT_COPY_KEY, JSON.stringify({ ...draft(), savedAt: NOW + DAY }));
    expect(readBookingDraft(null, local, NOW).hasSimulation).toBe(false);
  });

  it("brouillon d'onglet sans date : rendu tel quel mais pas une simulation (T5 possible)", () => {
    const session = new MemoryStorage();
    session.setItem(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify(draft({ visitSlots: [] })));
    const result = readBookingDraft(session, new MemoryStorage(), NOW);
    expect(result.source).toBe("tab");
    expect(result.hasSimulation).toBe(false);
  });

  it("stockage bloqué : aucune erreur, rien de lu (test 11)", () => {
    expect(() => saveBookingDraft(blockedStorage, blockedStorage, draft(), NOW)).not.toThrow();
    expect(() => saveBookingDraft(null, null, draft(), NOW)).not.toThrow();
    expect(readBookingDraft(null, null, NOW)).toEqual({ draft: null, source: null, hasSimulation: false });
    expect(readBookingDraft(blockedStorage, blockedStorage, NOW)).toEqual({ draft: null, source: null, hasSimulation: false });
  });
});

describe("effacement après réservation réussie et déconnexion volontaire (test 7)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clearBookingDrafts vide l'onglet et la copie, même si un stockage est bloqué", () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    saveBookingDraft(session, local, draft(), NOW);
    vi.stubGlobal("window", { sessionStorage: session, localStorage: local });
    clearBookingDrafts();
    expect(session.getItem(BOOKING_DRAFT_STORAGE_KEY)).toBeNull();
    expect(local.getItem(BOOKING_DRAFT_COPY_KEY)).toBeNull();
    expect(readBookingDraft(session, local, NOW).hasSimulation).toBe(false);

    vi.stubGlobal("window", { sessionStorage: blockedStorage, localStorage: blockedStorage });
    expect(() => clearBookingDrafts()).not.toThrow();
  });

  it("appelé par /booking/success, le bouton de déconnexion et « Annuler et se déconnecter »", () => {
    expect(readSource("src/app/(site)/booking/success/page.tsx")).toMatch(/if \(!bookingId\) return;\s*\/\/[^\n]*\n\s*clearBookingDrafts\(\);/);
    expect(readSource("src/components/auth/SignOutButton.tsx")).toMatch(/clearBookingDrafts\(\);\s*await signOut\(/);
    expect(readSource("src/app/(site)/auth/two-factor/page.tsx")).toMatch(/clearBookingDrafts\(\);\s*void signOut\(/);
  });
});

describe("reprise : étape et dates", () => {
  it("simulation = au moins une date (début ou premier passage)", () => {
    expect(hasSimulationDate({ serviceType: "BOARDING", startDate: "2026-12-20", visitSlots: [] })).toBe(true);
    expect(hasSimulationDate({ serviceType: "BOARDING", startDate: "", visitSlots: [{ date: "2026-12-20", startTime: "", duration: 30 }] })).toBe(false);
    expect(hasSimulationDate({ serviceType: "DOG_WALKING", startDate: "", visitSlots: [{ date: "2026-12-20", startTime: "", duration: 30 }] })).toBe(true);
  });

  it("première date passée, service à dates et service à passages (test 8)", () => {
    expect(isFirstDatePassed({ serviceType: "BOARDING", startDate: "2026-12-06", visitSlots: [] }, "2026-12-07")).toBe(true);
    expect(isFirstDatePassed({ serviceType: "BOARDING", startDate: "2026-12-07", visitSlots: [] }, "2026-12-07")).toBe(false);
    const slots = [
      { date: "2026-12-09", startTime: "09:00", duration: 30 },
      { date: "2026-12-05", startTime: "09:00", duration: 30 },
    ];
    expect(isFirstDatePassed({ serviceType: "DROP_IN", startDate: "", visitSlots: slots }, "2026-12-07")).toBe(true);
    expect(isFirstDatePassed({ serviceType: "DROP_IN", startDate: "", visitSlots: slots }, "2026-12-05")).toBe(false);
    expect(resolveResumeStep({ storedStep: 3, firstDatePassed: true, addressMissing: false, serviceType: "BOARDING" })).toBe(2);
    expect(resolveResumeStep({ storedStep: 1, firstDatePassed: true, addressMissing: false, serviceType: "DROP_IN" })).toBe(2);
  });

  it("adresse saisie, absente, service qui l'exige : étape 2 ; sinon étape enregistrée (test 10)", () => {
    expect(resolveResumeStep({ storedStep: 3, firstDatePassed: false, addressMissing: true, serviceType: "DROP_IN" })).toBe(2);
    expect(resolveResumeStep({ storedStep: 3, firstDatePassed: false, addressMissing: true, serviceType: "BOARDING" })).toBe(3);
    expect(resolveResumeStep({ storedStep: 3, firstDatePassed: false, addressMissing: false, serviceType: "DROP_IN" })).toBe(3);
  });

  it("les oui/non restent à oui tant que le champ repris est vide (test 9, rechargement)", () => {
    const session = new MemoryStorage();
    const local = new MemoryStorage();
    saveBookingDraft(session, local, draft(), NOW);
    const restored = readBookingDraft(new MemoryStorage(), local, NOW + DAY).draft as BookingDraft;
    // La page réécrit l'onglet avec les champs vides et les oui/non gardés.
    const newTab = new MemoryStorage();
    saveBookingDraft(newTab, local, { ...restored, serviceAddress: "", notes: "", addressEntered: true, notesEntered: true }, NOW + DAY);
    const reloaded = readBookingDraft(newTab, local, NOW + DAY + 1).draft as BookingDraft;
    expect(reloaded.serviceAddress).toBe("");
    expect(reloaded.addressEntered).toBe(true);
    expect(reloaded.notesEntered).toBe(true);
  });

  it("la page lit les simulations avant le premier enregistrement et revalide le code promo repris", () => {
    const page = readSource("src/app/(site)/booking/page.tsx");
    const read = page.indexOf("readBookingDraft(");
    const save = page.indexOf("saveBookingDraft(");
    expect(read).toBeGreaterThan(0);
    expect(save).toBeGreaterThan(read);
    // Enregistrement seulement après la lecture.
    expect(page).toMatch(/if \(!draftHydrated\) return;\s*saveBookingDraft\(/);
    // Oui/non jamais remis à « non » avec un champ repris vide.
    expect(page).toContain("addressEntered: Boolean(formData.serviceAddress.trim()) || addressNotRestored");
    expect(page).toContain("notesEntered: Boolean(formData.notes.trim()) || notesNotRestored");
    // Code promo repris : jamais appliqué tel quel, revalidé par le serveur.
    expect(page).toMatch(/restoredPromoCodeRef\.current = "";\s*void validateCoupon\(code\);/);
    // Garderie : l'heure de reprise reprise n'est pas remise à zéro.
    expect(page).toContain("setDayCarePickup(restoredDayCarePickupRef.current ?? {});");
  });
});
