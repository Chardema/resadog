import { describe, expect, it } from "vitest";
import { PLACE_NAME_BOX_H2_SIZE, PLACE_NAME_H2_SIZE, PLACE_NAME_TITLE_SIZE } from "@/lib/word-breaks";

// Taille calculée d'une classe « text-[length:min(Xrem,calc(Avw_-_Bpx))] »
// à une largeur d'écran donnée (1rem = 16 px).
function sizeAt(className: string, width: number) {
  const match = className.match(/^text-\[length:min\(([\d.]+)rem,calc\(([\d.]+)vw_-_([\d.]+)px\)\)\]$/);
  if (!match) throw new Error(`Classe inattendue : ${className}`);
  const [, rem, vw, px] = match.map(Number);
  return Math.min(rem * 16, (vw * width) / 100 - px);
}

const WIDTHS = [320, 360, 375, 390];
// « Bussy-Saint-Georges » d'un seul tenant en Geist gras.
const PLACE_NAME_EM = 10.7;

describe("hiérarchie des titres avec un nom de lieu", () => {
  it("h2 à min(1.875rem, 8.2vw − 4.2px) : 22 px à 320, 26,6 px à 375, plafond 30 px", () => {
    expect(PLACE_NAME_H2_SIZE).toBe("text-[length:min(1.875rem,calc(8.2vw_-_4.2px))]");
    expect(sizeAt(PLACE_NAME_H2_SIZE, 320)).toBeCloseTo(22.04, 2);
    expect(sizeAt(PLACE_NAME_H2_SIZE, 375)).toBeCloseTo(26.55, 2);
    expect(sizeAt(PLACE_NAME_H2_SIZE, 440)).toBe(30);
  });

  it.each(WIDTHS)("à %i px, chaque h2 reste sous le h1 de la même page", (width) => {
    // Pages locales : h1 au nom de lieu, au moins 2,5 px au-dessus des h2.
    const h1 = sizeAt(PLACE_NAME_TITLE_SIZE, width);
    expect(h1 - sizeAt(PLACE_NAME_H2_SIZE, width)).toBeGreaterThanOrEqual(2.5);
    expect(h1 - sizeAt(PLACE_NAME_BOX_H2_SIZE, width)).toBeGreaterThanOrEqual(2.5);
    // Accueil : h1 text-3xl, 30 px sur mobile.
    expect(sizeAt(PLACE_NAME_H2_SIZE, width)).toBeLessThan(30);
  });

  it("le nom tient encore sur une ligne à 320 px (256 px de largeur utile)", () => {
    expect(PLACE_NAME_EM * sizeAt(PLACE_NAME_H2_SIZE, 320)).toBeLessThan(256);
  });
});
