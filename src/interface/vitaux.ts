// Les constantes vitales dessinées de la page à pied (#58), dans le panneau étroit : un
// anneau de santé doublé de l'oxygène du sang, deux tubes pour la faim et la soif, et quatre
// valeurs. Même règle que le cockpit (#52) : le dessin est construit une fois, vitaux-maj.ts
// n'y change que des attributs et des textes, et une valeur absente se dessine vide.

import { arc } from './cockpit';

/** Le dessin, en pixels de la scène : la largeur utile du panneau étroit, la hauteur comptée par infos.ts. */
export const VITAUX = { l: 502, h: 190 } as const;

// L'anneau : 270° ouverts vers le bas.
export const ANNEAU = { cx: 92, cy: 92, r: 78, a0: 135, a1: 405 };
export const TUBES_VITAUX: ReadonlyArray<{ champ: string; classe: string; nom: string; x: number }> = [
  { champ: 'faim', classe: 'faim', nom: 'FOOD', x: 206 },
  { champ: 'soif', classe: 'soif', nom: 'WATER', x: 262 },
];
export const TUBE_VITAUX = { y: 30, h: 122, l: 30 };
export const CHIFFRES_VITAUX: ReadonlyArray<{ champ: string; nom: string; x: number; y: number }> = [
  { champ: 'temperature_corps', nom: 'BODY TEMP', x: 326, y: 44 },
  { champ: 'intoxication', nom: 'INTOX', x: 414, y: 44 },
  { champ: 'gravite', nom: 'GRAVITY', x: 326, y: 118 },
  { champ: 'pression', nom: 'PRESSURE', x: 414, y: 118 },
];

/** Les champs que le dessin lit. La section de boutons.json les nomme tous : un test tient les deux listes égales. */
export const CHAMPS_VITAUX = ['sante', 'oxygene', ...TUBES_VITAUX.map((t) => t.champ), ...CHIFFRES_VITAUX.map((c) => c.champ)] as const;

/** Le dessin vide ; majVitaux y écrit les valeurs. */
export function htmlVitaux(): string {
  const A = ANNEAU;
  const tubes = TUBES_VITAUX.map(
    (t) =>
      `<g class="tube ${t.classe}" data-c="${t.champ}"><text class="nom" x="${t.x + TUBE_VITAUX.l / 2}" y="20">${t.nom}</text>` +
      `<rect class="piste" x="${t.x}" y="${TUBE_VITAUX.y}" width="${TUBE_VITAUX.l}" height="${TUBE_VITAUX.h}" rx="7"/>` +
      `<rect class="plein" x="${t.x}" y="${TUBE_VITAUX.y}" width="${TUBE_VITAUX.l}" height="0" rx="7"/>` +
      `<text class="valeur" x="${t.x + TUBE_VITAUX.l / 2}" y="172"></text></g>`,
  ).join('');
  const chiffres = CHIFFRES_VITAUX.map(
    (c) => `<g class="chiffre" data-c="${c.champ}"><text class="nom" x="${c.x}" y="${c.y}">${c.nom}</text><text class="valeur" x="${c.x}" y="${c.y + 28}"></text></g>`,
  ).join('');
  return `<svg class="cockpit-dessin vitaux-dessin" viewBox="0 0 ${VITAUX.l} ${VITAUX.h}">
<g class="sante" data-c="sante">
<path class="piste" d="${arc(A.cx, A.cy, A.r, A.a0, A.a1)}"/>
<path class="plein" pathLength="100" d="${arc(A.cx, A.cy, A.r, A.a0, A.a1)}"/>
<text class="nom" x="${A.cx}" y="62">HEALTH</text>
<text class="grand" x="${A.cx}" y="112"></text>
</g>
<g class="oxygene" data-c="oxygene">
<path class="piste fine" d="${arc(A.cx, A.cy, A.r - 16, A.a0, A.a1)}"/>
<path class="plein fine" pathLength="100" d="${arc(A.cx, A.cy, A.r - 16, A.a0, A.a1)}"/>
<text class="pied" x="${A.cx}" y="180"></text>
</g>
${tubes}
<path class="trait" d="M316 16 V174"/>
${chiffres}
</svg>`;
}
