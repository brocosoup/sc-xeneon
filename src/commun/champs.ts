// Le catalogue des champs de télémétrie que l'écran sait afficher, et leur lecture.
// Partagé par le pont et l'interface : aucun import Node ici.
//
// Chaque champ suit un chemin des .proto (depuis TelemetryStreamResponse) ; un test
// vérifie que le chemin existe, que son type va avec le format, et que `optionnel`
// dit vrai. Les libellés et les seuils sont les nôtres : le plugin StarDeck n'a servi
// que de liste de ce qu'il faut au minimum couvrir.
//
// Lecture (trames décodées avec `defaults: false`) :
// - un ancêtre absent → valeur absente, affichée « — » (pas de véhicule, pas de joueur) ;
// - la feuille absente sous un parent présent → la valeur par défaut du type, sauf si
//   la feuille est `optional` dans les .proto : elle est alors inconnue, « — » aussi.
// Une valeur absente ne s'affiche jamais comme 0.

export type FormatChamp =
  /** float ou entier, avec unité et décimales. */
  | 'nombre'
  /** 0.0–1.0, affiché en pourcentage avec une barre. */
  | 'ratio'
  /** Un `Gauge` { current, max } : la valeur, et une barre si `max` > 0. */
  | 'jauge'
  | 'booleen'
  /** Un `Availability` { enabled, active } : « N/A » si le système n'est pas installé. */
  | 'disponibilite'
  /** Une énumération, sans son préfixe. */
  | 'enum'
  /** `VehicleAnnunciator.AnnunciatorState` : couleur selon la gravité, clignote si FLASHING. */
  | 'annonciateur'
  | 'texte'
  /** Secondes → m:ss. */
  | 'duree'
  /** Mètres → m, km, Mm, Gm. */
  | 'distance'
  /** Un `LocationName` → son nom affiché. */
  | 'lieu'
  /** Millisecondes Unix (int64 en texte) → date et heure UTC. */
  | 'heure'
  /** Entier (int64 en texte compris), avec séparateurs de milliers. */
  | 'compte'
  /** Un `VehicleQuantumTravel` : l'état, et en voyage le temps restant, la distance et la destination (#46). */
  | 'quantum';

/**
 * Lectures qui ne sont pas un simple chemin. `chemin` reste celui du champ source,
 * vérifié par le même test.
 * - `index` : l'élément `index` d'une liste (faces de bouclier) ;
 * - `pretes` / `installees` : nombre d'armes prêtes à tirer / installées ;
 * - `leurres` / `bruit` : charges de contre-mesures de ce type ;
 * - `alimentation` : les neuf systèmes de `VehiclePowerState`, tous / aucun / combien ;
 * - `premier` / `dernier` : premier ou dernier élément de la hiérarchie des lieux ;
 * - `voyage` : le moteur quantique entier, avec le carburant quantique lu à côté.
 */
export type Calcul = 'index' | 'pretes' | 'installees' | 'leurres' | 'bruit' | 'alimentation' | 'premier' | 'dernier' | 'voyage';

export interface Champ {
  id: string;
  libelle: string;
  chemin: string;
  format: FormatChamp;
  unite?: string;
  decimales?: number;
  /** La feuille est `optional` dans les .proto. */
  optionnel?: boolean;
  /** Préfixe d'énumération retiré à l'affichage. */
  prefixe?: string;
  /** Noms courts d'une énumération, à la place du nom du jeu (NAVIGATION → NAV). */
  noms?: Record<string, string>;
  /** Seuils : sous `bas.alerte`, orange ; sous `bas.danger`, rouge (unité de la valeur lue). */
  bas?: { alerte: number; danger: number };
  haut?: { alerte: number; danger: number };
  calcul?: Calcul;
  index?: number;
  /** Pour une jauge : ne pas dessiner de barre (une température n'a pas de « plein »). */
  sansBarre?: boolean;
  /**
   * Pour une jauge : se lire en pourcentage de son maximum, affichage et seuils compris.
   * L'échelle d'une jauge ne se devine pas : le jeu envoie l'oxygène sur 0 à 1 et la
   * santé sur 0 à 100 (relevé du 2026-12-20, #17). Seule une échelle mesurée s'y range.
   * Le texte, les seuils et `nombre` sont alors en pourcentage ; la barre reste `current / max`.
   */
  pourcentDuMax?: boolean;
  /**
   * Bornes d'une échelle, dans l'unité affichée, pour un nombre ou une jauge sans « plein »
   * (une température, une pression) : la jauge place un repère entre les deux au lieu de
   * se remplir (#26). Une valeur hors bornes reste affichée, le repère s'arrête au bord.
   */
  echelle?: [number, number];
}

const DEPLOIEMENT = 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_';
const ANN = 'ANNUNCIATOR_STATE_';
const VI = 'vehicle.state.flight.instruments';
const VS = 'vehicle.state.flight.settings';
const VP = 'vehicle.state.power';
const VQ = 'vehicle.state.quantum_travel';
const AV = 'actor.vitals';
const AS = 'actor.state';
const DBG = 'game.debug';
const FF = 'force_feedback';
const BAS_CARBURANT = { alerte: 0.3, danger: 0.15 };
const BAS_SANTE = { alerte: 0.5, danger: 0.25 };

