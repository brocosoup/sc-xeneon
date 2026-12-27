// Phase « catégories » : le catalogue des champs contre les .proto, la lecture des
// trames, le tableau de boutons.json, le rangement des actions du jeu par page, et
// les données que le pont pousse à l'écran.

import * as protoLoader from '@grpc/proto-loader';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { OPTIONS_CHARGEMENT } from '../src/pont/proto';
import { CHAMPS, CHAMPS_PAR_ID, formater, formaterDistance, formaterDuree, lireChamp, type Champ } from '../src/commun/champs';
import { actionsDeLaPage, MODES, validerBoutons, type ConfigBoutons } from '../src/commun/boutons';
import { chargerBoutons } from '../src/pont/charger-boutons';
import {
  GEOMETRIE,
  hauteurSection,
  hauteurTableau,
  libelleAction,
  libelleCategorie,
  niveauSection,
  pageActions,
  rangeesSection,
  Traces,
} from '../src/interface/infos';
import { Pont } from '../src/pont/pont';
import { nouveauJeton } from '../src/pont/serveur-interface';
import { demarrerFauxJeu, type FauxJeu } from '../src/simu/faux-jeu';
import { scenarioSynthetique } from '../src/simu/scenario';
import type { MessagePont } from '../src/commun/protocole';

// --- les .proto ---

const PAQUET = 'sc.game.telemetry.v1.';
type ChampProto = { name: string; type: string; typeName: string; label: string };

function schema() {
  const def = protoLoader.loadSync('sc/game/telemetry/v1/api.proto', OPTIONS_CHARGEMENT);
  const messages = new Map<string, ChampProto[]>();
  const enums = new Map<string, string[]>();
  /** Les oneof de chaque message : un champ `optional` y figure sous le nom `_<champ>`. */
  const oneofs = new Map<string, string[]>();
  for (const [nom, d] of Object.entries(def)) {
    type Enum = { name: string; value: Array<{ name: string }> };
    const t = (d as { type?: { field?: ChampProto[]; value?: Enum['value']; enumType?: Enum[]; oneofDecl?: Array<{ name: string }> } }).type;
    if (t?.field) messages.set(nom, t.field);
    if (t?.field) oneofs.set(nom, (t.oneofDecl ?? []).map((o) => o.name));
    else if (t?.value) enums.set(nom, t.value.map((x) => x.name));
    for (const e of t?.enumType ?? []) enums.set(`${nom}.${e.name}`, e.value.map((x) => x.name));
  }
  return { messages, enums, oneofs };
}
const { messages, enums, oneofs } = schema();

/** Le type nommé par un champ, résolu depuis le message qui le porte. */
function typeDe(parent: string, champ: ChampProto): string {
  const imbrique = `${parent}.${champ.typeName}`;
  return messages.has(imbrique) || enums.has(imbrique) ? imbrique : `${PAQUET}${champ.typeName}`;
}

/** Le champ feuille d'un chemin, et le type qu'il nomme ; undefined si le chemin n'existe pas. */
function resoudre(chemin: string): { feuille: ChampProto; type: string; parent: string } | undefined {
  let type = `${PAQUET}TelemetryStreamResponse`;
  let parent = type;
  let feuille: ChampProto | undefined;
  for (const morceau of chemin.split('.')) {
    feuille = messages.get(type)?.find((c) => c.name === morceau);
    if (!feuille) return undefined;
    parent = type;
    type = typeDe(type, feuille);
  }
  return feuille ? { feuille, type, parent } : undefined;
}

const NUMERIQUES = ['TYPE_FLOAT', 'TYPE_DOUBLE', 'TYPE_INT32', 'TYPE_UINT32', 'TYPE_INT64', 'TYPE_UINT64'];
const ENTIERS = ['TYPE_INT32', 'TYPE_UINT32', 'TYPE_INT64', 'TYPE_UINT64'];

