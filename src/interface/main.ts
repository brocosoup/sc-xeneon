// L'interface du Xeneon Edge : rendu de la scène 2560×720 et lien WebSocket avec le pont.
//
// Le DOM d'une page est construit une fois par changement de mode ou de boutons.json ;
// chaque message du pont ne fait ensuite que changer des classes et des textes.

import { MODES, type Bouton, type ConfigBoutons, type Emplacement, type PageMode } from '../commun/boutons';
import type { EvenementJeu, Mode, Synthese } from '../commun/messages';
import type { EtatActions, MessageInterface, MessagePont } from '../commun/protocole';
import type { EtatVoyant } from '../commun/voyants';
import { icone } from './icones';
import { basculerForcage, disponibilite, LEGENDES, libelleInterface, modeAffiche, pastille, rendreContrat } from './logique';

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
};

/** Boutons de la page affichée, par identifiant (le même que celui des voyants côté pont). */
let affiches = new Map<string, { bouton: Bouton; elements: Element[] }>();

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T;
const scene = $<HTMLDivElement>('#scene');

// --- mise à l'échelle ---

function ajuster(): void {
  const k = Math.min(window.innerWidth / 2560, window.innerHeight / 720);
  scene.style.transform = `translate(${(window.innerWidth - 2560 * k) / 2}px, ${(window.innerHeight - 720 * k) / 2}px) scale(${k})`;
}
window.addEventListener('resize', ajuster);
ajuster();

// Pas de menu contextuel ni de zoom au doigt sur un écran de commande.
window.addEventListener('contextmenu', (e) => e.preventDefault());

// --- construction ---

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function htmlBouton(id: string, b: Bouton, classes: string, style = ''): string {
  return `<button class="btn ${classes}" data-id="${id}" style="${style}">${icone(b.icone)}<span>${echapper(b.libelle)}</span><span class="legende"></span></button>`;
}

