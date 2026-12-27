// Règles de l'interface, sans DOM : testées sous Node.

import type { Bouton } from '../commun/boutons';
import type { CodeEtat, ContratAffiche, Mode } from '../commun/messages';
import type { ActionDisponible } from '../commun/protocole';

export type Disponibilite =
  /** L'action est dans la liste du jeu. */
  | 'ok'
  /** Aucune action associée dans boutons.json. */
  | 'sans-action'
  /** Pas d'action mais un champ : un instrument, qui affiche sans rien envoyer (#26). */
  | 'affichage'
  /** Un raccourci clavier à la place d'une action : ne dépend pas de la liste du jeu. */
  | 'raccourci'
  /** Le jeu n'a pas de touche par défaut et le joueur n'en a pas encore choisi (#84). */
  | 'sans-touche'
  /** Ouvre une vue de l'appli (#30) : rien ne part au jeu, jamais grisé. */
  | 'vue'
  /** Maintenu, ouvre une page de l'appli (#86) : rien ne part au jeu. */
  | 'volet'
  /** L'action n'est pas dans la liste que le jeu a rendue. */
  | 'absente'
  /** Liste inconnue : jeu fermé ou pas encore lue. Le bouton n'est pas grisé pour autant. */
  | 'hors-ligne';

export function disponibilite(b: Bouton, liste: ActionDisponible[] | null): Disponibilite {
  if (b.raccourci) return 'raccourci';
  if (b.touche) return 'sans-touche';
  if (b.volet) return 'volet';
  if (b.vue) return 'vue';
  if (!b.action) return b.champ ? 'affichage' : 'sans-action';
  if (liste === null) return 'hors-ligne';
  return liste.some((a) => a.action_name === b.action) ? 'ok' : 'absente';
}

export const LEGENDES: Record<Disponibilite, string> = {
  ok: '',
  'sans-action': 'no action',
  affichage: '',
  raccourci: '',
  'sans-touche': 'set a key',
  vue: 'in app',
  volet: 'hold',
  absente: 'unavailable',
  'hors-ligne': '',
};

/** Le mode forcé l'emporte ; sinon le mode détecté, sinon le dernier connu (menu : pas de joueur). */
export function modeAffiche(force: Mode | null, detecte: Mode | null, dernier: Mode): Mode {
  return force ?? detecte ?? dernier;
}

/**
 * Toucher un mode : le forcer ; toucher le mode déjà forcé : revenir à l'automatique.
 * Toucher le mode que l'automatique affiche déjà, sans forçage : le forcer quand même,
 * pour qu'il ne bouge plus.
 */
export function basculerForcage(force: Mode | null, touche: Mode): Mode | null {
  return force === touche ? null : touche;
}

export type Ton = 'bon' | 'info' | 'alerte' | 'mauvais';

/** Ce que dit la pastille, d'après l'état du pont ; `null` : le pont lui-même ne répond pas. */
export function pastille(code: CodeEtat | null): { texte: string; ton: Ton } {
  switch (code) {
    case null:
      return { texte: 'BRIDGE OFFLINE', ton: 'mauvais' };
    case 'demarrage':
      return { texte: 'CONNECTING', ton: 'info' };
    case 'sans_passphrase':
      return { texte: 'NO PASSPHRASE', ton: 'mauvais' };
    case 'jeu_ferme':
      return { texte: 'GAME CLOSED', ton: 'alerte' };
    case 'indisponible':
      return { texte: 'GAME NOT READY', ton: 'alerte' };
    case 'connecte':
    case 'menu':
      return { texte: 'MENU', ton: 'info' };
    case 'en_jeu':
      return { texte: 'IN GAME', ton: 'bon' };
    case 'fige':
      return { texte: 'STREAM FROZEN', ton: 'mauvais' };
    case 'passphrase_refusee':
      return { texte: 'BAD PASSPHRASE', ton: 'mauvais' };
    case 'trop_d_essais':
      return { texte: 'TOO MANY TRIES', ton: 'mauvais' };
    case 'erreur':
      return { texte: 'ERROR', ton: 'mauvais' };
  }
}