const dispo = (id: string, libelle: string, feuille: string): Champ => ({ id, libelle, chemin: `${VS}.${feuille}`, format: 'disponibilite' });
const booleen = (id: string, libelle: string, chemin: string): Champ => ({ id, libelle, chemin, format: 'booleen' });
const annonciateur = (id: string, libelle: string, feuille: string): Champ => ({
  id,
  libelle,
  chemin: `vehicle.state.annunciators.${feuille}`,
  format: 'annonciateur',
  prefixe: ANN,
});
const retour = (id: string, libelle: string, chemin: string): Champ => ({ id, libelle, chemin: `${FF}.${chemin}`, format: 'ratio' });

export const CHAMPS: readonly Champ[] = [
  // --- vol : instruments ---
  { id: 'vitesse', libelle: 'Speed', chemin: `${VI}.speed`, format: 'nombre', unite: 'm/s' },
  { id: 'cap', libelle: 'Heading', chemin: `${VI}.heading`, format: 'nombre', unite: '°' },
  { id: 'altitude', libelle: 'Altitude', chemin: `${VI}.altitude`, format: 'distance', optionnel: true },
  { id: 'altitude_radar', libelle: 'Radar alt', chemin: `${VI}.radar_altitude`, format: 'distance' },
  { id: 'vitesse_verticale', libelle: 'Vertical speed', chemin: `${VI}.vertical_speed_indicator`, format: 'nombre', unite: 'm/s', decimales: 1 },
  { id: 'densite', libelle: 'Atmo density', chemin: `${VI}.atmospheric_density`, format: 'nombre', unite: 'kg/m³', decimales: 3 },
  { id: 'g', libelle: 'G-force', chemin: `${VI}.g_meter.current`, format: 'nombre', unite: 'G', decimales: 1, echelle: [-5, 10] },
  { id: 'g_max', libelle: 'Peak G', chemin: `${VI}.g_meter.max`, format: 'nombre', unite: 'G', decimales: 1 },
  { id: 'hydrogene', libelle: 'H2 fuel', chemin: `${VI}.hydrogen_fuel`, format: 'ratio', bas: BAS_CARBURANT },
  { id: 'carburant_qt', libelle: 'QT fuel', chemin: `${VI}.quantum_fuel`, format: 'ratio', optionnel: true, bas: BAS_CARBURANT },
  { id: 'boost_reserve', libelle: 'Boost', chemin: `${VI}.boost.reserves`, format: 'ratio', bas: { alerte: 0.3, danger: 0.1 } },
  { id: 'boost_sortie', libelle: 'Boost output', chemin: `${VI}.boost.output`, format: 'ratio' },
  booleen('boost_actif', 'Boost on', `${VI}.boost.engaged`),
  booleen('boost_critique', 'Boost critical', `${VI}.boost.critical`),

  // --- vol : état ---
  booleen('pose', 'Landed', 'vehicle.state.flight.state.is_landed'),
  { id: 'train', libelle: 'Gear', chemin: 'vehicle.state.flight.state.gear', format: 'enum', optionnel: true, prefixe: DEPLOIEMENT },
  { id: 'vtol', libelle: 'VTOL', chemin: 'vehicle.state.flight.state.vtol', format: 'enum', optionnel: true, prefixe: DEPLOIEMENT },
  { id: 'transformation', libelle: 'Transform', chemin: 'vehicle.state.flight.state.transformation', format: 'enum', optionnel: true, prefixe: DEPLOIEMENT },

  // --- vol : IFCS et HUD ---
  dispo('ifcs_couple', 'Coupled', 'ifcs_coupled'),
  dispo('ifcs_esp', 'ESP', 'ifcs_esp'),
  dispo('ifcs_compensation_g', 'Grav comp', 'ifcs_gravity_compensation'),
  dispo('ifcs_g_safe', 'G-Safe', 'ifcs_g_safe'),
  dispo('ifcs_croisiere', 'Cruise', 'ifcs_cruise_mode'),
  dispo('ifcs_limiteur', 'Speed limiter', 'ifcs_speed_limiter'),
  dispo('ifcs_proximite', 'Proximity', 'ifcs_proximity_assist'),
  dispo('ifcs_proximite_atterrissage', 'Prox landing', 'ifcs_proximity_assist_landing'),
  dispo('ifcs_stabilite', 'Stability', 'ifcs_stability'),
  dispo('ifcs_coeur', 'IFCS core', 'ifcs_core'),
  dispo('ifcs_vent', 'Wind comp', 'ifcs_wind_compensation'),
  dispo('ifcs_commande', 'Command', 'ifcs_command_behaviour'),
  booleen('frein_boost', 'Brake boosts', `${VS}.ifcs_spacebreak_enables_boost`),
  booleen('g_safe_coupe_boost', 'G-Safe off on boost', `${VS}.ifcs_g_safe_disabled_by_boost`),
  booleen('hud_scm', 'Adv HUD SCM', `${VS}.advanced_hud_enabled_scm`),
  booleen('hud_nav', 'Adv HUD NAV', `${VS}.advanced_hud_enabled_nav`),
  booleen('hud_etiquettes', 'HUD labels', `${VS}.advanced_hud_labels`),
  booleen('prediction', 'Course predict', `${VS}.course_prediction`),
  booleen('amplification_cockpit', 'Light amp', `${VS}.flight_light_amplification`),

  // --- vaisseau ---
  { id: 'vaisseau', libelle: 'Vehicle', chemin: 'vehicle.state.name', format: 'texte' },
  { id: 'classe', libelle: 'Class', chemin: 'vehicle.state.class_name', format: 'texte' },
  { id: 'constructeur', libelle: 'Maker', chemin: 'vehicle.state.manufacturer', format: 'texte' },
  { id: 'type_vehicule', libelle: 'Type', chemin: 'vehicle.state.type', format: 'enum', prefixe: 'VEHICLE_TYPE_' },
  { id: 'coque', libelle: 'Hull', chemin: 'vehicle.state.health', format: 'ratio', optionnel: true, bas: BAS_SANTE },
  { id: 'boucliers', libelle: 'Shields', chemin: 'vehicle.state.shields.level', format: 'ratio', bas: BAS_SANTE },
  ...(['Front', 'Back', 'Left', 'Right'] as const).map(
    (cote, i): Champ => ({ id: `bouclier_${cote.toLowerCase()}`, libelle: `Shield ${cote.toLowerCase()}`, chemin: 'vehicle.state.shields.faces', format: 'ratio', calcul: 'index', index: i, bas: BAS_SANTE }),
  ),
  booleen('feux', 'Lights', 'vehicle.state.lights_enabled'),
  { id: 'portes', libelle: 'Doors', chemin: 'vehicle.state.doors.open_state', format: 'enum', prefixe: 'DOOR_OPEN_STATE_' },
  { id: 'verrous', libelle: 'Locks', chemin: 'vehicle.state.doors.lock_state', format: 'enum', prefixe: 'DOOR_LOCK_STATE_' },
  { id: 'mode_maitre', libelle: 'Master mode', chemin: 'vehicle.state.master_mode.mode', format: 'enum', prefixe: 'VEHICLE_MASTER_MODE_', noms: { NAVIGATION: 'NAV' } },
  booleen('mode_maitre_pret', 'Mode spooled', 'vehicle.state.master_mode.spooled'),

  // --- énergie ---
  { id: 'alimentation', libelle: 'All power', chemin: VP, format: 'compte', calcul: 'alimentation' },
  booleen('pwr_centrales', 'Powerplants', `${VP}.powerplants`),
  booleen('pwr_moteurs', 'Engines', `${VP}.engines`),
  booleen('pwr_armes', 'Weapons', `${VP}.weapons`),
  booleen('pwr_refroidissement', 'Coolers', `${VP}.coolers`),
  booleen('pwr_vie', 'Life support', `${VP}.life_support`),
  booleen('pwr_gravite', 'Gravity gen', `${VP}.gravity_generators`),
  booleen('pwr_capteurs', 'Sensors', `${VP}.sensors`),
  booleen('pwr_boucliers', 'Shield gens', `${VP}.shield_generators`),
  booleen('pwr_emetteurs', 'Shield emitters', `${VP}.shield_emitters`),

  // --- annonciateurs ---
  annonciateur('ann_pwr', 'PWR', 'pwr'),
  annonciateur('ann_wpn', 'WPN', 'wpn'),
  annonciateur('ann_thr', 'THR', 'thr'),
  annonciateur('ann_shld', 'SHLD', 'shld'),
  annonciateur('ann_cool', 'COOL', 'cool'),
  annonciateur('ann_qdrv', 'QDRV', 'qdrv'),
  annonciateur('ann_radr', 'RADR', 'radr'),
  annonciateur('ann_prox', 'PROX', 'prox'),
  annonciateur('ann_hit', 'HIT', 'hit'),
  annonciateur('ann_misl', 'MISL', 'misl'),

  // --- saut quantique ---
  { id: 'qt_etat', libelle: 'Quantum', chemin: `${VQ}.state`, format: 'enum', prefixe: 'QUANTUM_TRAVEL_STATE_' },
  { id: 'qt_voyage', libelle: 'Quantum', chemin: VQ, format: 'quantum', calcul: 'voyage', optionnel: true },
  { id: 'qt_charge', libelle: 'QT spool', chemin: `${VQ}.spool_ratio`, format: 'ratio' },
  { id: 'qt_calibrage', libelle: 'QT calibration', chemin: `${VQ}.calibration_ratio`, format: 'ratio' },
  { id: 'qt_destination', libelle: 'Destination', chemin: `${VQ}.destination`, format: 'lieu', optionnel: true },
  { id: 'qt_eta', libelle: 'Arrival in', chemin: `${VQ}.eta_seconds`, format: 'duree', optionnel: true },
  { id: 'qt_distance', libelle: 'Distance left', chemin: `${VQ}.remaining_distance_m`, format: 'distance', optionnel: true },

  // --- armes ---
  { id: 'preset', libelle: 'Preset', chemin: 'weapons.preset_name', format: 'texte' },
  { id: 'preset_index', libelle: 'Preset #', chemin: 'weapons.preset_index', format: 'compte' },
  { id: 'armes_pretes', libelle: 'Ready', chemin: 'weapons.weapons', format: 'compte', calcul: 'pretes' },
  { id: 'armes_installees', libelle: 'Installed', chemin: 'weapons.weapons', format: 'compte', calcul: 'installees' },
  { id: 'leurres', libelle: 'Decoys', chemin: 'weapons.countermeasures', format: 'compte', calcul: 'leurres' },
  { id: 'bruit', libelle: 'Noise', chemin: 'weapons.countermeasures', format: 'compte', calcul: 'bruit' },
  booleen('cardans_verrouilles', 'Gimbals locked', 'weapons.settings.gimbals_locked'),
  booleen('tir_decale', 'Staggered fire', 'weapons.settings.staggered_fire'),
  booleen('lignes_precision', 'Precision lines', 'weapons.settings.precision_lines'),
  booleen('pip_unique', 'Single pip', 'weapons.settings.use_single_pips'),
  booleen('pip_retard', 'Lag pips', 'weapons.settings.use_lag_pips'),
  booleen('pip_fondu', 'Fading pips', 'weapons.settings.use_fading_pips'),
  booleen('ui_agrandie', 'Magnified UI', 'weapons.settings.magnified_ui'),
  booleen('convergence_repli', 'Fallback conv', 'weapons.settings.fallback_convergence_distance'),

  // --- joueur : constantes ---
  { id: 'sante', libelle: 'Health', chemin: `${AV}.health`, format: 'jauge', bas: { alerte: 50, danger: 25 } },
  // Le jeu l'envoie sur 0 à 1 : { current: 1, max: 1 } à pleine saturation (#17).
  { id: 'oxygene', libelle: 'Blood O2', chemin: `${AV}.oxygen`, format: 'jauge', unite: '%', pourcentDuMax: true, bas: { alerte: 90, danger: 80 } },
  { id: 'faim', libelle: 'Food', chemin: `${AV}.hunger`, format: 'jauge', bas: { alerte: 30, danger: 15 } },
  { id: 'soif', libelle: 'Water', chemin: `${AV}.thirst`, format: 'jauge', bas: { alerte: 30, danger: 15 } },
  // Le max de 100 n'est pas un « plein » : la jauge se lit sur l'échelle du corps humain.
  { id: 'temperature_corps', libelle: 'Body temp', chemin: `${AV}.body_temperature`, format: 'jauge', unite: '°C', decimales: 1, sansBarre: true, echelle: [33, 41] },
  { id: 'pouls', libelle: 'Heart rate', chemin: `${AV}.heart_rate`, format: 'nombre', unite: 'bpm', haut: { alerte: 140, danger: 170 }, echelle: [40, 200] },
  { id: 'gravite', libelle: 'Gravity', chemin: `${AV}.gravity`, format: 'nombre', unite: 'G', decimales: 2, echelle: [0, 2] },
  { id: 'pression', libelle: 'Pressure', chemin: `${AV}.pressure`, format: 'nombre', unite: 'atm', decimales: 2, echelle: [0, 2] },
  { id: 'intoxication', libelle: 'Intoxication', chemin: `${AV}.intoxication_level`, format: 'compte', haut: { alerte: 2, danger: 3 } },

  // --- joueur : environnement ---
  { id: 'temperature_ext', libelle: 'Outside temp', chemin: 'actor.environment.external_temperature', format: 'nombre', unite: '°C', echelle: [-80, 80] },
  { id: 'radiation', libelle: 'Radiation', chemin: 'actor.environment.ambient_radiation_rate', format: 'nombre', decimales: 2 },
  booleen('respirable', 'Breathable', 'actor.environment.breathable_atmosphere'),

  // --- joueur : état, lieu, loi ---
  { id: 'pseudo', libelle: 'Player', chemin: `${AS}.player_name`, format: 'texte' },
  { id: 'uec', libelle: 'aUEC', chemin: `${AS}.uec_balance`, format: 'compte' },
  { id: 'crimestat', libelle: 'CrimeStat', chemin: `${AS}.crime_stat`, format: 'compte', haut: { alerte: 1, danger: 3 } },
  booleen('armistice', 'Armistice', `${AS}.location.armistice_zone`),
  { id: 'juridiction', libelle: 'Jurisdiction', chemin: `${AS}.location.jurisdiction`, format: 'lieu', optionnel: true },
  { id: 'systeme', libelle: 'System', chemin: `${AS}.location.hierarchy`, format: 'lieu', calcul: 'premier' },
  { id: 'lieu', libelle: 'Location', chemin: `${AS}.location.hierarchy`, format: 'lieu', calcul: 'dernier' },
  { id: 'locomotion', libelle: 'Movement', chemin: `${AS}.locomotion`, format: 'enum', prefixe: 'ACTOR_LOCOMOTION_STATE_' },
  { id: 'role', libelle: 'Crew role', chemin: `${AS}.crew_role`, format: 'enum', prefixe: 'ACTOR_CREW_ROLE_' },
  { id: 'siege', libelle: 'Seat', chemin: `${AS}.seat_name`, format: 'texte' },
  { id: 'mode_operateur', libelle: 'Operator mode', chemin: `${AS}.operator_mode`, format: 'enum', optionnel: true, prefixe: 'ACTOR_OPERATOR_MODE_' },

  // --- retour de force et tourelle ---
  retour('ff_tangage_res', 'Pitch resist', 'angular.x.resistance'),
  retour('ff_tangage_amort', 'Pitch damping', 'angular.x.damping'),
  retour('ff_roulis_res', 'Roll resist', 'angular.y.resistance'),
  retour('ff_roulis_amort', 'Roll damping', 'angular.y.damping'),
  retour('ff_lacet_res', 'Yaw resist', 'angular.z.resistance'),
  retour('ff_lacet_amort', 'Yaw damping', 'angular.z.damping'),
  retour('ff_lateral_res', 'Lateral resist', 'linear.x.resistance'),
  retour('ff_lateral_amort', 'Lateral damping', 'linear.x.damping'),
  retour('ff_long_res', 'Long resist', 'linear.y.resistance'),
  retour('ff_long_amort', 'Long damping', 'linear.y.damping'),
  retour('ff_vertical_res', 'Vertical resist', 'linear.z.resistance'),
  retour('ff_vertical_amort', 'Vertical damping', 'linear.z.damping'),
  retour('ff_recul', 'Gun recoil', 'gunfire'),
  retour('ff_vibreur', 'Stick shaker', 'stick_shaker'),
  booleen('amplification_tourelle', 'Turret light amp', 'turret.light_amplification'),

  // --- jeu : session et statistiques de debug ---
  { id: 'etat_jeu', libelle: 'Game', chemin: 'game.state', format: 'enum', prefixe: 'GAME_STATE_' },
  booleen('menu', 'Menu open', 'game.menu_open'),
  { id: 'mode_jeu', libelle: 'Game mode', chemin: 'game.game_mode', format: 'texte' },
  { id: 'fps', libelle: 'FPS', chemin: `${DBG}.fps`, format: 'nombre', unite: 'fps', bas: { alerte: 30, danger: 20 } },
  { id: 'trame_ms', libelle: 'Frame', chemin: `${DBG}.frame_time_ms`, format: 'nombre', unite: 'ms', decimales: 1 },
  { id: 'principal_ms', libelle: 'Main thread', chemin: `${DBG}.main_thread_ms`, format: 'nombre', unite: 'ms', decimales: 1 },
  { id: 'rendu_ms', libelle: 'Render thread', chemin: `${DBG}.render_thread_ms`, format: 'nombre', unite: 'ms', decimales: 1 },
  { id: 'gpu_ms', libelle: 'GPU', chemin: `${DBG}.gpu_ms`, format: 'nombre', unite: 'ms', decimales: 1, optionnel: true },
  { id: 'vram', libelle: 'VRAM', chemin: `${DBG}.vram.used_mb`, format: 'compte', unite: 'MB' },
  { id: 'vram_budget', libelle: 'VRAM budget', chemin: `${DBG}.vram.budget_mb`, format: 'compte', unite: 'MB' },
  { id: 'ping', libelle: 'Ping', chemin: `${DBG}.network.ping_ms`, format: 'nombre', unite: 'ms', haut: { alerte: 150, danger: 300 }, echelle: [0, 300] },
  { id: 'perte', libelle: 'Packet loss', chemin: `${DBG}.network.packet_loss_percent`, format: 'nombre', unite: '%', decimales: 1, haut: { alerte: 1, danger: 5 } },
  { id: 'debit_entrant', libelle: 'Net in', chemin: `${DBG}.network.bits_per_second_in`, format: 'compte', unite: 'bit/s' },
  { id: 'debit_sortant', libelle: 'Net out', chemin: `${DBG}.network.bits_per_second_out`, format: 'compte', unite: 'bit/s' },
  { id: 'fps_serveur', libelle: 'Server FPS', chemin: `${DBG}.server.fps`, format: 'nombre', bas: { alerte: 10, danger: 5 } },
  { id: 'serveur_min_ms', libelle: 'Server min', chemin: `${DBG}.server.min_frame_time_ms`, format: 'nombre', unite: 'ms' },
  { id: 'serveur_max_ms', libelle: 'Server max', chemin: `${DBG}.server.max_frame_time_ms`, format: 'nombre', unite: 'ms' },
  { id: 'accrocs', libelle: 'Server hitches', chemin: `${DBG}.server.hitch_count`, format: 'compte' },
  { id: 'heure_univers', libelle: 'Universe time', chemin: `${DBG}.universe_time_unix_ms`, format: 'heure' },
  { id: 'shard', libelle: 'Shard', chemin: `${DBG}.shard_name`, format: 'texte', optionnel: true },
  { id: 'shard_id', libelle: 'Shard id', chemin: `${DBG}.shard_id`, format: 'texte', optionnel: true },
];

