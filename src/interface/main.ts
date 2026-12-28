// L'interface : rendu de la scène (2560×720 sur le Xeneon Edge, ou une forme de tablette, #87) et lien WebSocket avec le pont.
//
// Le DOM d'une page est construit une fois par changement de mode ou de boutons.json ;
// chaque message du pont ne fait ensuite que changer des classes et des textes.

import {
  ACTIONS_A_CONFIRMER,
  actionsDeLaPage,
  avecCotes,
  CONFIRMATION_MS,
  MODES,
  tousLesBoutons,
  type Bouton,
  type ConfigBoutons,
  type Emplacement,
  type Groupe,
  type Section,
  type Tuile,
  type PageMode,
} from '../commun/boutons';
import { chaineLieux, CHAMPS_PAR_ID, formater, lireChamp } from '../commun/champs';
import type { EvenementJeu, Mode, Synthese } from '../commun/messages';
import type { Donnees, EtatActions, MessageInterface, MessagePont } from '../commun/protocole';
import { cheminTrace, estLarge, FENETRES_TRACE_S, GEOMETRIE, largeurTuile, libelleAction, libelleCategorie, niveauSection, pageActions, Traces } from './infos';
import { etatVoyant, groupeMontre, type EtatVoyant } from '../commun/voyants';
import { MAINTIEN_QUITTER_MS, MAINTIEN_REGLAGES_MS, MAINTIEN_VOLET_MS, urlDemande } from '../commun/quitter';
import { lienAccepte, PORT_RESEAU } from '../commun/reseau';
import { icone, iconeChamp } from './icones';
import { choisirScene, grilleActions, type Scene } from './forme';
import { combinaison, commencerSaisie, htmlGrilleCles, htmlListeTouches, htmlPanneauTouches, toucherCle, type SaisieTouche } from './page-touches';
import { boutonsReglables } from '../commun/touches';
import { htmlCockpit } from './cockpit';
import { majCockpit } from './cockpit-maj';
import { htmlVitaux } from './vitaux';
import { majVitaux } from './vitaux-maj';
import {
  basculerForcage,
  disponibilite,
  LEGENDES,
  legendeRaccourci,
  libelleInterface,
  libelleStatut,
  maintienPour,
  modeAffiche,
  pastille,
  rendreContrat,
} from './logique';

// --- état ---

const etat = {
  boutons: null as ConfigBoutons | null,
  erreursBoutons: [] as string[],
  synthese: null as Synthese | null,
  journal: [] as EvenementJeu[],
  actions: { liste: null, erreur: null } as EtatActions,
  voyants: {} as Record<string, EtatVoyant>,
  simulation: false,
  pontJoint: false,
  force: null as Mode | null,
  dernierMode: 'a_pied' as Mode,
  pageRendue: null as string | null,
  /** Emote rejouée par le centre de la roue : la dernière touchée, Salute par défaut. */
  derniereEmote: null as { libelle: string; action: string | null } | null,
  /** La dernière trame (sans en-tête ni événements) ; null hors jeu. */
  donnees: null as Donnees | null,
  /** Ce que montre le panneau de droite : le tableau, ou à sa place le journal ou les actions (#26). */
  vue: 'tableau' as 'tableau' | 'journal' | 'actions' | 'touches',
  /** Page « Keys » (#84) : la touche en cours de choix, null pour la liste. */
  saisie: null as SaisieTouche | null,
  touchesModifiables: false,
  /** La page de `volets` ouverte par-dessus les boutons (#86). */
  volet: null as string | null,
  /** Catégorie affichée par la liste « Actions », par page de mode, et sa page. */
  categorie: {} as Partial<Record<Mode, string>>,
  pageCategorie: 0,
  /** Tuile « navigation » : combien de niveaux remonter depuis le lieu le plus précis. */
  remontee: 0,
  fenetres: new Map<string, number>(),
  /** Pour chaque action, le bouton de boutons.json qui porte son voyant. */
  voyantParAction: new Map<string, string>(),
};

const traces = new Traces();

/**
 * Boutons et tuiles affichés, par identifiant (celui des voyants côté pont pour les
 * boutons de boutons.json). `voyantDe` : l'identifiant dont un bouton de la grille
 * « Actions » emprunte le voyant.
 */
let affiches = new Map<string, { bouton: Bouton; elements: Element[]; voyantDe?: string }>();

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
const scene = $<HTMLDivElement>('#scene');

// --- mise à l'échelle ---

let forme: Scene = choisirScene(window.innerWidth, window.innerHeight);

function ajuster(): void {
  const avant = forme.forme;
  forme = choisirScene(window.innerWidth, window.innerHeight);
  const { largeur, hauteur } = forme;
  scene.dataset.forme = forme.forme;
  scene.style.width = `${largeur}px`;
  scene.style.height = `${hauteur}px`;
  scene.style.setProperty('--colonnes-actions', String(grilleActions(forme).colonnes));
  const k = Math.min(window.innerWidth / largeur, window.innerHeight / hauteur);
  scene.style.transform = `translate(${(window.innerWidth - largeur * k) / 2}px, ${(window.innerHeight - hauteur * k) / 2}px) scale(${k})`;
  if (avant === forme.forme) return;
  // Tablette tournée : la page à pied change de structure. Un appui tenu pendant la rotation
  // est abandonné sans rien envoyer.
  for (const annuler of [...appuisEnCours.values()]) annuler();
  etat.pageRendue = null;
  rendre();
}
window.addEventListener('resize', () => {
  ajuster();
  if (etat.vue === 'actions') construireCote();
});
ajuster();

// Pas de menu contextuel ni de zoom au doigt sur un écran de commande.
window.addEventListener('contextmenu', (e) => e.preventDefault());