function fautesDuChamp(c: Champ): string[] {
  const r = resoudre(c.chemin);
  if (!r) return [`${c.id} : « ${c.chemin} » n'existe pas dans les .proto`];
  const { feuille, type, parent } = r;
  const repete = feuille.label === 'LABEL_REPEATED';
  const nomType = type.replace(PAQUET, '');
  const fautes: string[] = [];
  const attendu = (ok: boolean, quoi: string) => {
    if (!ok) fautes.push(`${c.id} : ${c.format}${c.calcul ? `/${c.calcul}` : ''} sur ${feuille.type} ${nomType}${repete ? ' (répété)' : ''}, ${quoi} attendu`);
  };
  switch (c.calcul) {
    case 'index':
      attendu(repete && feuille.type === 'TYPE_FLOAT', 'une liste de float');
      return fautes;
    case 'pretes':
    case 'installees':
      attendu(repete && nomType === 'WeaponState', 'une liste de WeaponState');
      return fautes;
    case 'leurres':
    case 'bruit':
      attendu(repete && nomType === 'Countermeasures', 'une liste de Countermeasures');
      return fautes;
    case 'alimentation':
      attendu(nomType === 'VehiclePowerState', 'VehiclePowerState');
      return fautes;
    case 'premier':
    case 'dernier':
      attendu(repete && nomType === 'LocationName', 'une liste de LocationName');
      return fautes;
    case 'voyage': {
      attendu(!repete && nomType === 'VehicleQuantumTravel', 'un VehicleQuantumTravel');
      const optionnel = (oneofs.get(parent) ?? []).includes(`_${feuille.name}`);
      if (optionnel !== (c.optionnel === true)) fautes.push(`${c.id} : « optionnel » vaut ${c.optionnel === true}, les .proto disent ${optionnel}`);
      return fautes;
    }
    case undefined:
      break;
  }
  attendu(!repete, 'un champ simple');
  switch (c.format) {
    case 'nombre':
      attendu(NUMERIQUES.includes(feuille.type), 'un nombre');
      break;
    case 'ratio':
    case 'duree':
    case 'distance':
      attendu(['TYPE_FLOAT', 'TYPE_DOUBLE'].includes(feuille.type), 'un float');
      break;
    case 'compte':
      attendu(ENTIERS.includes(feuille.type), 'un entier');
      break;
    case 'heure':
      attendu(feuille.type === 'TYPE_INT64', 'un int64');
      break;
    case 'booleen':
      attendu(feuille.type === 'TYPE_BOOL', 'un booléen');
      break;
    case 'texte':
      attendu(feuille.type === 'TYPE_STRING', 'un texte');
      break;
    case 'jauge':
      attendu(nomType === 'Gauge', 'un Gauge');
      break;
    case 'disponibilite':
      attendu(nomType === 'Availability', 'un Availability');
      break;
    case 'lieu':
      attendu(nomType === 'LocationName', 'un LocationName');
      break;
    case 'enum':
    case 'annonciateur': {
      attendu(feuille.type === 'TYPE_ENUM', 'une énumération');
      const valeurs = (enums.get(type) ?? []).filter((v) => !v.endsWith('_UNSPECIFIED'));
      const sansPrefixe = valeurs.filter((v) => !v.startsWith(c.prefixe ?? ''));
      if (sansPrefixe.length) fautes.push(`${c.id} : préfixe « ${c.prefixe} » absent de ${sansPrefixe.join(', ')}`);
      break;
    }
  }
  // `optional` dans les .proto : un oneof synthétique `_<champ>` dans le message parent
  // (oneofIndex vaut 0 par défaut sur tous les champs : il ne distingue rien).
  const optionnelProto = (oneofs.get(parent) ?? []).includes(`_${feuille.name}`);
  if (optionnelProto !== (c.optionnel === true)) fautes.push(`${c.id} : « optionnel » vaut ${c.optionnel === true}, les .proto disent ${optionnelProto}`);
  return fautes;
}