/**
 * Tuiles qui ne lisent pas un champ de trame, gérées par l'interface :
 * - `lien` : état de la connexion au jeu et trames par seconde ; un appui relance la connexion ;
 * - `navigation` : la chaîne des lieux ; un appui remonte d'un niveau.
 */
export const TUILES_SPECIALES = ['lien', 'navigation'] as const;

export const CHAMPS_PAR_ID: ReadonlyMap<string, Champ> = new Map(CHAMPS.map((c) => [c.id, c]));

// --- lecture ---

export type Lecture = { present: false } | { present: true; valeur: unknown };

const ABSENT: Lecture = { present: false };

function suivre(trame: unknown, chemin: string): { parentPresent: boolean; valeur: unknown } {
  const morceaux = chemin.split('.');
  let courant: unknown = trame;
  for (let i = 0; i < morceaux.length; i += 1) {
    if (typeof courant !== 'object' || courant === null) return { parentPresent: false, valeur: undefined };
    const suivant = (courant as Record<string, unknown>)[morceaux[i]!];
    if (i === morceaux.length - 1) return { parentPresent: true, valeur: suivant };
    courant = suivant;
  }
  return { parentPresent: false, valeur: undefined };
}

const POUVOIRS = ['powerplants', 'engines', 'weapons', 'coolers', 'life_support', 'gravity_generators', 'sensors', 'shield_generators', 'shield_emitters'];