// --- construction ---

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * La valeur d'un champ, sa jauge et les bornes de son échelle : le même bloc dans un
 * bouton, un instrument et une tuile du panneau (#26). Les valeurs arrivent par majMesure.
 */
function htmlMesure(champ: string): string {
  const c = CHAMPS_PAR_ID.get(champ);
  const bornes = c?.echelle
    ? [String(c.echelle[0]), String(c.echelle[1])]
    : c && (c.format === 'ratio' || c.pourcentDuMax)
      ? ['0', '100']
      : null;
  const echelle = bornes ? `<span class="bornes"><span>${echapper(bornes[0]!)}</span><span>${echapper(bornes[1]!)}</span></span>` : '';
  return `<span class="mesure"><span class="valeur"><b></b><i></i></span><span class="detail"></span><span class="jauge"><span class="plein"></span><span class="repere"></span></span>${echelle}</span>`;
}

function htmlBouton(id: string, b: Bouton, classes: string, style = ''): string {
  if (!b.champ) {
    return `<button class="btn ${classes}" data-id="${id}" style="${style}">${icone(b.icone)}<span>${echapper(b.libelle)}</span><span class="legende"></span></button>`;
  }
  // Un instrument (champ sans action) se lit comme une carte : icône et nom en tête, valeur, jauge.
  const instrument = !b.action && !b.raccourci;
  const nomIcone = b.icone ?? iconeChamp(b.champ);
  const tete = instrument
    ? `<span class="tete">${icone(nomIcone)}<span>${echapper(b.libelle)}</span></span>`
    : `${icone(nomIcone)}<span>${echapper(b.libelle)}</span>`;
  return `<button class="btn ${classes} avec-mesure${instrument ? ' instrument' : ''}" data-id="${id}" data-champ="${echapper(b.champ)}" style="${style}">${tete}${htmlMesure(b.champ)}<span class="legende"></span></button>`;
}

/** Une carte et ses côtés (#86) : « − », la carte, « + », sur la place de la carte. */
function htmlCarte(id: string, b: Bouton): string {
  if (!b.moins && !b.plus) return htmlBouton(id, b, b.large ? 'large' : '');
  const cote = (c: 'moins' | 'plus') => (b[c] ? htmlBouton(`${id}/${c}`, b[c], `cote${b[c].volet ? ' ouvre' : ''}`) : '');
  return `<div class="carte-reglee">${cote('moins')}${htmlBouton(id, b, 'reglee')}${cote('plus')}</div>`;
}

/** Écrit une lecture dans un bloc de htmlMesure : texte, unité, niveau, jauge pleine ou repère. */
function majMesure(el: HTMLElement, a: { texte: string; unite: string; niveau: string; barre?: number; repere?: boolean; clignote?: boolean; detail?: string }): void {
  const b = el.querySelector('.mesure .valeur b');
  if (b) b.textContent = a.texte;
  const i = el.querySelector('.mesure .valeur i');
  if (i) i.textContent = a.unite;
  const detail = el.querySelector('.mesure .detail');
  if (detail) detail.textContent = a.detail ?? '';
  el.dataset.niveau = a.niveau;
  el.classList.toggle('clignote', a.clignote === true);
  const jauge = el.querySelector<HTMLElement>('.mesure .jauge');
  if (!jauge) return;
  jauge.hidden = a.barre === undefined;
  jauge.classList.toggle('a-repere', a.repere === true);
  const p = `${((a.barre ?? 0) * 100).toFixed(1)}%`;
  jauge.querySelector<HTMLElement>('.plein')!.style.width = a.repere ? '0' : p;
  jauge.querySelector<HTMLElement>('.repere')!.style.left = p;
}

/** Les boutons et instruments qui portent un champ, à chaque trame. */
function majMesuresBoutons(): void {
  const d = etat.donnees;
  scene.querySelectorAll<HTMLElement>('.btn[data-champ]').forEach((el) => {
    const c = CHAMPS_PAR_ID.get(el.dataset.champ ?? '');
    if (c) majMesure(el, formater(c, lireChamp(d, c)));
  });
}

function construireRail(): void {
  const rail = $<HTMLElement>('#rail');
  const titres: Record<Mode, string> = { a_pied: 'On foot', vol: 'Flight', minage: 'Mining', recuperation: 'Salvage' };
  rail.innerHTML = MODES.map(
    (m) =>
      `<button class="mode" data-mode="${m}">${icone(m)}<span>${echapper(etat.boutons?.modes[m].titre ?? titres[m])}</span><span class="etiquette"></span></button>`,
  ).join('');
  rail.querySelectorAll<HTMLButtonElement>('.mode').forEach((el) => {
    el.addEventListener('pointerdown', () => {
      etat.volet = null;
      construireCote();
      etat.force = basculerForcage(etat.force, el.dataset.mode as Mode);
      rendre();
    });
  });
}

/** Un secteur d'anneau, de a0 à a1 (degrés, 0 = à droite, sens horaire). */
function secteur(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const p = (r: number, a: number) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)].map((v) => v.toFixed(1)).join(' ');
  const grand = a1 - a0 > 180 ? 1 : 0;
  return `M ${p(r1, a0)} A ${r1} ${r1} 0 ${grand} 1 ${p(r1, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 ${grand} 0 ${p(r0, a0)} Z`;
}

function construireRoue(page: PageMode, mode: Mode): string {
  const e = page.emplacements ?? {};
  const ordre: Array<[Emplacement, number]> = [
    ['emote_haut', -90],
    ['emote_droite_haut', -18],
    ['emote_droite_bas', 54],
    ['emote_gauche_bas', 126],
    ['emote_gauche_haut', 198],
  ];
  const cx = 250;
  const cy = 250;
  let svg = `<svg class="roue" viewBox="0 0 500 500"><defs><radialGradient id="degrade-roue"><stop offset="40%" stop-color="#0d0f12"/><stop offset="100%" stop-color="#1f2328"/></radialGradient></defs>`;
  svg += `<circle class="graduation" cx="${cx}" cy="${cy}" r="244"/>`;
  for (const [cle, milieu] of ordre) {
    const b = e[cle];
    if (!b) continue;
    const id = `${mode}/${cle}`;
    const r = 172;
    const x = cx + r * Math.cos((milieu * Math.PI) / 180);
    const y = cy + r * Math.sin((milieu * Math.PI) / 180);
    // Secteur et libellé dans un même groupe : grisé, appuyé et « à vérifier » valent pour les deux.
    svg += `<g class="part" data-id="${id}"><path class="secteur" d="${secteur(cx, cy, 108, 232, milieu - 35, milieu + 35)}"/>`;
    svg += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${echapper(b.libelle)}</text></g>`;
  }
  const centre = e.emote_centre;
  if (centre) {
    svg += `<g class="part" data-id="${mode}/emote_centre"><circle class="centre" cx="${cx}" cy="${cy}" r="96"/>`;
    svg += `<g class="centre-icone" transform="translate(${cx - 20} ${cy - 62}) scale(0.84)" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M38 24a14 14 0 1 1-4-10"/><path d="M36 6v8h-8"/></g>`;
    svg += `<text id="emote-centre" x="${cx}" y="${cy + 8}">${echapper(centre.libelle)}</text>`;
    svg += `<text class="sous-texte" x="${cx}" y="${cy + 40}">REPEAT</text></g>`;
  }
  return `${svg}</svg>`;
}

function construireMaquette(page: PageMode, mode: Mode): string {
  const e = page.emplacements ?? {};
  const b = (cle: Emplacement, classes: string, style: string) => {
    const bt = e[cle];
    return bt ? htmlBouton(`${mode}/${cle}`, bt, classes, style) : '';
  };
  const curseur = (gauche: number, plus: Emplacement, moins: Emplacement, libelle: string, nomIcone: string) =>
    `<div class="curseur" style="left:${gauche}px">${b(plus, 'plus', '')}<div class="milieu">${icone(nomIcone)}<span>${libelle}</span></div>${b(moins, 'moins', '')}</div>`;
  if (forme.forme !== 'bande') {
    // Tablette (#87) : la roue et ses réponses d'un côté, les autres boutons en grille.
    const cases: Emplacement[] = [
      'repool', 'underbarrel', 'holster', 'reload_ub', 'tractor_plus', 'zero_plus', 'mode_tir',
      'lower', 'lampe', 'customise', 'camera', 'tractor_moins', 'zero_moins', 'starmap',
      'signal_oui', 'signal_non', 'signal_avant', 'signal_stop', 'signal_gauche', 'signal_droite',
    ];
    return `<div class="tour">${construireRoue(page, mode)}<div class="colonne-b">${(['chat', 'accept', 'decline'] as const)
      .map((c) => b(c, '', ''))
      .join('')}</div></div><div class="cases">${cases.map((c) => b(c, '', '')).join('')}</div>`;
  }
  return [
    construireRoue(page, mode),
    `<div class="colonne-b">`,
    // Sans Pit menu (#32), les trois boutons se partagent la colonne.
    b('chat', '', 'top:25px;height:198px'),
    b('accept', '', 'top:241px;height:197px'),
    b('decline', '', 'top:456px;height:199px'),
    `</div>`,
    b('repool', 'grand', 'left:655px;top:25px;width:232px;height:305px'),
    // Underbarrel partage sa place avec Holster (#44).
    b('underbarrel', '', 'left:655px;top:348px;width:110px;height:142px;font-size:14px'),
    b('holster', '', 'left:777px;top:348px;width:110px;height:142px;font-size:14px'),
    b('reload_ub', 'horizontal', 'left:655px;top:510px;width:232px;height:145px'),
    curseur(907, 'tractor_plus', 'tractor_moins', 'Tractor', 'faisceau'),
    curseur(1043, 'zero_plus', 'zero_moins', 'Zero', 'viseur'),
    b('lower', '', 'left:907px;top:348px;width:116px;height:142px;font-size:16px'),
    b('lampe', '', 'left:1043px;top:348px;width:116px;height:142px;font-size:14px'),
    b('customise', '', 'left:907px;top:510px;width:116px;height:145px;font-size:14px'),
    b('camera', '', 'left:1043px;top:510px;width:116px;height:145px;font-size:16px'),
    b('signal_oui', '', 'left:1195px;top:25px;width:148px;height:118px;border-radius:16px 0 0 16px'),
    b('signal_non', '', 'left:1344px;top:25px;width:148px;height:118px;border-radius:0 16px 16px 0'),
    `<div class="signaux-titre">Signals · weapon drawn</div>`,
    b('signal_avant', '', 'left:1195px;top:188px;width:148px;height:150px;border-radius:16px 0 0 0'),
    b('signal_stop', '', 'left:1344px;top:188px;width:148px;height:150px;border-radius:0 16px 0 0'),
    b('signal_gauche', '', 'left:1195px;top:339px;width:148px;height:151px;border-radius:0 0 0 16px'),
    b('signal_droite', '', 'left:1344px;top:339px;width:148px;height:151px;border-radius:0 0 16px 0'),
    b('mode_tir', '', 'left:1195px;top:510px;width:140px;height:145px'),
    b('starmap', '', 'left:1353px;top:510px;width:139px;height:145px'),
  ].join('');
}

