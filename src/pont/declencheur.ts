// Ce qui décide si une demande d'action part vers le jeu.
//
// Developer Terms, section 4, et l'énoncé : une action ne part que sur un appui du
// joueur, une par appui, jamais en boucle ni sur minuterie. Le pont n'en relance
// aucune, même refusée. Les freins ci-dessous s'ajoutent à celui du jeu (même action
// à moins de 200 ms : RATE_LIMITED) pour qu'un double appui ou un doigt qui rebondit
// ne parte pas deux fois.

import { ACTIONS_A_CONFIRMER, CONFIRMATION_MS } from '../commun/boutons';
import type { ActionDisponible, StatutAction } from '../commun/protocole';

/** La clé d'un raccourci dans les freins : aucun nom d'action du jeu ne commence par « ⌨ ». */
export function cleRaccourci(texte: string): string {
  return `⌨${texte}`;
}

/** Le jeu plafonne le maintien à 10 s (api.proto, TriggerGameActionRequest.hold_ms). */
export const MAINTIEN_MAX_MS = 10_000;

export interface OptionsDeclencheur {
  /** Même action refusée si la précédente est partie il y a moins que ce délai. */
  ecartMemeActionMs?: number;
  /** Au plus ce nombre d'actions, toutes confondues, sur une seconde glissante. */
  maxParSeconde?: number;
  /** Actions jamais envoyées (config `actionsExclues`). */
  exclues?: Iterable<string>;
  maintenant?: () => number;
}

/** `jeton` : à rendre à `terminer`, pour qu'une réponse tardive ne libère pas un appel plus récent. */
export type Decision = { part: true; holdMs: number | undefined; jeton: number } | { part: false; statut: StatutAction };

export class Declencheur {
  private readonly ecart: number;
  private readonly max: number;
  private readonly maintenant: () => number;
  private readonly exclues: ReadonlySet<string>;
  private readonly dernierEnvoi = new Map<string, number>();
  /** Action → jeton de l'appel en attente. */
  private readonly enCours = new Map<string, number>();
  private prochainJeton = 1;
  private envois: number[] = [];

  constructor(o: OptionsDeclencheur = {}) {
    this.ecart = o.ecartMemeActionMs ?? 400;
    this.max = o.maxParSeconde ?? 4;
    this.maintenant = o.maintenant ?? Date.now;
    this.exclues = new Set(o.exclues ?? []);
  }

  /**
   * Une demande part-elle ? Si oui, elle est comptée et l'action est verrouillée
   * jusqu'à `terminer`.
   */
  decider(
    action: string,
    holdMs: number | undefined,
    liste: ActionDisponible[] | null,
    enLigne: boolean,
    /** Durée de l'appui mesurée par le pont ; undefined : pas de début d'appui reçu. */
    appuiMs?: number,
  ): Decision {
    if (!enLigne || liste === null) return { part: false, statut: 'HORS_LIGNE' };
    if (this.exclues.has(action)) return { part: false, statut: 'EXCLUE' };
    const connue = liste.find((a) => a.action_name === action);
    if (!connue) return { part: false, statut: 'INCONNUE' };
    if (ACTIONS_A_CONFIRMER.has(action) && !(typeof appuiMs === 'number' && appuiMs >= CONFIRMATION_MS)) {
      return { part: false, statut: 'A_CONFIRMER' };
    }

    let maintien: number | undefined;
    if (holdMs !== undefined && Number.isFinite(holdMs) && holdMs > 0) {
      if (!connue.holdable) return { part: false, statut: 'MAINTIEN_INTERDIT' };
      maintien = Math.min(MAINTIEN_MAX_MS, Math.round(holdMs));
    }

    return this.freiner(action, maintien);
  }

  /**
   * Un raccourci clavier part-il ? Mêmes freins que les actions, et comptés avec elles :
   * quatre envois par seconde au plus, toutes sortes confondues. À rendre à `terminer`
   * sous la clé `cleRaccourci(texte)`.
   */
  deciderRaccourci(texte: string): Decision {
    return this.freiner(cleRaccourci(texte), undefined);
  }

  private freiner(cle: string, maintien: number | undefined): Decision {
    if (this.enCours.has(cle)) return { part: false, statut: 'EN_COURS' };
    const t = this.maintenant();
    const precedent = this.dernierEnvoi.get(cle);
    if (precedent !== undefined && t - precedent < this.ecart) return { part: false, statut: 'FREINEE' };
    this.envois = this.envois.filter((x) => t - x < 1000);
    if (this.envois.length >= this.max) return { part: false, statut: 'FREINEE' };

    this.envois.push(t);
    this.dernierEnvoi.set(cle, t);
    const jeton = this.prochainJeton++;
    this.enCours.set(cle, jeton);
    return { part: true, holdMs: maintien, jeton };
  }

  /** La réponse du jeu est arrivée (ou l'appel a échoué) : l'action est déverrouillée. */
  terminer(action: string, jeton: number): void {
    if (this.enCours.get(action) === jeton) this.enCours.delete(action);
  }

  /** Jeu parti : plus rien n'est en attente. */
  vider(): void {
    this.enCours.clear();
  }
}
