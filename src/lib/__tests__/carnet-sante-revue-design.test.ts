import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { formatHealthRecordAge } from "@/lib/pet-health-record";
import { formatPetAge } from "@/lib/pets";
import { getLocalSeoPage } from "@/lib/seo";

// Carnet de santé après la revue Design de la PR #62 (0a90f74) et la relecture
// d'allemand : textes par langue, poubelle, écart libellé / valeur, contraste,
// âge. Les mesures dans le navigateur (écarts, 44 × 44 px, lignes de l'âge,
// ratios) sont faites par npm run check:carnet-sante-width.

const page = readFileSync("src/app/(site)/pets/[id]/health/page.tsx", "utf8");
const script = readFileSync("scripts/check-carnet-sante-width.mjs", "utf8");
const t = (value: string, locale: Locale) => translateFrenchText(value, locale);
const locales = ["fr", "de", "en", "es"] as const;

// Clé française exacte de la page → texte attendu dans chaque langue.
const texts: Array<[string, Record<Locale, string>]> = [
  // 1
  ["Rappels à faire dans moins de 30 jours", {
    fr: "Rappels à faire dans moins de 30 jours",
    de: "Auffrischungen in den nächsten 30 Tagen fällig",
    en: "Boosters due within 30 days",
    es: "Refuerzos en los próximos 30 días",
  }],
  // 2
  ["Enregistrement...", { fr: "Enregistrement...", de: "Wird gespeichert …", en: "Saving…", es: "Guardando…" }],
  ["Sauvegarde...", { fr: "Sauvegarde...", de: "Wird gespeichert …", en: "Saving…", es: "Guardando…" }],
  // 3
  ["Poulet, acariens...", { fr: "Poulet, acariens...", de: "Huhn, Milben …", en: "Chicken, dust mites…", es: "Pollo, ácaros…" }],
  ["Antiparasitaire mensuel...", {
    fr: "Antiparasitaire mensuel...",
    de: "Monatliches Floh- und Zeckenmittel …",
    en: "Monthly flea and tick treatment…",
    es: "Antiparasitario mensual…",
  }],
  // 4, 10, D
  ["N° de puce électronique", { fr: "N° de puce électronique", de: "Mikrochip-Nummer", en: "Microchip number", es: "Número de chip electrónico" }],
  ["Puce électronique", { fr: "Puce électronique", de: "Mikrochip", en: "Microchip", es: "Chip electrónico" }],
  ["Date de rappel", { fr: "Date de rappel", de: "Nächste Auffrischung", en: "Booster due date", es: "Fecha de recordatorio" }],
  ["Antécédents médicaux", { fr: "Antécédents médicaux", de: "Krankengeschichte", en: "Medical history", es: "Historial médico" }],
  ["Dernière visite véto", { fr: "Dernière visite véto", de: "Letzter Tierarztbesuch", en: "Last vet visit", es: "Última visita al veterinario" }],
  ["Dernière visite vétérinaire", {
    fr: "Dernière visite vétérinaire",
    de: "Letzter Tierarztbesuch",
    en: "Last veterinary visit",
    es: "Última visita al veterinario",
  }],
  // 5
  ["Vétérinaire traitant", { fr: "Vétérinaire traitant", de: "Behandelnder Tierarzt", en: "Treating veterinarian", es: "Veterinario tratante" }],
  ["Identification", { fr: "Identification", de: "Angaben zum Tier", en: "Identification", es: "Identificación" }],
  ["Allergies & Traitements", {
    fr: "Allergies & Traitements",
    de: "Allergien und Behandlungen",
    en: "Allergies & Treatments",
    es: "Alergias y tratamientos",
  }],
  ["Derniers vaccins", { fr: "Derniers vaccins", de: "Letzte Impfungen", en: "Latest vaccines", es: "Últimas vacunas" }],
  // 6
  ["Non renseigné. Ajoutez les coordonnées du vétérinaire dans la fiche de l'animal.", {
    fr: "Non renseigné. Ajoutez les coordonnées du vétérinaire dans la fiche de l'animal.",
    de: "Nicht angegeben. Bitte tragen Sie die Kontaktdaten Ihres Tierarztes im Tierprofil ein.",
    en: "Not specified. Add your vet's contact details to your pet's profile.",
    es: "No especificado. Añada los datos de contacto del veterinario en la ficha de su animal.",
  }],
  // 7, B
  ["Supprimer ce vaccin ?", { fr: "Supprimer ce vaccin ?", de: "Diese Impfung löschen?", en: "Delete this vaccine?", es: "¿Eliminar esta vacuna?" }],
  ["Supprimer ce vaccin", { fr: "Supprimer ce vaccin", de: "Diese Impfung löschen", en: "Delete this vaccine", es: "Eliminar esta vacuna" }],
];