function construireGrille(page: PageMode, mode: Mode): string {
  const groupes = (page.groupes ?? [])
    .map(
      (g, i) =>
        `<section class="groupe" data-groupe="${i}"${g.couleur ? ` data-couleur="${g.couleur}"` : ''}><h2>${echapper(g.titre)}</h2><div class="grille">${g.boutons
          .map((bt, j) => htmlCarte(`${mode}/g${i}/${j}`, bt))
          .join('')}</div></section>`,
    )
    .join('');
  // Cinq groupes (le vol, avec le combat depuis #28) : des cartes plus étroites, pour tenir avant le panneau.
  return `<div class="groupes" data-groupes="${page.groupes?.length ?? 0}">${groupes}</div>`;
}

function construirePage(mode: Mode): void {
  const cle = `${mode}|${JSON.stringify(etat.boutons?.modes[mode] ?? null)}`;
  if (etat.pageRendue === cle) return;
  etat.pageRendue = cle;
  const colonne = $<HTMLElement>('#colonne');
  const centre = $<HTMLElement>('#centre');
  const page = etat.boutons?.modes[mode];
  if (!page) {
    colonne.innerHTML = '';
    centre.innerHTML = '';
    affiches = new Map();
    // Un calque ouvert (actions, touches) ne survit pas à la configuration qui l'a dessiné.
    construireTableau(mode);
    return;
  }
  colonne.dataset.boutons = String(page.colonne.length);
  colonne.innerHTML = page.colonne
    .map((b, i) => htmlBouton(`${mode}/colonne/${i}`, b, i === 0 ? 'grand' : ''))
    .join('');
  centre.innerHTML = page.disposition === 'maquette' ? construireMaquette(page, mode) : construireGrille(page, mode);

  affiches = new Map();
  const tous: Array<[string, Bouton]> = [
    ...page.colonne.map((b, i) => [`${mode}/colonne/${i}`, b] as [string, Bouton]),
    ...Object.entries(page.emplacements ?? {}).map(([k, b]) => [`${mode}/${k}`, b!] as [string, Bouton]),
    ...(page.groupes ?? []).flatMap((g, i) => g.boutons.flatMap((b, j) => avecCotes(`${mode}/g${i}/${j}`, b).map((x) => [x.id, x.bouton] as [string, Bouton]))),
  ];
  for (const [id, bouton] of tous) {
    const elements = [...scene.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)];
    affiches.set(id, { bouton, elements });
    for (const el of elements) el.addEventListener('pointerdown', (e) => appuyer(id, bouton, el, e as PointerEvent));
  }
  // La page ouverte par « More » se ferme avec le mode qui l'ouvre : sortir du siège ne laisse
  // pas les touches de puissance sous les doigts d'un joueur à pied.
  if (!tous.some(([, b]) => b.volet === etat.volet)) etat.volet = null;
  etat.derniereEmote = null;
  construireTableau(mode);
}

// --- appui ---
//
// Un appui envoie une seule demande au pont, qui seul décide si elle part vers le jeu.
// Rien n'est répété : ni en restant appuyé, ni après un refus.

/** Boutons qui attendent la réponse à leur demande : un nouvel appui est ignoré. */
const verrouilles = new Set<string>();
/** Statut d'un refus affiché à la place de la légende, jusqu'à l'instant donné. */
const refus = new Map<string, { texte: string; jusqua: number }>();
const attentes = new Map<number, { id: string; libelle: string; minuterie: ReturnType<typeof setTimeout> }>();
let prochaineDemande = 1;
/** Le pont répond en 5 s au plus (délai gRPC) : passé ce délai, le bouton se libère. */
const ATTENTE_MAX_MS = 6000;

function maintenable(action: string): boolean {
  return etat.actions.liste?.find((a) => a.action_name === action)?.holdable === true;
}

function appuyer(id: string, bouton: Bouton, el: Element, e: PointerEvent): void {
  el.classList.add('appuye');
  setTimeout(() => el.classList.remove('appuye'), 140);
  const centre = id.endsWith('/emote_centre');
  // La roue : une emote touchée devient celle que le centre rejoue.
  if (id.includes('/emote_') && !centre) {
    etat.derniereEmote = { libelle: bouton.libelle, action: bouton.action };
    const t = document.getElementById('emote-centre');
    if (t) t.textContent = bouton.libelle;
  }
  // Une vue de l'appli (`vue`, #30) : comme les boutons de la tête du panneau, rien ne part au jeu.
  if (bouton.vue) {
    ouvrirVue(bouton.vue);
    return;
  }
  if (bouton.volet) return tenirVolet(id, bouton.volet, el, e);
  // Un raccourci clavier : une combinaison par appui, sans maintien ni confirmation. Le
  // pont lit les touches dans boutons.json d'après l'identifiant du bouton.
  if (bouton.raccourci && !centre) {
    if (verrouilles.has(id)) return;
    demander(id, bouton.libelle, null, undefined);
    return;
  }
  const action = centre ? (etat.derniereEmote?.action ?? bouton.action) : bouton.action;
  const libelle = centre ? (etat.derniereEmote?.libelle ?? bouton.libelle) : bouton.libelle;
  if (!action) return; // bouton sans action : grisé, rien à envoyer
  if (disponibilite({ ...bouton, action }, etat.actions.liste) === 'absente') return;
  if (verrouilles.has(id)) return;

  const aConfirmer = ACTIONS_A_CONFIRMER.has(action);
  // Une action à confirmer ne se maintient pas : la durée de l'appui la confirme.
  const tenue = !aConfirmer && maintenable(action);
  if (!tenue && !aConfirmer) {
    demander(id, libelle, action, undefined);
    return;
  }
  // Maintien fixe (boutons.json, maintien_ms) : part à l'appui, avec cette durée.
  if (tenue && bouton.maintien_ms !== undefined) {
    demander(id, libelle, action, bouton.maintien_ms);
    return;
  }
  // Maintenable ou à confirmer : tout se décide au relâcher. La durée de l'appui devient
  // hold_ms (maintenable) et confirme l'action (à confirmer, 1,5 s comme StarDeck).
  // Aucune minuterie n'envoie rien ; un appui annulé par le système n'envoie rien.
  const debut = performance.now();
  const demande = prochaineDemande++;
  // Le pont mesure lui-même la confirmation, depuis ce message.
  if (aConfirmer) envoyer({ type: 'appui', action, demande });
  const elements = affiches.get(id)?.elements ?? [el];
  const classe = aConfirmer ? 'confirmation' : 'maintien';
  for (const x of elements) x.classList.add(classe);
  const detacher = () => {
    window.removeEventListener('pointerup', finir);
    window.removeEventListener('pointercancel', finir);
    appuisEnCours.delete(e.pointerId);
    for (const x of elements) x.classList.remove(classe);
  };
  const finir = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    detacher();
    if (ev.type !== 'pointerup' || verrouilles.has(id)) return;
    const duree = performance.now() - debut;
    if (aConfirmer && duree < CONFIRMATION_MS) {
      signaler(id, 'Hold 1.5 s to confirm');
      return;
    }
    demander(id, libelle, action, tenue ? maintienPour(duree) : undefined, demande);
  };
  appuisEnCours.set(e.pointerId, detacher);
  window.addEventListener('pointerup', finir);
  window.addEventListener('pointercancel', finir);
}