/** Valeur brute d'un champ dans une trame, ou absente. Ne lève jamais. */
export function lireChamp(trame: unknown, c: Champ): Lecture {
  const { parentPresent, valeur } = suivre(trame, c.chemin);
  if (!parentPresent) return ABSENT;
  switch (c.calcul) {
    case 'index': {
      if (!Array.isArray(valeur)) return ABSENT;
      const v = valeur[c.index ?? 0];
      return typeof v === 'number' ? { present: true, valeur: v } : ABSENT;
    }
    case 'pretes':
    case 'installees': {
      const liste = Array.isArray(valeur) ? (valeur as Array<{ ready_to_fire?: boolean }>) : [];
      return { present: true, valeur: c.calcul === 'pretes' ? liste.filter((a) => a?.ready_to_fire === true).length : liste.length };
    }
    case 'leurres':
    case 'bruit': {
      const type = c.calcul === 'leurres' ? 'COUNTERMEASURE_TYPE_DECOY' : 'COUNTERMEASURE_TYPE_NOISE';
      const liste = Array.isArray(valeur) ? (valeur as Array<{ type?: string; amount?: number }>) : [];
      const entree = liste.find((x) => x?.type === type);
      // Aucun lanceur de ce type : inconnu, pas zéro.
      return entree ? { present: true, valeur: entree.amount ?? 0 } : ABSENT;
    }
    case 'alimentation': {
      if (typeof valeur !== 'object' || valeur === null) return ABSENT;
      const p = valeur as Record<string, unknown>;
      return { present: true, valeur: POUVOIRS.filter((k) => p[k] === true).length };
    }
    case 'premier':
    case 'dernier': {
      if (!Array.isArray(valeur) || valeur.length === 0) return ABSENT;
      return { present: true, valeur: c.calcul === 'premier' ? valeur[0] : valeur[valeur.length - 1] };
    }
    case 'voyage': {
      if (typeof valeur !== 'object' || valeur === null) return ABSENT;
      return { present: true, valeur: { ...valeur, carburant: suivre(trame, `${VI}.quantum_fuel`).valeur } };
    }
    case undefined:
      break;
  }
  if (valeur === undefined || valeur === null) {
    if (c.optionnel) return ABSENT;
    switch (c.format) {
      case 'booleen':
        return { present: true, valeur: false };
      case 'texte':
      case 'enum':
      case 'annonciateur':
      case 'lieu':
      case 'jauge':
      case 'disponibilite':
      case 'heure':
        return ABSENT; // défaut sans signification : vide, UNSPECIFIED, jauge ou système absent
      default:
        return { present: true, valeur: 0 };
    }
  }
  return { present: true, valeur };
}

