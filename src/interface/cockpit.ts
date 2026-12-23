// Le cockpit dessiné de la page de vol (#52) : la télémétrie en cadrans plutôt qu'en tuiles.
// Un cadran de vitesse avec la réserve de boost, l'anneau des quatre faces de bouclier
// autour de la coque, le compas du cap, deux tubes de carburant, et une ligne de valeurs.
//
// Le dessin est construit une fois ; chaque trame ne change que des attributs et des textes
// (cockpit-maj.ts, qui touche au DOM ; ici, rien que du calcul et du texte).
// Les valeurs passent par les champs de champs.ts : mêmes lectures, mêmes seuils, et une
// valeur absente se dessine vide, jamais à zéro.

/** Le dessin, en pixels de la scène : la largeur utile du panneau large, la hauteur comptée par infos.ts. */
export const COCKPIT = { l: 752, h: 290, /** Le haut du dessin est vide : la vue commence là. */ haut: 12 } as const;

const point = (cx: number, cy: number, r: number, a: number): string =>
  `${(cx + r * Math.cos((a * Math.PI) / 180)).toFixed(1)} ${(cy + r * Math.sin((a * Math.PI) / 180)).toFixed(1)}`;

/**
 * Ce que montre chaque face du liseré. Un bouclier « bulle » (une seule face, relevé sur le F8C)
 * entoure tout le vaisseau : la face avant, seule présente, vaut pour les quatre.
 */
export function facesMontrees<T>(faces: readonly T[], absente: (f: T) => boolean): T[] {
  const avant = faces[0];
  if (avant === undefined) return [];
  const bulle = !absente(avant) && faces.slice(1).every(absente);
  return faces.map((f) => (bulle ? avant : f));
}

/** Un arc de cercle de a0 à a1 (degrés, 0 = à droite, sens horaire), parcouru dans ce sens. */
export function arc(cx: number, cy: number, r: number, a0: number, a1: number): string {
  return `M ${point(cx, cy, r, a0)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${point(cx, cy, r, a1)}`;
}

/**
 * Le haut de l'échelle du cadran de vitesse : la télémétrie ne donne pas de vitesse
 * maximale, le cadran prend donc le premier palier rond au-dessus de la plus forte
 * vitesse vue, 100 m/s au moins.
 */
export function echelleVitesse(max: number): number {
  const paliers = [100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000];
  if (!(max > 0)) return paliers[0]!;
  for (const p of paliers) if (max <= p) return p;
  return Math.ceil(max / 5000) * 5000;
}

/** Le cap en degrés entiers de 0 à 359 : un cap négatif ou de 360° y revient. */
export function capAffiche(cap: number): number {
  return ((Math.round(cap) % 360) + 360) % 360;
}

/** Un texte qui doit tenir dans le dessin : coupé avec des points de suspension. */
export function couper(texte: string, max: number): string {
  return texte.length > max ? `${texte.slice(0, max - 1).trimEnd()}…` : texte;
}

// Le cadran de vitesse : 240° ouverts vers le bas.
const V = { cx: 118, cy: 122, r: 100, a0: 150, a1: 390 };
// Le cadran de la coque (#65) : l'anneau épais est son intégrité, son pourcentage est au centre.
// Les boucliers ne sont qu'un liseré autour, quatre arcs de 76° sans chiffre, l'avant en haut :
// leur niveau est écrit une fois, sous le cadran. Un chiffre de bouclier ne se lit plus comme la coque.
const B = { cx: 356, cy: 122, r: 100, coque: 84 };
export const FACES: ReadonlyArray<{ champ: string; milieu: number }> = [
  { champ: 'bouclier_front', milieu: -90 },
  { champ: 'bouclier_right', milieu: 0 },
  { champ: 'bouclier_back', milieu: 90 },
  { champ: 'bouclier_left', milieu: 180 },
];
// Le compas : la rose tourne, le repère du haut reste.
export const C = { cx: 560, cy: 122, r: 84 };
export const TUBES: ReadonlyArray<{ champ: string; classe: string; nom: string; x: number }> = [
  { champ: 'hydrogene', classe: 'h2', nom: 'H2', x: 664 },
  { champ: 'carburant_qt', classe: 'qt', nom: 'QT', x: 710 },
];
export const TUBE = { y: 34, h: 166, l: 28 };

/** Les champs que le cockpit lit. La section de boutons.json les nomme tous : un test tient les deux listes égales. */
export const CHAMPS_COCKPIT = [
  'vitesse', 'boost_reserve', 'mode_maitre', 'coque', 'boucliers', ...FACES.map((f) => f.champ), 'cap',
  ...TUBES.map((t) => t.champ), 'altitude', 'altitude_radar', 'vitesse_verticale', 'g', 'g_max', 'qt_voyage',
] as const;

function rose(): string {
  let s = '';
  for (let a = 0; a < 360; a += 10) {
    const grand = a % 30 === 0;
    s += `<path class="${grand ? 'grand' : ''}" d="M ${point(C.cx, C.cy, C.r, a - 90)} L ${point(C.cx, C.cy, C.r - (grand ? 14 : 8), a - 90)}"/>`;
  }
  for (const [lettre, a] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const) {
    const [x, y] = point(C.cx, C.cy, C.r - 28, a - 90).split(' ').map(Number) as [number, number];
    s += `<text class="${lettre === 'N' ? 'nord' : ''}" x="${x}" y="${y + 5}" transform="rotate(${a} ${x} ${y})">${lettre}</text>`;
  }
  return s;
}