/** Maintenu, un bouton « volet » ouvre sa page (#86) ; relâché avant, il dit quoi faire. */
function tenirVolet(id: string, volet: string, el: Element, e: PointerEvent): void {
  const fin = () => {
    clearTimeout(minuterie);
    window.removeEventListener('pointerup', relacher);
    window.removeEventListener('pointercancel', relacher);
    appuisEnCours.delete(e.pointerId);
    el.classList.remove('maintien');
  };
  const relacher = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    fin();
    signaler(id, 'Hold');
  };
  const minuterie = setTimeout(() => {
    fin();
    // La page a changé sous le doigt : le bouton tenu n'est plus là.
    if (!el.isConnected) return;
    etat.vue = 'tableau';
    etat.volet = volet;
    construireCote();
  }, MAINTIEN_VOLET_MS);
  el.classList.add('maintien');
  appuisEnCours.set(e.pointerId, fin);
  window.addEventListener('pointerup', relacher);
  window.addEventListener('pointercancel', relacher);
}

/** Appuis maintenus en cours, par pointeur : de quoi les abandonner sans rien envoyer. */
const appuisEnCours = new Map<number, () => void>();
// Un nouvel appui du même pointeur, où que ce soit, alors qu'un appui maintenu attend
// son relâcher : ce relâcher a été perdu. L'ancien appui est abandonné sans rien
// envoyer, avant que le nouvel appui ne soit traité (phase de capture).
window.addEventListener('pointerdown', (ev) => appuisEnCours.get(ev.pointerId)?.(), { capture: true });
// Fenêtre qui perd le focus doigt posé : le relâcher ne viendra peut-être jamais.
window.addEventListener('blur', () => {
  for (const annuler of [...appuisEnCours.values()]) annuler();
});

/** `action` null : le raccourci clavier du bouton `id`. */
function demander(id: string, libelle: string, action: string | null, holdMs: number | undefined, demande = prochaineDemande++): void {
  verrouilles.add(id);
  const minuterie = setTimeout(() => conclure(demande, 'SANS_REPONSE'), ATTENTE_MAX_MS);
  attentes.set(demande, { id, libelle, minuterie });
  majBoutons();
  if (action === null) {
    envoyer({ type: 'raccourci', bouton: id, demande });
    return;
  }
  envoyer({
    type: 'action',
    action,
    demande,
    ...(holdMs === undefined ? {} : { hold_ms: holdMs }),
  });
}

/** Un texte à la place de la légende, 1,5 s, sans rien envoyer. */
function signaler(id: string, texte: string): void {
  refus.set(id, { texte, jusqua: Date.now() + 1500 });
  setTimeout(() => majBoutons(), 1550);
  majBoutons();
}

function conclure(demande: number, statut: string): void {
  const a = attentes.get(demande);
  if (!a) return;
  attentes.delete(demande);
  clearTimeout(a.minuterie);
  verrouilles.delete(a.id);
  const elements = affiches.get(a.id)?.elements ?? [];
  const classe = statut === 'OK' ? 'reussi' : 'refuse';
  for (const el of elements) {
    el.classList.add(classe);
    setTimeout(() => el.classList.remove(classe), statut === 'OK' ? 400 : 1500);
  }
  if (statut !== 'OK') {
    refus.set(a.id, { texte: libelleStatut(statut), jusqua: Date.now() + 1500 });
    setTimeout(() => majBoutons(), 1550);
    etat.journal = [
      ...etat.journal,
      { type: 'ACTION', libelle: `${a.libelle} · ${libelleStatut(statut)}`, heureJeuMs: Date.now(), sequence: '' },
    ].slice(-50);
    majJournal();
  }
  majBoutons();
}

/** Pont perdu : plus aucune réponse n'arrivera. */
function abandonnerAttentes(): void {
  for (const [demande, a] of attentes) {
    clearTimeout(a.minuterie);
    attentes.delete(demande);
    verrouilles.delete(a.id);
  }
  for (const demande of [...demandesTouche.keys()]) conclureTouche(demande, 'Bridge offline');
}

// --- mises à jour ---

/** La condition `alerte` d'un bouton (#92) : sans donnée, `etatVoyant` rend null, et rien ne s'allume. */
const enAlerte = (b: Bouton) => b.alerte !== undefined && etatVoyant(etat.donnees, b.alerte) === true;

/** À chaque trame : les boutons ne se redessinent que si une alerte apparaît ou disparaît. */
function majAlertes(): void {
  for (const { bouton, elements } of affiches.values()) {
    if (bouton.alerte && elements[0] && elements[0].classList.contains('alerte') !== enAlerte(bouton)) return majBoutons();
  }
}

function majBoutons(): void {
  for (const [id, { bouton, elements }] of affiches) {
    const d = disponibilite(bouton, etat.actions.liste);
    for (const el of elements) {
      el.classList.toggle('sans-action', d === 'sans-action');
      el.classList.toggle('absente', d === 'absente');
      el.classList.toggle('a-verifier', bouton.a_verifier === true);
      el.classList.toggle('envoi', verrouilles.has(id));
      const legende = el.querySelector('.legende');
      const r = refus.get(id);
      const alerte = enAlerte(bouton) && LEGENDES[d] === '';
      el.classList.toggle('alerte', alerte);
      if (legende) legende.textContent = r && r.jusqua > Date.now() ? r.texte : alerte ? bouton.alerte!.texte : d === 'raccourci' ? legendeRaccourci(bouton.raccourci!) : LEGENDES[d];
    }
  }
  for (const [id, { elements, voyantDe }] of affiches) {
    const v = etat.voyants[id] ?? (voyantDe ? etat.voyants[voyantDe] : undefined);
    for (const el of elements) {
      el.classList.toggle('allume', v === true);
      el.classList.toggle('eteint', v === false);
    }
  }
}

/** Les groupes à condition (#54) : Combat en SCM, Quantum à sa place sinon. */
let modeRendu: Mode | null = null;
function majGroupes(): void {
  const groupes = (modeRendu ? etat.boutons?.modes[modeRendu]?.groupes : undefined) ?? [];
  document.querySelectorAll<HTMLElement>('.groupe[data-groupe]').forEach((el) => {
    el.hidden = !groupeMontre(etat.donnees, groupes[Number(el.dataset.groupe)]?.visible);
  });
}

