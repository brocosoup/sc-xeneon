// L'icône de l'appli (#48) : une tuile orange, une étoile sombre à quatre branches, des
// bords lissés. Ce que ces tests ne voient pas : le PNG de scripts/icone.ts et le rendu
// de la zone de notification, regardés à la main.
import { describe, expect, it } from 'vitest';
import { bitmapIcone, dessinerIcone } from '../src/commun/icone-appli';

const ORANGE = [0xf0, 0x8c, 0x20, 255];
const SOMBRE = [0x0b, 0x0d, 0x10, 255];
const pixel = (p: Uint8Array, cote: number, x: number, y: number) => Array.from(p.subarray((y * cote + x) * 4, (y * cote + x) * 4 + 4));

describe("l'icône de l'appli", () => {
  for (const cote of [16, 32, 256]) {
    it(`${cote} px : coins transparents, tuile orange, étoile sombre au centre`, () => {
      const p = dessinerIcone(cote);
      expect(p.length).toBe(cote * cote * 4);
      expect(pixel(p, cote, 0, 0)[3]).toBe(0);
      expect(pixel(p, cote, cote - 1, cote - 1)[3]).toBe(0);
      // Le centre est dans l'étoile ; à mi-chemin sur la diagonale, hors d'elle, la tuile.
      expect(pixel(p, cote, cote / 2, cote / 2)).toEqual(SOMBRE);
      expect(pixel(p, cote, Math.round(cote * 0.25), Math.round(cote * 0.25))).toEqual(ORANGE);
    });
  }

  it('une étoile à quatre branches, pas un disque : sombre loin sur les axes, orange à la même distance sur les diagonales', () => {
    const cote = 256;
    const p = dessinerIcone(cote);
    const a = (dx: number, dy: number) => pixel(p, cote, Math.round(cote * (0.5 + dx)), Math.round(cote * (0.5 + dy)));
    // À 0,3 du centre : dans chaque branche sur les axes, hors de l'étoile sur les diagonales.
    for (const [dx, dy] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const) expect(a(dx, dy), `axe ${dx},${dy}`).toEqual(SOMBRE);
    const d = 0.3 * Math.SQRT1_2;
    for (const [dx, dy] of [[d, d], [-d, d], [d, -d], [-d, -d]] as const) expect(a(dx, dy), `diagonale ${dx},${dy}`).toEqual(ORANGE);
    // Au-delà de la pointe (0,4) : la tuile.
    expect(a(0.44, 0)).toEqual(ORANGE);
  });

  it('lissée, et symétrique par les deux axes et par la diagonale', () => {
    const cote = 16;
    const p = dessinerIcone(cote);
    const alphas = new Set<number>();
    for (let i = 3; i < p.length; i += 4) alphas.add(p[i]!);
    expect([...alphas].some((x) => x > 0 && x < 255)).toBe(true);
    for (let y = 0; y < cote; y++) {
      for (let x = 0; x < cote; x++) {
        expect(pixel(p, cote, x, y)).toEqual(pixel(p, cote, cote - 1 - x, y));
        expect(pixel(p, cote, x, y)).toEqual(pixel(p, cote, x, cote - 1 - y));
        expect(pixel(p, cote, x, y)).toEqual(pixel(p, cote, y, x));
      }
    }
  });

  it('pour Electron : BGRA, couleurs prémultipliées par l’opacité', () => {
    const cote = 16;
    const droit = dessinerIcone(cote);
    const b = bitmapIcone(cote);
    // Un pixel plein : seul l'ordre change.
    expect(pixel(b, cote, 4, 4)).toEqual([0x20, 0x8c, 0xf0, 255]);
    // Un pixel transparent reste nul ; un pixel de bord a ses couleurs réduites par son opacité.
    expect(pixel(b, cote, 0, 0)).toEqual([0, 0, 0, 0]);
    let bords = 0;
    for (let i = 0; i < droit.length; i += 4) {
      const alpha = droit[i + 3]!;
      if (alpha === 0 || alpha === 255) continue;
      bords += 1;
      const k = alpha / 255;
      expect([b[i], b[i + 1], b[i + 2], b[i + 3]]).toEqual([Math.round(droit[i + 2]! * k), Math.round(droit[i + 1]! * k), Math.round(droit[i]! * k), alpha]);
      expect(Math.max(b[i]!, b[i + 1]!, b[i + 2]!)).toBeLessThanOrEqual(alpha);
    }
    expect(bords).toBeGreaterThan(0);
  });
});