describe("textes du carnet de santé dans les 4 langues", () => {
  it.each(texts)("« %s »", (source, byLocale) => {
    expect(page.replace(/&apos;/g, "'")).toContain(source);
    for (const locale of locales) expect(t(source, locale)).toBe(byLocale[locale]);
  });

  it("DE : entrées écrites à la main dans i18n.de.ts (relecteur)", () => {
    for (const source of [
      "Rappels à faire dans moins de 30 jours",
      "Enregistrement...",
      "Poulet, acariens...",
      "Antiparasitaire mensuel...",
      "N° de puce électronique",
      "Vétérinaire traitant",
      "Non renseigné. Ajoutez les coordonnées du vétérinaire dans la fiche de l'animal.",
      "Supprimer ce vaccin ?",
    ]) {
      expect(Object.hasOwn(curatedDeCatalogue, source)).toBe(true);
    }
  });

  it("ES : plus aucun libellé en minuscule ni « medico » sans accent", () => {
    for (const source of ["Antécédents médicaux", "Puce électronique", "N° de puce électronique", "Dernière visite véto", "Dernière visite vétérinaire", "Date de rappel"]) {
      expect(t(source, "es")).toMatch(/^\p{Lu}/u);
    }
    expect(t("Antécédents médicaux", "es")).not.toContain("medico");
  });

  it("EN : plus de « Electronic chip » ni « Reminder date »", () => {
    for (const source of ["Puce électronique", "N° de puce électronique", "Date de rappel"]) {
      expect(t(source, "en")).not.toMatch(/Electronic chip|Reminder date/);
    }
  });
});

describe("placeholders et boîte de confirmation dans la langue de la page", () => {
  it("les placeholders sont des attributs traduits par la page (pas de data-no-translate)", () => {
    expect(page).toContain('placeholder: "Poulet, acariens..."');
    expect(page).toContain('placeholder: "Antiparasitaire mensuel..."');
    expect(page).toContain("placeholder={field.placeholder}");
  });

  it("confirm() passe par t() : plus de texte en dur", () => {
    expect(page).toContain('confirm(t("Supprimer ce vaccin ?"))');
    expect(page).not.toContain('confirm("Supprimer ce vaccin ?")');
    expect(page).toContain("const { locale, t } = useLanguage();");
  });
});

describe("émoji de tête dans son propre span (point 5)", () => {
  it.each(["🏷️|Identification", "⚠️|Allergies & Traitements", "💉|Derniers vaccins", "🩺|Vétérinaire traitant"])("%s", (pair) => {
    const [emoji, label] = pair.split("|");
    expect(page).toContain(`<span aria-hidden="true">${emoji}</span>${label}</h3>`);
    expect(page).not.toContain(`${emoji} ${label}`);
  });

  it("libellés de l'onglet médical : icône à part, aria-hidden", () => {
    expect(page).toContain('<span aria-hidden="true">{field.icon}</span>{field.label}');
  });
});

describe("garde chat 77 : titre allemand (point 8)", () => {
  it("« Katzenbetreuung & Hausbesuche 77 | La Patte Dorée »", () => {
    const source = "Garde & Visite Chat à Domicile 77 | La Patte Dorée";
    expect(getLocalSeoPage("garde-chat-77")?.metaTitle).toBe(source);
    expect(curatedDeCatalogue[source]).toBe("Katzenbetreuung & Hausbesuche 77 | La Patte Dorée");
    expect(t(source, "de")).toBe("Katzenbetreuung & Hausbesuche 77 | La Patte Dorée");
  });
});

describe("libellé et valeur séparés (A)", () => {
  it("lignes Identification : assurance et visite en grille auto / 1fr, puce en flex-wrap ; 12 px d'écart, valeur à droite", () => {
    expect(page.match(/<div className="grid grid-cols-\[auto_1fr\] gap-x-3">/g)).toHaveLength(2);
    expect(page).toContain('${pet.microchipNumber ? "font-mono break-words" : ""}');
    expect(page.match(/className="text-right font-bold text-gray-900"/g)).toHaveLength(2);
  });

  it("derniers vaccins : date à la ligne quand elle ne tient pas ; titres et boutons en flex-wrap gap-3", () => {
    expect(page).toContain("flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2");
    expect(page).toContain('<span className="ml-auto text-right text-sm text-gray-500">');
    expect(page.match(/<div className="flex flex-wrap items-center justify-between gap-3">/g)).toHaveLength(2);
  });

  it("le contrôle navigateur refuse moins de 12 px entre deux textes d'une même ligne", () => {
    expect(script).toContain("const MIN_GAP = 12;");
    expect(script).toContain('[class*="grid-cols-[auto_1fr]"]');
    expect(script).toContain(".border-b.border-gray-50");
    expect(script).toContain(".flex-wrap.justify-between");
  });
});