function majRail(mode: Mode): void {
  document.querySelectorAll<HTMLButtonElement>('.mode').forEach((el) => {
    const actif = el.dataset.mode === mode;
    el.classList.toggle('actif', actif);
    el.classList.toggle('force', actif && etat.force !== null);
    const etiquette = el.querySelector('.etiquette');
    if (etiquette) etiquette.textContent = actif ? (etat.force ? 'MANUAL' : 'AUTO') : '';
  });
}

/** Un appui tenu `ms` sur `el` demande `adresse` à la coquille ; relâcher avant annule. */
function armerMaintien(el: HTMLElement, classe: string, ms: number, adresse: string): void {
  let minuterie: number | undefined;
  const lacher = (): void => {
    window.clearTimeout(minuterie);
    minuterie = undefined;
    el.classList.remove(classe);
  };
  el.addEventListener('pointerdown', () => {
    lacher();
    el.classList.add(classe);
    minuterie = window.setTimeout(() => {
      lacher();
      location.assign(adresse);
    }, ms);
  });
  for (const fin of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(fin, lacher);
}

/**
 * Ce que l'écran demande à la coquille, dans la fenêtre de l'appli seulement : maintenir la
 * pastille d'état quitte (#73), maintenir « Settings » rouvre la fenêtre de lancement (#85).
 */
function armerCoquille(): void {
  const quitter = urlDemande(location.href, 'quitter');
  const reglages = urlDemande(location.href, 'reglages');
  if (!quitter || !reglages) return;
  const pastille = $<HTMLElement>('#pastille');
  pastille.classList.add('quittable');
  // L'indice (#78) : sans lui, rien ne dit que la pastille se maintient.
  const indice = document.createElement('div');
  indice.className = 'indice-quitter';
  indice.textContent = 'HOLD TO QUIT';
  pastille.after(indice);
  armerMaintien(pastille, 'quitte', MAINTIEN_QUITTER_MS, quitter);
  const bouton = document.createElement('button');
  bouton.id = 'reglages';
  bouton.innerHTML = `${icone('reglages')}<span>Settings</span><small>Hold</small>`;
  scene.appendChild(bouton);
  armerMaintien(bouton, 'tenu', MAINTIEN_REGLAGES_MS, reglages);
}

function majPastille(): void {
  const p = pastille(erreurDemarrage ? 'erreur' : etat.pontJoint ? (etat.synthese?.etat.code ?? 'demarrage') : null);
  const el = $<HTMLElement>('#pastille');
  el.dataset.ton = p.ton;
  el.querySelector('.texte')!.textContent = p.texte;
  let sim = document.querySelector('.simulation');
  if (etat.simulation && !sim) {
    sim = document.createElement('div');
    sim.className = 'simulation';
    sim.textContent = 'SIMULATION';
    scene.appendChild(sim);
  } else if (!etat.simulation && sim) sim.remove();
}

function majContrat(): void {
  const c = rendreContrat(etat.synthese?.contrat ?? null, Date.now());
  const el = $<HTMLElement>('#contrat');
  el.classList.toggle('vide', c.vide);
  const segments = Array.from({ length: Math.min(c.total, 8) }, (_, i) => `<span class="segment${i < c.faits ? ' fait' : ''}"></span>`).join('');
  el.innerHTML = `<div class="titre">${echapper(c.titre)}</div><div class="objectif">${echapper(c.ligne)}</div><div class="progres">${segments}${
    c.reste ? `<span class="reste">${echapper(c.reste)}</span>` : ''
  }</div>`;
}

function majJournal(): void {
  const el = $<HTMLElement>('#journal');
  // La liste des actions n'a pas pu être lue : le dire, et laisser le joueur relancer
  // la lecture d'un appui (le pont réessaie aussi seul, toutes les quelques secondes).
  const erreurActions = etat.actions.erreur
    ? `<button class="erreur-actions" type="button"><span>${echapper(etat.actions.erreur)}</span><span class="relancer">tap to retry</span></button>`
    : '';
  if (etat.journal.length === 0) {
    el.innerHTML = `${erreurActions}<div class="vide-titre">Waiting</div><div class="vide-texte">Events from the game appear here</div>`;
    return;
  }
  const heure = (ms: number | null) => (ms === null ? '--:--:--' : new Date(ms).toLocaleTimeString('en-GB'));
  el.innerHTML = `${erreurActions}<ul>${[...etat.journal]
    .reverse()
    .slice(0, 9)
    .map(
      (e) =>
        `<li${e.type === 'ACTION' ? ' class="action"' : ''}><span class="heure">${heure(e.heureJeuMs)}</span><span>${echapper(
          e.type === 'ACTION' ? e.libelle : libelleInterface(e.type),
        )}</span></li>`,
    )
    .join('')}</ul>`;
}

function majAlerte(): void {
  const el = $<HTMLElement>('#alerte');
  const lignes = erreurDemarrage
    ? ['sc-xeneon cannot start:', erreurDemarrage]
    : erreurLien
      ? ['Bridge not reachable:', erreurLien]
      : etat.erreursBoutons.length
      ? ['boutons.json is invalid:', ...etat.erreursBoutons]
      : [];
  el.hidden = lignes.length === 0;
  el.textContent = lignes.join('\n');
}

function rendre(): void {
  const detecte = etat.synthese?.mode ?? null;
  if (detecte) etat.dernierMode = detecte;
  const mode = modeAffiche(etat.force, detecte, etat.dernierMode);
  construirePage(mode);
  modeRendu = mode;
  majGroupes();
  majRail(mode);
  majBoutons();
  majPastille();
  majContrat();
  majJournal();
  majAlerte();
  majInfos();
}

// --- panneau de droite : le tableau, le journal, les actions du jeu ---
//
// Le tableau montre toutes les sections de la page à la fois, sans onglet (#26) : des
// tuiles pour les valeurs, des voyants pour les états tout-ou-rien, et une ligne en tête
// (le vaisseau, le joueur). Le journal et la liste des actions ne sont pas de la
// télémétrie : deux boutons de la tête les ouvrent à la place du tableau, un second
// appui le rend. Une tuile n'affiche qu'une valeur : seule une tuile qui nomme une
// action, ou une tuile spéciale, fait quelque chose à l'appui.

let modeAffiche_: Mode = 'a_pied';

function sectionsDe(mode: Mode): Section[] {
  return etat.boutons?.modes[mode].infos ?? [];
}

// La géométrie du tableau, comptée par infos.ts, est celle que dessine le CSS.
scene.style.setProperty('--tuile-h', `${GEOMETRIE.tuile}px`);
scene.style.setProperty('--voyant-h', `${GEOMETRIE.voyant}px`);
scene.style.setProperty('--ecart-rangees', `${GEOMETRIE.ecart}px`);
scene.style.setProperty('--ecart-sections', `${GEOMETRIE.ecartSections}px`);
scene.style.setProperty('--colonnes', String(GEOMETRIE.colonnes));
scene.style.setProperty('--voyants-rangee', String(GEOMETRIE.voyantsParRangee));
scene.style.setProperty('--tete-section', `${GEOMETRIE.teteSection}px`);
scene.style.setProperty('--cockpit-h', `${GEOMETRIE.cockpit}px`);
scene.style.setProperty('--vitaux-h', `${GEOMETRIE.vitaux}px`);
scene.style.setProperty('--panneau-h', `${GEOMETRIE.panneau}px`);
scene.style.setProperty('--panneau-marge', `${GEOMETRIE.margePanneau}px`);
scene.style.setProperty('--tete-h', `${GEOMETRIE.tete}px`);
scene.style.setProperty('--tete-ecart', `${GEOMETRIE.ecartTete}px`);

function construireTableau(mode: Mode): void {
  modeAffiche_ = mode;
  construireCote();
}

/** Retire les boutons et tuiles d'un rendu précédent du panneau ou de la grille. */
function oublier(prefixe: string): void {
  for (const id of [...affiches.keys()]) if (id.startsWith(prefixe)) affiches.delete(id);
}

function libelleTuile(champ: string): string {
  return CHAMPS_PAR_ID.get(champ)?.libelle ?? (champ === 'lien' ? 'Game link' : 'Location');
}

function htmlTuile(id: string, t: Tuile): string {
  const c = CHAMPS_PAR_ID.get(t.champ);
  const classes = ['tuile', `l${largeurTuile(t)}`, t.trace ? 'avec-trace' : '', t.action || t.trace || !c ? 'cliquable' : ''].filter(Boolean).join(' ');
  const trace = t.trace ? `<svg class="trace" viewBox="0 0 300 34" preserveAspectRatio="none"><polyline points=""/></svg><span class="fenetre"></span>` : '';
  return `<div class="${classes}" data-id="${id}" data-champ="${echapper(t.champ)}"><span class="nom">${icone(iconeChamp(t.champ))}<span>${echapper(libelleTuile(t.champ))}</span></span>${htmlMesure(t.champ)}${trace}<span class="legende"></span></div>`;
}

/** Un voyant : le nom seul, allumé selon le niveau du champ. */
function htmlVoyant(id: string, t: Tuile): string {
  return `<div class="voyant${t.action ? ' cliquable' : ''}" data-id="${id}" data-champ="${echapper(t.champ)}"><span class="lampe"></span><span class="nom">${echapper(libelleTuile(t.champ))}</span><span class="legende"></span></div>`;
}

/** Une valeur de la ligne de tête : le texte seul, sans nom ni jauge. */
function htmlElementLigne(id: string, t: Tuile): string {
  return `<span class="element" data-id="${id}" data-champ="${echapper(t.champ)}" title="${echapper(libelleTuile(t.champ))}"><span class="mesure"><span class="valeur"><b></b><i></i></span></span></span>`;
}

function construireCote(): void {
  const mode = modeAffiche_;
  oublier('tuile/');
  oublier('toutes/');
  oublier('volet/');
  const journal = $<HTMLElement>('#journal');
  const infos = $<HTMLElement>('#infos');
  const toutes = $<HTMLElement>('#toutes');
  const vue = etat.vue;
  document.querySelectorAll<HTMLElement>('#vues .onglet').forEach((el) => el.classList.toggle('actif', el.dataset.vue === vue));
  journal.hidden = vue !== 'journal';
  infos.hidden = vue === 'journal';
  const volet = etat.volet ? etat.boutons?.volets[etat.volet] : undefined;
  // Les actions prennent la place des boutons de la page seulement quand il y en a à montrer :
  // jeu fermé, la liste est inconnue, et masquer la page laissait l'écran vide (#32). Le calque
  // des actions reste alors caché : vide mais posé sur la page, il avalait ses appuis (#32).
  const actionsMontrees = (vue === 'actions' && etat.actions.liste !== null) || (vue === 'touches' && etat.boutons !== null) || (vue === 'tableau' && volet !== undefined);
  toutes.hidden = !actionsMontrees;
  toutes.classList.toggle('volet', vue === 'tableau' && volet !== undefined);
  $<HTMLElement>('#centre').classList.toggle('masque', actionsMontrees);

  const sections = sectionsDe(mode);
  // Une page à cockpit élargit le panneau (#52), sauf pendant la liste « Actions », dont la
  // grille de dix colonnes a besoin de toute la largeur du centre.
  // Sur une tablette, le panneau est toujours large : la grille des actions est ailleurs.
  const large = forme.forme !== 'bande' || (estLarge(sections) && vue !== 'actions' && vue !== 'touches');
  scene.classList.toggle('large', large);
  scene.style.setProperty('--voyants-rangee', String(large ? GEOMETRIE.voyantsParRangeeLarge : GEOMETRIE.voyantsParRangee));
  const ligne = sections[0]?.style === 'ligne' ? sections[0] : undefined;
  $<HTMLElement>('#ligne').innerHTML = ligne ? ligne.tuiles.map((t, k) => htmlElementLigne(`tuile/${mode}/0/${k}`, t)).join('<span class="sep">·</span>') : '';

  if (vue === 'actions') {
    construireActions(mode);
  } else if (vue === 'touches') {
    construireTouches();
  } else if (vue === 'tableau') {
    if (volet) construireVolet(etat.volet!, volet);
    infos.innerHTML = `<div class="tableau">${sections
      .map((s, i) => {
        // Une section vide (ses champs inconnus ignorés) ne compte pas dans la hauteur : elle ne se dessine pas.
        if (s.style === 'cockpit') return `<section class="section cockpit" data-section="${i}">${htmlCockpit()}</section>`;
        if (s.style === 'vitaux') return `<section class="section vitaux" data-section="${i}">${htmlVitaux()}</section>`;
        if (s.style === 'ligne' || s.tuiles.length === 0) return '';
        const id = (k: number) => `tuile/${mode}/${i}/${k}`;
        const corps =
          s.style === 'voyants'
            ? `<div class="voyants">${s.tuiles.map((t, k) => htmlVoyant(id(k), t)).join('')}</div>`
            : `<div class="tuiles">${s.tuiles.map((t, k) => htmlTuile(id(k), t)).join('')}</div>`;
        return `<section class="section" data-section="${i}"><h3>${echapper(s.titre)}</h3>${corps}</section>`;
      })
      .join('')}</div>`;
  }
  // Les tuiles et voyants qui envoient une action, ou qui réagissent à l'appui.
  sections.forEach((s, i) =>
    s.tuiles.forEach((t, k) => {
      const id = `tuile/${mode}/${i}/${k}`;
      const el = scene.querySelector(`#cote [data-id="${CSS.escape(id)}"]`);
      if (!el) return;
      if (t.action) {
        const bouton: Bouton = { libelle: libelleTuile(t.champ), action: t.action };
        affiches.set(id, { bouton, elements: [el], voyantDe: etat.voyantParAction.get(t.action) });
        el.addEventListener('pointerdown', (e) => appuyer(id, bouton, el, e as PointerEvent));
      } else {
        el.addEventListener('pointerdown', () => toucherTuile(t.champ, t.trace === true));
      }
    }),
  );
  majBoutons();
  majInfos();
}

/** Une tuile sans action : la tuile « lien » relance la connexion, « navigation » remonte, une trace change de fenêtre. */
function toucherTuile(champ: string, trace: boolean): void {
  if (champ === 'lien') envoyer({ type: 'reconnecter' });
  else if (champ === 'navigation') etat.remontee += 1;
  else if (trace) {
    const i = FENETRES_TRACE_S.indexOf((etat.fenetres.get(champ) ?? 60) as (typeof FENETRES_TRACE_S)[number]);
    etat.fenetres.set(champ, FENETRES_TRACE_S[(i + 1) % FENETRES_TRACE_S.length]!);
  }
  majInfos();
}

/** Une page de `volets` (#86), à la place des boutons ; le tableau reste à droite. */
function construireVolet(nom: string, v: Groupe): void {
  const toutes = $<HTMLElement>('#toutes');
  toutes.innerHTML = `<section class="groupe"${v.couleur ? ` data-couleur="${v.couleur}"` : ''}><h2>${echapper(v.titre)}<span class="pages"><button class="retour">Back</button></span></h2><div class="grille">${v.boutons
    .map((b, j) => htmlCarte(`volet/${nom}/${j}`, b))
    .join('')}</div></section>`;
  toutes.querySelector('.retour')!.addEventListener('pointerdown', () => {
    etat.volet = null;
    construireCote();
  });
  v.boutons.forEach((b, j) => {
    for (const { id, bouton } of avecCotes(`volet/${nom}/${j}`, b)) {
      const el = toutes.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (!el) continue;
      affiches.set(id, { bouton, elements: [el] });
      el.addEventListener('pointerdown', (e) => appuyer(id, bouton, el, e as PointerEvent));
    }
  });
}

/** La page « Keys » (#84) : la liste au centre, ou la grille des touches pour le bouton choisi. */
function construireTouches(): void {
  const boutons = etat.boutons ? boutonsReglables(etat.boutons) : [];
  const b = etat.touchesModifiables ? boutons.find((x) => x.touche === etat.saisie?.touche) : undefined;
  if (!b) etat.saisie = null;
  $<HTMLElement>('#infos').innerHTML = htmlPanneauTouches(etat.saisie, b, etat.touchesModifiables);
  $<HTMLElement>('#toutes').innerHTML = etat.saisie ? htmlGrilleCles(etat.saisie) : htmlListeTouches(boutons, (n) => icone(n));
}

/** Un appui dans la page « Keys », au centre ou dans le panneau. */
function toucherPageTouches(e: Event): void {
  if (etat.vue !== 'touches') return;
  const el = (e.target as Element).closest<HTMLElement>('[data-touche],[data-cle],[data-geste]');
  if (!el || el.matches(':disabled')) return;
  const { touche, cle, geste } = el.dataset;
  if (geste === 'fermer') return ouvrirVue('touches');
  if (touche && etat.touchesModifiables && etat.boutons) {
    const b = boutonsReglables(etat.boutons).find((x) => x.touche === touche);
    if (b) etat.saisie = commencerSaisie(b);
  } else if (etat.saisie && cle) etat.saisie = toucherCle(etat.saisie, cle);
  else if (geste === 'annuler') etat.saisie = null;
  else if (etat.saisie && (geste === 'enregistrer' || geste === 'defaut')) {
    const raccourci = geste === 'defaut' ? null : combinaison(etat.saisie);
    if (geste === 'enregistrer' && raccourci === null) return;
    const demande = prochaineDemande++;
    demandesTouche.set(demande, setTimeout(() => conclureTouche(demande, 'No answer'), ATTENTE_MAX_MS));
    if (!envoyer({ type: 'touche', touche: etat.saisie.touche, raccourci, demande })) conclureTouche(demande, 'Bridge offline');
    return;
  }
  construireCote();
}
const demandesTouche = new Map<number, ReturnType<typeof setTimeout>>();

/** `refus` nul : enregistrée, retour à la liste, qui montre la touche. Sinon la raison, sans rien perdre. */
function conclureTouche(demande: number, refus: string | null): boolean {
  if (!demandesTouche.has(demande)) return false;
  clearTimeout(demandesTouche.get(demande));
  demandesTouche.delete(demande);
  if (refus === null) etat.saisie = null;
  else if (etat.saisie) etat.saisie.message = refus;
  if (etat.vue === 'touches') construireCote();
  return true;
}
for (const zone of ['#toutes', '#infos']) $<HTMLElement>(zone).addEventListener('pointerdown', toucherPageTouches);

function construireActions(mode: Mode): void {
  const panneau = $<HTMLElement>('#infos');
  const toutes = $<HTMLElement>('#toutes');
  const liste = etat.actions.liste;
  if (!etat.boutons || liste === null) {
    panneau.innerHTML = `<div class="vide-titre">Action list unknown</div><div class="vide-texte">${echapper(etat.actions.erreur ?? 'Game offline')}</div>`;
    toutes.innerHTML = '';
    return;
  }
  const categories = actionsDeLaPage(etat.boutons, mode, liste);
  if (!categories.some((c) => c.categorie === etat.categorie[mode])) etat.categorie[mode] = categories[0]?.categorie;
  const active = categories.find((c) => c.categorie === etat.categorie[mode]);
  panneau.innerHTML = categories.length
    ? // Au-delà de huit (la page vol depuis #28), deux colonnes : la liste tient sans défiler.
      `<div class="categories${categories.length > 8 ? ' deux' : ''}">${categories
        .map(
          (c) =>
            `<button class="categorie${c === active ? ' actif' : ''}" data-categorie="${echapper(c.categorie)}"><span>${echapper(libelleCategorie(c.categorie))}</span><span class="compte">${c.actions.length}</span></button>`,
        )
        .join('')}</div>`
    : `<div class="vide-titre">No game action here</div>`;
  panneau.querySelectorAll<HTMLButtonElement>('.categorie').forEach((el) =>
    el.addEventListener('pointerdown', () => {
      etat.categorie[mode] = el.dataset.categorie;
      etat.pageCategorie = 0;
      construireCote();
    }),
  );
  if (!active) {
    toutes.innerHTML = '';
    return;
  }
  const p = pageActions(active.actions, etat.pageCategorie, grilleActions(forme).parPage);
  etat.pageCategorie = p.page;
  const pages = p.pages > 1 ? `<button class="page" data-sens="-1">‹</button><span>${p.page + 1}/${p.pages}</span><button class="page" data-sens="1">›</button>` : '';
  // « Back » rend la page, comme l'onglet Actions, mais sous la main, près de la liste (#32).
  toutes.innerHTML = `<h2>${echapper(libelleCategorie(active.categorie))}<span class="pages">${pages}<button class="retour">Back</button></span></h2><div class="grille-actions">${p.actions
    .map((a) => {
      const marques = `${a.holdable ? ' maintenable' : ''}${ACTIONS_A_CONFIRMER.has(a.action_name) ? ' a-confirmer' : ''}`;
      return `<button class="btn${marques}" data-id="toutes/${echapper(a.action_name)}"><span>${echapper(libelleAction(a.action_name))}</span><span class="legende"></span></button>`;
    })
    .join('')}</div>`;
  toutes.querySelector<HTMLButtonElement>('.retour')?.addEventListener('pointerdown', () => ouvrirVue('actions'));
  toutes.querySelectorAll<HTMLButtonElement>('.page').forEach((el) =>
    el.addEventListener('pointerdown', () => {
      etat.pageCategorie += Number(el.dataset.sens);
      construireCote();
    }),
  );
  for (const a of p.actions) {
    const id = `toutes/${a.action_name}`;
    const el = toutes.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!el) continue;
    const bouton: Bouton = { libelle: libelleAction(a.action_name), action: a.action_name };
    affiches.set(id, { bouton, elements: [el], voyantDe: etat.voyantParAction.get(a.action_name) });
    el.addEventListener('pointerdown', (e) => appuyer(id, bouton, el, e as PointerEvent));
  }
}

