// Les touches choisies par le joueur (#84). Partagé par le pont et l'interface : aucun import
// Node ici.
//
// Un bouton à raccourci nomme l'action du jeu que sa touche déclenche (`touche` dans
// boutons.json). C'est la clé du choix du joueur : elle ne bouge pas quand un bouton change de
// place, et le même choix vaut sur toutes les pages.

import { tousLesBoutons, type Bouton, type ConfigBoutons } from './boutons';
import { analyserRaccourci } from './raccourcis';

/** Nom d'action du jeu → raccourci normalisé. */
export type Touches = Record<string, string>;

/** Des combinaisons de Windows : elles fermeraient le jeu ou en sortiraient, à la place du bouton. */
const RESERVEES: ReadonlySet<string> = new Set(['f4', 'tab', 'escape', 'space']);

/** Le raccourci normalisé si ce bouton peut le prendre, ou la raison du refus (à l'écran, en anglais). */
export function verifierTouche(brut: unknown, bouton: Pick<Bouton, 'maintien_ms'>): { texte: string } | { erreur: string } {
  const r = analyserRaccourci(brut);
  if ('erreur' in r) return { erreur: 'Not a valid key' };
  const derniere = r.touches.at(-1)!;
  const mods = r.touches.slice(0, -1).map((t) => t.nom.slice(1));
  if ((mods.includes('alt') && RESERVEES.has(derniere.nom)) || (mods.includes('ctrl') && derniere.nom === 'escape')) return { erreur: 'Reserved by Windows' };
  if (bouton.maintien_ms !== undefined && derniere.molette) return { erreur: 'This one is held: not the wheel' };
  return { texte: r.texte };
}

/** Les boutons dont la touche se règle, un par action du jeu, dans l'ordre des pages. */
export function boutonsReglables(c: ConfigBoutons): Bouton[] {
  const vus = new Map<string, Bouton>();
  for (const { bouton } of tousLesBoutons(c)) if (bouton.touche && !vus.has(bouton.touche)) vus.set(bouton.touche, bouton);
  return [...vus.values()];
}

/**
 * Pose les touches du joueur sur une configuration déjà validée, en place. Une entrée
 * inconnue ou refusée est laissée de côté : la touche livrée reste. `raccourci_livre` garde
 * celle-ci pour la rendre. Rend un avertissement par entrée refusée.
 */
export function appliquerTouches(c: ConfigBoutons, touches: Touches): string[] {
  const refusees = new Set<string>();
  // Un groupe partagé se valide une fois par page : ses boutons sont des objets distincts.
  for (const { bouton } of tousLesBoutons(c)) {
    if (!bouton.touche || !Object.hasOwn(touches, bouton.touche)) continue;
    const r = verifierTouche(touches[bouton.touche], bouton);
    if ('erreur' in r) refusees.add(`touche du joueur ignorée pour ${bouton.touche} : ${r.erreur}`);
    if ('erreur' in r || r.texte === bouton.raccourci) continue;
    bouton.raccourci_livre = bouton.raccourci ?? '';
    bouton.raccourci = r.texte;
  }
  return [...refusees];
}