// --- affichage ---

export type Niveau = 'normal' | 'alerte' | 'danger' | 'actif' | 'inactif' | 'absent';

export interface Affichage {
  texte: string;
  unite: string;
  niveau: Niveau;
  /** 0–1 pour une barre ; absent sans barre. */
  barre?: number;
  /** La barre est un repère sur l'échelle du champ, pas un remplissage. */
  repere?: boolean;
  /** Annonciateur en *_FLASHING. */
  clignote?: boolean;
  /** Valeur numérique, pour les traces. */
  nombre?: number;
  /** Seconde ligne, sous la valeur : la destination d'un voyage quantique (#46). */
  detail?: string;
}

const TIRET: Affichage = { texte: '—', unite: '', niveau: 'absent' };

function niveauSeuils(c: Champ, v: number): Niveau {
  if (c.bas) {
    if (v < c.bas.danger) return 'danger';
    if (v < c.bas.alerte) return 'alerte';
  }
  if (c.haut) {
    if (v >= c.haut.danger) return 'danger';
    if (v >= c.haut.alerte) return 'alerte';
  }
  return 'normal';
}

/** Le repère d'une valeur sur l'échelle du champ, ou rien si le champ n'en a pas. */
function surEchelle(c: Champ, v: number): Pick<Affichage, 'barre' | 'repere'> {
  if (!c.echelle) return {};
  const [min, max] = c.echelle;
  if (!(max > min)) return {};
  return { barre: Math.min(1, Math.max(0, (v - min) / (max - min))), repere: true };
}

