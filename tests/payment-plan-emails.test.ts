import { describe, expect, it, vi } from "vitest";

// Resend n'est jamais appelé : seul le contenu des e-mails est vérifié.
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import { buildPaymentPlanEmail } from "@/lib/email";
import {
  PAYMENT_PLAN_LOCALES,
  getAuthorizationExpiredSection,
  getDepositConfirmationSection,
} from "@/lib/payment-plan-text";

const schedule = {
  depositAmount: 90,
  balanceAmount: 210,
  balanceDueDate: "2027-04-19",
  depositCapturedDate: "2026-11-27",
  cardLast4: "4242",
};

describe("e-mail de confirmation avec calendrier (FR / EN / ES)", () => {
  it.each(PAYMENT_PLAN_LOCALES)("%s : montants, date du solde, carte et barème", (locale) => {
    const section = getDepositConfirmationSection(schedule, locale);
    const text = [section.subtitle, ...section.paragraphs, ...section.rows.map((row) => `${row.label} ${row.value}`)].join("\n");
    expect(text).toContain("19/04/2027");
    expect(text).toContain("27/11/2026");
    expect(text).toContain("4242");
    expect(text).toMatch(/90,00\s?€|90\.00\u00a0€/);
    expect(text).toMatch(/210,00\s?€|210\.00\u00a0€/);
    expect(text).toMatch(/300,00\s?€|300\.00\u00a0€/);
    expect(text).toMatch(/48/);
    expect(section.rows).toHaveLength(4);
  });

  it("dit « acompte », jamais « arrhes »", () => {
    const fr = getDepositConfirmationSection(schedule, "fr");
    const text = [fr.title, fr.subtitle, ...fr.paragraphs, ...fr.rows.map((row) => row.label)].join(" ");
    expect(text).toContain("acompte");
    expect(text.toLowerCase()).not.toContain("arrhes");
  });

  it("sans carte connue, parle de la carte enregistrée", () => {
    const section = getDepositConfirmationSection({ ...schedule, cardLast4: null }, "fr");
    expect(section.paragraphs[0]).toContain("la carte enregistrée");
  });

  it("assemble les trois langues dans le texte et le HTML, avec les données échappées", () => {
    const email = buildPaymentPlanEmail({
      subject: "Sujet",
      userName: "<Client>",
      url: "https://example.test/dashboard",
      sections: {
        fr: getDepositConfirmationSection(schedule, "fr"),
        en: getDepositConfirmationSection(schedule, "en"),
        es: getDepositConfirmationSection(schedule, "es"),
      },
    });
    expect(email.text).toContain("Réservation validée");
    expect(email.text).toContain("Booking confirmed");
    expect(email.text).toContain("Reserva confirmada");
    expect(email.html).toContain('lang="es"');
    expect(email.html).toContain("&lt;Client&gt;");
    expect(email.html).not.toContain("<Client>");
  });
});

describe("e-mail « demande expirée » (FR / EN / ES)", () => {
  it.each(PAYMENT_PLAN_LOCALES)("%s : nomme l'animal et invite à refaire une demande", (locale) => {
    const section = getAuthorizationExpiredSection({ petName: "Rex", dossierComplete: false }, locale);
    expect(section.paragraphs.join(" ")).toContain("Rex");
    expect(section.paragraphs.length).toBeGreaterThan(0);
    expect(section.buttonLabel.length).toBeGreaterThan(0);
  });

  it.each([
    ["fr", "La demande pour Rex est fermée : la réservation de votre carte s’est terminée avant la réponse de Mégane. Rien n’a été débité.", "La fiche de Rex est gardée."],
    ["en", "The request for Rex is closed: your card authorisation ended before Mégane replied. Nothing has been charged.", "Rex’s profile is saved."],
    ["es", "La solicitud para Rex está cerrada: la autorización en su tarjeta terminó antes de la respuesta de Mégane. No se ha cobrado nada.", "La ficha de Rex se conserva."],
  ] as const)("%s : dossier complet, texte exact de la variante", (locale, closed, kept) => {
    expect(getAuthorizationExpiredSection({ petName: "Rex", dossierComplete: true }, locale).paragraphs).toEqual([closed, kept]);
  });

  it.each([
    ["fr", "La demande pour Rex est fermée : le dossier n’était pas complet avant la fin de la réservation de votre carte. Rien n’a été débité."],
    ["en", "The request for Rex is closed: the file was not complete before your card authorisation ended. Nothing has been charged."],
    ["es", "La solicitud para Rex está cerrada: el expediente no estaba completo antes de que terminara la autorización en su tarjeta. No se ha cobrado nada."],
  ] as const)("%s : dossier incomplet, texte d'avant", (locale, closed) => {
    expect(getAuthorizationExpiredSection({ petName: "Rex", dossierComplete: false }, locale).paragraphs[0]).toBe(closed);
  });

  it("élision devant une voyelle ou un h : « La fiche d’Alba est gardée. »", () => {
    expect(getAuthorizationExpiredSection({ petName: "Alba", dossierComplete: false }, "fr").paragraphs[1]).toBe("La fiche d’Alba est gardée.");
    expect(getAuthorizationExpiredSection({ petName: "Hector", dossierComplete: false }, "fr").paragraphs[1]).toBe("La fiche d’Hector est gardée.");
  });
});
