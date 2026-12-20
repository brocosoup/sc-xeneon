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
import type { WeaponsFrame } from '../genere/sc/game/telemetry/v1/WeaponsFrame';
import type { GameDebugInfo } from '../genere/sc/game/telemetry/v1/GameDebugInfo';
import type { ForceFeedbackFrame } from '../genere/sc/game/telemetry/v1/ForceFeedbackFrame';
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
      health: { current: p.evenements?.includes('GAME_EVENT_TYPE_ACTOR_DOWNED') ? 18 : 100, max: 100 },
      // Comme le jeu réel : l'oxygène sur 0 à 1, le reste sur 0 à 100 (#17).
      oxygen: { current: 0.98, max: 1 },
      hunger: { current: 64, max: 100 },
      thirst: { current: 41, max: 100 },
      body_temperature: { current: 36.8, max: 100 },
      heart_rate: 70 + 10 * Math.sin(k / 20),
      gravity: p.loco === 'ACTOR_LOCOMOTION_STATE_EVA' ? 0 : 1,
      pressure: 1,
      intoxication_level: 0,
    },
    state: {
      locomotion: p.loco,
      crew_role: p.operateur ? 'ACTOR_CREW_ROLE_PILOT' : undefined,
      seat_name: p.operateur ? 'Siège pilote' : undefined,
      uec_balance: '125000',
      operator_mode: p.operateur,
      location: {
        hierarchy: [
          { id: 'systeme', display_name: 'Système synthétique' },
          { id: 'planete', display_name: 'Planète synthétique' },
          { id: 'lieu', display_name: 'Lieu synthétique' },
        ],
        jurisdiction: { id: 'juridiction', display_name: 'Juridiction synthétique' },
        armistice_zone: !p.operateur,
      },
      tracked_contract: p.contrat
        ? { revision: p.contrat, details: premiere ? CONTRATS[p.contrat] : undefined }
        : undefined,
      player_name: 'Pilote',
    },
    environment: { external_temperature: 21, ambient_radiation_rate: 0.02, breathable_atmosphere: p.loco !== 'ACTOR_LOCOMOTION_STATE_EVA' },
  };
}

const actif = (active: boolean) => ({ enabled: true, active });

/** En combat, les boucliers baissent et deux annonciateurs passent en alerte. */
function combat(p: Phase): boolean {
  return p.operateur === 'ACTOR_OPERATOR_MODE_COMBAT';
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
        state: { is_landed: false, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED', vtol: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED' },
        settings: {
          ifcs_coupled: actif(true),
          ifcs_esp: actif(true),
          ifcs_gravity_compensation: actif(true),
          ifcs_g_safe: actif(true),
          ifcs_cruise_mode: actif(false),
          ifcs_speed_limiter: actif(true),
          ifcs_proximity_assist: actif(true),
          ifcs_proximity_assist_landing: actif(true),
          ifcs_stability: actif(true),
          ifcs_core: actif(true),
          ifcs_wind_compensation: actif(false),
          ifcs_command_behaviour: { enabled: false, active: false },
          advanced_hud_enabled_nav: true,
          course_prediction: true,
        },
        instruments: {
          speed: 120 + 30 * Math.sin(k / 30),
          hydrogen_fuel: 0.8 - (k % 1500) / 6000,
          quantum_fuel: 0.62,
          g_meter: { current: 1 + 0.6 * Math.abs(Math.sin(k / 25)), max: 3.4 },
          boost: { engaged: k % 200 < 30, output: k % 200 < 30 ? 0.9 : 0, reserves: 0.7, critical: false },
          altitude: 1840 + 200 * Math.sin(k / 80),
          radar_altitude: 620 + 150 * Math.sin(k / 60),
          vertical_speed_indicator: 12 * Math.cos(k / 80),
          atmospheric_density: 0.91,
          heading: (k * 2) % 360,
        },
      },
      power: {
        powerplants: true,
        engines: true,
        weapons: combat(p),
        coolers: true,
        life_support: true,
        gravity_generators: true,
        sensors: true,
        shield_generators: true,
        shield_emitters: true,
      },
      shields: combat(p) ? { level: 0.42, faces: [0.2, 0.7, 0.45, 0.33] } : { level: 1, faces: [1, 1, 1, 1] },
      annunciators: {
        pwr: 'ANNUNCIATOR_STATE_NOMINAL',
        wpn: combat(p) ? 'ANNUNCIATOR_STATE_NOMINAL' : 'ANNUNCIATOR_STATE_OFF',
        thr: 'ANNUNCIATOR_STATE_NOMINAL',
        shld: combat(p) ? 'ANNUNCIATOR_STATE_MINOR_ON' : 'ANNUNCIATOR_STATE_NOMINAL',
        cool: 'ANNUNCIATOR_STATE_NOMINAL',
        qdrv: 'ANNUNCIATOR_STATE_NOMINAL',
        radr: 'ANNUNCIATOR_STATE_NOMINAL',
        prox: 'ANNUNCIATOR_STATE_OFF',
        hit: combat(p) ? 'ANNUNCIATOR_STATE_MAJOR_FLASHING' : 'ANNUNCIATOR_STATE_OFF',
        misl: 'ANNUNCIATOR_STATE_OFF',
      },
      doors: { open_state: 'DOOR_OPEN_STATE_CLOSED', lock_state: 'DOOR_LOCK_STATE_LOCKED' },
      quantum_travel:
        p.operateur === 'ACTOR_OPERATOR_MODE_FLIGHT'
          ? {
              state: 'QUANTUM_TRAVEL_STATE_TRAVELING',
              spool_ratio: 1,
              calibration_ratio: 1,
              destination: { id: 'destination', display_name: 'Destination synthétique' },
              eta_seconds: 95 - (k % 160) / 20,
              remaining_distance_m: 2.4e9,
            }
          : { state: 'QUANTUM_TRAVEL_STATE_IDLE', spool_ratio: 0, calibration_ratio: 0 },
      health: combat(p) ? 0.64 : 1,
    },
  };
}

