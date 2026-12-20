// Démarrage du faux jeu depuis la configuration, partagé par le pont et la commande seule.

import path from 'node:path';
import { demarrerFauxJeu, type ApresFin, type FauxJeu } from './faux-jeu';
import { lireEnregistrement } from './enregistrement';
import { ACTIONS_SIMULATION, scenarioSynthetique } from './scenario';

/** La simulation n'a rien à protéger : sa passphrase est fixe et connue. */
export const PASSPHRASE_SIMULATION = 'simulation';

export interface DemandeSimulation {
  port: number;
  /** Vide : le scénario synthétique. */
  fichier: string;
  apresFin?: ApresFin;
}

export async function lancerSimulation(d: DemandeSimulation): Promise<{ faux: FauxJeu; source: string }> {
  const trames = d.fichier ? lireEnregistrement(path.resolve(d.fichier)) : scenarioSynthetique();
  const faux = await demarrerFauxJeu({
    port: d.port,
    passphrase: PASSPHRASE_SIMULATION,
    trames,
    actions: ACTIONS_SIMULATION,
    apresFin: d.apresFin ?? 'boucle',
  });
  return { faux, source: d.fichier ? path.basename(d.fichier) : 'scénario synthétique' };
}

export function portPris(e: unknown): boolean {
  return /EADDRINUSE|address already in use|No address added/i.test(String((e as Error)?.message ?? e));
}