describe("poubelle des vaccins (B)", () => {
  it("bouton de 44 × 44 px (size-11), icône inchangée aria-hidden, nom accessible", () => {
    expect(page).toContain('aria-label="Supprimer ce vaccin"');
    expect(page).toMatch(/className="size-11 shrink-0 -m-3 flex items-center justify-center[^"]*"/);
    expect(page).toContain('<span aria-hidden="true">🗑️</span>');
    expect(page).toContain('<div className="flex items-center justify-between gap-3">');
  });

  it("le contrôle navigateur mesure la cible (44 px) et l'écart avec le texte (12 px)", () => {
    expect(script).toContain("const MIN_TARGET = 44;");
    expect(script).toContain("poubelle à ${item.gap} px du texte");
  });
});

describe("contraste (F)", () => {
  it("sous-lignes des alertes en red-700 et amber-800 ; libellés des tuiles sans transparence", () => {
    expect(page).toContain('<p className="text-sm text-red-700" data-no-translate>{vaccineNames(expiredVaccines)}</p>');
    expect(page).toContain('<p className="text-sm text-amber-800" data-no-translate>{vaccineNames(expiringVaccines)}</p>');
    expect(page).toContain('<p className="text-xs font-medium">{stat.label}</p>');
    expect(page).not.toMatch(/text-(red|amber)-600|opacity-70/);
    // Teinte 700 de chaque tuile, reprise par son libellé.
    for (const color of ["text-blue-700", "text-purple-700", "text-green-700", "text-orange-700", "text-red-700"]) {
      expect(page).toContain(color);
    }
  });

  it("le contrôle navigateur exige 4,5:1 sur le fond réel", () => {
    expect(script).toContain("const MIN_CONTRAST = 4.5;");
    expect(script).toContain('".bg-red-50 p.text-sm, .bg-amber-50 p.text-sm"');
  });
});

describe("âge de la tuile (E)", () => {
  const nbsp = " ";

  it("espace insécable entre chaque nombre et son unité, dans les 4 langues", () => {
    expect(formatHealthRecordAge(4.25, "de")).toBe(`4${nbsp}Jahre und 3${nbsp}Monate`);
    expect(formatHealthRecordAge(4.25, "en")).toBe(`4${nbsp}years 3${nbsp}months`);
    expect(formatHealthRecordAge(4.25, "es")).toBe(`4${nbsp}años y 3${nbsp}meses`);
    expect(formatHealthRecordAge(4.25, "fr")).toBe(`4${nbsp}ans 3${nbsp}mois`);
    expect(formatHealthRecordAge(7 / 12, "de")).toBe(`7${nbsp}Monate`);
  });

  it("aucun chiffre ne peut rester seul : chaque nombre est collé à son unité", () => {
    for (const locale of locales) {
      for (const age of [1, 4, 7 / 12, 4.25, 1 + 1 / 12, 12.5]) {
        expect(formatHealthRecordAge(age, locale)).not.toMatch(/\d /);
      }
    }
  });

  it("formatPetAge reste inchangé pour /pets et /booking", () => {
    expect(formatPetAge(4.25, "de")).toBe("4 Jahre und 3 Monate");
  });

  it("valeur en 18 px / 700, équilibrée ; libellé collé au bas de chaque tuile", () => {
    expect(page).toContain('stat.withUnit ? "text-lg font-bold leading-tight text-balance" : "text-2xl font-extrabold"');
    expect(page).toContain("formatHealthRecordAge(pet.age, locale), noTranslate: true, withUnit: true");
    expect(page).toContain("rounded-2xl p-5 text-center flex flex-col");
    expect(page).toContain('<div className="flex-1 min-h-10 flex items-center justify-center">');
  });

  it("le contrôle navigateur : 3 lignes au plus sous 375 px, 2 ensuite, aucun chiffre seul, libellés alignés", () => {
    expect(script).toContain("const maxLines = width < 375 ? 3 : 2;");
    expect(script).toContain("chiffre seul dans l'âge");
    expect(script).toContain("libellés non alignés");
    expect(script).toContain('layout.age.fontSize !== "18px" || layout.age.fontWeight !== "700"');
  });
});
