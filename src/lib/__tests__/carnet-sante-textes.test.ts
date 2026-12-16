import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { translateFrenchText, type Locale } from "@/lib/i18n";
import {
  COMMON_VACCINES_CAT,
  COMMON_VACCINES_DOG,
  formatPetWeight,
  formatVaccineDates,
  translateVaccineName,
} from "@/lib/pet-health-record";
import { formatPetAge } from "@/lib/pets";

// Carnet de santé (src/app/(site)/pets/[id]/health/page.tsx) dans les 4 langues :
// valeurs vides, textes traduits, valeurs écrites dans la langue de la page.

const page = readFileSync("src/app/(site)/pets/[id]/health/page.tsx", "utf8");
const t = (value: string, locale: Locale) => translateFrenchText(value, locale);

describe("tuiles Poids et Âge vides", () => {
  it("« Non renseigné » dans les 4 langues, plus de « — »", () => {
    expect(t("Non renseigné", "fr")).toBe("Non renseigné");
    expect(t("Non renseigné", "de")).toBe("Nicht angegeben");
    expect(t("Non renseigné", "en")).toBe("Not specified");
    expect(t("Non renseigné", "es")).toBe("No especificado");
    expect(page).not.toMatch(/: "—"/);
  });

  it("valeur vide en 14 px, graisse 500, #4B5563, 2 lignes au plus ; zone de valeur de 40 px dans toutes les tuiles", () => {
    expect(page).toContain('<p className="text-sm font-medium leading-tight text-[#4B5563] line-clamp-2">Non renseigné</p>');
    expect(page).toContain('<div className="flex-1 min-h-10 flex items-center justify-center">');
    expect(page).toContain('"text-2xl font-extrabold"} data-no-translate={stat.noTranslate || undefined}>{stat.value}</p>');
  });
});

describe("puce électronique vide", () => {
  it("police à chasse fixe seulement pour un vrai numéro (aperçu et onglet médical)", () => {
    expect(page).toContain('${pet.microchipNumber ? "font-mono break-words" : ""}');
    expect(page).toContain('${field.mono && medicalForm[field.key] ? "font-mono" : ""}');
    expect(page).not.toContain('"font-mono font-bold text-gray-900"');
    expect(page).not.toContain('${field.mono ? "font-mono" : ""} ${!medicalForm');
  });
});

describe("onglets, tuiles et carte Identification dans les 4 langues", () => {
  const expected: Array<[string, Record<Locale, string>]> = [
    ["Vue d'ensemble", { fr: "Vue d'ensemble", de: "Übersicht", en: "Overview", es: "Resumen" }],
    ["Vaccins", { fr: "Vaccins", de: "Impfungen", en: "Vaccines", es: "Vacunas" }],
    ["Identification", { fr: "Identification", de: "Angaben zum Tier", en: "Identification", es: "Identificación" }],
  ];

  it.each(expected)("« %s »", (source, byLocale) => {
    for (const locale of ["fr", "de", "en", "es"] as const) expect(t(source, locale)).toBe(byLocale[locale]);
    expect(page).toContain(source);
  });

  it("« Identification » ne devient ni « Login » ni « Iniciar sesión »", () => {
    expect(t("Identification", "en")).not.toContain("Login");
    expect(t("Identification", "es")).not.toContain("Iniciar sesión");
  });
});

describe("poids dans la langue de la page", () => {
  it("« 6,2 kg » (FR, DE, ES), « 6.2 kg » (EN), espace insécable avant « kg »", () => {
    expect(formatPetWeight(6.2, "fr")).toBe("6,2\u00a0kg");
    expect(formatPetWeight(6.2, "de")).toBe("6,2\u00a0kg");
    expect(formatPetWeight(6.2, "es")).toBe("6,2\u00a0kg");
    expect(formatPetWeight(6.2, "en")).toBe("6.2\u00a0kg");
    expect(formatPetWeight(12, "fr")).toBe("12\u00a0kg");
  });

  it("plus de « kilos » : le poids n'est pas retraduit par la page", () => {
    for (const locale of ["fr", "de", "en", "es"] as const) {
      expect(formatPetWeight(6.2, locale)).not.toContain("kilos");
    }
    expect(page).not.toContain("${pet.weight} kg");
    expect(page).toContain("formatPetWeight(pet.weight, locale)");
    expect(page).toContain("data-no-translate={stat.noTranslate || undefined}");
  });
});

