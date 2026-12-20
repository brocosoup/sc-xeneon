// Attente progressive entre deux tentatives de connexion.
//
// Mêmes valeurs que le client de référence du SDK (crate sc-telemetry-client,
// backoff.rs) : 1 s, doublée à chaque échec, plafonnée à 30 s, ±20 % d'aléa pour
// que plusieurs clients ne frappent pas le jeu au même instant.

export class Attente {
  private essai = 0;

  constructor(
    private readonly minMs: number,
    private readonly maxMs: number,
    private readonly alea: () => number = Math.random,
    private readonly ecart = 0.2,
  ) {}

  /** Délai avant la prochaine tentative ; avance le compteur. */
  suivante(): number {
    const base = Math.min(this.maxMs, this.minMs * 2 ** this.essai);
    if (base < this.maxMs) this.essai += 1;
    const facteur = 1 - this.ecart + 2 * this.ecart * this.alea();
    return Math.round(base * facteur);
  }

  /** Une session a vécu : la prochaine coupure repart du délai minimal. */
  reinitialiser(): void {
    this.essai = 0;
  }
}
