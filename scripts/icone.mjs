// Dessine l'icône de l'exe et de l'installeur (#36) : out/icone.png, 256×256.
// Le dépôt n'embarque aucune image : elle se dessine ici, à chaque `npm run dist`.
// Un carré orange arrondi — la couleur de l'icône de notification —, barré d'un bandeau
// sombre aux proportions du Xeneon Edge (2560×720). Aucune image du jeu.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const COTE = 256;
const ORANGE = [0xf0, 0x8c, 0x20, 0xff];
const SOMBRE = [0x0b, 0x0d, 0x10, 0xff];
const VIDE = [0, 0, 0, 0];

function dedans(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x >= x1 || y < y0 || y >= y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - 1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

const lignes = [];
for (let y = 0; y < COTE; y++) {
  const ligne = [0]; // filtre « aucun »
  for (let x = 0; x < COTE; x++) {
    // Bandeau : 200 px de large, 200 × 720 / 2560 ≈ 56 px de haut, centré.
    const bandeau = dedans(x, y, 28, 100, 228, 156, 8);
    const carre = dedans(x, y, 8, 8, 248, 248, 44);
    ligne.push(...(bandeau ? SOMBRE : carre ? ORANGE : VIDE));
  }
  lignes.push(Buffer.from(ligne));
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (const o of b) c = TABLE[(c ^ o) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloc(type, donnees) {
  const longueur = Buffer.alloc(4);
  longueur.writeUInt32BE(donnees.length);
  const corps = Buffer.concat([Buffer.from(type, 'ascii'), donnees]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corps));
  return Buffer.concat([longueur, corps, crc]);
}

const entete = Buffer.alloc(13);
entete.writeUInt32BE(COTE, 0);
entete.writeUInt32BE(COTE, 4);
entete.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloc('IHDR', entete),
  bloc('IDAT', zlib.deflateSync(Buffer.concat(lignes))),
  bloc('IEND', Buffer.alloc(0)),
]);

const sortie = path.resolve('out', 'icone.png');
fs.mkdirSync(path.dirname(sortie), { recursive: true });
fs.writeFileSync(sortie, png);
console.log(`icône : ${sortie}`);
