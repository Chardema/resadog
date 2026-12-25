import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ATTENDANCE_DROP_OFF_SUMMARY,
  reminderEvents,
  reminderMessage,
  type AttendanceBooking,
} from "@/lib/booking-attendance";
import { GERMAN_ATTENDANCE_DROP_OFF_SUMMARY } from "@/lib/booking-legal-de";
import { buildBookingNoticeEmail } from "@/lib/email";
import { getLegalDocumentVersion, getLegalDocumentVersionLabel } from "@/lib/legal";
import { LATE_PICKUP_CLAUSE, LATE_PICKUP_CLAUSE_ARCHIVE } from "@/lib/legal-late-pickup";
import {
  calculateLatePickup,
  getLatePickupCap,
  getLatePickupDates,
  isLatePickupEnabled,
  isLatePickupLegalVersion,
  LATE_PICKUP_LEGAL_DOCUMENT_VERSION,
  resolveLatePickupTimes,
  shareLatePickup,
  type LatePickupCap,
} from "@/lib/retard-reprise";
import { getLatePickupConsentText, getLatePickupEmailContent, LATE_PICKUP_TEXTS } from "@/lib/retard-reprise-texts";

// Retard à la reprise : règles, textes et rappel. Données fictives, sans base.
// Les décisions et le débit sont dans retard-reprise-decisions.test.ts.

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const dayCare = { serviceType: "DAY_CARE", startDate: new Date("2026-12-21"), endDate: new Date("2026-12-22"), endTime: "18:00" };
const boarding = { ...dayCare, serviceType: "BOARDING" };
const later = new Date("2027-06-01T00:00:00Z");

const amount = (actualTime: string, cap: LatePickupCap = "DOG", actualDate = "2026-12-21") => {
  const times = resolveLatePickupTimes(dayCare, { pickupDate: "2026-12-21", actualDate, actualTime }, later);
  if ("error" in times) throw new Error(times.error);
  return calculateLatePickup(times.expectedAt, times.actualAt, cap).amountCents;
};

describe("réglage", () => {
  it("est éteint sans la valeur exacte true", () => {
    for (const value of [undefined, "", "1", "TRUE", "false"]) expect(isLatePickupEnabled({ RETARD_REPRISE_ACTIF: value })).toBe(false);
    expect(isLatePickupEnabled({ RETARD_REPRISE_ACTIF: "true" })).toBe(true);
  });

  it("ne change la version des CGV que s'il est actif", () => {
    expect(getLegalDocumentVersion(false)).not.toBe(LATE_PICKUP_LEGAL_DOCUMENT_VERSION);
    expect(getLegalDocumentVersion()).toBe(getLegalDocumentVersion(false));
    expect(getLegalDocumentVersionLabel()).toBe(getLegalDocumentVersionLabel(false));
    expect(getLegalDocumentVersion(true)).toBe(LATE_PICKUP_LEGAL_DOCUMENT_VERSION);
    expect(isLatePickupLegalVersion(getLegalDocumentVersion(false))).toBe(false);
  });
});

