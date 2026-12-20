// Démarrage du faux jeu depuis la configuration, partagé par le pont et la commande seule.

import fs from 'node:fs';
import path from 'node:path';
import { demarrerFauxJeu, type ApresFin, type FauxJeu } from './faux-jeu';
import { lireEnregistrement } from './enregistrement';
import { ACTIONS_SIMULATION, scenarioSynthetique } from './scenario';
import { chargerBoutons } from '../pont/charger-boutons';
import { MODES, tousLesBoutons } from '../commun/boutons';
import { racineProjet } from '../pont/racine';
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
 * La liste écrite par `npm run actions:exporter`, si elle existe et se lit ; sinon
 * `null`. Un fichier abîmé n'arrête pas la simulation : il est ignoré, et dit.
 */
export function lireListeExportee(fichier = path.join(racineProjet(), 'actions-disponibles.json')): TriggerableAction[] | null {
  let brut: unknown;
  try {
    brut = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`${path.basename(fichier)} ignoré : illisible`);
    return null;
  }
  if (!Array.isArray(brut)) return null;
  const liste = brut
    .filter((a): a is Record<string, unknown> => typeof a === 'object' && a !== null && typeof a.action_name === 'string')
    .map((a) => ({
      action_name: a.action_name as string,
      category: typeof a.category === 'string' ? a.category : '',
      holdable: a.holdable === true,
    }));
  return liste.length ? liste : null;
}

/**
 * Les actions que le faux jeu accepte : la liste réelle exportée si elle est là,
 * sinon celles de la doc ; plus, dans les deux cas, toutes celles que boutons.json
 * nomme. La simulation ne grise donc rien : ce qui manque vraiment au jeu, seul
 * l'export réel le dit (`npm run actions:exporter`).
 */
export function actionsSimulation(exportee = lireListeExportee()): TriggerableAction[] {
  const liste = new Map((exportee ?? ACTIONS_SIMULATION).map((a) => [a.action_name!, a]));
  const b = chargerBoutons();
  if (b.config) {
    for (const { bouton } of tousLesBoutons(b.config)) {
      if (bouton.action && !liste.has(bouton.action)) {
        liste.set(bouton.action, { action_name: bouton.action, category: 'simulation', holdable: false });
      }
    }
    // Les groupes de l'onglet Actions (#15) aussi, pour qu'ils se voient sans le jeu.
    for (const m of MODES) {
      for (const n of b.config.modes[m].groupesActions.flatMap((g) => g.actions)) {
        if (!liste.has(n)) liste.set(n, { action_name: n, category: 'simulation', holdable: false });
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
