// Lecture de config/boutons.json, et relecture quand il change.

import fs from 'node:fs';
import path from 'node:path';
import { DOSSIER_CONFIG } from './config';
import { validerBoutons, type ConfigBoutons } from '../commun/boutons';

export const FICHIER_BOUTONS = path.join(DOSSIER_CONFIG, 'boutons.json');

export interface BoutonsCharges {
  config: ConfigBoutons | null;
  erreurs: string[];
  avertissements: string[];
}

/** Ne lève jamais : un fichier absent ou faux rend ses erreurs, l'interface les affiche. */
export function chargerBoutons(fichier = FICHIER_BOUTONS): BoutonsCharges {
  let brut: unknown;
  try {
    brut = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  } catch (e) {
    const absent = (e as NodeJS.ErrnoException).code === 'ENOENT';
    return { config: null, erreurs: [absent ? `${path.basename(fichier)} introuvable` : `${path.basename(fichier)} : JSON invalide`], avertissements: [] };
  }
  const r = validerBoutons(brut);
  return r.ok
    ? { config: r.config, erreurs: [], avertissements: r.avertissements }
    : { config: null, erreurs: r.erreurs, avertissements: [] };
}

export function surveillerBoutons(surChangement: (b: BoutonsCharges) => void, fichier = FICHIER_BOUTONS): () => void {
  const ecouteur = () => surChangement(chargerBoutons(fichier));
  fs.watchFile(fichier, { interval: 1000 }, ecouteur);
  return () => fs.unwatchFile(fichier, ecouteur);
}
