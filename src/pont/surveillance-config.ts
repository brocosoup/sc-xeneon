// Relit config.local.json et attributes.xml du jeu quand ils changent, pour la passphrase
// seulement. C'est la seule sortie d'un refus : le pont ne réessaie jamais la même
// passphrase. Une régénération dans le jeu réécrit attributes.xml : elle se reprend seule (#36).
// fs.watchFile (par sondage) plutôt que fs.watch : il survit à un fichier
// recréé par un éditeur et ne dépend pas des notifications de Windows.
//
// Le chemin d'attributes.xml vient de config.local.json : il est relu à chaque changement,
// et la surveillance suit. Un config.local.json illisible au départ, puis corrigé, ou un
// `jeu.attributs` qui change, met donc le bon fichier sous surveillance.

import fs from 'node:fs';
import { chargerConfig, fichierLocal, verifierPassphrase } from './config';

const INTERVALLE_MS = 1000;

export function surveillerPassphrase(
  surChangement: (passphrase: string | undefined) => void,
  surErreur: (message: string) => void,
  intervalleMs = INTERVALLE_MS,
): () => void {
  const local = fichierLocal();
  let attributs: string | null = null;

  const suivre = (chemin: string | null) => {
    if (chemin === attributs) return;
    if (attributs && attributs !== local) fs.unwatchFile(attributs, ecouteur);
    attributs = chemin;
    if (attributs && attributs !== local) fs.watchFile(attributs, { interval: intervalleMs }, ecouteur);
  };

  function ecouteur(): void {
    try {
      const c = chargerConfig();
      suivre(c.attributs);
      // La variable d'environnement prime : un changement du fichier n'y peut rien.
      if (c.provenancePassphrase === 'environnement') return;
      const p = c.passphrase;
      const refus = p ? verifierPassphrase(p) : undefined;
      if (refus) return surErreur(`${c.provenancePassphrase} : ${refus}`);
      surChangement(p);
    } catch (e) {
      surErreur((e as Error).message);
    }
  }

  fs.watchFile(local, { interval: intervalleMs }, ecouteur);
  try {
    suivre(chargerConfig().attributs);
  } catch {
    // Illisible au départ : config.local.json est surveillé, la correction remettra le jeu.
  }
  return () => {
    fs.unwatchFile(local, ecouteur);
    suivre(null);
  };
}