/** La lecture d'une tuile, d'un voyant ou d'un élément de la ligne : champ, ou tuile spéciale. */
function lecture(champ: string): { texte: string; unite: string; niveau: string; barre?: number; repere?: boolean; clignote?: boolean } {
  const d = etat.donnees;
  if (champ === 'lien') {
    const p = pastille(etat.pontJoint ? (etat.synthese?.etat.code ?? 'demarrage') : null);
    return {
      texte: p.texte,
      unite: etat.synthese?.tramesParSeconde ? `${etat.synthese.tramesParSeconde} fps` : '',
      niveau: p.ton === 'bon' ? 'actif' : p.ton === 'mauvais' ? 'danger' : 'normal',
    };
  }
  if (champ === 'navigation') {
    const chaine = chaineLieux(d);
    if (!chaine.length) return { texte: '—', unite: '', niveau: 'absent' };
    const n = etat.remontee % chaine.length;
    return { texte: chaine[chaine.length - 1 - n]!, unite: chaine.length > 1 ? `${chaine.length - n}/${chaine.length}` : '', niveau: 'normal' };
  }
  const c = CHAMPS_PAR_ID.get(champ);
  return c ? formater(c, lireChamp(d, c)) : { texte: '—', unite: '', niveau: 'absent' };
}

