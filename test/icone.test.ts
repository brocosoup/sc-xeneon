// L'icône de l'appli (#48) : une tuile orange, une étoile sombre, des bords lissés.
import { describe, expect, it } from 'vitest';
import { dessinerIcone } from '../src/commun/icone-appli';

const pixel = (p: Uint8Array, cote: number, x: number, y: number) => Array.from(p.subarray((y * cote + x) * 4, (y * cote + x) * 4 + 4));

describe("l'icône de l'appli", () => {
  for (const cote of [16, 32, 256]) {
    it(`${cote} px : coins transparents, tuile orange, étoile sombre au centre`, () => {
      const p = dessinerIcone(cote);
      expect(p.length).toBe(cote * cote * 4);
      expect(pixel(p, cote, 0, 0)[3]).toBe(0);
      expect(pixel(p, cote, cote - 1, cote - 1)[3]).toBe(0);
      // Le centre est dans l'étoile ; à mi-chemin sur la diagonale, hors d'elle, la tuile.
      expect(pixel(p, cote, cote / 2, cote / 2)).toEqual([0x0b, 0x0d, 0x10, 255]);
      expect(pixel(p, cote, Math.round(cote * 0.25), Math.round(cote * 0.25))).toEqual([0xf0, 0x8c, 0x20, 255]);
    });
  }

  it('lissée et symétrique : un bord porte des opacités intermédiaires, la moitié gauche reflète la droite', () => {
    const cote = 16;
    const p = dessinerIcone(cote);
    const alphas = new Set<number>();
    for (let i = 3; i < p.length; i += 4) alphas.add(p[i]!);
    expect([...alphas].some((a) => a > 0 && a < 255)).toBe(true);
    for (let y = 0; y < cote; y++) for (let x = 0; x < cote / 2; x++) expect(pixel(p, cote, x, y)).toEqual(pixel(p, cote, cote - 1 - x, y));
  });
});
