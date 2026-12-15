import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RETOUR_TEXTS } from "@/components/booking/RetourNotice";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { deDictionary } from "@/lib/i18n.de";
import { generatedEnCatalogue } from "@/lib/i18n.en.generated";
import { generatedEsCatalogue } from "@/lib/i18n.es.generated";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";

// Textes T1 à T9 de inscription-retour-reservation.md (section 6), tels quels.
const BRIEF = {
  T1: {
    en: "Open the link on this device, in this browser, to find your quote again.",
    es: "Abra el enlace en este dispositivo y con este navegador para recuperar su simulación.",
    de: "Öffnen Sie den Link auf diesem Gerät und in diesem Browser, um Ihre Simulation wiederzufinden.",
  },
  T2: {
    en: "Sign in to continue your booking.",
    es: "Inicie sesión para continuar su reserva.",
    de: "Melden Sie sich an, um Ihre Buchung fortzusetzen.",
  },
  T3: {
    en: "The dates in your quote have passed. Please choose new ones.",
    es: "Las fechas de su simulación ya han pasado. Elija otras nuevas.",
    de: "Die Termine Ihrer Simulation sind vorbei. Bitte wählen Sie neue.",
  },
  T4: {
    en: "Your quote is saved for 7 days on this device. Use the same browser to find it again.",
    es: "Su simulación se guarda 7 días en este dispositivo. Use el mismo navegador para recuperarla.",
    de: "Ihre Simulation wird 7 Tage auf diesem Gerät gespeichert. Nutzen Sie denselben Browser, um sie wiederzufinden.",
  },
  T5: {
    en: "We couldn't find your quote. It is only kept for 7 days, on the device and browser where you made it. You can start it again here.",
    es: "No hemos encontrado su simulación. Solo se guarda 7 días, en el dispositivo y el navegador donde la hizo. Puede volver a hacerla aquí.",
    de: "Wir haben Ihre Simulation nicht gefunden. Sie wird nur 7 Tage auf dem Gerät und in dem Browser gespeichert, mit denen Sie sie erstellt haben. Sie können sie hier neu erstellen.",
  },
  T6a: {
    en: "Your address was not saved. Please enter it again.",
    es: "Su dirección no se ha guardado. Vuelva a escribirla.",
    de: "Ihre Adresse wurde nicht gespeichert. Bitte geben Sie sie erneut ein.",
  },
  T6b: {
    en: "Your special instructions were not saved. Please enter them again if needed.",
    es: "Sus instrucciones especiales no se han guardado. Vuelva a escribirlas si es necesario.",
    de: "Ihre besonderen Hinweise wurden nicht gespeichert. Bitte geben Sie sie bei Bedarf erneut ein.",
  },
  T7: {
    en: "Sign in. If your email address is not confirmed yet, you will be able to get a new email.",
    es: "Inicie sesión. Si su dirección de correo aún no está confirmada, podrá recibir un nuevo correo.",
    de: "Melden Sie sich an. Wenn Ihre E‑Mail‑Adresse noch nicht bestätigt ist, können Sie eine neue E‑Mail anfordern.",
  },
  T9: {
    en: "Only the latest link works. It expires in 24 hours. Check your spam folder.",
    es: "Solo funciona el último enlace recibido. Caduca en 24 horas. Revise la carpeta de correo no deseado.",
    de: "Nur der zuletzt erhaltene Link funktioniert. Er läuft nach 24 Stunden ab. Prüfen Sie auch Ihren Spam-Ordner.",
  },
} as const;

// Dictionnaire appliqué par le site (écrit à la main d'abord) et catalogue
// généré (contrôle check:translations).
const catalogues = {
  en: [enDictionary, generatedEnCatalogue],
  es: [esDictionary, generatedEsCatalogue],
  de: [deDictionary, generatedDeCatalogue],
} as const;

const readSource = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

describe("textes T1 à T9 (test 21)", () => {
  it("français tels quels, sans tiret long", () => {
    expect(RETOUR_TEXTS.T2).toBe("Connectez-vous pour reprendre votre réservation.");
    expect(RETOUR_TEXTS.T6b).toBe("Vos instructions spéciales n'ont pas été conservées. Saisissez-les à nouveau si besoin.");
    for (const text of Object.values(RETOUR_TEXTS)) expect(text).not.toMatch(/[—–]/);
  });

  it.each(Object.keys(BRIEF) as Array<keyof typeof BRIEF>)("%s : EN, ES et DE tels quels, appliqués par le site", (key) => {
    for (const lang of ["en", "es", "de"] as const) {
      for (const catalogue of catalogues[lang]) {
        expect(catalogue[RETOUR_TEXTS[key]], `${key} ${lang}`).toBe(BRIEF[key][lang]);
      }
    }
  });

  it("T1 et T2 seulement pour un retour réservation ; T5 seulement avec ?reprise=1 sans simulation", () => {
    expect(readSource("src/app/(site)/auth/verify-email/sent/page.tsx")).toMatch(/returnKeyFromCallbackUrl\(callbackUrl\) === "reservation" && \(\s*<RetourNotice className="mt-5">\{RETOUR_TEXTS\.T1\}/);
    const signin = readSource("src/app/(site)/auth/signin/page.tsx");
    expect(signin).toContain('afterVerificationLink && returnKeyFromCallbackUrl(callbackUrl) === "reservation"');
    expect(signin).toMatch(/resumingBooking\s*\?\s*RETOUR_TEXTS\.T2/);
    expect(signin).toMatch(/searchParams\.get\("verification"\) === "invalid" && \(\s*<span[^>]*>\{RETOUR_TEXTS\.T7\}/);
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const page = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readSource(file)).join("\n");
    expect(page).toContain('if (!hasSimulation && searchParams.get("reprise") === "1") setMissingSimulationNotice(true);');
    expect(page).toContain("{missingSimulationNotice && step === 1 && (");
    expect(page).toContain("{RETOUR_TEXTS.T4}");
    expect(page).not.toContain("est sauvegardée automatiquement");
  });

  it("encadré commun : classes de Design, role=status, sans bouton ni icône", () => {
    const notice = readSource("src/components/booking/RetourNotice.tsx");
    expect(notice).toContain('role="status" className={`rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900');
    expect(notice).not.toMatch(/<button|lucide-react/);
  });
});