/** Valeurs du tableau et de la ligne de tête, niveaux des sections, à chaque trame. */
function majInfos(): void {
  const mode = modeAffiche_;
  const d = etat.donnees;
  const maintenant = Date.now();
  // Les traces se nourrissent même tableau fermé : la courbe est prête quand on y revient.
  for (const s of sectionsDe(mode)) {
    for (const t of s.tuiles) {
      if (!t.trace) continue;
      const c = CHAMPS_PAR_ID.get(t.champ);
      if (c) traces.ajouter(c.id, formater(c, lireChamp(d, c)).nombre, maintenant);
    }
  }
  majMesuresBoutons();
  document.querySelectorAll<HTMLElement>('#cote [data-champ]').forEach((el) => {
    const champ = el.dataset.champ ?? '';
    const a = lecture(champ);
    majMesure(el, a);
    if (el.classList.contains('avec-trace')) {
      const s = etat.fenetres.get(champ) ?? 60;
      el.querySelector('polyline')!.setAttribute('points', cheminTrace(traces.fenetre(champ, s, maintenant), s, maintenant, 300, 34));
      el.querySelector('.fenetre')!.textContent = s >= 60 ? `${s / 60} min` : `${s} s`;
    }
  });
  const cockpit = document.querySelector('#infos .cockpit');
  if (cockpit) majCockpit(cockpit, d);
  const vitaux = document.querySelector('#infos .vitaux');
  if (vitaux) majVitaux(vitaux, d);
  // Le titre d'une section prend la couleur de son pire champ : une alerte se voit de loin.
  const sections = sectionsDe(mode);
  document.querySelectorAll<HTMLElement>('#infos .section').forEach((el) => {
    const s = sections[Number(el.dataset.section)];
    el.dataset.niveau = s ? niveauSection(s, d) : 'normal';
  });
}

