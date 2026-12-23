// Les constantes vitales de la page à pied (#58), côté DOM : écrit une trame dans le dessin
// de vitaux.ts. Les valeurs passent par les champs de champs.ts : mêmes lectures, mêmes
// seuils, et une valeur absente se dessine vide, jamais à zéro.

import { CHAMPS_PAR_ID, formater, lireChamp, type Affichage } from '../commun/champs';
import { CHIFFRES_VITAUX, TUBE_VITAUX, TUBES_VITAUX } from './vitaux';

/** Écrit une trame dans le dessin. `racine` : l'élément qui contient le SVG de htmlVitaux. */
export function majVitaux(racine: Element, donnees: unknown): void {
  const lire = (id: string): Affichage => {
    const c = CHAMPS_PAR_ID.get(id);
    return c ? formater(c, lireChamp(donnees, c)) : { texte: '—', unite: '', niveau: 'absent' };
  };
  const el = (c: string) => racine.querySelector<SVGElement>(`[data-c="${c}"]`);
  const avecUnite = (a: Affichage) => (a.unite && a.niveau !== 'absent' ? `${a.texte} ${a.unite}` : a.texte);
  // Par le style : la feuille de style pose « 0 100 » et l'emporte sur un attribut. À zéro, l'arc
  // se cache : un trait nul à bout rond se dessinerait comme un point.
  const remplir = (e: Element | null | undefined, part: number | undefined) => {
    if (!e) return;
    const p = Math.min(1, Math.max(0, part ?? 0));
    (e as SVGElement).style.strokeDasharray = `${(100 * p).toFixed(1)} 100`;
    (e as SVGElement).style.visibility = p > 0 ? 'visible' : 'hidden';
  };

  const sante = lire('sante');
  const s = el('sante');
  if (s) {
    s.setAttribute('data-niveau', sante.niveau);
    remplir(s.querySelector('.plein'), sante.barre);
    s.querySelector('.grand')!.textContent = sante.texte;
  }
  const o2 = lire('oxygene');
  const o = el('oxygene');
  if (o) {
    o.setAttribute('data-niveau', o2.niveau);
    remplir(o.querySelector('.plein'), o2.barre);
    o.querySelector('.pied')!.textContent = `O2 ${avecUnite(o2)}`;
  }
  for (const t of TUBES_VITAUX) {
    const a = lire(t.champ);
    const g = el(t.champ);
    if (!g) continue;
    g.setAttribute('data-niveau', a.niveau);
    const h = TUBE_VITAUX.h * Math.min(1, Math.max(0, a.barre ?? 0));
    const plein = g.querySelector('.plein');
    plein?.setAttribute('y', (TUBE_VITAUX.y + TUBE_VITAUX.h - h).toFixed(1));
    plein?.setAttribute('height', h.toFixed(1));
    g.querySelector('.valeur')!.textContent = avecUnite(a);
  }
  for (const c of CHIFFRES_VITAUX) {
    const a = lire(c.champ);
    const g = el(c.champ);
    if (!g) continue;
    g.setAttribute('data-niveau', a.niveau);
    g.querySelector('.valeur')!.textContent = avecUnite(a);
  }
}