/**
 * Au-delà, ce n'est pas une mesure : le jeu envoie le plus grand float (3,4·10³⁸) quand il
 * n'a pas de valeur, par exemple l'altitude radar sans sol sous le vaisseau, relevée le
 * 2026-12-20. Elle s'affiche « — », comme une valeur absente.
 */
const SENTINELLE_FLOAT = 1e38;

const nombreFini = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && Math.abs(n) < SENTINELLE_FLOAT ? n : null;
};

export function formaterDistance(m: number): { texte: string; unite: string } {
  const a = Math.abs(m);
  if (a < 1000) return { texte: m.toFixed(0), unite: 'm' };
  if (a < 1e6) return { texte: (m / 1e3).toFixed(1), unite: 'km' };
  if (a < 1e9) return { texte: (m / 1e6).toFixed(2), unite: 'Mm' };
  return { texte: (m / 1e9).toFixed(2), unite: 'Gm' };
}

export function formaterDuree(s: number): string {
  const t = Math.max(0, Math.round(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Une énumération lisible ; une valeur numérique (inconnue d'une version future) telle quelle. */
export function libelleEnum(v: unknown, prefixe = ''): string | null {
  if (typeof v === 'number') return `#${v}`;
  if (typeof v !== 'string' || v.endsWith('_UNSPECIFIED')) return null;
  return (v.startsWith(prefixe) ? v.slice(prefixe.length) : v).replace(/_/g, ' ');
}

const nomLieu = (v: unknown): string | null => {
  if (typeof v !== 'object' || v === null) return null;
  const l = v as { display_name?: string; id?: string };
  return l.display_name || l.id || null;
};

/**
 * Le moteur quantique en une lecture (#46). En voyage : le temps restant, la distance en
 * unité, la destination dessous. En alignement : la barre suit le calibrage. Sinon l'état,
 * et le carburant quantique dessous quand le vaisseau en a.
 */
function formaterVoyage(v: unknown): Affichage {
  if (typeof v !== 'object' || v === null) return TIRET;
  const q = v as { state?: unknown; calibration_ratio?: unknown; destination?: unknown; eta_seconds?: unknown; remaining_distance_m?: unknown; carburant?: unknown };
  const etat = libelleEnum(q.state, 'QUANTUM_TRAVEL_STATE_');
  if (etat === null) return TIRET;
  const lieu = nomLieu(q.destination) ?? undefined;
  const plein = nombreFini(q.carburant);
  const carburant = plein === null ? undefined : `Fuel ${Math.round(plein * 100)}%`;
  switch (etat) {
    case 'TRAVELING': {
      const eta = nombreFini(q.eta_seconds);
      const reste = nombreFini(q.remaining_distance_m);
      const d = reste === null ? null : formaterDistance(reste);
      return {
        texte: eta === null ? 'TRAVELING' : formaterDuree(eta),
        unite: d ? `${d.texte} ${d.unite}` : '',
        niveau: 'actif',
        detail: lieu,
        ...(eta === null ? {} : { nombre: eta }),
      };
    }
    case 'ALIGNING': {
      const c = nombreFini(q.calibration_ratio);
      return { texte: 'ALIGNING', unite: '', niveau: 'normal', detail: lieu, ...(c === null ? {} : { barre: Math.min(1, Math.max(0, c)) }) };
    }
    case 'IDLE':
      return { texte: 'READY', unite: '', niveau: 'normal', detail: carburant };
    case 'OFF':
      return { texte: 'OFF', unite: '', niveau: 'inactif', detail: carburant };
    case 'COOLDOWN':
      return { texte: 'COOLDOWN', unite: '', niveau: 'alerte', detail: carburant };
    default:
      return { texte: etat, unite: '', niveau: 'normal' };
  }
}

/** Ce qu'affiche une tuile pour une lecture. Ne lève jamais. */
export function formater(c: Champ, l: Lecture): Affichage {
  if (!l.present) return TIRET;
  const v = l.valeur;
  switch (c.format) {
    case 'nombre': {
      const n = nombreFini(v);
      if (n === null) return TIRET;
      return { texte: n.toFixed(c.decimales ?? 0), unite: c.unite ?? '', niveau: niveauSeuils(c, n), nombre: n, ...surEchelle(c, n) };
    }
    case 'compte': {
      if (c.calcul === 'alimentation') break;
      const n = nombreFini(v);
      if (n === null) return TIRET;
      return { texte: n.toLocaleString('en-US'), unite: c.unite ?? '', niveau: niveauSeuils(c, n), nombre: n };
    }
    case 'ratio': {
      const n = nombreFini(v);
      if (n === null) return TIRET;
      const r = Math.min(1, Math.max(0, n));
      return { texte: String(Math.round(r * 100)), unite: '%', niveau: niveauSeuils(c, n), barre: r, nombre: n };
    }
    case 'jauge': {
      const g = (typeof v === 'object' && v !== null ? v : {}) as { current?: number; max?: number };
      const brut = nombreFini(g.current ?? 0);
      const max = nombreFini(g.max ?? 0);
      if (brut === null) return TIRET;
      // En pourcentage du maximum : sans maximum, la valeur ne veut rien dire.
      if (c.pourcentDuMax && !(max && max > 0)) return TIRET;
      const cur = c.pourcentDuMax ? (100 * brut) / max! : brut;
      return {
        texte: cur.toFixed(c.decimales ?? 0),
        unite: c.unite ?? '',
        niveau: niveauSeuils(c, cur),
        // Sur la valeur brute : `cur` est déjà en pourcentage quand `pourcentDuMax`.
        barre: !c.sansBarre && max && max > 0 ? Math.min(1, Math.max(0, brut / max)) : undefined,
        nombre: cur,
        // Une échelle l'emporte sur le « plein » : la température du corps a un max de 100.
        ...surEchelle(c, cur),
      };
    }
    case 'booleen':
      return v === true ? { texte: 'ON', unite: '', niveau: 'actif' } : { texte: 'OFF', unite: '', niveau: 'inactif' };
    case 'disponibilite': {
      const a = (typeof v === 'object' && v !== null ? v : {}) as { enabled?: boolean; active?: boolean };
      if (a.enabled !== true) return { texte: 'N/A', unite: '', niveau: 'absent' };
      return a.active === true ? { texte: 'ON', unite: '', niveau: 'actif' } : { texte: 'OFF', unite: '', niveau: 'inactif' };
    }
    case 'enum': {
      const t = libelleEnum(v, c.prefixe);
      if (t === null) return TIRET;
      const actif = c.prefixe === DEPLOIEMENT ? (t === 'DEPLOYED' ? 'actif' : 'inactif') : 'normal';
      return { texte: c.noms?.[t] ?? t, unite: '', niveau: actif };
    }
    case 'annonciateur': {
      const t = libelleEnum(v, c.prefixe);
      if (t === null) return TIRET;
      const niveau: Niveau = t.startsWith('MAJOR') ? 'danger' : t.startsWith('MINOR') ? 'alerte' : t === 'OFF' ? 'inactif' : 'normal';
      return { texte: t, unite: '', niveau, clignote: t.endsWith('FLASHING') };
    }
    case 'texte':
      return typeof v === 'string' && v !== '' ? { texte: v, unite: '', niveau: 'normal' } : TIRET;
    case 'duree': {
      const n = nombreFini(v);
      return n === null ? TIRET : { texte: formaterDuree(n), unite: '', niveau: 'normal', nombre: n };
    }
    case 'distance': {
      const n = nombreFini(v);
      return n === null ? TIRET : { ...formaterDistance(n), niveau: 'normal', nombre: n };
    }
    case 'lieu': {
      const t = nomLieu(v);
      return t === null ? TIRET : { texte: t, unite: '', niveau: 'normal' };
    }
    case 'quantum':
      return formaterVoyage(v);
    case 'heure': {
      const n = nombreFini(v);
      if (n === null || n <= 0) return TIRET;
      const d = new Date(n);
      return Number.isNaN(d.getTime()) ? TIRET : { texte: d.toISOString().slice(0, 16).replace('T', ' '), unite: 'UTC', niveau: 'normal' };
    }
  }
  // Alimentation : combien des neuf systèmes sont sous tension.
  const n = nombreFini(v) ?? 0;
  if (n === POUVOIRS.length) return { texte: 'ALL ON', unite: '', niveau: 'actif' };
  if (n === 0) return { texte: 'ALL OFF', unite: '', niveau: 'inactif' };
  return { texte: `${n}/${POUVOIRS.length}`, unite: '', niveau: 'alerte' };
}

/** Les noms des lieux, du plus large au plus précis. */
export function chaineLieux(trame: unknown): string[] {
  const { valeur } = suivre(trame, 'actor.state.location.hierarchy');
  return Array.isArray(valeur) ? valeur.map(nomLieu).filter((x): x is string => x !== null) : [];
}