$<HTMLElement>('#vues').addEventListener('pointerdown', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('.onglet');
  const vue = el?.dataset.vue as 'journal' | 'actions' | 'touches' | undefined;
  if (vue) ouvrirVue(vue);
});

/** Un second appui sur la vue ouverte rend le tableau. */
function ouvrirVue(vue: 'journal' | 'actions' | 'touches'): void {
  etat.saisie = null;
  etat.volet = null;
  etat.vue = etat.vue === vue ? 'tableau' : vue;
  construireCote();
}

function indexerVoyantsParAction(): void {
  etat.voyantParAction = new Map();
  if (!etat.boutons) return;
  for (const { id, bouton } of tousLesBoutons(etat.boutons)) {
    if (bouton.action && bouton.voyant && !etat.voyantParAction.has(bouton.action)) etat.voyantParAction.set(bouton.action, id);
  }
}

// --- lien avec le pont ---

armerCoquille();

const parametres = new URLSearchParams(location.search);
/**
 * La page servie par le pont lui-même, à un téléphone ou une tablette (#40) : l'hôte et le
 * port sont ceux de son adresse, seul le jeton reste dans l'URL.
 */
const servie = location.protocol === 'http:' && !parametres.has('ws');
const port = parametres.get('ws') ?? (servie ? location.port : null);
const jeton = parametres.get('jeton');
/** Le pont du PC du jeu, en mode réseau (#33) ; sinon la boucle locale. */
const hote = parametres.get('hote') ?? (servie ? location.hostname : '127.0.0.1');
/** Le pont n'a pas pu démarrer : la coquille ouvre quand même l'écran, avec la raison. */
const erreurDemarrage = parametres.get('erreur');
/** Le lien vers le pont est inutilisable : il ne relève pas de boutons.json (#33). */
let erreurLien: string | null = null;

function brancher(): void {
  if (erreurDemarrage) return;
  if (!port || !jeton) {
    erreurLien = 'incomplete URL: ?ws=<port>&jeton=<token> expected.';
    majAlerte();
    return;
  }
  // Un hôte du LAN : une IPv4 privée, sur le port du pont réseau, le seul que la CSP lui permet.
  if (!lienAccepte(hote, port)) {
    erreurLien = `${hote}:${port} refused, a private IPv4 on port ${PORT_RESEAU} only.`;
    majAlerte();
    return;
  }
  const ws = new WebSocket(`ws://${hote}:${encodeURIComponent(port)}/?jeton=${encodeURIComponent(jeton)}`);
  ws.addEventListener('open', () => {
    etat.pontJoint = true;
    majPastille();
  });
  ws.addEventListener('close', () => {
    etat.pontJoint = false;
    abandonnerAttentes();
    etat.actions = { liste: null, erreur: null };
    etat.voyants = {};
    etat.donnees = null;
    traces.vider();
    rendre();
    if (etat.vue === 'actions') construireCote();
    setTimeout(brancher, 1000);
  });
  ws.addEventListener('message', (m) => {
    let msg: MessagePont;
    try {
      msg = JSON.parse(String(m.data)) as MessagePont;
    } catch {
      return;
    }
    recevoir(msg);
  });
  envoyer = (msg) => {
    if (ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };
}

/** Faux : le pont n'est pas joint, rien n'est parti. */
let envoyer: (msg: MessageInterface) => boolean = () => false;

let construireRailFait = false;
function recevoir(msg: MessagePont): void {
  switch (msg.type) {
    case 'bonjour':
      etat.simulation = msg.simulation;
      etat.boutons = msg.boutons;
      etat.erreursBoutons = msg.erreursBoutons;
      etat.touchesModifiables = msg.touchesModifiables;
      etat.synthese = msg.synthese;
      etat.journal = msg.journal;
      etat.actions = msg.actions;
      etat.voyants = msg.voyants;
      etat.donnees = msg.donnees;
      etat.pageRendue = null;
      indexerVoyantsParAction();
      construireRail();
      construireRailFait = true;
      break;
    case 'synthese':
      etat.synthese = msg.synthese;
      break;
    case 'evenements':
      etat.journal = [...etat.journal, ...msg.evenements].slice(-50);
      break;
    case 'actions':
      etat.actions = msg.actions;
      if (etat.vue === 'actions') construireCote();
      break;
    case 'donnees':
      etat.donnees = msg.donnees;
      // Jeu fermé : une courbe d'avant ne doit pas se raccorder à celle d'après.
      if (!msg.donnees) traces.vider();
      majGroupes();
      majAlertes();
      majInfos();
      return;
    case 'voyants':
      etat.voyants = msg.voyants;
      break;
    case 'resultat_action':
      if (conclureTouche(msg.demande, msg.statut === 'OK' ? null : msg.message || libelleStatut(msg.statut))) return;
      conclure(msg.demande, msg.statut);
      return;
    case 'boutons':
      etat.boutons = msg.boutons;
      etat.erreursBoutons = msg.erreursBoutons;
      etat.pageRendue = null;
      indexerVoyantsParAction();
      construireRail();
      break;
  }
  rendre();
}

$<HTMLElement>('#journal').addEventListener('pointerdown', (e) => {
  if ((e.target as Element).closest('.erreur-actions')) envoyer({ type: 'rafraichir_actions' });
});

if (!construireRailFait) construireRail();
rendre();
brancher();
