// Ce que le pont sait dire, sous une forme indépendante des .proto.
// Partagé entre le pont (Node) et l'interface (navigateur) : aucun import Node ici.

export type CodeEtat =
  /** Premier essai en cours : rien n'est encore su du jeu. */
  | 'demarrage'
  /** Aucune passphrase configurée : le pont n'appelle pas le jeu. */
  | 'sans_passphrase'
  /** Rien n'écoute sur le port : jeu fermé, ou télémétrie désactivée. */
  | 'jeu_ferme'
  /** Le jeu répond UNAVAILABLE : pas encore de passphrase, ou pas prêt. */
  | 'indisponible'
  /** Appel ouvert, aucune trame reçue encore (le menu principal peut n'en envoyer aucune). */
  | 'connecte'
  /** Trames reçues sans partie actor : pas de joueur, ce n'est pas une déconnexion. */
  | 'menu'
  /** Trames reçues avec une partie actor. */
  | 'en_jeu'
  /** La séquence de l'en-tête n'avance plus. */
  | 'fige'
  /** UNAUTHENTICATED : plus aucun essai tant que la passphrase ne change pas. */
  | 'passphrase_refusee'
  /** RESOURCE_EXHAUSTED : trop d'essais ratés, le jeu refuse tout pendant ~1 s. */
  | 'trop_d_essais'
  /** Toute autre erreur ; le pont réessaie. */
  | 'erreur';

export interface EtatConnexion {
  code: CodeEtat;
  /** Explication lisible, sans aucun secret. */
  detail: string;
  /** Prochaine tentative, en ms depuis l'époque Unix, si une est prévue. */
  prochainEssaiMs: number | null;
}

export type Mode = 'a_pied' | 'vol' | 'combat' | 'minage' | 'recuperation';

export interface ContratAffiche {
  revision: number;
  /** null tant que le jeu n'a pas envoyé les détails de cette révision. */
  details: {
    titre: string;
    donneur: string;
    objectif: string | null;
    objectifsFaits: number;
    objectifsTotal: number;
    finUnixMs: number | null;
  } | null;
  /** Une révision plus récente que les détails affichés est arrivée sans eux. */
  enAttente: boolean;
}

export interface EvenementJeu {
  /** Nom de l'énumération GameEventType, tel que le jeu l'envoie. */
  type: string;
  libelle: string;
  /** Horloge du jeu (FrameHeader.game_time_unix_ms), ms depuis l'époque Unix. */
  heureJeuMs: number | null;
  sequence: string;
}

/** Ce que l'interface affiche, recalculé à chaque trame. */
export interface Synthese {
  etat: EtatConnexion;
  /** null : aucun joueur, l'interface garde le mode affiché. */
  mode: Mode | null;
  contrat: ContratAffiche | null;
  vehicule: { nom: string; fabricant: string } | null;
  sequence: string | null;
  tramesParSeconde: number;
}