function construireRail(): void {
  const rail = $<HTMLElement>('#rail');
  const titres: Record<Mode, string> = { a_pied: 'On foot', vol: 'Flight', combat: 'Combat', minage: 'Mining', recuperation: 'Salvage' };
  rail.innerHTML = MODES.map(
    (m) =>
      `<button class="mode" data-mode="${m}">${icone(m)}<span>${echapper(etat.boutons?.modes[m].titre ?? titres[m])}</span><span class="etiquette"></span></button>`,
  ).join('');
  rail.querySelectorAll<HTMLButtonElement>('.mode').forEach((el) => {
    el.addEventListener('pointerdown', () => {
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
  return [
    construireRoue(page, mode),
    `<div class="colonne-b">`,
    b('pit_menu', 'horizontal', 'top:25px;height:140px'),
    b('chat', '', 'top:185px;height:145px'),
    b('accept', '', 'top:347px;height:145px'),
    b('decline', '', 'top:510px;height:145px'),
    `</div>`,
    b('repool', 'grand', 'left:655px;top:25px;width:232px;height:305px'),
    b('underbarrel', 'horizontal', 'left:655px;top:348px;width:232px;height:142px'),
    b('reload_ub', 'horizontal', 'left:655px;top:510px;width:232px;height:145px'),
    curseur(907, 'tractor_plus', 'tractor_moins', 'Tractor', 'faisceau'),
    curseur(1043, 'zero_plus', 'zero_moins', 'Zero', 'viseur'),
    b('lower', '', 'left:907px;top:348px;width:116px;height:142px;font-size:16px'),
    b('drop', '', 'left:1043px;top:348px;width:116px;height:142px;font-size:16px'),
    b('customise', '', 'left:907px;top:510px;width:116px;height:145px;font-size:14px'),
    b('camera', '', 'left:1043px;top:510px;width:116px;height:145px;font-size:16px'),
    b('signal_oui', '', 'left:1195px;top:25px;width:148px;height:118px;border-radius:16px 0 0 16px'),
    b('signal_non', '', 'left:1344px;top:25px;width:148px;height:118px;border-radius:0 16px 16px 0'),
    `<div class="signaux-titre">Signals · weapon drawn</div>`,
    b('signal_avant', '', 'left:1195px;top:188px;width:148px;height:150px;border-radius:16px 0 0 0'),
    b('signal_stop', '', 'left:1344px;top:188px;width:148px;height:150px;border-radius:0 16px 0 0'),
    b('signal_gauche', '', 'left:1195px;top:339px;width:148px;height:151px;border-radius:0 0 0 16px'),
    b('signal_droite', '', 'left:1344px;top:339px;width:148px;height:151px;border-radius:0 0 16px 0'),
    b('rescue', 'sauvetage', 'left:1195px;top:510px;width:140px;height:145px'),
    b('starmap', '', 'left:1353px;top:510px;width:139px;height:145px'),
  ].join('');
}

function construireGrille(page: PageMode, mode: Mode): string {
  const groupes = (page.groupes ?? [])
    .map(
      (g, i) =>
        `<section class="groupe"><h2>${echapper(g.titre)}</h2><div class="grille">${g.boutons
          .map((bt, j) => htmlBouton(`${mode}/g${i}/${j}`, bt, ''))
          .join('')}</div></section>`,
    )
    .join('');
  return `<div class="groupes">${groupes}</div>`;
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
    return;
  }
  colonne.innerHTML = page.colonne
    .map((b, i) => htmlBouton(`${mode}/colonne/${i}`, b, i === 0 ? 'grand' : ''))
    .join('');
  centre.innerHTML = page.disposition === 'maquette' ? construireMaquette(page, mode) : construireGrille(page, mode);

  affiches = new Map();
  const tous: Array<[string, Bouton]> = [
    ...page.colonne.map((b, i) => [`${mode}/colonne/${i}`, b] as [string, Bouton]),
    ...Object.entries(page.emplacements ?? {}).map(([k, b]) => [`${mode}/${k}`, b!] as [string, Bouton]),
    ...(page.groupes ?? []).flatMap((g, i) => g.boutons.map((b, j) => [`${mode}/g${i}/${j}`, b] as [string, Bouton])),
  ];
  for (const [id, bouton] of tous) {
    const elements = [...scene.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)];
    affiches.set(id, { bouton, elements });
    for (const el of elements) el.addEventListener('pointerdown', () => appuyer(id, bouton, el));
  }
  etat.derniereEmote = null;
}

// --- appui ---

function appuyer(id: string, bouton: Bouton, el: Element): void {
  el.classList.add('appuye');
  setTimeout(() => el.classList.remove('appuye'), 140);
  // La roue : une emote touchée devient celle que le centre rejoue.
  if (id.includes('/emote_') && !id.endsWith('/emote_centre')) {
    etat.derniereEmote = { libelle: bouton.libelle, action: bouton.action };
    const t = document.getElementById('emote-centre');
    if (t) t.textContent = bouton.libelle;
  }
  // Déclenchement dans le jeu : phase « actions » (#1). Ici, aucun message n'est envoyé.
}

// --- mises à jour ---

function majBoutons(): void {
  for (const { bouton, elements } of affiches.values()) {
    const d = disponibilite(bouton, etat.actions.liste);
    for (const el of elements) {
      el.classList.toggle('sans-action', d === 'sans-action');
      el.classList.toggle('absente', d === 'absente');
      el.classList.toggle('a-verifier', bouton.a_verifier === true);
      const legende = el.querySelector('.legende');
      if (legende) legende.textContent = LEGENDES[d];
    }
  }
  for (const [id, { elements }] of affiches) {
    const v = etat.voyants[id];
    for (const el of elements) {
      el.classList.toggle('allume', v === true);
      el.classList.toggle('eteint', v === false);
    }
  }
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
    .map((e) => `<li><span class="heure">${heure(e.heureJeuMs)}</span><span>${echapper(libelleInterface(e.type))}</span></li>`)
    .join('')}</ul>`;
}

function majAlerte(): void {
  const el = $<HTMLElement>('#alerte');
  const lignes = erreurDemarrage
    ? ['sc-xeneon cannot start:', erreurDemarrage]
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
  majRail(mode);
  majBoutons();
  majPastille();
  majContrat();
  majJournal();
  majAlerte();
}

// --- lien avec le pont ---

const parametres = new URLSearchParams(location.search);
const port = parametres.get('ws');
const jeton = parametres.get('jeton');
/** Le pont n'a pas pu démarrer : la coquille ouvre quand même l'écran, avec la raison. */
const erreurDemarrage = parametres.get('erreur');

function brancher(): void {
  if (erreurDemarrage) return;
  if (!port || !jeton) {
    etat.erreursBoutons = ['URL incomplète : ?ws=<port>&jeton=<jeton> attendus (le pont les affiche au démarrage).'];
    majAlerte();
    return;
  }
  const ws = new WebSocket(`ws://127.0.0.1:${encodeURIComponent(port)}/?jeton=${encodeURIComponent(jeton)}`);
  ws.addEventListener('open', () => {
    etat.pontJoint = true;
    majPastille();
  });
  ws.addEventListener('close', () => {
    etat.pontJoint = false;
    etat.actions = { liste: null, erreur: null };
    etat.voyants = {};
    rendre();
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
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
}

let envoyer: (msg: MessageInterface) => void = () => {};

let construireRailFait = false;
function recevoir(msg: MessagePont): void {
  switch (msg.type) {
    case 'bonjour':
      etat.simulation = msg.simulation;
      etat.boutons = msg.boutons;
      etat.erreursBoutons = msg.erreursBoutons;
      etat.synthese = msg.synthese;
      etat.journal = msg.journal;
      etat.actions = msg.actions;
      etat.voyants = msg.voyants;
      etat.pageRendue = null;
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
      break;
    case 'voyants':
      etat.voyants = msg.voyants;
      break;
    case 'boutons':
      etat.boutons = msg.boutons;
      etat.erreursBoutons = msg.erreursBoutons;
      etat.pageRendue = null;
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
