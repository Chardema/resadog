import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { curatedDeCatalogue } from "@/lib/i18n.de";
import { generatedDeCatalogue } from "@/lib/i18n.de.generated";
import { enDictionary } from "@/lib/i18n.en";
import { generatedEnCatalogue } from "@/lib/i18n.en.generated";
import { esDictionary } from "@/lib/i18n.es";
import { generatedEsCatalogue } from "@/lib/i18n.es.generated";

// Carte Premium de /concept : « Report » est un report de date, jamais un
// rapport (« Bericht », « Report », « Informe » dans les catalogues générés).
describe("carte Premium de /concept", () => {
  const conceptPage = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/concept/page.tsx"), "utf8");

  it("garde les deux libellés français tels quels", () => {
    expect(conceptPage).toContain("<span className={PREMIUM_LABEL}>Report</span><span className={PREMIUM_VALUE}>Prioritaire au moins 24h avant</span>");
  });

  it("traduit « Report » par un report de date dans chaque langue", () => {
    expect(translateFrenchText("Report", "de")).toBe("Verschiebung");
    expect(translateFrenchText("Report", "en")).toBe("Rescheduling");
    expect(translateFrenchText("Report", "es")).toBe("Aplazamiento");
    expect(translateFrenchText("Report", "fr")).toBe("Report");
  });

  it("écrit « Report » à la main, sans dépendre du catalogue généré", () => {
    expect(curatedDeCatalogue.Report).toBe("Verschiebung");
    expect(enDictionary.Report).toBe("Rescheduling");
    expect(esDictionary.Report).toBe("Aplazamiento");
    expect(generatedDeCatalogue.Report).toBe("Bericht");
    expect(generatedEnCatalogue.Report).toBe("Report");
    expect(generatedEsCatalogue.Report).toBe("Informe");
  });

  it("traduit « Prioritaire au moins 24h avant » à la main en allemand seulement", () => {
    expect(curatedDeCatalogue["Prioritaire au moins 24h avant"]).toBe("Vorrangig, bis spätestens 24\u00a0Std. vorher");
    expect(translateFrenchText("Prioritaire au moins 24h avant", "de")).toBe(
      "Vorrangig, bis spätestens 24\u00a0Std. vorher"
    );
    expect(translateFrenchText("Prioritaire au moins 24h avant", "en")).toBe("Priority at least 24 hours before");
    expect(translateFrenchText("Prioritaire au moins 24h avant", "es")).toBe("Prioridad al menos 24 horas antes");
  });

  it("traduit « Incluse » et la remise Premium à la main en allemand", () => {
    expect(conceptPage).toContain("<span className={PREMIUM_LABEL}>Priorité vacances</span><span className={PREMIUM_VALUE}>Incluse</span>");
    expect(conceptPage).toContain(">-10% jusqu’à 20 €</span>");
    expect(curatedDeCatalogue.Incluse).toBe("Inbegriffen");
    expect(generatedDeCatalogue.Incluse).toBe("Im Lieferumfang enthalten");
    expect(translateFrenchText("Incluse", "de")).toBe("Inbegriffen");
    // Relecteur d'allemand : « höchstens 20 € » d'un bloc (insécables après
    // « −10 », après « höchstens » et avant « € »).
    expect(curatedDeCatalogue["-10% jusqu’à 20 €"]).toBe("\u221210\u00a0%, höchstens\u00a020\u00a0€");
    expect(translateFrenchText("-10% jusqu’à 20 €", "de")).toBe("\u221210\u00a0%, höchstens\u00a020\u00a0€");
    expect(translateFrenchText("Incluse", "en")).toBe("Included");
    expect(translateFrenchText("Incluse", "es")).toBe("Incluida");
  });

  it("prix mensuel de la carte Premium : libellé et montant jamais collés (« Monatspreis 9,99 € »)", () => {
    expect(conceptPage).toMatch(/<div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1">\s*<span className="text-white">Prix mensuel<\/span>/);
  });
});

// Couleur Tailwind v4 (oklch) → sRGB 8 bits, puis rapport de contraste WCAG 2.x.
function oklchToRgb(l: number, c: number, h: number) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return linear.map((x) => {
    const v = Math.min(1, Math.max(0, x));
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  });
}

