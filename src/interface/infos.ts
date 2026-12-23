// Le tableau d'infos et la liste « Actions » : la logique sans DOM, testable seule.
//
// - les libellés des actions et catégories du jeu, qui n'ont pas de bouton écrit ;
// - le découpage en pages d'une catégorie trop longue pour la grille ;
// - la hauteur du tableau, dont toutes les sections tiennent ensemble à l'écran (#26),
//   et le niveau d'alerte d'une section, qui colore son titre ;
// - les traces : les valeurs récentes d'un champ, sur 10 s, 60 s ou 5 min.

import { CHAMPS_PAR_ID, formater, lireChamp, type Niveau } from '../commun/champs';
import { PREFIXE_GROUPE, type Section } from '../commun/boutons';

/** `v_ifcs_speed_limiter_up` → `IFCS speed limiter up` ; affiché en capitales par le CSS. */
export function libelleAction(nom: string): string {
  // Un nom en camelCase (« toggleEquipHelmet ») se coupe aussi : sans espace, il déborde du bouton (#32).
  const sans = nom.replace(/^v_/, '').replace(/^pc_/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  return sans
    .split('_')
    .filter(Boolean)
    .map((m) => (['ifcs', 'atc', 'hud', 'vtol', 'esp', 'qt', 'hmd', 'foip', 'ui'].includes(m.toLowerCase()) ? m.toUpperCase() : m))
    .join(' ');
}

/** `spaceship_movement` → `Movement` ; `player_emotes` → `Emotes`. */
export function libelleCategorie(nom: string): string {
  // Un groupe de boutons.json garde le titre que le joueur lui a donné.
  if (nom.startsWith(PREFIXE_GROUPE)) return nom.slice(PREFIXE_GROUPE.length);
  const sans = nom.replace(/^(spaceship|player|seat)_/, '');
  const t = (sans || nom).replace(/_/g, ' ');
  return nom === 'seat_general' ? 'Seat' : t.charAt(0).toUpperCase() + t.slice(1);
}

/** Les actions d'une page de la grille : `parPage` au plus, pages comptées depuis 0. */
export function pageActions<T>(liste: readonly T[], page: number, parPage: number): { actions: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(liste.length / parPage));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { actions: liste.slice(p * parPage, (p + 1) * parPage), page: p, pages };
}

/**
 * Le tableau de droite, en pixels de la scène (#26). Toutes les sections s'affichent
 * ensemble : la hauteur se compte, et main.ts pose ces mêmes valeurs en variables CSS.
 */
export const GEOMETRIE = {
  /** Cases d'une rangée de tuiles. */
  colonnes: 4,
  /** Voyants d'une rangée. */
  voyantsParRangee: 5,
  /** Dans le panneau large d'une page à cockpit (#52). */
  voyantsParRangeeLarge: 7,
  /** Le dessin du cockpit, sans titre de section. */
  cockpit: 278,
  /** Le dessin des constantes vitales de la page à pied (#58), sans titre de section. */
  vitaux: 190,
  /** Le titre d'une section, marge comprise. */
  teteSection: 18,
  tuile: 46,
  voyant: 22,
  /** Entre deux rangées d'une section. */
  ecart: 4,
  /** Entre deux sections. */
  ecartSections: 6,
  /** Le panneau : sa hauteur et sa marge intérieure (#cote). */
  panneau: 630,
  margePanneau: 14,
  /** La tête du panneau (ligne, Log, Actions) et l'écart qui la suit. */
  tete: 40,
  ecartTete: 10,
  /** Ce qui reste aux sections : 630 − 2 × 14 − 40 − 10 = 552 px. */
  get hauteur(): number {
    return this.panneau - 2 * this.margePanneau - this.tete - this.ecartTete;
  },
};

/**
 * Cases occupées par une tuile : une rangée pour une trace et les tuiles spéciales,
 * 2 pour un texte ou un lieu (un nom de vaisseau tient), 1 sinon.
 */
export function largeurTuile(t: Section['tuiles'][number]): number {
  if (t.trace || t.champ === 'lien' || t.champ === 'navigation') return GEOMETRIE.colonnes;
  const f = CHAMPS_PAR_ID.get(t.champ)?.format;
  return f === 'texte' || f === 'lieu' ? 2 : 1;
}

/** Une page à cockpit a un panneau large (#52) : ses voyants se rangent par sept. */
export function estLarge(sections: readonly Section[]): boolean {
  return sections.some((s) => s.style === 'cockpit');
}