describe("calcul", () => {
  it.each([
    ["17:30", 0], ["18:00", 0], ["18:15", 0], ["18:16", 500], ["19:15", 500], ["19:16", 1000],
  ])("reprise prévue 18:00, réelle %s : %i centimes", (time, cents) => expect(amount(time)).toBe(cents));

  it("applique les plafonds", () => {
    expect(amount("02:15", "DOG", "2026-12-22")).toBe(4000);
    expect(amount("02:15", "CAT", "2026-12-22")).toBe(3500);
    expect(amount("04:15", "DOG", "2026-12-22")).toBe(4500);
    expect(amount("04:15", "MIXED", "2026-12-22")).toBe(4500);
  });

  it("compte le temps réellement écoulé au changement d'heure", () => {
    const night = { serviceType: "BOARDING", startDate: new Date("2026-10-23"), endDate: new Date("2026-10-24"), endTime: "23:00" };
    const times = resolveLatePickupTimes(night, { pickupDate: "2026-10-24", actualDate: "2026-10-25", actualTime: "04:00" }, later);
    expect("error" in times ? times.error : calculateLatePickup(times.expectedAt, times.actualAt, "DOG").lateMinutes).toBe(360);
    expect(resolveLatePickupTimes(night, { pickupDate: "2026-10-24", actualDate: "2026-10-25", actualTime: "02:30" }, later)).toHaveProperty("error");
  });

  it("remplace l'horaire par un report convenu", () => {
    const times = resolveLatePickupTimes(dayCare, { pickupDate: "2026-12-21", actualDate: "2026-12-21", actualTime: "20:16", agreedTime: "20:00" }, later);
    expect("error" in times ? times.error : calculateLatePickup(times.expectedAt, times.actualAt, "DOG").amountCents).toBe(500);
  });

  it("suspend le calcul au moindre doute", () => {
    const input = { pickupDate: "2026-12-21", actualDate: "2026-12-21", actualTime: "19:16" };
    const refused = [
      resolveLatePickupTimes({ ...dayCare, endTime: null }, input, later),
      resolveLatePickupTimes(dayCare, { ...input, pickupDate: "2026-12-23" }, later),
      resolveLatePickupTimes(dayCare, { ...input, agreedTime: "17:00" }, later),
      resolveLatePickupTimes(dayCare, { ...input, agreedDate: "2026-12-21" }, later),
      resolveLatePickupTimes(dayCare, input, new Date("2026-12-21T12:00:00Z")),
    ];
    for (const result of refused) expect(result).toHaveProperty("error");
  });

  it("vise chaque jour de garderie, la sortie en hébergement, rien d'autre", () => {
    expect(getLatePickupDates(dayCare)).toEqual(["2026-12-21", "2026-12-22"]);
    expect(getLatePickupDates(boarding)).toEqual(["2026-12-22"]);
    for (const serviceType of ["DROP_IN", "DOG_WALKING", "HOUSE_SITTING"]) expect(getLatePickupDates({ ...dayCare, serviceType })).toEqual([]);
  });

  it("choisit le plafond des animaux réservés", () => {
    expect(getLatePickupCap([{ species: "DOG" }, { species: "DOG" }])).toBe("DOG");
    expect(getLatePickupCap([{ species: "CAT" }])).toBe("CAT");
    expect(getLatePickupCap([{ species: "CAT" }, { species: "DOG" }])).toBe("MIXED");
    expect(getLatePickupCap([])).toBeNull();
  });

  it("partage le supplément d'une reprise commune, sans dépasser l'accord de la réservation", () => {
    const hours = (count: number, cap: LatePickupCap) => calculateLatePickup(new Date(0), new Date((count * 60 + 15) * 60_000), cap);
    const share = (count: number, cap: LatePickupCap, ...others: [LatePickupCap, string, number][]) =>
      shareLatePickup(hours(count, cap), cap, others.map(([otherCap, status, amountCents]) => ({ cap: otherCap, status, amountCents })));
    expect(share(10, "DOG")).toMatchObject({ amountCents: 4500, alreadyCents: 0, cap: "DOG" });
    expect(share(10, "DOG", ["CAT", "CHARGED", 3500])).toMatchObject({ amountCents: 1000, alreadyCents: 3500, cap: "MIXED" });
    expect(share(10, "CAT", ["DOG", "PROCESSING", 4500])).toMatchObject({ amountCents: 0, alreadyCents: 4500 });
    expect(share(10, "CAT", ["CAT", "CHARGED", 3500])).toMatchObject({ amountCents: 0, cap: "CAT", capCents: 3500 });
    expect(share(10, "CAT", ["DOG", "CHARGED", 500])).toMatchObject({ amountCents: 3500, alreadyCents: 0, cap: "CAT" });
    expect(share(10, "DOG", ["CAT", "CHARGED", 3500], ["DOG", "CHARGED", 1000])).toMatchObject({ amountCents: 0, alreadyCents: 4500 });
    expect(share(10, "DOG", ["CAT", "REFUSED", 3500])).toMatchObject({ amountCents: 4500 });
    expect(share(10, "DOG", ["CAT", "WAIVED", 0])).toMatchObject({ amountCents: 0, alreadyWaived: true });
  });

  it("refuse une version absente, ancienne ou douteuse", () => {
    for (const version of [null, "", "2026-09-12", "3000", "9999-99-99"]) expect(isLatePickupLegalVersion(version)).toBe(false);
  });
});