function armes(p: Phase): WeaponsFrame {
  return {
    settings: { gimbals_locked: false, staggered_fire: true, precision_lines: true },
    preset_index: 1,
    preset_name: 'Préréglage synthétique',
    weapons: [
      { name: 'Arme synthétique A', is_powered: combat(p), ready_to_fire: combat(p), contained_in_preset: true },
      { name: 'Arme synthétique B', is_powered: combat(p), ready_to_fire: false, contained_in_preset: true },
    ],
    countermeasures: [
      { type: 'COUNTERMEASURE_TYPE_DECOY', amount: 24 },
      { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 6 },
    ],
  };
}

function debug(k: number): GameDebugInfo {
  return {
    fps: 58 + 6 * Math.sin(k / 40),
    frame_time_ms: 17.2,
    main_thread_ms: 9.8,
    render_thread_ms: 8.1,
    gpu_ms: 12.4,
    vram: { used_mb: 7340, budget_mb: 11800 },
    network: { ping_ms: 48 + 10 * Math.sin(k / 35), packet_loss_percent: 0.2, bits_per_second_in: 412000, bits_per_second_out: 58000 },
    server: { fps: 21, min_frame_time_ms: 38, max_frame_time_ms: 71, hitch_count: 2 },
    universe_time_unix_ms: String(Date.UTC(2955, 4, 12, 14, 30)),
    shard_name: 'Shard synthétique',
    shard_id: 'synthetique-1',
  };
}

function retourDeForce(p: Phase, k: number): ForceFeedbackFrame {
  const a = { resistance: 0.3, damping: 0.2 };
  return { angular: { x: a, y: a, z: a }, linear: { x: a, y: a, z: a }, gunfire: combat(p) ? 0.4 * Math.abs(Math.sin(k / 3)) : 0, stick_shaker: 0 };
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
        game: {
          state: p.jeu,
          menu_open: false,
          game_mode: p.jeu === 'GAME_STATE_IN_GAME' ? 'SC_Default' : '',
          ...(p.jeu === 'GAME_STATE_IN_GAME' ? { debug: debug(k) } : {}),
        },
      };
      if (avecActeur) trame.actor = acteur(p, k, premiereRevision);
      if (p.vehicule) {
        trame.vehicle = vehicule(p, k);
        trame.weapons = armes(p);
        trame.force_feedback = retourDeForce(p, k);
      }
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