/** Libellés d'événement de l'interface, en anglais comme la maquette. */
const EVENEMENTS: Record<string, string> = {
  GAME_EVENT_TYPE_ACTOR_SPAWN: 'Spawned',
  GAME_EVENT_TYPE_ACTOR_DEAD: 'Died',
  GAME_EVENT_TYPE_ACTOR_ENTER_SEAT: 'Entered seat',
  GAME_EVENT_TYPE_ACTOR_LEAVE_SEAT: 'Left seat',
  GAME_EVENT_TYPE_ACTOR_RESPAWN: 'Respawned',
  GAME_EVENT_TYPE_ACTOR_DOWNED: 'Downed',
};

export function libelleInterface(type: string): string {
  return EVENEMENTS[type] ?? `Event ${type.replace(/^GAME_EVENT_TYPE_/, '')}`;
}

export interface ContratRendu {
  titre: string;
  ligne: string;
  faits: number;
  total: number;
  reste: string | null;
  vide: boolean;
}

/** Temps restant en « 1:05:09 » ou « 4:07 » ; `null` sans limite ; « 0:00 » une fois dépassé. */
export function tempsRestant(finUnixMs: number | null, maintenantMs: number): string | null {
  if (finUnixMs === null) return null;
  const s = Math.max(0, Math.ceil((finUnixMs - maintenantMs) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function rendreContrat(c: ContratAffiche | null, maintenantMs: number): ContratRendu {
  if (!c) return { titre: '', ligne: 'No tracked contract', faits: 0, total: 0, reste: null, vide: true };
  if (!c.details) return { titre: `Contract`, ligne: 'Waiting for details…', faits: 0, total: 0, reste: null, vide: true };
  const d = c.details;
  return {
    titre: d.titre || 'Contract',
    ligne: d.objectif ?? (d.objectifsTotal > 0 && d.objectifsFaits >= d.objectifsTotal ? 'All objectives done' : 'In progress'),
    faits: d.objectifsFaits,
    total: d.objectifsTotal,
    reste: tempsRestant(d.finUnixMs, maintenantMs),
    vide: false,
  };
}

/** Statut d'une demande d'action, en un mot pour l'écran. Un statut inconnu s'affiche tel quel. */
const STATUTS: Record<string, string> = {
  OK: 'OK',
  UNKNOWN_ACTION: 'Unknown action',
  MAP_INACTIVE: 'Not now',
  RATE_LIMITED: 'Too fast',
  FAILED: 'Failed',
  HOLD_NOT_ALLOWED: 'No hold',
  FILTERED: 'Blocked by game',
  UNSPECIFIED: 'No answer',
  HORS_LIGNE: 'Game offline',
  INCONNUE: 'Unavailable',
  EXCLUE: 'Excluded',
  FREINEE: 'Too fast',
  EN_COURS: 'Busy',
  MAINTIEN_INTERDIT: 'No hold',
  ERREUR: 'Error',
  SANS_REPONSE: 'No answer',
  PAS_DE_FOCUS: 'Game not focused',
  CLAVIER_INDISPONIBLE: 'No keyboard',
  NON_CONFIGURE: 'No shortcut',
  TOUCHE_REFUSEE: 'Key refused',
};

/** La légende d'un bouton à raccourci : la combinaison, comme sur un clavier. */
export function legendeRaccourci(texte: string): string {
  return texte
    .split('+')
    .map((n) => n.replace(/^np_/, 'num ').toUpperCase())
    .join('+');
}

export function libelleStatut(statut: string): string {
  return STATUTS[statut] ?? statut;
}

/** En dessous, un appui sur une action maintenable est un appui simple. */
export const SEUIL_MAINTIEN_MS = 400;

/** Durée de maintien à envoyer pour un appui de `dureeMs` ; undefined : appui simple. */
export function maintienPour(dureeMs: number): number | undefined {
  if (!Number.isFinite(dureeMs) || dureeMs < SEUIL_MAINTIEN_MS) return undefined;
  return Math.min(10_000, Math.round(dureeMs));
}
