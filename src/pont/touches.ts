// Le fichier des touches du joueur (#84) : touches.local.json, à côté de config.local.json.
// Rien de secret ; un fichier absent ou illisible vaut « aucune touche changée ».

import fs from 'node:fs';
import path from 'node:path';
import { estBoucle } from '../commun/reseau';
import type { Touches } from '../commun/touches';
import { dossierLocal } from './config';

export const fichierTouches = (): string => path.join(dossierLocal(), 'touches.local.json');

/**
 * Les touches ne se changent que depuis le PC du jeu : en mode réseau, une page du LAN ne peut
 * taper que ce que ce PC a prévu, et le jeton y passe en clair. Sans fichier (tests), jamais.
 */
export function touchesModifiables(hoteEcoute: string, fichier: string | undefined): boolean {
  return fichier !== undefined && estBoucle(hoteEcoute);
}

export function lireTouches(fichier: string): Touches {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(fichier, 'utf8').replace(/^\uFEFF/, ''));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

/** Écrit à côté puis renomme : un arrêt en cours d'écriture ne laisse pas un fichier tronqué. */
export function ecrireTouches(fichier: string, touches: Touches): void {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const provisoire = `${fichier}.tmp`;
  fs.writeFileSync(provisoire, `${JSON.stringify(touches, null, 2)}\n`);
  fs.renameSync(provisoire, fichier);
}