describe("âge dans la langue de la page (formatPetAge)", () => {
  const cases: Array<[number | null, Record<Locale, string>]> = [
    [1, { fr: "1 an", de: "1 Jahr", en: "1 year", es: "1 año" }],
    [4, { fr: "4 ans", de: "4 Jahre", en: "4 years", es: "4 años" }],
    [1 / 12, { fr: "1 mois", de: "1 Monat", en: "1 month", es: "1 mes" }],
    [7 / 12, { fr: "7 mois", de: "7 Monate", en: "7 months", es: "7 meses" }],
    [4.25, { fr: "4 ans 3 mois", de: "4 Jahre und 3 Monate", en: "4 years 3 months", es: "4 años y 3 meses" }],
    [1 + 1 / 12, { fr: "1 an 1 mois", de: "1 Jahr und 1 Monat", en: "1 year 1 month", es: "1 año y 1 mes" }],
    [null, { fr: "Âge inconnu", de: "Alter unbekannt", en: "Age unknown", es: "Edad desconocida" }],
  ];

  it.each(cases)("âge %s", (age, byLocale) => {
    for (const locale of ["fr", "de", "en", "es"] as const) expect(formatPetAge(age, locale)).toBe(byLocale[locale]);
  });

  it("français par défaut, inchangé pour les autres appelants", () => {
    expect(formatPetAge(4.25)).toBe("4 ans 3 mois");
    expect(formatPetAge(undefined)).toBe("Âge inconnu");
  });

  it("« ans » jamais hors du français", () => {
    for (const locale of ["de", "en", "es"] as const) {
      for (const [age] of cases) expect(formatPetAge(age, locale)).not.toMatch(/\bans\b|\bmois\b/);
    }
  });

  it("la page, /pets et /booking passent la langue et protègent la valeur de la traduction automatique", () => {
    expect(page).toContain("formatHealthRecordAge(pet.age, locale), noTranslate: true");
    const pets = readFileSync("src/app/(site)/pets/page.tsx", "utf8");
    expect(pets).toContain("formatPetAge(pet.age, locale)");
    expect(pets).toContain("data-no-translate={noTranslate || undefined}");
    // Les étapes et la barre du bas sont sorties de la page dans components/booking.
    const booking = ["src/app/(site)/booking/page.tsx", "src/components/booking/BookingStep1.tsx", "src/components/booking/BookingStep2.tsx", "src/components/booking/BookingStep3.tsx", "src/components/booking/BookingBottomBar.tsx"].map((file) => readFileSync(file, "utf8")).join("\n");
    expect(booking).toContain("<span data-no-translate>{formatPetAge(pet.age, locale)}</span>");
  });
});

