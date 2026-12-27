// Lecture de config/boutons.json, et relecture quand il change.

import fs from 'node:fs';
import path from 'node:path';
import { DOSSIER_CONFIG } from './config';
import { appliquerTouches } from '../commun/touches';
import { lireTouches } from './touches';
import { validerBoutons, type ConfigBoutons } from '../commun/boutons';

export const FICHIER_BOUTONS = path.join(DOSSIER_CONFIG, 'boutons.json');

export interface BoutonsCharges {
  config: ConfigBoutons | null;
  erreurs: string[];
  avertissements: string[];
}

/**
 * Ne lève jamais : un fichier absent ou faux rend ses erreurs, l'interface les affiche.
 * `touches` : le fichier des touches du joueur (#84), posées par-dessus celles du fichier livré.
 */
export function chargerBoutons(fichier = FICHIER_BOUTONS, touches?: string): BoutonsCharges {
  let brut: unknown;
  try {
    brut = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  } catch (e) {
    const absent = (e as NodeJS.ErrnoException).code === 'ENOENT';
    return { config: null, erreurs: [absent ? `${path.basename(fichier)} introuvable` : `${path.basename(fichier)} : JSON invalide`], avertissements: [] };
  }
  const r = validerBoutons(brut);
  if (r.ok && touches) {
    const lu = lireTouches(touches);
    if ('erreur' in lu) r.avertissements.push(`touches du joueur ignorées, ${lu.erreur}`);
    else r.avertissements.push(...appliquerTouches(r.config, lu.touches));
  }
  return r.ok
    ? { config: r.config, erreurs: [], avertissements: r.avertissements }
    : { config: null, erreurs: r.erreurs, avertissements: [] };
}

export function surveillerBoutons(surChangement: (b: BoutonsCharges) => void, fichier = FICHIER_BOUTONS, touches?: string): () => void {
  const ecouteur = () => surChangement(chargerBoutons(fichier, touches));
  fs.watchFile(fichier, { interval: 1000 }, ecouteur);
  return () => fs.unwatchFile(fichier, ecouteur);
}
