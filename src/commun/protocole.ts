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
      synthese: Synthese;
      journal: EvenementJeu[];
      actions: EtatActions;
      voyants: Record<string, EtatVoyant>;
    }
  | { type: 'synthese'; synthese: Synthese }
  | { type: 'evenements'; evenements: EvenementJeu[] }
  | { type: 'actions'; actions: EtatActions }
  | { type: 'voyants'; voyants: Record<string, EtatVoyant> }
  | { type: 'boutons'; boutons: ConfigBoutons | null; erreursBoutons: string[] };

/** Ce que l'interface peut demander. Les déclenchements d'action viennent avec la phase « actions ». */
export type MessageInterface = { type: 'rafraichir_actions' };

/** Taille du journal gardé par le pont et rejoué à une interface qui se branche. */
export const TAILLE_JOURNAL = 50;
