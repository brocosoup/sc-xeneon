// L'icône de l'appli (#48) : la zone de notification en 16 et 32 px, l'exe et l'installeur
// en 256 px. Le dépôt n'embarque aucune image : elle se calcule ici, la même partout.
// Une tuile orange aux coins arrondis, et dedans l'étoile à quatre branches du mode Flight,
// en sombre. Aucune image du jeu. Module pur : ni Node ni Electron.

const ORANGE = [0xf0, 0x8c, 0x20] as const;
const SOMBRE = [0x0b, 0x0d, 0x10] as const;

/** Sous-échantillons par pixel et par axe : c'est ce qui lisse les bords à 16 px. */
const FINESSE = 4;

/** Dans le carré aux coins arrondis de rayon `r`, coordonnées de 0 à 1. */
function dansTuile(x: number, y: number, marge: number, r: number): boolean {
  const a = marge;
  const b = 1 - marge;
  if (x < a || x > b || y < a || y > b) return false;
  const cx = Math.min(Math.max(x, a + r), b - r);
  const cy = Math.min(Math.max(y, a + r), b - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/**
 * Dans l'étoile à quatre branches centrée en (0.5, 0.5) : pointes à `long` du centre sur
 * les axes, creux à `creux` sur les diagonales. Elle est symétrique par quart : un seul
 * triangle à tester, entre la pointe (long, 0) et le creux (creux·√½, creux·√½).
 */
function dansEtoile(x: number, y: number, long: number, creux: number): boolean {
  let u = Math.abs(x - 0.5);
  let v = Math.abs(y - 0.5);
  if (v > u) [u, v] = [v, u];
  const d = creux * Math.SQRT1_2;
  // Sous la droite qui va de la pointe au creux.
  return v * (long - d) <= d * (long - u);
}

/** L'icône en RGBA, `cote` × `cote` pixels, fond transparent, bords lissés. */
export function dessinerIcone(cote: number): Uint8Array {
  const pixels = new Uint8Array(cote * cote * 4);
  const n = FINESSE * FINESSE;
  for (let py = 0; py < cote; py++) {
    for (let px = 0; px < cote; px++) {
      let tuile = 0;
      let etoile = 0;
      for (let sy = 0; sy < FINESSE; sy++) {
        for (let sx = 0; sx < FINESSE; sx++) {
          const x = (px + (sx + 0.5) / FINESSE) / cote;
          const y = (py + (sy + 0.5) / FINESSE) / cote;
          if (!dansTuile(x, y, 0.03, 0.2)) continue;
          tuile += 1;
          if (dansEtoile(x, y, 0.4, 0.15)) etoile += 1;
        }
      }
      if (tuile === 0) continue;
      const i = (py * cote + px) * 4;
      const part = etoile / tuile;
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(SOMBRE[c]! * part + ORANGE[c]! * (1 - part));
      pixels[i + 3] = Math.round((255 * tuile) / n);
    }
  }
  return pixels;
}

/**
 * La même icône comme l'attend `nativeImage.createFromBitmap` d'Electron : BGRA, couleurs
 * prémultipliées par l'opacité. Sans la prémultiplication, les bords lissés virent au jaune.
 */
export function bitmapIcone(cote: number): Uint8Array {
  const pixels = dessinerIcone(cote); // RGBA, opacité à part
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3]! / 255;
    const r = pixels[i]!;
    pixels[i] = Math.round(pixels[i + 2]! * a);
    pixels[i + 1] = Math.round(pixels[i + 1]! * a);
    pixels[i + 2] = Math.round(r * a);
  }
  return pixels;
}