describe('catalogue des champs contre les .proto', () => {
  it('chaque champ suit un chemin qui existe, d’un type qui va avec son format, et « optionnel » dit vrai', () => {
    expect(CHAMPS.flatMap(fautesDuChamp)).toEqual([]);
  });

  it('les identifiants sont uniques', () => {
    expect(new Set(CHAMPS.map((c) => c.id)).size).toBe(CHAMPS.length);
  });

  it('couvre toute la télémétrie, hors exceptions nommées : un champ ajouté aux .proto fait échouer ce test', () => {
    // Montrés ailleurs, ou résumés : l'en-tête et les événements (journal), le contrat
    // (encart), la liste des armes (comptes prêtes / installées). `revision` et
    // `contract_id` ne s'affichent pas.
    const EXCLUS = ['header', 'events', 'actor.state.tracked_contract', 'weapons.weapons', 'weapons.countermeasures'];
    const FEUILLES_MESSAGE = ['Gauge', 'Availability', 'LocationName'];
    const chemins = CHAMPS.map((c) => c.chemin);
    // Couvert : lu tel quel, ou par ses parties (g_meter.current et g_meter.max).
    const couverts = { has: (x: string) => chemins.some((c) => c === x || c.startsWith(`${x}.`)) };
    const manquants: string[] = [];
    const parcourir = (type: string, prefixe: string) => {
      for (const f of messages.get(type) ?? []) {
        const chemin = prefixe ? `${prefixe}.${f.name}` : f.name;
        if (EXCLUS.some((e) => chemin === e || chemin.startsWith(`${e}.`))) continue;
        const t = typeDe(type, f);
        const feuille = f.type !== 'TYPE_MESSAGE' || f.label === 'LABEL_REPEATED' || FEUILLES_MESSAGE.includes(t.replace(PAQUET, ''));
        if (!feuille) {
          if (!chemins.includes(chemin)) parcourir(t, chemin);
          continue;
        }
        if (!couverts.has(chemin)) manquants.push(chemin);
      }
    };
    parcourir(`${PAQUET}TelemetryStreamResponse`, '');
    expect(manquants).toEqual([]);
  });
});

// --- lecture et affichage ---

const champ = (id: string) => CHAMPS_PAR_ID.get(id)!;
const voir = (id: string, trame: unknown) => formater(champ(id), lireChamp(trame, champ(id)));

