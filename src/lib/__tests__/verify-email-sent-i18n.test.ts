import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";

// Écran « Vérifiez votre boîte mail » (src/app/(site)/auth/verify-email/sent/page.tsx) :
// le texte est coupé par l'adresse en gras. Avant l'adresse, la phrase doit
// rester dans l'ordre de la langue ; après l'adresse, la clé commence par le
// point (« . Il expire dans 24 heures. »).

const BEFORE = "Nous avons envoyé un lien d'activation à";
const AFTER = ". Il expire dans 24 heures.";
const EMAIL = "client@example.test";

const EXPECTED = {
  de: { before: "Wir haben einen Aktivierungslink gesendet an", after: ". Er läuft nach 24 Stunden ab." },
  en: { before: "We have sent an activation link to", after: ". It expires in 24 hours." },
  es: { before: "Hemos enviado un enlace de activación a", after: ". Caduca en 24 horas." },
} as const;

// Espaces insécables : comparées comme des espaces normales.
const plain = (value: string) => value.replace(/[  ]/g, " ").replace(/⁠/g, "");

describe("« Vérifiez votre boîte mail » : texte avant et après l'adresse", () => {
  it("les deux clés sont les textes exacts du code (JSX réuni sur une ligne)", () => {
    const source = fs
      .readFileSync(path.join(process.cwd(), "src/app/(site)/auth/verify-email/sent/page.tsx"), "utf8")
      .replace(/\s+/g, " ");
    expect(source).toContain(`${BEFORE} <strong`);
    expect(source).toContain(`</strong>${AFTER} </p>`);
  });

  it("allemand relu : textes écrits à la main dans i18n.de.ts", () => {
    expect(curatedDeCatalogue[BEFORE]).toBe(EXPECTED.de.before);
    expect(curatedDeCatalogue[AFTER]).toBe(EXPECTED.de.after);
  });

  for (const [locale, expected] of Object.entries(EXPECTED) as Array<[keyof typeof EXPECTED, (typeof EXPECTED)[keyof typeof EXPECTED]]>) {
    it(`${locale.toUpperCase()} : phrase complète, adresse à sa place, plus de français`, () => {
      // Les nœuds texte tels que React les rend (espace finale avant l'adresse).
      const before = translateFrenchText(`${BEFORE} `, locale);
      const after = translateFrenchText(AFTER, locale);
      expect(plain(before)).toBe(`${expected.before} `);
      expect(plain(after)).toBe(expected.after);
      const sentence = plain(`${before}${EMAIL}${after}`);
      expect(sentence).toBe(`${expected.before} ${EMAIL}${expected.after}`);
      expect(sentence).not.toMatch(/expire dans|heures|envoyé/);
    });
  }

  it("ES au vouvoiement : titre, rappel des indésirables et bouton court", () => {
    expect(translateFrenchText("Vérifiez votre boîte mail", "es")).toBe("Revise su buzón");
    expect(translateFrenchText("Pensez à vérifier le dossier des courriers indésirables.", "es")).toBe(
      "Recuerde revisar la carpeta de correo no deseado."
    );
    expect(translateFrenchText("Renvoyer l'email", "es")).toBe("Reenviar correo");
  });
});
