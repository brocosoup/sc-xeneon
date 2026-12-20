// Relit config.local.json quand il change, pour la passphrase seulement.
// C'est la seule sortie d'un refus : le pont ne réessaie jamais la même passphrase.
// fs.watchFile (par sondage) plutôt que fs.watch : il survit à un fichier
// recréé par un éditeur et ne dépend pas des notifications de Windows.

import fs from 'node:fs';
import { chargerConfig, FICHIER_LOCAL, verifierPassphrase } from './config';

export function surveillerPassphrase(
  surChangement: (passphrase: string | undefined) => void,
  surErreur: (message: string) => void,
): () => void {
  const ecouteur = () => {
    try {
      const c = chargerConfig();
      // La variable d'environnement prime : un changement du fichier n'y peut rien.
      if (c.provenancePassphrase === 'environnement') return;
      const p = c.passphrase;
      const refus = p ? verifierPassphrase(p) : undefined;
      if (refus) return surErreur(`config.local.json : ${refus}`);
      surChangement(p);
    } catch (e) {
      surErreur((e as Error).message);
    }
  };
  fs.watchFile(FICHIER_LOCAL, { interval: 1000 }, ecouteur);
  return () => fs.unwatchFile(FICHIER_LOCAL, ecouteur);
}
