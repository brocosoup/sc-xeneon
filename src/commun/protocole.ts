// Messages échangés sur le WebSocket local entre le pont et l'interface.
// Aucun ne porte la passphrase.

import type { ConfigBoutons } from './boutons';
import type { EvenementJeu, Synthese } from './messages';
import type { EtatVoyant } from './voyants';

export interface ActionDisponible {
  action_name: string;
  category: string;
  holdable: boolean;
}

/** null : liste inconnue (jeu fermé, ou appel en échec) — distinct d'une liste vide. */
export interface EtatActions {
  liste: ActionDisponible[] | null;
  /** Explication si la liste n'a pas pu être lue. */
  erreur: string | null;
}

export type MessagePont =
  | {
      type: 'bonjour';
      simulation: boolean;
      /** null : boutons.json illisible ; `erreursBoutons` dit pourquoi. */
      boutons: ConfigBoutons | null;
      erreursBoutons: string[];
      /** Cette interface peut-elle changer les touches (#84) ? Sur le PC du jeu seulement. */
      touchesModifiables: boolean;
      synthese: Synthese;
      journal: EvenementJeu[];
      actions: EtatActions;
      voyants: Record<string, EtatVoyant>;
      donnees: Donnees | null;
    }
  | { type: 'synthese'; synthese: Synthese }
  | { type: 'evenements'; evenements: EvenementJeu[] }
  | { type: 'actions'; actions: EtatActions }
  | { type: 'voyants'; voyants: Record<string, EtatVoyant> }
  /** La dernière trame, sans en-tête ni événements ; null quand le jeu est parti. */
  | { type: 'donnees'; donnees: Donnees | null }
  | { type: 'boutons'; boutons: ConfigBoutons | null; erreursBoutons: string[] }
  /** Réponse à une demande d'action, envoyée à la seule interface qui l'a faite. */
  | { type: 'resultat_action'; demande: number; action: string; statut: StatutAction; message: string };

/**
 * Le statut d'une demande d'action :
 * - ceux du jeu (TriggerGameActionStatus, sans le préfixe) : OK, UNKNOWN_ACTION,
 *   MAP_INACTIVE, RATE_LIMITED, FAILED, HOLD_NOT_ALLOWED, FILTERED, UNSPECIFIED ;
 * - ceux du pont, quand la demande n'est pas partie : HORS_LIGNE (jeu absent ou liste
 *   inconnue), INCONNUE (absente de la liste du jeu), EXCLUE (par la configuration),
 *   A_CONFIRMER (appui trop court pour une action à confirmer), FREINEE (trop tôt),
 *   EN_COURS (la même action attend encore sa réponse), MAINTIEN_INTERDIT (maintien
 *   demandé sur une action qui ne se maintient pas), ERREUR (appel gRPC en échec) ;
 * - ceux d'un raccourci clavier : OK, PAS_DE_FOCUS (Star Citizen n'est pas la fenêtre
 *   active : rien n'est tapé), HORS_LIGNE (le même refus quand rien n'écoute non plus sur le
 *   port de télémétrie, #32), CLAVIER_INDISPONIBLE (pas de Windows, ou auxiliaire
 *   impossible à lancer), NON_CONFIGURE (ce bouton n'a pas de raccourci dans boutons.json),
 *   FREINEE, EN_COURS, ERREUR ;
 * - ceux d'un changement de touche (#84) : OK, TOUCHE_REFUSEE (mode réseau, action sans
 *   touche réglable, combinaison refusée ; `message` dit laquelle), ERREUR (fichier non écrit).
 * Une valeur inconnue d'une version future du jeu arrive telle quelle.
 */
export type StatutAction = string;

/** Ce que l'interface peut demander. */
export type MessageInterface =
  | { type: 'rafraichir_actions' }
  /** Relancer la connexion au jeu tout de suite (tuile « lien »). N'envoie rien au jeu. */
  | { type: 'reconnecter' }
  /**
   * Une action, sur un appui du joueur. `demande` est choisi par l'interface pour
   * reconnaître la réponse ; `hold_ms` (actions maintenables seulement) est la durée
   * de maintien demandée au jeu.
   */
  | { type: 'action'; action: string; demande: number; hold_ms?: number }
  /**
   * Le doigt se pose sur une action à confirmer (ACTIONS_A_CONFIRMER). Le pont note
   * l'instant ; l'« action » de même `demande` ne partira que 1,5 s plus tard au moins,
   * mesurées sur l'horloge du pont. N'envoie rien au jeu.
   */
  | { type: 'appui'; action: string; demande: number }
  /**
   * Le raccourci clavier du bouton `bouton` (identifiant de tousLesBoutons), sur un appui
   * du joueur. L'interface ne nomme pas les touches : le pont les lit dans boutons.json,
   * si bien qu'une page ne peut taper que ce que le fichier prévoit.
   */
  | { type: 'raccourci'; bouton: string; demande: number }
  /**
   * Changer la touche d'une action du jeu (#84) ; `raccourci` null rend la touche livrée. Le
   * pont l'écrit dans touches.local.json et rediffuse les boutons. Refusé en mode réseau.
   */
  | { type: 'touche'; touche: string; raccourci: string | null; demande: number };

/**
 * Les parties d'une trame (TelemetryStreamResponse) que l'écran lit par les chemins de
 * champs.ts : vehicle, weapons, actor, force_feedback, turret, game. Laissées telles que
 * proto-loader les décode : un champ absent est absent.
 */
export type Donnees = Record<string, unknown>;

/** Taille du journal gardé par le pont et rejoué à une interface qui se branche. */
export const TAILLE_JOURNAL = 50;
