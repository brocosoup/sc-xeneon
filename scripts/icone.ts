// Écrit l'icône de l'exe et de l'installeur (#36) : out/icone.png, 256×256, à chaque
// `npm run dist`. Le dessin est celui de la zone de notification (#48),
// src/commun/icone-appli.ts ; ici, seulement l'encodage PNG.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { dessinerIcone } from '../src/commun/icone-appli';

const COTE = 256;
const pixels = dessinerIcone(COTE);

const lignes: Buffer[] = [];
for (let y = 0; y < COTE; y++) {
  // Chaque ligne commence par son filtre : 0, « aucun ».
  lignes.push(Buffer.from([0]), Buffer.from(pixels.subarray(y * COTE * 4, (y + 1) * COTE * 4)));
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const o of b) c = TABLE[(c ^ o) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloc(type: string, donnees: Buffer): Buffer {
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
