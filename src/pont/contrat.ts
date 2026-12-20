// Le contrat suivi.
//
// types.proto, ActorContract.details : « Sent once per revision to each client, in
// the first frame of that revision or shortly after. Otherwise unset: keep the last
// details received. » On garde donc les derniers détails jusqu'au changement de
// révision ; une révision nouvelle sans détails laisse les anciens, marqués « en attente ».

import type { ActorContract__Output } from '../genere/sc/game/telemetry/v1/ActorContract';
import type { ContratAffiche } from '../commun/messages';

export class VerrouContrat {
  private revision: number | undefined;
  private details: ContratAffiche['details'] | undefined;
  private revisionDesDetails: number | undefined;

  /** À appeler à chaque trame qui porte une partie actor. */
  appliquer(suivi: ActorContract__Output | undefined): ContratAffiche | null {
    const revision = suivi?.revision ?? 0;
    // Révision 0 ou absence : plus aucun contrat suivi.
    if (!suivi || revision === 0) {
      this.vider();
      return null;
    }
    this.revision = revision;
    const d = suivi.details;
    if (d) {
      this.details = {
        titre: d.title ?? '',
        donneur: d.giver_name ?? '',
        objectif: d.current_objective?.text ?? null,
        objectifsFaits: d.objectives_completed ?? 0,
        objectifsTotal: d.objectives_total ?? 0,
        finUnixMs: d.ends_at_unix_ms !== undefined ? Number(d.ends_at_unix_ms) : null,
      };
      this.revisionDesDetails = revision;
    }
    return this.courant();
  }

  courant(): ContratAffiche | null {
    if (this.revision === undefined) return null;
    return {
      revision: this.revision,
      details: this.details ?? null,
      enAttente: this.revisionDesDetails !== this.revision,
    };
  }

  /** Nouvelle session : le jeu renverra les détails à ce client. */
  vider(): void {
    this.revision = undefined;
    this.details = undefined;
    this.revisionDesDetails = undefined;
  }
}
