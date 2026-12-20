// Le panneau d'infos et l'onglet « Actions » : la logique sans DOM, testable seule.
//
// - les libellés des actions et catégories du jeu, qui n'ont pas de bouton écrit ;
// - le découpage en pages d'une catégorie trop longue pour la grille ;
// - le niveau d'alerte d'un onglet, et l'onglet critique qui remonte seul (comme la
//   molette « Ship » de StarDeck), sauf si le joueur vient de toucher le panneau ;
// - les traces : les valeurs récentes d'un champ, sur 10 s, 60 s ou 5 min.

import { CHAMPS_PAR_ID, formater, lireChamp, type Champ, type Niveau } from '../commun/champs';
import { PREFIXE_GROUPE, type Onglet } from '../commun/boutons';

/** `v_ifcs_speed_limiter_up` → `IFCS speed limiter up` ; affiché en capitales par le CSS. */
export function libelleAction(nom: string): string {
  const sans = nom.replace(/^v_/, '').replace(/^pc_/, '');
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

/** Un onglet d'infos tient 7 rangées de 3 cases sans défiler : 21 cases. */
export const CASES_PAR_ONGLET = 21;

/**
 * Cases occupées par une tuile : 3 pour une trace et les tuiles spéciales (une rangée),
 * 2 pour un texte ou un lieu (un nom de vaisseau tient), 1 sinon.
 */
export function largeurTuile(t: Onglet['tuiles'][number]): 1 | 2 | 3 {
  if (t.trace || t.champ === 'lien' || t.champ === 'navigation') return 3;
  const f = CHAMPS_PAR_ID.get(t.champ)?.format;
  return f === 'texte' || f === 'lieu' ? 2 : 1;
}

/** Cases d'un onglet, rangée incomplète comprise (une tuile ne se coupe pas en deux). */
export function casesOnglet(o: Onglet): number {
  let rangee = 0;
  let cases = 0;
  for (const t of o.tuiles) {
    const l = largeurTuile(t);
    if (rangee + l > 3) {
      cases += 3 - rangee;
      rangee = 0;
    }
    rangee = (rangee + l) % 3;
    cases += l;
  }
  return cases;
}

const RANG: Record<Niveau, number> = { danger: 3, alerte: 2, normal: 0, actif: 0, inactif: 0, absent: 0 };

/** Le pire niveau parmi les tuiles d'un onglet : `danger`, `alerte` ou `normal`. */
export function niveauOnglet(o: Onglet, donnees: unknown, retenir: (c: Champ) => boolean = () => true): 'danger' | 'alerte' | 'normal' {
  let pire = 0;
  for (const t of o.tuiles) {
    const c = CHAMPS_PAR_ID.get(t.champ);
    if (!c || !retenir(c)) continue;
    pire = Math.max(pire, RANG[formater(c, lireChamp(donnees, c)).niveau]);
    if (pire === 3) break;
  }
  return pire === 3 ? 'danger' : pire === 2 ? 'alerte' : 'normal';
}

/**
 * Ce qui peut faire remonter un onglet : le vaisseau, les armes, le corps. Pas les
 * statistiques de la session (FPS, ping) : un poste lent ne doit pas tirer le panneau
 * sur « Perf » en plein vol. Elles colorent leurs tuiles et le point de l'onglet.
 */
export const COMPTE_POUR_REMONTEE = (c: Champ): boolean => !c.chemin.startsWith('game.');

/** Après un toucher du panneau, rien ne remonte seul pendant ce délai. */
export const CALME_APRES_TOUCHER_MS = 10_000;

/**
 * L'onglet à afficher de lui-même : le premier qui vient de passer en `danger`, si le
 * joueur n'a pas touché le panneau depuis CALME_APRES_TOUCHER_MS. Un onglet resté en
 * danger ne remonte qu'une fois : le joueur peut en partir.
 */
export function ongletARemonter(
  avant: readonly string[],
  maintenant: readonly string[],
  dernierToucherMs: number,
  heureMs: number,
): number | null {
  if (heureMs - dernierToucherMs < CALME_APRES_TOUCHER_MS) return null;
  for (let i = 0; i < maintenant.length; i += 1) if (maintenant[i] === 'danger' && avant[i] !== 'danger') return i;
  return null;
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