describe("textes", () => {
  it("affiche le seul plafond applicable dans la case", () => {
    expect(plain(getLatePickupConsentText("CAT", "fr"))).toContain("dans la limite de 35 € par reprise");
    expect(plain(getLatePickupConsentText("CAT", "fr"))).not.toContain("45");
    expect(getLatePickupConsentText("MIXED", "en")).toContain("€45 in total");
  });

  it("a les mêmes clés et variables dans les quatre langues", () => {
    const variables = (text: string) => [...new Set(text.match(/\{\w+\}/g) || [])].sort();
    for (const locale of ["en", "es", "de"] as const) {
      expect(Object.keys(LATE_PICKUP_TEXTS[locale]).sort()).toEqual(Object.keys(LATE_PICKUP_TEXTS.fr).sort());
      for (const key of ["consent", "reminder", "reminderDropOff", "charged", "subjectCharged", "alreadyCounted"] as const) {
        expect(variables(LATE_PICKUP_TEXTS[locale][key]), `${locale} ${key}`).toEqual(variables(LATE_PICKUP_TEXTS.fr[key]));
      }
    }
  });

  it("ne laisse aucune variable dans l'e-mail et montre le montant avant plafond", () => {
    for (const locale of ["fr", "en", "es", "de"] as const) for (const outcome of ["CHARGED", "WAIVED"] as const) {
      const content = getLatePickupEmailContent({
        locale, outcome, cap: "MIXED", petNames: ["Filou", "Moka"], pickupDate: "2026-12-21",
        expectedDate: "2026-12-21", expectedTime: "18:00", actualDate: "2026-12-22", actualTime: "04:15",
        ...calculateLatePickup(new Date("2026-12-21T17:00:00Z"), new Date("2026-12-22T03:15:00Z"), "MIXED"), clientName: "Camille",
      });
      const text = Object.values(content).join(" ");
      expect(text).not.toMatch(/[{}]|undefined/);
      expect(text).toContain("50");
      expect(text).toContain("45");
    }
  });

  it("réserve le lien de paiement aux autres suppléments, dans les quatre langues", () => {
    expect(LATE_PICKUP_CLAUSE.fr.otherFees).toMatch(/^Les autres suppléments acceptés sont réglés au moyen d’un lien de paiement sécurisé/);
    expect(LATE_PICKUP_CLAUSE.en.otherFees).toMatch(/^Other accepted fees/);
    expect(LATE_PICKUP_CLAUSE.es.otherFees).toMatch(/^Los demás suplementos/);
    expect(LATE_PICKUP_CLAUSE.de.otherFees).toMatch(/^Andere akzeptierte Zuschläge/);
  });

  it("archive la clause publiée et ne garde que le dépôt dans le résumé des CGV", () => {
    expect(readFileSync("docs/legal/cgv-3-bis-2026-12-24-source.txt", "utf8").trim()).toBe(LATE_PICKUP_CLAUSE_ARCHIVE.trim());
    for (const paragraph of LATE_PICKUP_CLAUSE.fr.paragraphs) expect(LATE_PICKUP_CLAUSE_ARCHIVE).toContain(paragraph);
    expect(ATTENDANCE_DROP_OFF_SUMMARY).toMatch(/droits légaux\.$/);
    expect(ATTENDANCE_DROP_OFF_SUMMARY).not.toContain("15 minutes");
    expect(GERMAN_ATTENDANCE_DROP_OFF_SUMMARY).toMatch(/unberührt\.$/);
  });
});

describe("rappel de la veille", () => {
  const booking = (serviceType: string, start: string, end: string): AttendanceBooking => ({
    id: "reservation-fictive", serviceType, startDate: new Date(start), endDate: new Date(end), startTime: "08:00", endTime: "18:00",
    totalPrice: 60, pets: [{ name: "Filou" }], client: { name: "Camille", email: "camille@example.test", phone: null },
  });
  const now = new Date("2026-12-20T10:00:00Z");
  const message = (b: AttendanceBooking, reminder?: { cap: LatePickupCap; locale: "fr" | "en" | "es" | "de" } | null) =>
    plain(reminderMessage(b, reminderEvents(b, now)[0], reminder).text);

  it("est identique sans accord", () => {
    const b = booking("DAY_CARE", "2026-12-21", "2026-12-21");
    expect(message(b, null)).toBe(message(b));
    expect(message(b)).not.toMatch(/15 premières minutes|chaque heure commencée/);
  });

  it("garderie : dépôt et reprise dans le même message, chaque jour", () => {
    const text = message(booking("DAY_CARE", "2026-12-19", "2026-12-23"), { cap: "CAT", locale: "fr" });
    expect(text).toContain("Dépôt demain à 08:00. Pensez à récupérer votre animal demain à 18:00");
    expect(text).toContain("dans la limite de 35 €");
    expect(text).toContain("Drop-off tomorrow at 08:00. Remember to pick up your pet tomorrow at 18:00");
  });

  it("hébergement : la sortie seulement, y compris un séjour d'une seule date", () => {
    expect(message(booking("BOARDING", "2026-12-21", "2026-12-23"), { cap: "DOG", locale: "fr" })).not.toContain("heure commencée");
    expect(message(booking("BOARDING", "2026-12-21", "2026-12-21"), { cap: "DOG", locale: "fr" })).toContain("récupérer votre animal demain à 18:00");
    const exit = message(booking("BOARDING", "2026-12-18", "2026-12-21"), { cap: "MIXED", locale: "fr" });
    expect(exit).toContain("dans la limite de 45 € au total");
    // L'heure est déjà donnée par la première phrase du rappel.
    expect(exit).toContain("\n\nEn cas de retard, prévenez-nous");
    expect(exit).toContain("\n\nIf you are running late");
  });

  it("ajoute l'espagnol ou l'allemand de l'accord, sans casser l'e-mail bilingue", () => {
    const b = booking("BOARDING", "2026-12-18", "2026-12-21");
    const text = message(b, { cap: "DOG", locale: "de" });
    expect(text).toContain("Ihr Tier morgen um 18:00 Uhr");
    expect(message(b, { cap: "DOG", locale: "es" })).toContain("mañana a las 18:00");
    const html = buildBookingNoticeEmail({ subject: "Rappel : récupération de votre animal demain", text });
    expect(html).toContain("angefangene Stunde");
    expect(html).toContain("each started hour");
  });

  it("ne dit rien pour les autres prestations", () => {
    expect(message(booking("HOUSE_SITTING", "2026-12-20", "2026-12-22"), { cap: "DOG", locale: "fr" })).not.toContain("heure commencée");
  });
});
