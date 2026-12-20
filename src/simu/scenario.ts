// Scénario SYNTHÉTIQUE, écrit à la main d'après types.proto : ce n'est pas une
// capture du jeu. Il sert tant qu'aucune capture réelle (`npm run enregistrer`)
// n'existe, et ses valeurs (noms de vaisseau, de lieu, de contrat) sont inventées.
//
// Une boucle d'environ 75 s à 20 trames/s : menu, chargement, à pied, vol,
// récupération, minage, combat, EVA, à terre, mort, réapparition.

import type { TelemetryStreamResponse } from '../genere/sc/game/telemetry/v1/TelemetryStreamResponse';
import type { ActorFrame } from '../genere/sc/game/telemetry/v1/ActorFrame';
import type { VehicleFrame } from '../genere/sc/game/telemetry/v1/VehicleFrame';
import type { ContractDetails } from '../genere/sc/game/telemetry/v1/ContractDetails';
import type { TriggerableAction } from '../genere/sc/game/telemetry/v1/TriggerableAction';
import type { TrameEnregistree } from './enregistrement';

const PAS_MS = 50;

type Loco = 'ACTOR_LOCOMOTION_STATE_ON_FOOT' | 'ACTOR_LOCOMOTION_STATE_EVA' | 'ACTOR_LOCOMOTION_STATE_SEATED';
type Operateur =
  | 'ACTOR_OPERATOR_MODE_FLIGHT'
  | 'ACTOR_OPERATOR_MODE_SALVAGE'
  | 'ACTOR_OPERATOR_MODE_MINING'
  | 'ACTOR_OPERATOR_MODE_COMBAT';

interface Phase {
  duree: number;
  jeu: 'GAME_STATE_FRONT_END' | 'GAME_STATE_LOADING' | 'GAME_STATE_IN_GAME';
  loco?: Loco;
  operateur?: Operateur;
  vehicule?: boolean;
  contrat?: number;
  evenements?: string[];
}