function contrastWithWhite(rgb: number[]) {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

function tailwindColor(name: string) {
  const theme = fs.readFileSync(path.join(process.cwd(), "node_modules/tailwindcss/theme.css"), "utf8");
  const match = theme.match(new RegExp(`--color-${name}: oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)\\)`));
  if (!match) throw new Error(`couleur ${name} introuvable`);
  return oklchToRgb(Number(match[1]) / 100, Number(match[2]), Number(match[3]));
}

// Carte Premium sous 480 px : libellé au-dessus de la valeur, badge au-dessus du titre,
// fond assez sombre pour du texte blanc de 16 px.
describe("mise en page et contraste de la carte Premium de /concept", () => {
  const conceptPage = fs.readFileSync(path.join(process.cwd(), "src/app/(site)/concept/page.tsx"), "utf8");
  const card = conceptPage.slice(conceptPage.indexOf("rounded-3xl p-8 max-[479px]:p-4"), conceptPage.indexOf("Prix mensuel</span>"));

  it("garde le fond orange-700 → amber-700, à au moins 4,5:1 avec le blanc aux deux bouts", () => {
    expect(conceptPage).toContain('<div className="bg-gradient-to-b from-orange-700 to-amber-700 rounded-3xl p-8 max-[479px]:p-4 max-[359px]:px-3 ');
    expect(conceptPage).not.toContain("from-orange-500 to-amber-600 rounded-3xl");
    expect(contrastWithWhite(tailwindColor("orange-700"))).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite(tailwindColor("amber-700"))).toBeGreaterThanOrEqual(4.5);
    // Ancien dégradé : 2,9:1 et 3,2:1.
    expect(contrastWithWhite(tailwindColor("orange-500"))).toBeLessThan(4.5);
  });

  it("écrit les textes en blanc plein et le badge en orange-700 sur blanc", () => {
    expect(card).not.toContain("text-orange-100");
    expect(card).toContain('<div className="space-y-4 max-[479px]:space-y-3 mb-8 text-white">');
    expect(card).toContain("bg-white text-orange-700 text-xs font-bold");
    // Bordure : orange-400 ressortait en liseré clair sur le fond foncé (revue Design de #57).
    expect(card).toContain("md:scale-105 border border-orange-600 relative");
    expect(card).not.toContain("border-orange-400");
  });

  it("met chaque libellé de 14 px au-dessus de sa valeur de 16 px sous 480 px, valeurs en gras partout et à droite dès 480 px", () => {
    expect(conceptPage).toContain('const PREMIUM_ROW = "flex justify-between gap-4 max-[479px]:flex-col max-[479px]:gap-0.5";');
    expect(conceptPage).toContain('const PREMIUM_LABEL = "max-[479px]:text-sm";');
    expect(conceptPage).toContain('const PREMIUM_VALUE = "font-bold text-right max-[479px]:text-left";');
    const rows = card.match(/<div className=\{PREMIUM_ROW\}><span className=\{PREMIUM_LABEL\}>[^<]+<\/span><span className=\{PREMIUM_VALUE\}>[^<]+<\/span><\/div>/g);
    expect(rows).toHaveLength(4);
  });

  it("place le badge sur sa propre ligne au-dessus du titre sous 480 px, en haut à droite au-delà", () => {
    expect(card).toMatch(
      /<div className="absolute top-4 right-4 max-\[479px\]:static max-\[479px\]:w-fit max-\[479px\]:mb-2 [^"]*">\s*Premium\s*<\/div>\s*<h3 /
    );
  });
});