/** Voyants par rangée dans le tableau fait de ces sections. */
export function voyantsParRangee(sections: readonly Section[]): number {
  return estLarge(sections) ? GEOMETRIE.voyantsParRangeeLarge : GEOMETRIE.voyantsParRangee;
}

/** Rangées d'une section ; une tuile ne se coupe pas en deux. Le cockpit n'en a pas. */
export function rangeesSection(s: Section, parRangee: number = GEOMETRIE.voyantsParRangee): number {
  if (s.style === 'ligne' || s.style === 'cockpit' || s.style === 'vitaux' || s.tuiles.length === 0) return 0;
  if (s.style === 'voyants') return Math.ceil(s.tuiles.length / parRangee);
  let rangees = 1;
  let rangee = 0;
  for (const t of s.tuiles) {
    const l = largeurTuile(t);
    if (rangee + l > GEOMETRIE.colonnes) {
      rangees += 1;
      rangee = 0;
    }
    rangee += l;
  }
  return rangees;
}

/** Hauteur d'une section ; la ligne se dessine dans la tête du panneau, elle ne compte pas. */
export function hauteurSection(s: Section, parRangee: number = GEOMETRIE.voyantsParRangee): number {
  if (s.style === 'cockpit') return GEOMETRIE.cockpit;
  if (s.style === 'vitaux') return GEOMETRIE.vitaux;
  const r = rangeesSection(s, parRangee);
  if (r === 0) return 0;
  const h = s.style === 'voyants' ? GEOMETRIE.voyant : GEOMETRIE.tuile;
  return GEOMETRIE.teteSection + r * h + (r - 1) * GEOMETRIE.ecart;
}

/** Hauteur du tableau entier : doit tenir dans GEOMETRIE.hauteur, sans défiler. */
export function hauteurTableau(sections: readonly Section[]): number {
  const n = voyantsParRangee(sections);
  const h = sections.map((s) => hauteurSection(s, n)).filter((x) => x > 0);
  return h.reduce((a, b) => a + b, 0) + Math.max(0, h.length - 1) * GEOMETRIE.ecartSections;
}

const RANG: Record<Niveau, number> = { danger: 3, alerte: 2, normal: 0, actif: 0, inactif: 0, absent: 0 };

/** Le pire niveau parmi les champs d'une section : colore son titre. */
export function niveauSection(s: Section, donnees: unknown): 'danger' | 'alerte' | 'normal' {
  let pire = 0;
  for (const t of s.tuiles) {
    const c = CHAMPS_PAR_ID.get(t.champ);
    if (!c) continue;
    pire = Math.max(pire, RANG[formater(c, lireChamp(donnees, c)).niveau]);
    if (pire === 3) break;
  }
  return pire === 3 ? 'danger' : pire === 2 ? 'alerte' : 'normal';
}

export const FENETRES_TRACE_S = [10, 60, 300] as const;
const PAS_TRACE_MS = 250;
const GARDE_TRACE_MS = 300_000;

/** Les valeurs récentes de quelques champs, un point toutes les 250 ms au plus. */
export class Traces {
  private points = new Map<string, Array<[number, number]>>();
  private dernier = new Map<string, number>();

  ajouter(champ: string, valeur: number | undefined, heureMs: number): void {
    if (valeur === undefined || !Number.isFinite(valeur)) return;
    if (heureMs - (this.dernier.get(champ) ?? -Infinity) < PAS_TRACE_MS) return;
    this.dernier.set(champ, heureMs);
    const l = this.points.get(champ) ?? [];
    l.push([heureMs, valeur]);
    while (l.length && l[0]![0] < heureMs - GARDE_TRACE_MS) l.shift();
    this.points.set(champ, l);
  }

  /** Les points de la fenêtre ; vide si le champ n'a jamais eu de valeur. */
  fenetre(champ: string, secondes: number, heureMs: number): Array<[number, number]> {
    return (this.points.get(champ) ?? []).filter(([t]) => t >= heureMs - secondes * 1000);
  }

  vider(): void {
    this.points.clear();
    this.dernier.clear();
  }
}

/**
 * Une polyligne SVG pour des points, dans une boîte l × h. L'échelle verticale suit le
 * minimum et le maximum de la fenêtre ; une valeur constante trace une ligne au milieu.
 */
export function cheminTrace(points: ReadonlyArray<[number, number]>, secondes: number, heureMs: number, l: number, h: number): string {
  if (points.length < 2) return '';
  const vals = points.map(([, v]) => v);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const debut = heureMs - secondes * 1000;
  return points
    .map(([t, v]) => {
      const x = ((t - debut) / (secondes * 1000)) * l;
      const y = max === min ? h / 2 : h - ((v - min) / (max - min)) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}