const PHASES: Phase[] = [
  { duree: 3000, jeu: 'GAME_STATE_FRONT_END' },
  { duree: 2000, jeu: 'GAME_STATE_LOADING' },
  { duree: 8000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', contrat: 1, evenements: ['GAME_EVENT_TYPE_ACTOR_SPAWN'] },
  { duree: 8000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_SEATED', operateur: 'ACTOR_OPERATOR_MODE_FLIGHT', vehicule: true, contrat: 1, evenements: ['GAME_EVENT_TYPE_ACTOR_ENTER_SEAT'] },
  { duree: 10000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_SEATED', operateur: 'ACTOR_OPERATOR_MODE_SALVAGE', vehicule: true, contrat: 2 },
  { duree: 8000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_SEATED', operateur: 'ACTOR_OPERATOR_MODE_MINING', vehicule: true, contrat: 2 },
  { duree: 6000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_SEATED', operateur: 'ACTOR_OPERATOR_MODE_COMBAT', vehicule: true, contrat: 3 },
  { duree: 6000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_EVA', contrat: 3, evenements: ['GAME_EVENT_TYPE_ACTOR_LEAVE_SEAT'] },
  { duree: 4000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', contrat: 3, evenements: ['GAME_EVENT_TYPE_ACTOR_DOWNED'] },
  { duree: 3000, jeu: 'GAME_STATE_IN_GAME', evenements: ['GAME_EVENT_TYPE_ACTOR_DEAD'] },
  { duree: 6000, jeu: 'GAME_STATE_IN_GAME', loco: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', evenements: ['GAME_EVENT_TYPE_ACTOR_RESPAWN'] },
];

const CONTRATS: Record<number, ContractDetails> = {
  1: { contract_id: 'synthetique-1', title: 'Salvager needed (small)', giver_name: 'Exemple', current_objective: { text: 'Aller à l\'épave' }, objectives_completed: 0, objectives_total: 3, ends_at_unix_ms: undefined },
  2: { contract_id: 'synthetique-1', title: 'Salvager needed (small)', giver_name: 'Exemple', current_objective: { text: 'Récupérer la coque' }, objectives_completed: 1, objectives_total: 3 },
  3: { contract_id: 'synthetique-1', title: 'Salvager needed (small)', giver_name: 'Exemple', current_objective: { text: 'Livrer la cargaison' }, objectives_completed: 2, objectives_total: 3 },
};

function acteur(p: Phase, k: number, premiere: boolean): ActorFrame {
  return {
    vitals: {
      health: { current: 100, max: 100 },
      oxygen: { current: 98, max: 100 },
      heart_rate: 70 + 10 * Math.sin(k / 20),
      gravity: p.loco === 'ACTOR_LOCOMOTION_STATE_EVA' ? 0 : 1,
      pressure: 1,
    },
    state: {
      locomotion: p.loco,
      crew_role: p.operateur ? 'ACTOR_CREW_ROLE_PILOT' : undefined,
      seat_name: p.operateur ? 'Siège pilote' : undefined,
      uec_balance: '125000',
      operator_mode: p.operateur,
      location: { hierarchy: [{ id: 'synthetique', display_name: 'Lieu synthétique' }], armistice_zone: false },
      tracked_contract: p.contrat
        ? { revision: p.contrat, details: premiere ? CONTRATS[p.contrat] : undefined }
        : undefined,
      player_name: 'Pilote',
    },
    environment: { external_temperature: 21, breathable_atmosphere: p.loco !== 'ACTOR_LOCOMOTION_STATE_EVA' },
  };
}

function vehicule(p: Phase, k: number): VehicleFrame {
  return {
    state: {
      name: 'Vaisseau synthétique',
      class_name: 'SYNTHETIQUE_1',
      manufacturer: 'Constructeur synthétique',
      type: 'VEHICLE_TYPE_SPACESHIP',
      lights_enabled: true,
      master_mode: {
        mode: p.operateur === 'ACTOR_OPERATOR_MODE_COMBAT' ? 'VEHICLE_MASTER_MODE_SCM' : 'VEHICLE_MASTER_MODE_NAVIGATION',
        spooled: true,
      },
      flight: {
        state: { is_landed: false, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED' },
        instruments: { speed: 120 + 30 * Math.sin(k / 30), hydrogen_fuel: 0.8, heading: (k * 2) % 360 },
      },
      health: 1,
    },
  };
}

export function scenarioSynthetique(): TrameEnregistree[] {
  const trames: TrameEnregistree[] = [];
  let t = 0;
  let k = 0;
  let revisionPrecedente = 0;
  for (const p of PHASES) {
    const n = Math.round(p.duree / PAS_MS);
    for (let j = 0; j < n; j += 1, k += 1, t += PAS_MS) {
      const avecActeur = p.loco !== undefined || p.evenements?.includes('GAME_EVENT_TYPE_ACTOR_DEAD');
      const premiereRevision = p.contrat !== undefined && p.contrat !== revisionPrecedente;
      const trame: TelemetryStreamResponse = {
        header: { sequence: String(k), game_time_unix_ms: String(t) },
        game: { state: p.jeu, menu_open: false, game_mode: p.jeu === 'GAME_STATE_IN_GAME' ? 'SC_Default' : '' },
      };
      if (avecActeur) trame.actor = acteur(p, k, premiereRevision);
      if (p.vehicule) trame.vehicle = vehicule(p, k);
      if (j === 0 && p.evenements) trame.events = { events: p.evenements.map((type) => ({ type: type as never })) };
      if (avecActeur) revisionPrecedente = p.contrat ?? 0;
      trames.push({ t, trame });
    }
  }
  return trames;
}

/**
 * Actions de la simulation. Les noms sont cités par la doc du SDK, et
 * `v_invoke_ping` y est donné comme maintenable. Les catégories sont inventées,
 * sauf `spaceship_general` (exemple du crate sc-telemetry-mock) : seule la liste
 * réelle, `npm run actions:exporter` jeu lancé, fait foi.
 */
export const ACTIONS_SIMULATION: TriggerableAction[] = [
  { action_name: 'v_deploy_landing_system', category: 'spaceship_general', holdable: false },
  { action_name: 'v_toggle_landing_system', category: 'spaceship_general', holdable: false },
  { action_name: 'v_invoke_ping', category: 'spaceship_radar', holdable: true },
  { action_name: 'v_scanning_trigger_scan', category: 'spaceship_scanning', holdable: true },
  { action_name: 'v_master_mode_set_scm', category: 'spaceship_general', holdable: false },
  { action_name: 'v_master_mode_set_stealth', category: 'spaceship_general', holdable: false },
];
