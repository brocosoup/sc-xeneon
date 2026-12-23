// Le cockpit de la page de vol (#52), côté DOM : écrit une trame dans le dessin de cockpit.ts.
// Les valeurs passent par les champs de champs.ts : mêmes lectures, mêmes seuils, et une
// valeur absente se dessine vide, jamais à zéro.

import { CHAMPS_PAR_ID, formater, lireChamp, type Affichage } from '../commun/champs';
import { C, capAffiche, couper, echelleVitesse, FACES, TUBE, TUBES } from './cockpit';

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
  // À zéro ou sans valeur, l'arc se cache : un trait nul à bout rond se dessinerait comme un point.
  const remplir = (e: Element | null, part: number | undefined) => {
    if (!e) return;
    const p = Math.min(1, Math.max(0, part ?? 0));
    (e as SVGElement).style.strokeDasharray = `${(100 * p).toFixed(1)} 100`;
    (e as SVGElement).style.visibility = p > 0 ? 'visible' : 'hidden';
  };
  const avecUnite = (a: Affichage) => (a.unite && a.niveau !== 'absent' ? `${a.texte} ${a.unite}` : a.texte);

  const vitesse = lire('vitesse');
  const v = vitesse.nombre;
  // Sans vitesse (à pied, jeu fermé, autre vaisseau à venir), l'échelle repart de zéro.
  vitesseHaute = v === undefined ? 0 : Math.max(v, vitesseHaute * 0.9995);
  const haut = echelleVitesse(vitesseHaute);
  remplir(el('vitesse'), v === undefined ? 0 : v / haut);
  ecrire('vitesse-texte', vitesse.texte);
  ecrire('vitesse-max', String(haut));
  const boost = lire('boost_reserve');
  remplir(el('boost_reserve'), boost.barre);
  el('boost_reserve')?.setAttribute('data-niveau', boost.niveau);
  ecrire('boost-texte', `BOOST ${avecUnite(boost)}`);
  const mode = lire('mode_maitre');
  ecrire('mode_maitre', mode.niveau === 'absent' ? '' : mode.texte);
  el('mode_maitre')?.setAttribute('data-mode', mode.texte);

  const faces = FACES.map((f) => lire(f.champ));
  // Un bouclier « bulle » (une seule face, relevé sur le F8C) entoure tout le vaisseau :
  // le liseré entier le montre.
  const bulle = faces[0]!.niveau !== 'absent' && faces.slice(1).every((a) => a.niveau === 'absent');
  FACES.forEach((f, i) => {
    const a = bulle ? faces[0]! : faces[i]!;
    const g = el(f.champ);
    if (!g) return;
    g.setAttribute('data-niveau', a.niveau);
    remplir(g.querySelector('.plein'), a.barre);
  });
  const boucliers = lire('boucliers');
  el('boucliers-texte')?.setAttribute('data-niveau', boucliers.niveau);
  ecrire('boucliers-texte', `SHIELDS ${avecUnite(boucliers)}`);
  const coque = lire('coque');
  el('coque')?.setAttribute('data-niveau', coque.niveau);
  el('coque-texte')?.setAttribute('data-niveau', coque.niveau);
  el('coque-anneau')?.setAttribute('data-niveau', coque.niveau);
  remplir(el('coque-anneau')?.querySelector('.plein') ?? null, coque.barre);
  ecrire('coque-texte', avecUnite(coque));

  const cap = lire('cap');
  el('cap')?.setAttribute('transform', `rotate(${(-(cap.nombre ?? 0)).toFixed(1)} ${C.cx} ${C.cy})`);
  // Sans cap, la rose s'efface : nord en haut, elle se lirait comme un cap de 0°.
  el('cap')?.setAttribute('data-niveau', cap.nombre === undefined ? 'absent' : 'normal');
  ecrire('cap-texte', cap.nombre === undefined ? '—' : `${String(capAffiche(cap.nombre)).padStart(3, '0')}°`);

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
    q.querySelector('.detail')!.textContent = couper(qt.detail ?? '', 22);
  }
}
