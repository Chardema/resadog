import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveResumeStep, shouldRevealAddressNotice } from "@/lib/booking-draft";

const readSource = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

// Reprise (/booking?reprise=1) d'une simulation dont l'adresse n'a pas été
// conservée : T6a amené sous l'en-tête avec le focus, rien d'autre ne bouge.
const base = {
  resuming: true,
  addressMissing: true,
  firstDatePassed: false,
  serviceType: "DROP_IN",
  openedStep: 2,
};

describe("reprise sans l'adresse : T6a amené à l'écran avec le focus", () => {
  it("visite ou promenade reprise sans l'adresse, ouverte à l'étape 2 : oui", () => {
    expect(shouldRevealAddressNotice(base)).toBe(true);
    expect(shouldRevealAddressNotice({ ...base, serviceType: "DOG_WALKING" })).toBe(true);
  });

  it("étape d'ouverture donnée par resolveResumeStep : 2 quand l'adresse manque", () => {
    const openedStep = resolveResumeStep({ storedStep: 3, firstDatePassed: false, addressMissing: true, serviceType: "DROP_IN" });
    expect(shouldRevealAddressNotice({ ...base, openedStep })).toBe(true);
  });

  it("adresse reprise : aucun saut", () => {
    expect(shouldRevealAddressNotice({ ...base, addressMissing: false, openedStep: 3 })).toBe(false);
    expect(shouldRevealAddressNotice({ ...base, addressMissing: false })).toBe(false);
  });

  it("hors reprise (sans ?reprise=1) : aucun saut, même sans l'adresse", () => {
    expect(shouldRevealAddressNotice({ ...base, resuming: false })).toBe(false);
  });

  it("dates passées (T3, dates vidées) : les dates d'abord, aucun saut", () => {
    expect(shouldRevealAddressNotice({ ...base, firstDatePassed: true })).toBe(false);
  });

  it("service sans adresse ou étape imposée par ?service= : aucun saut", () => {
    expect(shouldRevealAddressNotice({ ...base, serviceType: "BOARDING", openedStep: 3 })).toBe(false);
    expect(shouldRevealAddressNotice({ ...base, serviceType: "DAY_CARE" })).toBe(false);
    expect(shouldRevealAddressNotice({ ...base, openedStep: undefined })).toBe(false);
  });

  it("la page réutilise revealStepTitle sur T6a, avec tabIndex={-1}, une seule fois", () => {
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const page = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readSource(file)).join("\n");
    expect(page).toMatch(/pendingAddressNoticeRef\.current = shouldRevealAddressNotice\(\{\s*resuming: searchParams\.get\("reprise"\) === "1",/);
    expect(page).toMatch(/pendingAddressNoticeRef\.current = false;\s*revealStepTitle\(notice\);/);
    expect(page).toMatch(/<RetourNotice\s+ref=\{addressNoticeRef\}\s+tabIndex=\{-1\}[^>]*>\s*\{RETOUR_TEXTS\.T6a\}/);
    // T6b et T3 restent de simples encadrés, sans focus.
    expect(page).toContain('<RetourNotice className="mb-3">{RETOUR_TEXTS.T6b}</RetourNotice>');
    expect(page).toContain("{pastDatesNotice && <RetourNotice>{RETOUR_TEXTS.T3}</RetourNotice>}");
  });

  it("l'encadré transmet ref et tabIndex sans perdre role=status", () => {
    const notice = readSource("src/components/booking/RetourNotice.tsx");
    expect(notice).toContain('<div ref={ref} tabIndex={tabIndex} role="status"');
  });
});
