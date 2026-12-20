// Choix du mode affiché depuis une trame.
//
// L'affichage seul suit la télémétrie : changer de mode ne déclenche jamais
// d'action de jeu (Star Citizen Developer Terms, section 4 : « A display may
// update automatically in response to telemetry. That update must never trigger
// a gameplay action. »).

import type { Mode } from './messages';

/** La forme minimale lue ici, pour rester utilisable sans les types générés. */
export interface TramePourMode {
  actor?: { state?: { locomotion?: string | number; operator_mode?: string | number } };
  vehicle?: unknown;
}

const PAR_OPERATEUR: Record<string, Mode> = {
  ACTOR_OPERATOR_MODE_MINING: 'minage',
  ACTOR_OPERATOR_MODE_SALVAGE: 'recuperation',
  // Le combat n'a plus de page à lui (#28) : canons, tourelle et missiles montrent le vol.
  ACTOR_OPERATOR_MODE_COMBAT: 'vol',
  ACTOR_OPERATOR_MODE_TURRET: 'vol',
  ACTOR_OPERATOR_MODE_MISSILE: 'vol',
};

/**
 * - pas de partie actor : null (pas de joueur, on garde le mode affiché) ;
 * - à pied ou en EVA : à pied ;
 * - assis : selon le mode d'opérateur du siège (minage, récupération, et vol pour
 *   COMBAT, TURRET et MISSILE) — une tourelle habitée peut n'envoyer aucune partie
 *   vehicle, d'où la lecture du siège avant celle du véhicule ;
 * - sinon, aux commandes d'un véhicule : vol (FLIGHT, QUANTUM_NAVIGATION,
 *   SCANNING, REFUEL, INACTIVE, et toute valeur qu'une version future ajouterait) ;
 * - assis sans véhicule ni mode reconnu (un siège de bar) : à pied.
 */
export function modeDepuisTrame(trame: TramePourMode): Mode | null {
  if (!trame.actor) return null;
  const etat = trame.actor.state;
  const loco = etat?.locomotion;
  if (loco === 'ACTOR_LOCOMOTION_STATE_ON_FOOT' || loco === 'ACTOR_LOCOMOTION_STATE_EVA') return 'a_pied';
  const op = etat?.operator_mode;
  const parSiege = typeof op === 'string' ? PAR_OPERATEUR[op] : undefined;
  if (parSiege) return parSiege;
  return trame.vehicle ? 'vol' : 'a_pied';
}
