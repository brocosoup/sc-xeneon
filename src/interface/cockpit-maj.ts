// Le cockpit de la page de vol (#52), côté DOM : écrit une trame dans le dessin de cockpit.ts.
// Les valeurs passent par les champs de champs.ts : mêmes lectures, mêmes seuils, et une
// valeur absente se dessine vide, jamais à zéro.

import { CHAMPS_PAR_ID, formater, lireChamp, type Affichage } from '../commun/champs';
import { C, couper, echelleVitesse, FACES, TUBE, TUBES } from './cockpit';

/** La plus forte vitesse vue, qui redescend lentement : l'échelle suit le vaisseau qu'on pilote. */
let vitesseHaute = 0;

/** Écrit une trame dans le dessin. `racine` : l'élément qui contient le SVG de htmlCockpit. */
export function majCockpit(racine: Element, donnees: unknown): void {
  const lire = (id: string): Affichage => {
    const c = CHAMPS_PAR_ID.get(id);
    return c ? formater(c, lireChamp(donnees, c)) : { texte: '—', unite: '', niveau: 'absent' };
  };
  const el = (c: string) => racine.querySelector<SVGElement>(`[data-c="${c}"]`);
  const ecrire = (c: string, texte: string) => {
    const e = el(c);
    if (e && e.textContent !== texte) e.textContent = texte;
  };
  // Par le style, pas par l'attribut : la feuille de style pose « 0 100 » et l'emporte sur un attribut de présentation.
  const remplir = (e: Element | null, part: number | undefined) => {
    if (e) (e as SVGElement).style.strokeDasharray = `${(100 * Math.min(1, Math.max(0, part ?? 0))).toFixed(1)} 100`;
  };
  const avecUnite = (a: Affichage) => (a.unite && a.niveau !== 'absent' ? `${a.texte} ${a.unite}` : a.texte);

  const vitesse = lire('vitesse');
  const v = vitesse.nombre;
  vitesseHaute = Math.max(v ?? 0, vitesseHaute * 0.9995);
  const haut = echelleVitesse(vitesseHaute);
  remplir(el('vitesse'), v === undefined ? 0 : v / haut);
  ecrire('vitesse-texte', vitesse.texte);
  ecrire('vitesse-max', String(haut));
  const boost = lire('boost_reserve');
  remplir(el('boost_reserve'), boost.barre);
  el('boost_reserve')?.setAttribute('data-niveau', boost.niveau);
  ecrire('boost-texte', `BOOST ${avecUnite(boost)}`);
  const mode = lire('mode_maitre');
  ecrire('mode_maitre', mode.niveau === 'absent' ? '' : mode.texte === 'NAVIGATION' ? 'NAV' : mode.texte);
  el('mode_maitre')?.setAttribute('data-mode', mode.texte);

  for (const f of FACES) {
    const a = lire(f.champ);
    const g = el(f.champ);
    if (!g) continue;
    g.setAttribute('data-niveau', a.niveau);
    remplir(g.querySelector('.plein'), a.barre);
    const t = g.querySelector('text');
    if (t) t.textContent = a.niveau === 'absent' ? '' : a.texte;
  }
  const coque = lire('coque');
  el('coque')?.setAttribute('data-niveau', coque.niveau);
  ecrire('coque-texte', `HULL ${avecUnite(coque)}`);

  const cap = lire('cap');
  el('cap')?.setAttribute('transform', `rotate(${(-(cap.nombre ?? 0)).toFixed(1)} ${C.cx} ${C.cy})`);
  ecrire('cap-texte', cap.niveau === 'absent' ? '—' : `${String(Math.round(cap.nombre ?? 0) % 360).padStart(3, '0')}°`);

  for (const t of TUBES) {
    const a = lire(t.champ);
    const g = el(t.champ);
    if (!g) continue;
    g.setAttribute('data-niveau', a.niveau);
    const h = TUBE.h * Math.min(1, Math.max(0, a.barre ?? 0));
    const plein = g.querySelector('.plein');
    plein?.setAttribute('y', (TUBE.y + TUBE.h - h).toFixed(1));
    plein?.setAttribute('height', h.toFixed(1));
    g.querySelector('.valeur')!.textContent = avecUnite(a);
  }

  for (const c of ['altitude', 'altitude_radar'] as const) {
    const a = lire(c);
    el(c)?.setAttribute('data-niveau', a.niveau);
    el(c)!.querySelector('.valeur')!.textContent = avecUnite(a);
  }
  const vs = lire('vitesse_verticale');
  const fleche = vs.nombre === undefined || Math.abs(vs.nombre) < 0.5 ? '' : vs.nombre > 0 ? '▲ ' : '▼ ';
  el('vitesse_verticale')?.setAttribute('data-sens', fleche.trim() === '▲' ? 'monte' : fleche ? 'descend' : '');
  el('vitesse_verticale')!.querySelector('.valeur')!.textContent = `${fleche}${avecUnite(vs)}`;
  const g = lire('g');
  const gMax = lire('g_max');
  el('g')?.setAttribute('data-niveau', g.niveau);
  el('g')!.querySelector('.valeur')!.textContent = gMax.niveau === 'absent' ? g.texte : `${g.texte} · ${gMax.texte}`;

  const qt = lire('qt_voyage');
  const q = el('qt_voyage');
  if (q) {
    q.setAttribute('data-niveau', qt.niveau);
    q.querySelector('.valeur')!.textContent = qt.unite ? `${qt.texte} · ${qt.unite}` : qt.texte;
    q.querySelector('.detail')!.textContent = couper(qt.detail ?? '', 26);
  }
}
