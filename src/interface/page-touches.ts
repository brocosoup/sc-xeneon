// La page des touches (#84) : la liste des boutons qui tapent une touche, puis le choix de
// l'une d'elles. Sans DOM : du HTML et l'état de la saisie, testables seuls.
//
// Le choix se fait au doigt, sur une grille de touches, et non en tapant la combinaison : la
// fenêtre ne prend jamais le focus au jeu, donc aucun clavier ne lui parvient.

import type { Bouton } from '../commun/boutons';
import { MODIFICATEURS, NOMS_DE_TOUCHES } from '../commun/raccourcis';
import { verifierTouche } from '../commun/touches';
import { legendeRaccourci } from './logique';

export interface SaisieTouche {
  /** L'action du jeu dont on choisit la touche. */
  touche: string;
  modificateurs: string[];
  cle: string | null;
  message?: string;
}

export function commencerSaisie(b: Bouton): SaisieTouche {
  const noms = b.raccourci ? b.raccourci.split('+') : [];
  const cle = noms.at(-1) ?? null;
  return { touche: b.touche!, modificateurs: noms.slice(0, -1), cle };
}

/** Un appui sur une touche de la grille : un modificateur bascule, une autre touche remplace la précédente. */
export function toucherCle(s: SaisieTouche, nom: string): SaisieTouche {
  if (!MODIFICATEURS.has(nom)) return { ...s, cle: s.cle === nom ? null : nom, message: undefined };
  // Un modificateur seul était la touche elle-même : il repart de zéro.
  const cle = s.cle && MODIFICATEURS.has(s.cle) ? null : s.cle;
  const garde = s.modificateurs.filter((m) => m !== nom);
  if (garde.length === s.modificateurs.length && garde.length < 3) garde.push(nom);
  return { ...s, cle, modificateurs: garde, message: undefined };
}

/** La combinaison saisie, ou null tant qu'il n'y a pas de touche. */
export function combinaison(s: SaisieTouche): string | null {
  return s.cle === null ? null : [...s.modificateurs, s.cle].join('+');
}

const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const montrer = (r: string | undefined) => (r ? legendeRaccourci(r) : 'No key');

export function htmlListeTouches(boutons: readonly Bouton[], icone: (nom?: string) => string): string {
  return `<h2>Keys<span class="pages"><button class="retour" data-geste="fermer">Back</button></span></h2><div class="grille-actions">${boutons
    .map((b) => {
      const change = b.raccourci_livre !== undefined;
      return `<button class="btn touche${change ? ' changee' : ''}${b.raccourci ? '' : ' vide'}" data-touche="${echapper(b.touche!)}">${icone(b.icone)}<span>${echapper(b.libelle)}</span><b>${echapper(montrer(b.raccourci))}</b></button>`;
    })
    .join('')}</div>`;
}

const CLES = NOMS_DE_TOUCHES.filter((n) => !MODIFICATEURS.has(n));

export function htmlGrilleCles(s: SaisieTouche): string {
  return `<h2>Pick a key</h2><div class="cles">${CLES.map(
    (n) => `<button class="cle${s.cle === n ? ' choisie' : ''}" data-cle="${n}">${echapper(legendeRaccourci(n).replace('MWHEEL_', 'wheel '))}</button>`,
  ).join('')}</div>`;
}

/** Le panneau : une phrase pour la liste, ou le bouton en cours, ses modificateurs et Save. */
export function htmlPanneauTouches(s: SaisieTouche | null, b: Bouton | undefined, modifiable: boolean): string {
  if (!s || !b) {
    const texte = modifiable
      ? 'Tap a button, then pick the key it has in the game. Saved keys survive updates.'
      : 'Keys are changed on the game PC: open Settings there and start “This PC”.';
    return `<div class="vide-titre">Keys sent to the game</div><div class="vide-texte">${texte}</div>`;
  }
  const c = combinaison(s);
  const refus = c === null ? undefined : verifierTouche(c, b);
  const message = s.message ?? (refus && 'erreur' in refus ? refus.erreur : '');
  const inchange = c === (b.raccourci ?? null);
  const pret = refus !== undefined && 'texte' in refus && !inchange;
  const livree = b.raccourci_livre;
  const mods = [...MODIFICATEURS].map((m) => `<button class="cle${s.modificateurs.includes(m) ? ' choisie' : ''}" data-cle="${m}">${legendeRaccourci(m)}</button>`).join('');
  return `<div class="saisie"><div class="vide-titre">${echapper(b.libelle)}</div><div class="nom-jeu">${echapper(b.touche!)}</div>
<div class="combinaison">${echapper(c ? legendeRaccourci(c) : [...s.modificateurs.map(legendeRaccourci), '…'].join('+'))}</div><div class="message">${echapper(message)}</div>
<div class="modificateurs">${mods}</div>
<div class="gestes"><button data-geste="annuler">Cancel</button><button data-geste="defaut"${livree === undefined ? ' disabled' : ''}>Default${livree === undefined ? '' : ` · ${echapper(montrer(livree))}`}</button><button class="principal" data-geste="enregistrer"${pret ? '' : ' disabled'}>Save</button></div>
<div class="vide-texte">Keys are named by their place on a US keyboard.</div></div>`;
}
