// Démarrage du faux jeu depuis la configuration, partagé par le pont et la commande seule.

import path from 'node:path';
import { demarrerFauxJeu, type ApresFin, type FauxJeu } from './faux-jeu';
import { lireEnregistrement } from './enregistrement';
import { ACTIONS_SIMULATION, scenarioSynthetique } from './scenario';
import { chargerBoutons } from '../pont/charger-boutons';
import { tousLesBoutons } from '../commun/boutons';
import type { TriggerableAction } from '../genere/sc/game/telemetry/v1/TriggerableAction';

/** La simulation n'a rien à protéger : sa passphrase est fixe et connue. */
export const PASSPHRASE_SIMULATION = 'simulation';

export interface DemandeSimulation {
  port: number;
  /** Vide : le scénario synthétique. */
  fichier: string;
  apresFin?: ApresFin;
}

/**
 * Les actions que le faux jeu accepte : celles de la doc, plus toutes celles que
 * boutons.json nomme. La simulation ne grise donc rien : ce qui manque vraiment au
 * jeu, seul l'export réel le dit (`npm run actions:exporter`).
 */
export function actionsSimulation(): TriggerableAction[] {
  const liste = new Map(ACTIONS_SIMULATION.map((a) => [a.action_name!, a]));
  const b = chargerBoutons();
  if (b.config) {
    for (const { bouton } of tousLesBoutons(b.config)) {
      if (bouton.action && !liste.has(bouton.action)) {
        liste.set(bouton.action, { action_name: bouton.action, category: 'simulation', holdable: false });
      }
    }
  }
  return [...liste.values()];
}

export async function lancerSimulation(d: DemandeSimulation): Promise<{ faux: FauxJeu; source: string }> {
  const trames = d.fichier ? lireEnregistrement(path.resolve(d.fichier)) : scenarioSynthetique();
  const faux = await demarrerFauxJeu({
    port: d.port,
    passphrase: PASSPHRASE_SIMULATION,
    trames,
    actions: actionsSimulation(),
    apresFin: d.apresFin ?? 'boucle',
  });
  return { faux, source: d.fichier ? path.basename(d.fichier) : 'scénario synthétique' };
}

export function portPris(e: unknown): boolean {
  return /EADDRINUSE|address already in use|No address added/i.test(String((e as Error)?.message ?? e));
}
