// La forme de la scène (#87) : la bande du Xeneon Edge, ou une tablette en paysage ou en
// portrait. Sans DOM, testable seul. Les blocs (rail, boutons, panneau) gardent leurs tailles
// d'une forme à l'autre ; seule leur place change, dans style.css.

export type Forme = 'bande' | 'paysage' | 'portrait';

export interface Scene {
  forme: Forme;
  largeur: number;
  hauteur: number;
}

/** Dès ce rapport, la bande : le Xeneon vaut 3,56 ; un téléphone couché, 2 à 2,2, n'a rien à gagner au paysage. */
const RATIO_BANDE = 2;

/**
 * Largeur fixe, hauteur selon la fenêtre : de 16:10 à 4:3 la scène remplit l'écran. Les
 * bornes gardent la place des blocs ; hors d'elles, des marges.
 */
const PAYSAGE = { largeur: 1800, min: 1010, max: 1450 };
const PORTRAIT = { largeur: 1150, min: 1500, max: 2100 };

const borner = (v: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, v)));

export function choisirScene(l: number, h: number): Scene {
  const ratio = l > 0 && h > 0 ? l / h : 2560 / 720;
  if (ratio >= RATIO_BANDE) return { forme: 'bande', largeur: 2560, hauteur: 720 };
  const [forme, t] = ratio >= 1 ? (['paysage', PAYSAGE] as const) : (['portrait', PORTRAIT] as const);
  return { forme, largeur: t.largeur, hauteur: borner(t.largeur / ratio, t.min, t.max) };
}

/** La grille « Actions » : colonnes, et rangées de 102 px (92 + 10) sous un titre de 52 px. */
export function grilleActions(s: Scene): { colonnes: number; parPage: number } {
  if (s.forme === 'bande') return { colonnes: 10, parPage: 60 };
  const colonnes = s.forme === 'paysage' ? 5 : 7;
  // La hauteur de #centre dans style.css : 25 px de marges en paysage ; en portrait, le rail et le panneau en moins.
  const h = s.hauteur - (s.forme === 'paysage' ? 50 : 830);
  return { colonnes, parPage: colonnes * Math.max(1, Math.floor((h - 52 + 10) / 102)) };
}
