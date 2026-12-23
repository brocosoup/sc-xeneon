// État d'un voyant depuis une trame. Affichage seulement : un voyant qui change
// ne déclenche jamais d'action (Developer Terms, section 4).
//
// Les trames sont décodées avec `defaults: false` : en proto3, un booléen faux ou une
// énumération à 0 ne passent pas sur le fil et arrivent absents. D'où la règle :
// - un parent absent → `null` (pas de voyant : on ne sait pas, ou pas de véhicule) ;
// - le parent présent, la feuille absente → la valeur par défaut du type.

import type { Voyant } from './boutons';

/** true : allumé ; false : éteint ; null : sans objet (système absent, pas de donnée). */
export type EtatVoyant = boolean | null;

function lire(trame: unknown, chemin: string): { parentPresent: boolean; valeur: unknown } {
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

export function etatVoyant(trame: unknown, v: Voyant): EtatVoyant {
  const { parentPresent, valeur } = lire(trame, v.chemin);
  if (!parentPresent) return null;
  let allume: boolean | null;
  switch (v.type) {
    case 'booleen':
      allume = valeur === true;
      break;
    case 'disponibilite': {
      if (typeof valeur !== 'object' || valeur === null) return null;
      // `enabled` faux ne veut pas dire « système absent » (#62) : le jeu envoie `{}` pour un
      // réglage que le pilote a coupé (Cruise, mesuré le 2026-12-23), à l'inverse de ce que dit
      // le .proto. Seul `active` allume ; le message absent, plus haut, reste sans voyant.
      allume = (valeur as { active?: boolean }).active === true;
      break;
    }
    case 'deploiement':
      // Champ `optional` : absent, le véhicule n'a pas ce composant.
      if (valeur === undefined) return null;
      if (typeof valeur !== 'string') return null; // valeur inconnue d'une version future
      allume = valeur.endsWith('_DEPLOYED');
      break;
    case 'egal':
      // Absent du fil : l'énumération vaut 0, son « _UNSPECIFIED ». `inverse` s'applique aussi.
      allume = valeur === undefined ? v.valeur?.endsWith('_UNSPECIFIED') === true : valeur === v.valeur;
      break;
  }
  return v.inverse ? !allume : allume;
}

/**
 * Un groupe à condition (#54) se montre-t-il ? Sans donnée (pas de véhicule), la condition
 * est fausse, et `inverse` la rend vraie : de deux groupes qui se partagent une place sur
 * la même condition, l'un droit et l'autre inversé, un seul est toujours à l'écran.
 */
export function groupeMontre(trame: unknown, visible: Voyant | undefined): boolean {
  if (!visible) return true;
  const e = etatVoyant(trame, visible);
  return e === null ? visible.inverse === true : e;
}
