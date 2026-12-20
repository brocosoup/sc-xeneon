// Les raccourcis clavier d'un bouton (boutons.json, `raccourci`) : leur écriture et leurs
// codes de balayage. Partagé par le pont et l'interface : aucun import Node ici.
//
// Un raccourci nomme des touches par leur position physique, avec les noms de touches
// clavier de Star Citizen (actionmaps.xml, « kb1_lalt+n ») : « lalt+n », « f1 »,
// « np_5 ». La position est celle d'un clavier QWERTY américain : sur un clavier AZERTY,
// la touche marquée A s'écrit « q ». Le pont envoie le code de balayage de cette position,
// ce que lit un jeu qui lit le clavier brut.
//
// Un raccourci est une seule combinaison : des modificateurs, puis une touche. Ni
// séquence ni répétition (Developer Terms : pas de macro).

export interface Touche {
  nom: string;
  /** Code de balayage (jeu 1). */
  code: number;
  /** Touche du bloc étendu (préfixe E0) : flèches, Inser, Suppr, Ctrl et Alt de droite… */
  etendue: boolean;
  /**
   * Un cran de molette, vers le haut (1) ou le bas (-1), à la place d'une touche (#30) :
   * le rayon tracteur à pied n'a que la molette. Un cran n'est ni un clic ni un maintien ;
   * les boutons de la souris (mouse1…) n'ont pas de nom ici, donc aucun tir possible.
   */
  molette?: 1 | -1;
}

export const MODIFICATEURS: ReadonlySet<string> = new Set(['lalt', 'ralt', 'lctrl', 'rctrl', 'lshift', 'rshift']);

/** Au plus trois modificateurs et une touche. */
export const TOUCHES_MAX = 4;

const SIMPLES: Record<string, number> = {
  escape: 0x01,
  '1': 0x02, '2': 0x03, '3': 0x04, '4': 0x05, '5': 0x06, '6': 0x07, '7': 0x08, '8': 0x09, '9': 0x0a, '0': 0x0b,
  minus: 0x0c, equals: 0x0d, backspace: 0x0e, tab: 0x0f,
  q: 0x10, w: 0x11, e: 0x12, r: 0x13, t: 0x14, y: 0x15, u: 0x16, i: 0x17, o: 0x18, p: 0x19,
  lbracket: 0x1a, rbracket: 0x1b, enter: 0x1c, lctrl: 0x1d,
  a: 0x1e, s: 0x1f, d: 0x20, f: 0x21, g: 0x22, h: 0x23, j: 0x24, k: 0x25, l: 0x26,
  semicolon: 0x27, apostrophe: 0x28, grave: 0x29, lshift: 0x2a, backslash: 0x2b,
  z: 0x2c, x: 0x2d, c: 0x2e, v: 0x2f, b: 0x30, n: 0x31, m: 0x32,
  comma: 0x33, period: 0x34, slash: 0x35, rshift: 0x36, np_multiply: 0x37, lalt: 0x38, space: 0x39, capslock: 0x3a,
  f1: 0x3b, f2: 0x3c, f3: 0x3d, f4: 0x3e, f5: 0x3f, f6: 0x40, f7: 0x41, f8: 0x42, f9: 0x43, f10: 0x44,
  scrolllock: 0x46,
  np_7: 0x47, np_8: 0x48, np_9: 0x49, np_subtract: 0x4a, np_4: 0x4b, np_5: 0x4c, np_6: 0x4d, np_add: 0x4e,
  np_1: 0x4f, np_2: 0x50, np_3: 0x51, np_0: 0x52, np_period: 0x53,
  f11: 0x57, f12: 0x58,
};

const ETENDUES: Record<string, number> = {
  np_enter: 0x1c, rctrl: 0x1d, np_divide: 0x35, ralt: 0x38,
  home: 0x47, up: 0x48, pgup: 0x49, left: 0x4b, right: 0x4d, end: 0x4f, down: 0x50, pgdn: 0x51, insert: 0x52, delete: 0x53,
};

/** Les noms de Star Citizen pour la molette (actionmaps.xml, « mwheel_up »). */
const MOLETTES: Record<string, 1 | -1> = { mwheel_up: 1, mwheel_down: -1 };

export const NOMS_DE_TOUCHES: readonly string[] = [...Object.keys(SIMPLES), ...Object.keys(ETENDUES), ...Object.keys(MOLETTES)];

export function touche(nom: string): Touche | undefined {
  if (Object.hasOwn(SIMPLES, nom)) return { nom, code: SIMPLES[nom]!, etendue: false };
  if (Object.hasOwn(ETENDUES, nom)) return { nom, code: ETENDUES[nom]!, etendue: true };
  if (Object.hasOwn(MOLETTES, nom)) return { nom, code: 0, etendue: false, molette: MOLETTES[nom]! };
  return undefined;
}

/**
 * Lit un raccourci. Rend ses touches dans l'ordre d'appui, et sa forme normalisée
 * (minuscules, sans espaces), ou l'erreur à afficher.
 */
export function analyserRaccourci(brut: unknown): { touches: Touche[]; texte: string } | { erreur: string } {
  if (typeof brut !== 'string' || brut.trim() === '') return { erreur: 'texte attendu, par exemple « lalt+n »' };
  const noms = brut.toLowerCase().replace(/\s+/g, '').split('+');
  if (noms.some((n) => n === '')) return { erreur: `« ${brut} » : une touche manque autour d'un « + »` };
  if (noms.length > TOUCHES_MAX) return { erreur: `« ${brut} » : ${TOUCHES_MAX} touches au plus` };
  const touches: Touche[] = [];
  for (const n of noms) {
    const t = touche(n);
    if (!t) return { erreur: `« ${n} » : touche inconnue (noms de touches de Star Citizen : lalt, f1, np_5, pgup…)` };
    if (touches.some((x) => x.nom === n)) return { erreur: `« ${brut} » : « ${n} » deux fois` };
    touches.push(t);
  }
  // Une combinaison : les modificateurs d'abord, une seule touche ensuite (ou un modificateur seul).
  if (noms.slice(0, -1).some((n) => !MODIFICATEURS.has(n))) {
    return { erreur: `« ${brut} » : une seule touche, après les modificateurs (lalt, ralt, lctrl, rctrl, lshift, rshift)` };
  }
  return { touches, texte: noms.join('+') };
}