/** Le dessin vide ; majCockpit y écrit les valeurs. */
export function htmlCockpit(): string {
  const faces = FACES.map(
    (f) =>
      `<g class="face" data-c="${f.champ}"><path class="piste" d="${arc(B.cx, B.cy, B.r, f.milieu - 38, f.milieu + 38)}"/>` +
      `<path class="plein" pathLength="100" d="${arc(B.cx, B.cy, B.r, f.milieu - 38, f.milieu + 38)}"/></g>`,
  ).join('');
  const tubes = TUBES.map(
    (t) =>
      `<g class="tube ${t.classe}" data-c="${t.champ}"><text class="nom" x="${t.x + TUBE.l / 2}" y="22">${t.nom}</text>` +
      `<rect class="piste" x="${t.x}" y="${TUBE.y}" width="${TUBE.l}" height="${TUBE.h}" rx="7"/>` +
      `<rect class="plein" x="${t.x}" y="${TUBE.y}" width="${TUBE.l}" height="0" rx="7"/>` +
      `<text class="valeur" x="${t.x + TUBE.l / 2}" y="222"></text></g>`,
  ).join('');
  const chiffre = (c: string, x: number, nom: string) =>
    `<g class="chiffre" data-c="${c}"><text class="nom" x="${x}" y="262">${nom}</text><text class="valeur" x="${x}" y="284"></text></g>`;
  return `<svg class="cockpit-dessin" viewBox="0 ${COCKPIT.haut} ${COCKPIT.l} ${COCKPIT.h - COCKPIT.haut}">
<defs><linearGradient id="degrade-vitesse" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2bd4c0"/><stop offset="0.6" stop-color="#3fb8ff"/><stop offset="1" stop-color="#b78bff"/></linearGradient></defs>
<g class="vitesse">
<path class="piste" d="${arc(V.cx, V.cy, V.r, V.a0, V.a1)}"/>
<path class="plein" data-c="vitesse" pathLength="100" d="${arc(V.cx, V.cy, V.r, V.a0, V.a1)}"/>
<path class="piste fine" d="${arc(V.cx, V.cy, V.r - 17, V.a0, V.a1)}"/>
<path class="plein fine boost" data-c="boost_reserve" pathLength="100" d="${arc(V.cx, V.cy, V.r - 17, V.a0, V.a1)}"/>
<text class="nom" x="${V.cx}" y="84">SPEED</text>
<text class="grand" data-c="vitesse-texte" x="${V.cx}" y="138"></text>
<text class="unite" x="${V.cx}" y="160">M/S</text>
<text class="mode" data-c="mode_maitre" x="${V.cx}" y="196"></text>
<text class="borne" x="34" y="196">0</text><text class="borne" data-c="vitesse-max" x="202" y="196"></text>
<text class="pied boost" data-c="boost-texte" x="${V.cx}" y="236"></text>
</g>
<g class="boucliers">${faces}
<g class="coque-anneau" data-c="coque-anneau"><path class="piste" d="${arc(B.cx, B.cy, B.coque, -90, 269.9)}"/><path class="plein" pathLength="100" d="${arc(B.cx, B.cy, B.coque, -90, 269.9)}"/></g>
<path class="coque" data-c="coque" d="M356 62 L366 84 L380 96 L368 100 L364 108 L348 108 L344 100 L332 96 L346 84 Z"/>
<text class="coque-texte" data-c="coque-texte" x="${B.cx}" y="152"></text>
<text class="coque-nom" x="${B.cx}" y="172">HULL</text>
<text class="pied bouclier" data-c="boucliers-texte" x="${B.cx}" y="236"></text>
</g>
<g class="compas">
<circle class="piste" cx="${C.cx}" cy="${C.cy}" r="${C.r}"/>
<g class="rose" data-c="cap">${rose()}</g>
<path class="repere" d="M ${C.cx} ${C.cy - C.r + 4} l -8 -16 h 16 Z"/>
<text class="grand" data-c="cap-texte" x="${C.cx}" y="136"></text>
<text class="pied" x="${C.cx}" y="236">HEADING</text>
</g>
${tubes}
<text class="pied" x="${TUBES[0]!.x + 37}" y="236">FUEL</text>
<path class="trait" d="M0 246 H${COCKPIT.l}"/>
${chiffre('altitude', 8, 'ALTITUDE')}${chiffre('altitude_radar', 138, 'RADAR ALT')}${chiffre('vitesse_verticale', 268, 'VERT SPEED')}${chiffre('g', 398, 'G · PEAK')}
<g class="chiffre quantum" data-c="qt_voyage"><text class="nom" x="512" y="262">QUANTUM</text><text class="valeur" x="512" y="284"></text><text class="detail" x="${COCKPIT.l - 4}" y="262"></text></g>
</svg>`;
}
