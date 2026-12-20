// Racine du projet, là où vivent proto/, config/ et enregistrements/.
//
// Trouvée en remontant jusqu'au package.json, et non par un chemin relatif fixe :
// le même code tourne depuis src/ (tsx, tests) et regroupé dans out/ (Electron),
// où `../../` ne mène plus au même endroit.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let cache: string | undefined;

export function racineProjet(): string {
  if (cache) return cache;
  let dossier = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const paquet = path.join(dossier, 'package.json');
    if (fs.existsSync(paquet)) {
      try {
        if ((JSON.parse(fs.readFileSync(paquet, 'utf8')) as { name?: string }).name === 'sc-xeneon') {
          cache = dossier;
          return dossier;
        }
      } catch {
        // un package.json illisible n'est pas le nôtre : on continue de remonter
      }
    }
    const parent = path.dirname(dossier);
    if (parent === dossier) throw new Error('racine du projet introuvable (aucun package.json « sc-xeneon » au-dessus)');
    dossier = parent;
  }
}