describe("ligne de date d'un vaccin : une phrase par langue", () => {
  const given = "2026-03-10T00:00:00.000Z";
  const booster = "2027-03-10";
  // Chaque date reste d'un seul tenant (espaces insécables), comparée ici en clair.
  const plain = (value: string) => value.replace(/\u00a0/g, " ");

  it("dates d'un seul tenant", () => {
    expect(formatVaccineDates(given, booster, "fr")).toBe("Fait le 10\u00a0mars\u00a02026, rappel le 10\u00a0mars\u00a02027");
  });

  it("avec rappel", () => {
    expect(plain(formatVaccineDates(given, booster, "fr"))).toBe("Fait le 10 mars 2026, rappel le 10 mars 2027");
    expect(plain(formatVaccineDates(given, booster, "de"))).toBe("Verabreicht am 10. März 2026, Auffrischung am 10. März 2027");
    expect(plain(formatVaccineDates(given, booster, "en"))).toBe("Given on 10 Mar 2026, booster due 10 Mar 2027");
    expect(plain(formatVaccineDates(given, booster, "es"))).toBe("Administrada el 10 mar 2026, refuerzo el 10 mar 2027");
  });

  it("sans rappel", () => {
    expect(plain(formatVaccineDates(given, null, "fr"))).toBe("Fait le 10 mars 2026");
    expect(plain(formatVaccineDates(given, null, "de"))).toBe("Verabreicht am 10. März 2026");
    expect(plain(formatVaccineDates(given, undefined, "en"))).toBe("Given on 10 Mar 2026");
    expect(plain(formatVaccineDates(given, "", "es"))).toBe("Administrada el 10 mar 2026");
  });

  it("plus de « Mach es », « Do it », « Hazlo » ni de traduction morceau par morceau", () => {
    for (const locale of ["fr", "de", "en", "es"] as const) {
      const line = formatVaccineDates(given, booster, locale);
      expect(line).not.toMatch(/Mach es|Do it|Hazlo|\u2014/);
    }
    expect(page).not.toMatch(/Fait le \{|Rappel le \$\{/);
    expect(page).toContain('<p className="text-sm text-gray-500" data-no-translate>');
    for (const locale of ["de", "en", "es"] as const) expect(t("Fait le", locale)).toBe("Fait le");
  });
});

describe("textes du relecteur (DE) et propositions EN, ES", () => {
  const expected: Array<[string, Record<Exclude<Locale, "fr">, string>]> = [
    ["Aucune allergie connue", { de: "Keine bekannten Allergien", en: "No known allergies", es: "Sin alergias conocidas" }],
    ["Modifier", { de: "Bearbeiten", en: "Edit", es: "Editar" }],
    ["Sauvegarder ✓", { de: "Speichern ✓", en: "Save ✓", es: "Guardar ✓" }],
    ["Sauvegarde...", { de: "Wird gespeichert\u00a0…", en: "Saving…", es: "Guardando…" }],
    ["Enregistrement...", { de: "Wird gespeichert\u00a0…", en: "Saving…", es: "Guardando…" }],
    ["Modifier la fiche →", { de: "Im Tierprofil bearbeiten →", en: "Edit pet profile →", es: "Editar la ficha del animal →" }],
  ];

  it.each(expected)("« %s »", (source, byLocale) => {
    expect(page).toContain(source);
    for (const locale of ["de", "en", "es"] as const) expect(t(source, locale)).toBe(byLocale[locale]);
  });

  it("plus de « Zu ändern » ni « Bearbeiten Sie die Datei → »", () => {
    for (const [source] of expected) {
      expect(t(source, "de")).not.toMatch(/Zu ändern|Bearbeiten Sie die Datei/);
      expect(t(source, "en")).not.toMatch(/To modify|Edit the file/);
      expect(t(source, "es")).not.toMatch(/para modificar|Editar el archivo/);
    }
  });
});

describe("noms des vaccins courants traduits à l'affichage", () => {
  const relecteur: Array<[string, string]> = [
    ["Typhus (Panleucopénie)", "Katzenseuche (Panleukopenie)"],
    ["Rage", "Tollwut"],
    ["Coryza", "Katzenschnupfen"],
    ["CHPPIL (Maladie de Carré)", "SHPPiL (Staupe)"],
    ["Leptospirose", "Leptospirose"],
    ["Piroplasmose", "Babesiose (Piroplasmose)"],
    ["Toux du chenil", "Zwingerhusten"],
    ["Leucose féline (FeLV)", "Feline Leukose (FeLV)"],
    ["Chlamydiose", "Chlamydiose"],
  ];

  it.each(relecteur)("DE : « %s » → « %s »", (source, expected) => {
    expect(translateVaccineName(source, "de")).toBe(expected);
  });

  it("chaque vaccin courant a un nom EN et ES ; le français reste la clé", () => {
    const all = [...new Set([...COMMON_VACCINES_DOG, ...COMMON_VACCINES_CAT])];
    expect(all.sort()).toEqual(relecteur.map(([source]) => source).sort());
    for (const name of all) {
      expect(translateVaccineName(name, "fr")).toBe(name);
      expect(translateVaccineName(name, "en")).not.toBe(name);
    }
    expect(translateVaccineName("Rage", "en")).toBe("Rabies");
    expect(translateVaccineName("Rage", "es")).toBe("Rabia");
    expect(translateVaccineName("Coryza", "es")).toBe("Coriza felina");
  });

  it("un nom libre s'affiche tel quel dans toutes les langues", () => {
    for (const locale of ["fr", "de", "en", "es"] as const) {
      expect(translateVaccineName("Vaccin Herpès maison", locale)).toBe("Vaccin Herpès maison");
    }
  });

  it("le formulaire enregistre le nom français ; chaque nom affiché est en data-no-translate", () => {
    expect(page).toContain("onClick={() => setVaccineForm({ ...vaccineForm, name })}");
    expect(page).not.toMatch(/\{v\.name\}/);
    expect(page.match(/translateVaccineName\(/g)).toHaveLength(4);
    expect(page).toContain('<span data-no-translate>{translateVaccineName(name, locale)}</span>');
    expect(page).toContain('data-no-translate>{vaccineNames(expiredVaccines)}');
  });
});

describe("nom du vétérinaire d'un vaccin", () => {
  it("affiché tel que saisi, sans « Dr. » ajouté (plus de « Dr. Dr Martin »)", () => {
    expect(page).not.toMatch(/>Dr\. \{v\.vetName\}/);
    expect(page).toContain('<p className="text-xs text-gray-400 mt-0.5" data-no-translate>{v.vetName}</p>');
  });
});

describe("tirets longs de la page (T12, T15)", () => {
  const alert = "Rappels à faire dans moins de 30 jours";
  const vet = "Non renseigné. Ajoutez les coordonnées du vétérinaire dans la fiche de l'animal.";

  it("alerte : titre « Rappels à faire dans moins de 30 jours », puis les noms seuls", () => {
    expect(page).toContain(`<p className="font-bold text-amber-800">${alert}</p>`);
    expect(page).toContain('<p className="text-sm text-amber-800" data-no-translate>{vaccineNames(expiringVaccines)}</p>');
    expect(t(alert, "en")).toBe("Boosters due within 30 days");
    expect(t(alert, "es")).toBe("Refuerzos en los próximos 30 días");
    expect(t(alert, "de")).toBe("Auffrischungen in den nächsten 30 Tagen fällig");
  });

  it("vétérinaire absent : nouvelle phrase, valeur allemande du relecteur", () => {
    expect(page).toContain(`"${vet}"`);
    expect(t(vet, "de")).toBe("Nicht angegeben. Bitte tragen Sie die Kontaktdaten Ihres Tierarztes im Tierprofil ein.");
    expect(t(vet, "en")).toBe("Not specified. Add your vet's contact details to your pet's profile.");
    expect(t(vet, "es")).toBe("No especificado. Añada los datos de contacto del veterinario en la ficha de su animal.");
  });

  it("plus de « Rappels bientôt » ni de « — dans moins de 30 jours »", () => {
    expect(page).not.toContain("Rappels bientôt");
    expect(page).not.toContain("\u2014");
  });
});
