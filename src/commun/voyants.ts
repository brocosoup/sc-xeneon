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
      const a = valeur as { enabled?: boolean; active?: boolean };
      if (a.enabled !== true) return null; // système non installé : pas de voyant
      allume = a.active === true;
      break;
    }
    case 'deploiement':
      // Champ `optional` : absent, le véhicule n'a pas ce composant.
      if (valeur === undefined) return null;
      if (typeof valeur !== 'string') return null; // valeur inconnue d'une version future
      allume = valeur.endsWith('_DEPLOYED');
      break;
    case 'egal':
      if (valeur === undefined) return v.valeur?.endsWith('_UNSPECIFIED') ? true : false;
      allume = valeur === v.valeur;
      break;
  }
  return v.inverse ? !allume : allume;
}
