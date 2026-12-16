import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildTrackingView, type TrackingBooking } from "@/lib/booking-tracking-view";

// T33 : page privée /suivi, demande en attente et adresse e-mail non confirmée.
// Le message s'affiche dans les trois états en attente ; le bouton « Confirmer
// mon adresse » s'ajoute en vérification seule, jamais avec « Compléter le dossier ».

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale: "fr" }),
}));

const T33 = "Votre adresse e-mail n’est pas encore confirmée. Confirmez-la pour vous connecter et pour que Mégane puisse accepter votre demande.";
const CONFIRM_BUTTON = "Confirmer mon adresse";
const COMPLETE_BUTTON = "Compléter le dossier";

type Pet = NonNullable<TrackingBooking["pet"]>;
const completePet: Pet = {
  id: "pet-1",
  name: "Rex",
  breed: "Labrador",
  birthDate: new Date("2020-03-01"),
  birthDateProofUrl: "https://storage.example.test/proof.pdf",
  birthDateProofKey: "proofs/key.pdf",
  birthDateVerifiedAt: new Date("2026-12-01"),
  weight: 30,
  gender: "MALE",
  spayedNeutered: true,
  medicalInfo: "Aucune",
  medications: "Aucun",
  behaviorNotes: "Calme",
  feedingSchedule: "Matin et soir",
  vetInfo: "Clinique",
  emergencyContact: "Voisin",
};
const awaitingVerification: Pet = { ...completePet, birthDateVerifiedAt: null };
const incomplete: Pet = { ...completePet, birthDateVerifiedAt: null, birthDateProofUrl: null, birthDateProofKey: null, weight: null };

function booking(pet: Pet, confirmed: boolean, status = "PENDING"): TrackingBooking {
  return {
    status,
    serviceType: "BOARDING",
    startDate: new Date("2026-12-30T00:00:00Z"),
    endDate: new Date("2027-01-02T00:00:00Z"),
    startTime: "09:00",
    endTime: "18:00",
    totalPrice: 90,
    depositAmount: null,
    paymentPlan: "FULL",
    balanceAmount: null,
    balanceDueAt: null,
    cancellationOrigin: null,
    cancelledAt: null,
    updatedAt: new Date(),
    client: { role: "CLIENT", emailVerified: confirmed ? new Date() : null },
    pet,
    pets: [pet],
    payment: null,
  };
}

async function render(source: TrackingBooking) {
  const { TrackingRequestView } = await import("@/components/suivi/TrackingRequestView");
  return renderToStaticMarkup(createElement(TrackingRequestView, { view: buildTrackingView(source) })).replace(/&#x27;|&#39;/g, "’");
}

describe("T33 : adresse non confirmée sur une demande en attente", () => {
  it("la vue transmet si l'adresse est confirmée, quel que soit l'état", () => {
    expect(buildTrackingView(booking(completePet, true)).emailConfirmed).toBe(true);
    expect(buildTrackingView(booking(completePet, false)).emailConfirmed).toBe(false);
    expect(buildTrackingView(booking(incomplete, false))).toMatchObject({ state: "TO_COMPLETE", emailConfirmed: false });
    expect(buildTrackingView(booking(awaitingVerification, false))).toMatchObject({ state: "TO_COMPLETE", emailConfirmed: false });
  });

  it("« Adresse à confirmer » : T33 et « Confirmer mon adresse »", async () => {
    const html = await render(booking(completePet, false));
    expect(html).toContain("Adresse à confirmer");
    expect(html).toContain(T33);
    expect(html).toContain(CONFIRM_BUTTON);
    expect(html).not.toContain(COMPLETE_BUTTON);
  });

  it("« Dossier à compléter » : T33 et « Compléter le dossier », sans « Confirmer mon adresse »", async () => {
    const html = await render(booking(incomplete, false));
    expect(html).toContain("Dossier à compléter");
    expect(html).toContain(T33);
    expect(html).toContain(COMPLETE_BUTTON);
    expect(html).not.toContain(CONFIRM_BUTTON);
  });

  it("vérification par Mégane seule : T33 et « Confirmer mon adresse » vers /auth/signin", async () => {
    const html = await render(booking(awaitingVerification, false));
    expect(html).toContain("Mégane doit encore vérifier le justificatif");
    expect(html).toContain(T33);
    expect(html).toContain(CONFIRM_BUTTON);
    expect(html).toContain('href="/auth/signin"');
    expect(html).not.toContain(COMPLETE_BUTTON);
  });

  it.each([
    ["dossier complet", completePet],
    ["à compléter", incomplete],
    ["vérification seule", awaitingVerification],
  ])("adresse confirmée (%s) : pas de T33, pas de « Confirmer mon adresse »", async (_label, pet) => {
    const html = await render(booking(pet, true));
    expect(html).not.toContain("pas encore confirmée");
    expect(html).not.toContain(CONFIRM_BUTTON);
  });

  it.each([
    ["expirée", "EXPIRED"],
    ["annulée", "CANCELLED"],
  ])("demande close (%s) : pas de T33", async (_label, status) => {
    for (const pet of [completePet, incomplete, awaitingVerification]) {
      const html = await render(booking(pet, false, status));
      expect(html).not.toContain("pas encore confirmée");
      expect(html).not.toContain(CONFIRM_BUTTON);
    }
  });
});
