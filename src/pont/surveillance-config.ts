// Relit config.local.json et attributes.xml du jeu quand ils changent, pour la passphrase
// seulement. C'est la seule sortie d'un refus : le pont ne réessaie jamais la même
// passphrase. Une régénération dans le jeu réécrit attributes.xml : elle se reprend seule (#36).
// fs.watchFile (par sondage) plutôt que fs.watch : il survit à un fichier
// recréé par un éditeur et ne dépend pas des notifications de Windows.

import fs from 'node:fs';
import { chargerConfig, fichierLocal, verifierPassphrase } from './config';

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
      if (refus) return surErreur(`${c.provenancePassphrase} : ${refus}`);
      surChangement(p);
    } catch (e) {
      surErreur((e as Error).message);
    }
  };
  const fichiers = [fichierLocal()];
  const attributs = (() => {
    try {
      return chargerConfig().attributs;
    } catch {
      return null;
    }
  })();
  if (attributs) fichiers.push(attributs);
  for (const f of fichiers) fs.watchFile(f, { interval: 1000 }, ecouteur);
  return () => {
    for (const f of fichiers) fs.unwatchFile(f, ecouteur);
  };
}