describe('lecture d’une trame', () => {
  it('ancêtre absent : tiret, jamais 0', () => {
    expect(voir('vitesse', {})).toMatchObject({ texte: '—', niveau: 'absent' });
    expect(voir('vitesse', { vehicle: { state: {} } }).texte).toBe('—');
  });

  it('feuille absente : la valeur par défaut, sauf si elle est optional', () => {
    const t = { vehicle: { state: { flight: { instruments: {} } } } };
    expect(voir('vitesse', t).texte).toBe('0'); // float non optional : 0 réel
    expect(voir('altitude', t).texte).toBe('—'); // optional : inconnue loin d'une planète
    expect(voir('carburant_qt', t).texte).toBe('—');
    expect(voir('feux', { vehicle: { state: {} } })).toMatchObject({ texte: 'OFF', niveau: 'inactif' });
  });

  it('disponibilité : ON si actif, OFF sinon, « — » si le message manque (#62)', () => {
    const t = (v: unknown) => ({ vehicle: { state: { flight: { settings: { ifcs_esp: v } } } } });
    // {} : la forme que le jeu envoie pour un réglage coupé, relevée sur Cruise.
    expect(voir('ifcs_esp', t({})).texte).toBe('OFF');
    expect(voir('ifcs_esp', t({ enabled: false })).texte).toBe('OFF');
    expect(voir('ifcs_esp', t({ enabled: true })).texte).toBe('OFF');
    expect(voir('ifcs_esp', t({ enabled: true, active: true })).niveau).toBe('actif');
    expect(voir('ifcs_esp', t(undefined)).texte).toBe('—');
  });

  it('énumérations : sans préfixe, UNSPECIFIED en tiret, une valeur inconnue telle quelle', () => {
    const t = (mode: unknown) => ({ vehicle: { state: { master_mode: { mode } } } });
    expect(voir('mode_maitre', t('VEHICLE_MASTER_MODE_NAVIGATION')).texte).toBe('NAV');
    expect(voir('mode_maitre', t('VEHICLE_MASTER_MODE_UNSPECIFIED')).texte).toBe('—');
    expect(voir('mode_maitre', t(99)).texte).toBe('#99');
    expect(voir('train', { vehicle: { state: { flight: { state: { gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED' } } } } }).niveau).toBe('actif');
  });

  it('annonciateur : couleur selon la gravité, clignote en FLASHING', () => {
    const t = (hit: string) => ({ vehicle: { state: { annunciators: { hit } } } });
    expect(voir('ann_hit', t('ANNUNCIATOR_STATE_MAJOR_FLASHING'))).toMatchObject({ texte: 'MAJOR FLASHING', niveau: 'danger', clignote: true });
    expect(voir('ann_hit', t('ANNUNCIATOR_STATE_MINOR_ON'))).toMatchObject({ niveau: 'alerte', clignote: false });
    expect(voir('ann_hit', t('ANNUNCIATOR_STATE_NOMINAL')).niveau).toBe('normal');
  });

  it('ratios, seuils et barres ; faces de bouclier par index', () => {
    const t = { vehicle: { state: { health: 0.2, shields: { level: 0.4, faces: [0.9, 0.1] } } } };
    expect(voir('coque', t)).toMatchObject({ texte: '20', unite: '%', niveau: 'danger', barre: 0.2 });
    expect(voir('boucliers', t).niveau).toBe('alerte');
    expect(voir('bouclier_front', t).texte).toBe('90');
    expect(voir('bouclier_back', t).niveau).toBe('danger');
    expect(voir('bouclier_left', t).texte).toBe('—'); // bouclier à deux faces
  });

  it('armes, contre-mesures et alimentation', () => {
    const w = { weapons: { weapons: [{ ready_to_fire: true }, {}], countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 12 }] } };
    expect(voir('armes_pretes', w).texte).toBe('1');
    expect(voir('armes_installees', w).texte).toBe('2');
    expect(voir('leurres', w).texte).toBe('12');
    expect(voir('bruit', w).texte).toBe('—'); // pas de lanceur : inconnu, pas 0
    const tous = Object.fromEntries(['powerplants', 'engines', 'weapons', 'coolers', 'life_support', 'gravity_generators', 'sensors', 'shield_generators', 'shield_emitters'].map((k) => [k, true]));
    expect(voir('alimentation', { vehicle: { state: { power: tous } } }).texte).toBe('ALL ON');
    expect(voir('alimentation', { vehicle: { state: { power: { ...tous, weapons: false } } } })).toMatchObject({ texte: '8/9', niveau: 'alerte' });
    expect(voir('alimentation', { vehicle: { state: { power: {} } } }).texte).toBe('ALL OFF');
  });

  it('le moteur quantique en une lecture : état, temps restant, distance, destination (#46)', () => {
    const q = (quantum_travel: unknown, quantum_fuel?: number) => ({ vehicle: { state: { quantum_travel, flight: { instruments: { quantum_fuel } } } } });
    const lieu = { id: 'd', display_name: 'Seraphim Station' };
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_TRAVELING', destination: lieu, eta_seconds: 206, remaining_distance_m: 37.53e9 }))).toMatchObject({
      texte: '3:26', unite: '37.53 Gm', detail: 'Seraphim Station', niveau: 'actif',
    });
    // Le voyage finit avant son heure : plus de temps restant, l'état seul.
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_TRAVELING' }))).toMatchObject({ texte: 'TRAVELING', unite: '' });
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_ALIGNING', calibration_ratio: 0.4, destination: lieu }))).toMatchObject({ texte: 'ALIGNING', barre: 0.4, detail: 'Seraphim Station' });
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_IDLE' }, 0.82))).toMatchObject({ texte: 'READY', detail: 'Fuel 82%' });
    // Pas de réservoir quantique : aucune seconde ligne, jamais « Fuel 0% ».
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_IDLE' })).detail).toBeUndefined();
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_COOLDOWN' }))).toMatchObject({ texte: 'COOLDOWN', niveau: 'alerte' });
    expect(voir('qt_voyage', q({ state: 'QUANTUM_TRAVEL_STATE_OFF' }))).toMatchObject({ texte: 'OFF', niveau: 'inactif' });
    // Pas de moteur quantique, ou pas de véhicule : inconnu.
    expect(voir('qt_voyage', q(undefined)).texte).toBe('—');
    expect(voir('qt_voyage', {}).texte).toBe('—');
  });

  it('jauges, lieux, distances, durées, int64 en texte', () => {
    expect(voir('sante', { actor: { vitals: { health: { current: 20, max: 100 } } } })).toMatchObject({ texte: '20', niveau: 'danger', barre: 0.2 });
    // Pas de « plein » : un repère sur l'échelle 33–41 °C, jamais 36.8/42 (#26).
    const t = voir('temperature_corps', { actor: { vitals: { body_temperature: { current: 36.8, max: 42 } } } });
    expect(t).toMatchObject({ texte: '36.8', repere: true });
    expect(t.barre).toBeCloseTo((36.8 - 33) / 8, 6);
    const lieux = { actor: { state: { location: { hierarchy: [{ id: 's', display_name: 'Stanton' }, { id: 'h', display_name: '' }] } } } };
    expect(voir('systeme', lieux).texte).toBe('Stanton');
    expect(voir('lieu', lieux).texte).toBe('h'); // sans nom affiché : l'identifiant
    expect(voir('uec', { actor: { state: { uec_balance: '1250000' } } }).texte).toBe('1,250,000');
    expect(formaterDistance(2.4e9)).toEqual({ texte: '2.40', unite: 'Gm' });
    expect(formaterDistance(950)).toEqual({ texte: '950', unite: 'm' });
    expect(formaterDuree(95)).toBe('1:35');
    expect(formaterDuree(3725)).toBe('1:02:05');
    expect(voir('heure_univers', { game: { debug: { universe_time_unix_ms: String(Date.UTC(2955, 4, 12, 14, 30)) } } }).texte).toBe('2955-05-12 14:30');
    expect(voir('heure_univers', { game: { debug: { universe_time_unix_ms: 'n’importe quoi' } } }).texte).toBe('—');
  });

  it('une valeur d’un type inattendu ne fait rien tomber', () => {
    for (const c of CHAMPS) {
      for (const v of [null, 'x', {}, [], 12, true]) {
        expect(() => formater(c, lireChamp({ vehicle: { state: { flight: { instruments: { speed: v } } } } }, c))).not.toThrow();
        expect(() => formater(c, { present: true, valeur: v })).not.toThrow();
      }
    }
  });

  it('l’oxygène arrive sur 0 à 1, la santé sur 0 à 100 : chacun lu sur sa propre échelle (#17)', () => {
    // Les formes relevées sur le jeu réel le 2026-12-20.
    const vitales = (v: Record<string, unknown>) => ({ actor: { vitals: v } });
    expect(voir('oxygene', vitales({ oxygen: { current: 1, max: 1 } }))).toMatchObject({ texte: '100', unite: '%', niveau: 'normal', barre: 1 });
    expect(voir('sante', vitales({ health: { current: 100, max: 100 } }))).toMatchObject({ texte: '100', niveau: 'normal' });
    expect(voir('oxygene', vitales({ oxygen: { current: 0.85, max: 1 } }))).toMatchObject({ texte: '85', niveau: 'alerte', barre: 0.85 });
    expect(voir('oxygene', vitales({ oxygen: { current: 0.5, max: 1 } }))).toMatchObject({ texte: '50', niveau: 'danger', barre: 0.5 });
    expect(voir('sante', vitales({ health: { current: 50, max: 100 } }))).toMatchObject({ texte: '50', barre: 0.5 });
    // Sans maximum, un pourcentage ne veut rien dire : tiret, jamais une alerte.
    expect(voir('oxygene', vitales({ oxygen: { current: 1 } }))).toMatchObject({ texte: '—' });
    expect(voir('oxygene', vitales({ oxygen: { current: 1, max: 0 } }))).toMatchObject({ texte: '—' });
    // La température garde ses degrés, même avec un maximum de 100.
    expect(voir('temperature_corps', vitales({ body_temperature: { current: 36.5, max: 100 } }))).toMatchObject({ texte: '36.5', unite: '°C' });
  });

  it('les constantes du scénario de simulation ne déclenchent aucune alerte hors des phases qui le veulent', () => {
    const t = scenarioSynthetique().find((x) => x.trame.actor?.vitals)!.trame;
    for (const id of ['sante', 'oxygene', 'temperature_corps']) expect(voir(id, t).niveau, id).toBe('normal');
  });
});

// --- boutons.json : tableau et catégories ---

describe('config/boutons.json : tableau et catégories', () => {
  const charge = chargerBoutons();
  const config = charge.config!;

  it('se charge sans erreur ni avertissement : chaque tuile nomme un champ connu', () => {
    expect(charge.erreurs).toEqual([]);
    expect(charge.avertissements).toEqual([]);
  });

  it('chaque tableau tient à l’écran sans défiler, toutes sections ensemble', () => {
    const trop = MODES.filter((m) => hauteurTableau(config.modes[m].infos) > GEOMETRIE.hauteur).map((m) => `${m} : ${hauteurTableau(config.modes[m].infos)} px`);
    expect(trop).toEqual([]);
  });

  it('chaque catégorie relevée dans le jeu le 2026-12-20 est rangée dans une page, et une seule', () => {
    const RELEVEES = [
      'lights_controller', 'player', 'player_choice', 'player_emotes', 'player_input_optical_tracking', 'seat_general',
      'spaceship_docking', 'spaceship_general', 'spaceship_mining', 'spaceship_movement', 'spaceship_power', 'spaceship_quantum',
      'spaceship_radar', 'spaceship_salvage', 'spaceship_scanning', 'spaceship_target_hailing', 'spaceship_weapons',
    ];
    const rangees = MODES.flatMap((m) => config.modes[m].categories);
    expect(RELEVEES.filter((c) => !rangees.includes(c))).toEqual([]);
    expect(new Set(rangees).size).toBe(rangees.length);
  });

  it('une tuile inconnue est ignorée avec un avertissement ; une section partagée absente est une erreur', () => {
    const page = (infos: unknown, categories?: unknown) => ({ titre: 't', colonne: [], disposition: 'grille', groupes: [], infos, categories });
    const brut = (infos: unknown, extra: object = {}) => ({ modes: Object.fromEntries(MODES.map((m) => [m, page(infos)])), ...extra });
    const r = validerBoutons(brut([{ titre: 'A', tuiles: ['vitesse', 'champ_du_futur', { champ: 'cap', action: 'v_x', trace: true }] }]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.modes.vol.infos[0]!.tuiles).toEqual([{ champ: 'vitesse' }, { champ: 'cap', action: 'v_x', trace: true }]);
    expect(r.avertissements.some((a) => a.includes('champ_du_futur'))).toBe(true);
    expect(validerBoutons(brut(['absent'])).ok).toBe(false);
    const partage = validerBoutons(brut(['commun'], { sections: { commun: { titre: 'C', tuiles: ['fps'] } } }));
    expect(partage.ok && partage.config.modes.minage.infos[0]!.titre).toBe('C');
    expect(validerBoutons(brut([], { categorie_inconnue: 'nulle_part' })).ok).toBe(false);
  });

  it('une catégorie nommée par deux pages ne va que dans la première', () => {
    const modes = Object.fromEntries(MODES.map((m) => [m, { titre: 't', colonne: [], disposition: 'grille', categories: ['spaceship_radar'] }]));
    const r = validerBoutons({ modes });
    expect(r.ok && MODES.filter((m) => r.config.modes[m].categories.length > 0)).toEqual(['a_pied']);
    expect(r.ok && r.avertissements.length).toBe(MODES.length - 1);
  });

  it('maintien_ms : plafonné à 10 s, refusé s’il n’est pas un nombre', () => {
    const avec = (maintien_ms: unknown) =>
      validerBoutons({ modes: Object.fromEntries(MODES.map((m) => [m, { titre: 't', colonne: [{ libelle: 'p', action: 'v_invoke_ping', maintien_ms }], disposition: 'grille' }])) });
    const r = avec(60_000);
    expect(r.ok && r.config.modes.vol.colonne[0]!.maintien_ms).toBe(10_000);
    expect(avec('long').ok).toBe(false);
  });
});

describe('actions du jeu rangées par page', () => {
  const config: ConfigBoutons = {
    categorieInconnue: 'vol',
    volets: {},
    modes: Object.fromEntries(
      MODES.map((m) => [m, { titre: m, colonne: [], disposition: 'grille', infos: [], groupesActions: [], categories: m === 'vol' ? ['spaceship_power', 'spaceship_movement'] : m === 'minage' ? ['spaceship_weapons'] : [] }]),
    ) as unknown as ConfigBoutons['modes'],
  };
  const liste = [
    { action_name: 'v_vtol_toggle', category: 'spaceship_movement' },
    { action_name: 'v_power_toggle', category: 'spaceship_power' },
    { action_name: 'v_weapon_pip_fade_on', category: 'spaceship_weapons' },
    { action_name: 'v_futur', category: 'spaceship_futur' },
  ];

  it('dans l’ordre de la page, et une catégorie inconnue va dans la page par défaut', () => {
    expect(actionsDeLaPage(config, 'vol', liste).map((c) => c.categorie)).toEqual(['spaceship_power', 'spaceship_movement', 'spaceship_futur']);
    expect(actionsDeLaPage(config, 'minage', liste).map((c) => c.categorie)).toEqual(['spaceship_weapons']);
    expect(actionsDeLaPage(config, 'a_pied', liste)).toEqual([]);
  });

  it('libellés et pages', () => {
    expect(libelleAction('v_ifcs_speed_limiter_up')).toBe('IFCS speed limiter up');
    expect(libelleAction('pc_pit_inventory')).toBe('pit inventory');
    expect(libelleAction('toggleEquipHelmet')).toBe('toggle equip helmet');
    expect(libelleAction('reloadSecondary')).toBe('reload secondary');
    expect(libelleCategorie('spaceship_movement')).toBe('Movement');
    expect(libelleCategorie('seat_general')).toBe('Seat');
    const l = Array.from({ length: 130 }, (_, i) => i);
    expect(pageActions(l, 0, 60)).toMatchObject({ page: 0, pages: 3 });
    expect(pageActions(l, 2, 60).actions).toHaveLength(10);
    expect(pageActions(l, 9, 60).page).toBe(2);
    expect(pageActions([], 0, 60)).toMatchObject({ page: 0, pages: 1, actions: [] });
  });
});

describe('tableau et traces', () => {
  it('le titre d’une section prend le pire niveau de ses champs', () => {
    const perf = { titre: 'Perf', style: 'tuiles' as const, tuiles: [{ champ: 'fps' }] };
    expect(niveauSection(perf, { game: { debug: { fps: 8 } } })).toBe('danger');
    expect(niveauSection(perf, { game: { debug: { fps: 120 } } })).toBe('normal');
    expect(niveauSection({ titre: 'Ship', style: 'tuiles', tuiles: [{ champ: 'coque' }] }, { vehicle: { state: { health: 0.1 } } })).toBe('danger');
  });

  it('traces : un point toutes les 250 ms au plus, cinq minutes gardées, fenêtre demandée', () => {
    const t = new Traces();
    for (let ms = 0; ms <= 400_000; ms += 250) t.ajouter('fps', ms / 1000, ms);
    expect(t.fenetre('fps', 10, 400_000).length).toBe(41);
    expect(t.fenetre('fps', 300, 400_000)[0]![0]).toBeGreaterThanOrEqual(100_000);
    t.ajouter('fps', 1, 400_100); // moins de 250 ms après le précédent : ignoré
    t.ajouter('fps', Number.NaN, 400_500);
    expect(t.fenetre('fps', 1, 400_500).length).toBe(3);
    const serre = new Traces();
    for (let ms = 0; ms < 1000; ms += 100) serre.ajouter('ping', 1, ms);
    expect(serre.fenetre('ping', 10, 1000).map(([ms]) => ms)).toEqual([0, 300, 600, 900]);
    expect(t.fenetre('ping', 10, 400_000)).toEqual([]);
  });

  it('hauteur : une tuile large passe à la rangée suivante ; la ligne ne compte pas', () => {
    const { teteSection: t, tuile, voyant, ecart, ecartSections } = GEOMETRIE;
    const deux = { titre: 'x', style: 'tuiles' as const, tuiles: [{ champ: 'cap' }, { champ: 'fps', trace: true }] };
    expect(rangeesSection(deux)).toBe(2);
    expect(hauteurSection(deux)).toBe(t + 2 * tuile + ecart);
    // 2 + 1 + 2 cases : la troisième tuile tient, la quatrième passe dessous.
    expect(rangeesSection({ titre: 'x', style: 'tuiles', tuiles: [{ champ: 'vaisseau' }, { champ: 'cap' }, { champ: 'pseudo' }] })).toBe(2);
    const lampes = { titre: 'x', style: 'voyants' as const, tuiles: Array.from({ length: GEOMETRIE.voyantsParRangee + 1 }, () => ({ champ: 'feux' })) };
    expect(hauteurSection(lampes)).toBe(t + 2 * voyant + ecart);
    const ligne = { titre: 'x', style: 'ligne' as const, tuiles: [{ champ: 'vaisseau' }] };
    expect(hauteurSection(ligne)).toBe(0);
    expect(hauteurTableau([ligne, deux, lampes])).toBe(hauteurSection(deux) + hauteurSection(lampes) + ecartSections);
    expect(hauteurTableau([])).toBe(0);
  });
});

// --- le pont pousse les données ---

describe('Pont : données de trame vers l’écran', () => {
  let faux: FauxJeu | undefined;
  let pont: Pont | undefined;
  afterEach(async () => {
    await pont?.arreter();
    await faux?.arreter();
    pont = faux = undefined;
  });

  async function monter() {
    faux = await demarrerFauxJeu({ port: 0, passphrase: 'secret-du-test', trames: scenarioSynthetique(), intervalleMs: 20, apresFin: 'boucle' });
    const jeton = nouveauJeton();
    pont = new Pont({
      connexion: { adresse: `127.0.0.1:${faux.port}`, passphrase: 'secret-du-test', figeApresMs: 5000, relanceApresFigeMs: 0, attenteMinMs: 50, attenteMaxMs: 200 },
      simulation: true,
      jeton,
    });
    const port = await pont.demarrer(0);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
    const recus: string[] = [];
    ws.on('message', (m) => recus.push(String(m)));
    await new Promise((r) => ws.once('open', r));
    return { ws, recus };
  }

  it('envoie les parties de la trame, sans en-tête, sans événements, sans la passphrase', async () => {
    const { ws, recus } = await monter();
    await new Promise((r) => setTimeout(r, 1500));
    ws.close();
    const donnees = recus.map((m) => JSON.parse(m) as MessagePont).filter((m): m is Extract<MessagePont, { type: 'donnees' }> => m.type === 'donnees');
    expect(donnees.length).toBeGreaterThan(3);
    expect(donnees.length).toBeLessThan(25); // dix par seconde au plus
    const d = donnees.at(-1)!.donnees!;
    expect(d.game).toBeDefined();
    expect(d.header).toBeUndefined();
    expect(d.events).toBeUndefined();
    expect(recus.some((m) => m.includes('secret-du-test'))).toBe(false);
  });

  it('« reconnecter » rouvre le flux, une fois par seconde au plus ; jeu fermé : données à null', async () => {
    const { ws, recus } = await monter();
    await new Promise((r) => setTimeout(r, 400));
    const avant = faux!.appelsFlux;
    ws.send(JSON.stringify({ type: 'reconnecter' }));
    await new Promise((r) => setTimeout(r, 400));
    expect(faux!.appelsFlux).toBe(avant + 1);
    // Une seconde demande dans la seconde : ignorée. Passé la seconde : acceptée.
    ws.send(JSON.stringify({ type: 'reconnecter' }));
    await new Promise((r) => setTimeout(r, 400));
    expect(faux!.appelsFlux).toBe(avant + 1);
    await new Promise((r) => setTimeout(r, 400));
    ws.send(JSON.stringify({ type: 'reconnecter' }));
    await new Promise((r) => setTimeout(r, 400));
    expect(faux!.appelsFlux).toBe(avant + 2);
    await faux!.arreter();
    faux = undefined;
    await new Promise((r) => setTimeout(r, 800));
    const derniere = recus.map((m) => JSON.parse(m) as MessagePont).filter((m) => m.type === 'donnees').at(-1) as Extract<MessagePont, { type: 'donnees' }>;
    expect(derniere.donnees).toBeNull();
    ws.close();
  });
});
