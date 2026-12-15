import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AcceptanceGateNotice, type AdminAcceptanceGate } from "@/components/admin/AcceptanceGateNotice";
import {
  ACCEPTANCE_GATE_TEXTS,
  getAcceptButtonDescribedBy,
  getAcceptanceGateReasonsId,
} from "@/lib/booking-acceptance-gate";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";

// Bouton Accepter désactivé : la raison du blocage est reliée au bouton
// (aria-describedby) et rappelée par un texte court sous le bloc. Rendu
// serveur du vrai composant, sans base ni navigateur.
const okGate: AdminAcceptanceGate = {
  emailConfirmed: true,
  birthDateProofRequired: true,
  incompletePetNames: [],
  unverifiedPetNames: [],
  failures: [],
  puppySurchargeMismatches: [],
};
const blockedGate: AdminAcceptanceGate = {
  ...okGate,
  incompletePetNames: ["Filou"],
  failures: ["Impossible d’accepter : la fiche de Filou n’est pas complète."],
};

describe("lien entre la raison du blocage et le bouton Accepter", () => {
  it("relie le bouton au bloc des raisons, avec un identifiant propre à chaque demande", () => {
    expect(getAcceptButtonDescribedBy("resa-1", 1)).toBe(getAcceptanceGateReasonsId("resa-1"));
    expect(getAcceptanceGateReasonsId("resa-1")).not.toBe(getAcceptanceGateReasonsId("resa-2"));
    expect(getAcceptButtonDescribedBy("resa-1", 0)).toBeUndefined();
  });

  it("affiche le texte court et l'identifiant du bloc des raisons quand une raison existe", () => {
    const html = renderToStaticMarkup(createElement(AcceptanceGateNotice, { gate: blockedGate, bookingId: "resa-1" }));
    const reasonsId = getAcceptButtonDescribedBy("resa-1", blockedGate.failures.length);
    expect(html).toContain(`id="${reasonsId}"`);
    expect(html).toContain(blockedGate.failures[0]);
    expect(html).toContain(ACCEPTANCE_GATE_TEXTS.blockedHint);
    // Le texte court vient après le bloc, donc avant les boutons de l'écran.
    expect(html.indexOf(ACCEPTANCE_GATE_TEXTS.blockedHint)).toBeGreaterThan(html.indexOf(blockedGate.failures[0]));
  });

  it("n'affiche ni texte court ni identifiant sans raison", () => {
    const html = renderToStaticMarkup(createElement(AcceptanceGateNotice, { gate: okGate, bookingId: "resa-1" }));
    expect(html).not.toContain(ACCEPTANCE_GATE_TEXTS.blockedHint);
    expect(html).not.toContain(getAcceptanceGateReasonsId("resa-1"));
  });

  it("traduit le texte court en anglais, espagnol et allemand, sans tiret long ni demi-long", () => {
    const hint = ACCEPTANCE_GATE_TEXTS.blockedHint;
    for (const dictionary of [enDictionary, esDictionary, curatedDeCatalogue]) {
      expect(dictionary[hint]).toBeTruthy();
      expect(dictionary[hint]).not.toMatch(/[—–]/);
    }
  });
});
