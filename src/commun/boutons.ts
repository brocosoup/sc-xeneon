// Le modèle de config/boutons.json, et sa validation.
// Partagé par le pont et l'interface : aucun import Node ici.

import type { Mode } from './messages';
import { CHAMPS_PAR_ID, TUILES_SPECIALES } from './champs';
import { analyserRaccourci } from './raccourcis';

export const MODES: readonly Mode[] = ['a_pied', 'vol', 'minage', 'recuperation'];

/**
 * Comment un champ de télémétrie allume un voyant (d'après sc-field-catalog/fields.toml) :
 * - `booleen` : le champ vaut vrai ;
 * - `disponibilite` : un `Availability`, allumé si `active`, éteint sinon — `enabled` faux n'est
 *   pas « système absent », le jeu l'envoie pour un réglage coupé (#62) ; sans voyant si le
 *   message manque ;
 * - `deploiement` : un `VehicleComponentDeploymentState`, allumé si DEPLOYED ;
 * - `egal` : le champ vaut exactement `valeur` (une énumération : porte ouverte, master mode…).
 */
export interface Voyant {
  chemin: string;
  type: 'booleen' | 'disponibilite' | 'deploiement' | 'egal';
  valeur?: string;
  /** Allumé quand le champ dit le contraire (découplé = « coupled » inactif). */
  inverse?: boolean;
}

/** Une condition qui met un bouton en alerte, et le mot court qui dit pourquoi. */
export interface AlerteBouton extends Voyant {
  texte: string;
}

export interface Bouton {
  libelle: string;
  /** Nom d'icône de src/interface/icones.ts ; sans icône, le libellé seul. */
  icone?: string;
  /** Nom d'action du jeu ; `null` : aucun correspondant connu, bouton grisé. */
  action: string | null;
  voyant?: Voyant;
  /**
   * Vraie, cette condition (écrite comme un voyant) passe le bouton en alerte et met `texte` à la
   * place de sa légende (#92). Sans donnée, pas d'alerte. Affichage seulement : rien ne part au jeu.
   */
  alerte?: AlerteBouton;
  /** Le rapprochement entre le libellé et l'action est une supposition à confirmer. */
  a_verifier?: boolean;
  note?: string;
  /**
   * Action maintenable seulement : maintien fixe demandé au jeu, en ms (10 s au plus),
   * quelle que soit la durée de l'appui. Sans lui, le maintien suit la durée de l'appui.
   * Avec un raccourci : la durée pendant laquelle la combinaison reste enfoncée (2 s au plus).
   */
  maintien_ms?: number;
  /**
   * À la place d'une action (`action` à null) : une combinaison de touches envoyée au jeu,
   * comme le ferait un clavier (src/commun/raccourcis.ts), forme normalisée.
   */
  raccourci?: string;
  /**
   * L'action du jeu que la touche déclenche (nom de defaultProfile.xml) : le joueur peut alors
   * changer la touche depuis l'écran (#84). Avec `raccourci` vide ou absent, le jeu n'a pas de
   * touche par défaut et le bouton attend la sienne.
   */
  touche?: string;
  /** La touche livrée, quand le joueur en a choisi une autre ; '' : le jeu n'en a pas. */
  raccourci_livre?: string;
  /**
   * Un champ de champs.ts affiché dans le bouton : valeur, unité et jauge (#26). Sans
   * action ni raccourci, le bouton n'envoie rien : c'est un instrument, pas un bouton grisé.
   */
  champ?: string;
  /**
   * À la place d'une action (`action` à null) : ouvre une vue du panneau de droite de
   * l'appli, comme ses boutons Log et Actions, et n'envoie rien au jeu (#30).
   */
  vue?: VueBouton;
  /** De part et d'autre d'une carte large (#86) : un cran de moins, un cran de plus. */
  moins?: Bouton;
  plus?: Bouton;
  /** À la place d'une action : maintenu, ouvre cette page de `volets` (#86). Rien ne part au jeu. */
  volet?: string;
  /** Dans un groupe : la carte prend les deux colonnes (#54), pour une commande qui doit se trouver sans chercher. */
  large?: boolean;
}

/** Les vues que peut ouvrir un bouton : celles de la tête du panneau de droite. */
export const VUES_BOUTON = ['actions', 'journal'] as const;
export type VueBouton = (typeof VUES_BOUTON)[number];

/** Une case d'une section du tableau : un champ de champs.ts, ou une tuile spéciale. */
export interface Tuile {
  champ: string;
  /** Un appui sur la tuile envoie cette action, par le même chemin qu'un bouton. */
  action?: string;
  /** Une courbe des dernières valeurs ; un appui change la fenêtre (10 s, 60 s, 5 min). */
  trace?: boolean;
}

/**
 * Comment une section se dessine (#26) :
 * - `tuiles` : une case par champ, valeur et jauge ;
 * - `voyants` : une pastille par champ, allumée ou non, pour les états tout-ou-rien ;
 * - `ligne` : les valeurs à la suite, en tête du tableau (le vaisseau, le joueur) ;
 * - `cockpit` : le dessin de la page de vol (#52), cadrans et anneaux, sans titre ; ses
 *   tuiles nomment les champs que le dessin lit, et le panneau qui le contient s'élargit ;
 * - `vitaux` : le dessin des constantes vitales de la page à pied (#58), dans le panneau
 *   étroit ; comme le cockpit, ses tuiles nomment les champs qu'il lit.
 */
export const STYLES_SECTION = ['tuiles', 'voyants', 'ligne', 'cockpit', 'vitaux'] as const;
/** Les styles dessinés : une image, pas des cases. Ils n'envoient rien et n'ont pas de titre. */
export const STYLES_DESSIN: readonly StyleSection[] = ['cockpit', 'vitaux'];
export type StyleSection = (typeof STYLES_SECTION)[number];

/** Les formats qu'un voyant sait montrer : un état, pas une valeur. */
export const FORMATS_VOYANT = ['booleen', 'disponibilite', 'annonciateur'] as const;

/** Une section du tableau de droite : toutes s'affichent ensemble, sans onglet (#26). */
export interface Section {
  titre: string;
  style: StyleSection;
  tuiles: Tuile[];
}

/** Un raccourci tenu (#44) reste une touche enfoncée un instant, pas un appui prolongé. */
export const MAINTIEN_RACCOURCI_MAX_MS = 2000;

/** Emplacements de la page « maquette », dans l'ordre où la maquette les dispose. */
export const EMPLACEMENTS_MAQUETTE = [
  'emote_haut',
  'emote_droite_haut',
  'emote_droite_bas',
  'emote_gauche_bas',
  'emote_gauche_haut',
  'emote_centre',
  'chat',
  'accept',
  'decline',
  'repool',
  'underbarrel',
  'holster',
  'reload_ub',
  'tractor_plus',
  'tractor_moins',
  'zero_plus',
  'zero_moins',
  'lower',
  'lampe',
  'customise',
  'camera',
  'signal_oui',
  'signal_non',
  'signal_avant',
  'signal_stop',
  'signal_gauche',
  'signal_droite',
  'mode_tir',
  'starmap',
] as const;
export type Emplacement = (typeof EMPLACEMENTS_MAQUETTE)[number];

/** Les couleurs qu'un groupe peut prendre (#58) ; sans couleur, celle de son rang dans la page. */
export const COULEURS_GROUPE = ['cyan', 'violet', 'ambre', 'rouge', 'vert'] as const;
export type CouleurGroupe = (typeof COULEURS_GROUPE)[number];

export interface Groupe {
  titre: string;
  /** Un groupe partagé garde sa couleur d'une page à l'autre : Power est ambre partout. */
  couleur?: CouleurGroupe;
  boutons: Bouton[];
  /**
   * Le groupe ne se montre que si cette condition est vraie (#54), écrite comme un voyant :
   * Combat en SCM seulement, Quantum à sa place sinon. Sans donnée (pas de véhicule), la
   * condition est fausse, et `inverse` la rend vraie : un des deux groupes reste à l'écran.
   */
  visible?: Voyant;
}

export interface PageMode {
  titre: string;
  /** Sous la pastille du rail : jusqu'à quatre boutons, le premier en grand ; à quatre, les deux premiers en largeur. */
  colonne: Bouton[];
  disposition: 'maquette' | 'grille';
  /** Pour `maquette` : un bouton par emplacement (un emplacement absent reste vide). */
  emplacements?: Partial<Record<Emplacement, Bouton>>;
  /** Pour `grille` : des groupes, de gauche à droite. */
  groupes?: Groupe[];
  /** Les sections du tableau de droite, toutes à l'écran à la fois. */
  infos: Section[];
  /** Catégories de ListTriggerableActions rangées dans cette page (liste « Actions »). */
  categories: string[];
  /**
   * Listes nommées d'actions, montrées en tête de la liste « Actions » de la page, en plus
   * des catégories du jeu : une action d'un groupe reste aussi dans sa catégorie (#15).
   */
  groupesActions: GroupeActions[];
}

export interface GroupeActions {
  titre: string;
  actions: string[];
}

/** La clé d'un groupe dans la liste des catégories : aucune catégorie du jeu ne commence ainsi. */
export const PREFIXE_GROUPE = 'groupe:';

export interface ConfigBoutons {
  /** Des pages qu'un bouton maintenu ouvre par-dessus les autres (#86). */
  volets: Record<string, Groupe>;
  modes: Record<Mode, PageMode>;
  /** La page qui reçoit une catégorie qu'aucune page ne nomme (version future du jeu). */
  categorieInconnue: Mode;
}

/**
 * Actions qui ne partent qu'après un appui maintenu CONFIRMATION_MS, au relâcher :
 * celles que le plugin StarDeck de CIG marque « hold_to_confirm ». Un appui plus
 * court n'envoie rien. Le pont mesure lui-même la durée, entre le message « appui »
 * et le message « action » (pont.ts) : il ne croit pas une durée déclarée.
 */
export const ACTIONS_A_CONFIRMER: ReadonlySet<string> = new Set(['v_eject', 'v_emergency_exit', 'v_self_destruct', 'v_jettison_volatile_cargo']);
export const CONFIRMATION_MS = 1500;

export type ResultatValidation = { ok: true; config: ConfigBoutons; avertissements: string[] } | { ok: false; erreurs: string[] };

function texte(x: unknown): x is string {
  return typeof x === 'string';
}

/** Un nom d'action raisonnable, comme le pont l'exige à l'envoi. */
const NOM_ACTION = /^[A-Za-z0-9_.-]{1,128}$/;

function validerVoyant(brut: unknown, ou: string, erreurs: string[]): Voyant | undefined {
  const v = brut as Record<string, unknown>;
  const types = ['booleen', 'disponibilite', 'deploiement', 'egal'];
  if (typeof v !== 'object' || v === null || !texte(v.chemin) || !texte(v.type) || !types.includes(v.type)) {
    erreurs.push(`${ou} : { chemin, type: ${types.join(' | ')} } attendu`);
    return undefined;
  }
  if (v.type === 'egal' && !texte(v.valeur)) {
    erreurs.push(`${ou}.valeur : obligatoire pour le type « egal »`);
    return undefined;
  }
  return {
    chemin: v.chemin,
    type: v.type as Voyant['type'],
    valeur: texte(v.valeur) ? v.valeur : undefined,
    inverse: v.inverse === true,
  };
}

function validerBouton(b: unknown, ou: string, erreurs: string[], avert: string[]): Bouton | undefined {
  if (typeof b !== 'object' || b === null) {
    erreurs.push(`${ou} : un objet est attendu`);
    return undefined;
  }
  const o = b as Record<string, unknown>;
  if (!texte(o.libelle)) erreurs.push(`${ou}.libelle : texte attendu`);
  if (o.action !== null && !texte(o.action)) erreurs.push(`${ou}.action : texte ou null attendu`);
  if (o.icone !== undefined && !texte(o.icone)) erreurs.push(`${ou}.icone : texte attendu`);
  const action = (o.action as string | null) ?? null;
  const voyant = o.voyant === undefined ? undefined : validerVoyant(o.voyant, `${ou}.voyant`, erreurs);
  let alerte: AlerteBouton | undefined;
  if (o.alerte !== undefined) {
    const v = validerVoyant(o.alerte, `${ou}.alerte`, erreurs);
    const mot = (o.alerte as Record<string, unknown> | null)?.texte;
    if (!texte(mot) || !mot) erreurs.push(`${ou}.alerte.texte : texte attendu`);
    else if (v) alerte = { ...v, texte: mot };
  }
  let maintien: number | undefined;
  if (o.maintien_ms !== undefined) {
    if (typeof o.maintien_ms !== 'number' || !Number.isFinite(o.maintien_ms) || o.maintien_ms < 1) erreurs.push(`${ou}.maintien_ms : nombre de ms attendu`);
    else maintien = Math.min(10_000, Math.round(o.maintien_ms));
  }
  let raccourci: string | undefined;
  let touche: string | undefined;
  if (o.touche !== undefined) {
    if (!texte(o.touche) || !NOM_ACTION.test(o.touche)) erreurs.push(`${ou}.touche : nom d'action du jeu attendu`);
    else if (action !== null) erreurs.push(`${ou} : une action de l'API n'a pas de touche à régler`);
    else touche = o.touche;
  }
  // Vide avec `touche` : le jeu n'a pas de touche par défaut, le joueur choisira la sienne.
  if (o.raccourci !== undefined && !(o.raccourci === '' && touche)) {
    const r = analyserRaccourci(o.raccourci);
    if ('erreur' in r) erreurs.push(`${ou}.raccourci : ${r.erreur}`);
    else if (action !== null) erreurs.push(`${ou} : une action ou un raccourci, pas les deux`);
    else if (maintien !== undefined && r.touches.some((t) => t.molette)) erreurs.push(`${ou}.maintien_ms : un cran de molette ne se maintient pas`);
    else {
      raccourci = r.texte;
      // Une touche que le jeu veut tenue (ranger l'arme : R, 0,5 s) : tenue courte, plafonnée.
      if (maintien !== undefined) maintien = Math.min(MAINTIEN_RACCOURCI_MAX_MS, maintien);
    }
  }
  let champ: string | undefined;
  if (o.champ !== undefined) {
    if (!texte(o.champ) || !CHAMPS_PAR_ID.has(o.champ)) erreurs.push(`${ou}.champ : « ${String(o.champ)} » n'est pas un champ de src/commun/champs.ts`);
    else champ = o.champ;
  }
  let vue: VueBouton | undefined;
  if (o.vue !== undefined) {
    if (!(VUES_BOUTON as readonly unknown[]).includes(o.vue)) erreurs.push(`${ou}.vue : ${VUES_BOUTON.join(' ou ')} attendu`);
    else if (action !== null || raccourci !== undefined) erreurs.push(`${ou} : une vue de l'appli n'envoie rien au jeu, ni action ni raccourci`);
    else vue = o.vue as VueBouton;
  }
  let volet: string | undefined;
  if (o.volet !== undefined) {
    if (!texte(o.volet)) erreurs.push(`${ou}.volet : nom d'une page de « volets » attendu`);
    else if (action !== null || raccourci !== undefined || touche !== undefined || vue !== undefined) erreurs.push(`${ou} : un bouton qui ouvre un volet n'envoie rien au jeu`);
    else volet = o.volet;
  }
  const cotes: { moins?: Bouton; plus?: Bouton } = {};
  for (const c of ['moins', 'plus'] as const) {
    if (o[c] === undefined) continue;
    if (o.large !== true) erreurs.push(`${ou}.${c} : une carte « large » seulement`);
    cotes[c] = validerBouton(o[c], `${ou}.${c}`, erreurs, avert);
    if (cotes[c]?.moins || cotes[c]?.plus) erreurs.push(`${ou}.${c} : pas de bouton de côté sur un bouton de côté`);
  }
  return {
    libelle: texte(o.libelle) ? o.libelle : '?',
    icone: texte(o.icone) ? o.icone : undefined,
    action,
    voyant,
    ...(alerte ? { alerte } : {}),
    a_verifier: o.a_verifier === true,
    note: texte(o.note) ? o.note : undefined,
    ...(maintien === undefined ? {} : { maintien_ms: maintien }),
    ...(raccourci === undefined ? {} : { raccourci }),
    ...(touche === undefined ? {} : { touche }),
    ...(champ === undefined ? {} : { champ }),
    ...(vue === undefined ? {} : { vue }),
    ...(volet === undefined ? {} : { volet }),
    ...(cotes.moins ? { moins: cotes.moins } : {}),
    ...(cotes.plus ? { plus: cotes.plus } : {}),
    ...(o.large === true ? { large: true } : {}),
  };
}

function validerGroupesActions(brut: unknown, ou: string, erreurs: string[], avert: string[]): GroupeActions[] {
  if (brut === undefined) return [];
  if (!Array.isArray(brut)) {
    erreurs.push(`${ou} : liste de { titre, actions } attendue`);
    return [];
  }
  const groupes: GroupeActions[] = [];
  brut.forEach((g, i) => {
    const o = (typeof g === 'object' && g !== null ? g : {}) as Record<string, unknown>;
    if (!texte(o.titre) || o.titre.trim() === '' || !Array.isArray(o.actions) || !o.actions.every((a) => typeof a === 'string' && NOM_ACTION.test(a))) {
      erreurs.push(`${ou}[${i}] : { titre: texte, actions: [noms d'action] } attendu`);
      return;
    }
    if (groupes.some((x) => x.titre === o.titre)) {
      avert.push(`${ou}[${i}] : titre « ${o.titre} » déjà pris dans la page, groupe ignoré`);
      return;
    }
    const actions = [...new Set(o.actions as string[])];
    if (actions.length < o.actions.length) avert.push(`${ou}[${i}] : action en double, gardée une fois`);
    groupes.push({ titre: o.titre, actions });
  });
  return groupes;
}

/** Un champ inconnu est ignoré avec un avertissement : un fichier ancien ne casse rien. */
function validerSections(
  brut: unknown,
  ou: string,
  erreurs: string[],
  avert: string[],
  partages: Record<string, unknown>,
): Section[] {
  if (brut === undefined) return [];
  if (!Array.isArray(brut)) {
    erreurs.push(`${ou} : une liste de sections est attendue`);
    return [];
  }
  return brut.flatMap((o, i) => {
    // Un nom : la section partagée de la racine (`sections`), écrite une fois pour plusieurs pages.
    if (texte(o) && !(o in partages)) {
      erreurs.push(`${ou}[${i}] : section partagée « ${o} » absente de « sections »`);
      return [];
    }
    const section = ((texte(o) ? partages[o] : o) ?? {}) as Record<string, unknown>;
    const style = (section.style === undefined ? 'tuiles' : section.style) as StyleSection;
    if (!(STYLES_SECTION as readonly unknown[]).includes(style)) {
      erreurs.push(`${ou}[${i}].style : ${STYLES_SECTION.join(', ')} attendu`);
      return [];
    }
    // La ligne se dessine dans la tête du tableau : il n'y en a qu'une, en premier.
    if (style === 'ligne' && i > 0) {
      erreurs.push(`${ou}[${i}] : une section « ligne » ne peut être que la première`);
      return [];
    }
    const tuiles: Tuile[] = [];
    (Array.isArray(section.tuiles) ? section.tuiles : []).forEach((t, j) => {
      const x = (typeof t === 'string' ? { champ: t } : (t ?? {})) as Record<string, unknown>;
      const lieu = `${ou}[${i}].tuiles[${j}]`;
      if (!texte(x.champ)) {
        erreurs.push(`${lieu} : « champ » attendu`);
        return;
      }
      if (!CHAMPS_PAR_ID.has(x.champ) && !(TUILES_SPECIALES as readonly string[]).includes(x.champ)) {
        avert.push(`${lieu} : champ « ${x.champ} » inconnu, ignoré`);
        return;
      }
      if (x.action !== undefined && !texte(x.action)) erreurs.push(`${lieu}.action : texte attendu`);
      // Un voyant est allumé ou éteint : il ne sait pas montrer un nombre ni un texte.
      const format = CHAMPS_PAR_ID.get(x.champ)?.format;
      if (style === 'voyants' && !(FORMATS_VOYANT as readonly (string | undefined)[]).includes(format)) {
        erreurs.push(`${lieu} : « ${x.champ} » n'est pas un état tout-ou-rien, il ne va pas dans une section « voyants »`);
        return;
      }
      if (x.trace === true && style !== 'tuiles') erreurs.push(`${lieu}.trace : une courbe ne va que dans une section « tuiles »`);
      // La ligne de tête n'a pas de coin d'appui : elle n'envoie rien.
      if (x.action !== undefined && (style === 'ligne' || STYLES_DESSIN.includes(style))) erreurs.push(`${lieu}.action : ${style === 'ligne' ? 'la ligne de tête' : 'un dessin'} n'envoie pas d'action`);
      tuiles.push({ champ: x.champ, ...(texte(x.action) ? { action: x.action } : {}), ...(x.trace === true ? { trace: true } : {}) });
    });
    return [{ titre: texte(section.titre) ? section.titre : `Info ${i + 1}`, style, tuiles }];
  });
}

/** Valide un objet lu depuis boutons.json ; ne lève jamais. */
export function validerBoutons(brut: unknown): ResultatValidation {
  const erreurs: string[] = [];
  const avert: string[] = [];
  const racine = brut as { modes?: Record<string, unknown> } | null;
  if (typeof racine !== 'object' || racine === null || typeof racine.modes !== 'object' || racine.modes === null) {
    return { ok: false, erreurs: ['« modes » manquant à la racine'] };
  }
  const modes = {} as Record<Mode, PageMode>;
  const dejaRangees = new Map<string, Mode>();
  const brutPartages = (racine as { sections?: unknown }).sections;
  const partages = (typeof brutPartages === 'object' && brutPartages !== null && !Array.isArray(brutPartages) ? brutPartages : {}) as Record<string, unknown>;
  // Les groupes partagés (#58) : Ship et Power, écrits une fois pour les pages de vaisseau.
  const brutGroupes = (racine as { groupes?: unknown }).groupes;
  const groupesPartages = (typeof brutGroupes === 'object' && brutGroupes !== null && !Array.isArray(brutGroupes) ? brutGroupes : {}) as Record<string, unknown>;
  // Une page d'un mode qui n'existe plus (la page combat avant #28) est ignorée, et dite.
  for (const cle of Object.keys(racine.modes)) {
    if (!(MODES as readonly string[]).includes(cle)) avert.push(`modes.${cle} : mode inconnu, page ignorée (modes : ${MODES.join(', ')})`);
  }
  for (const m of MODES) {
    const p = racine.modes[m] as Record<string, unknown> | undefined;
    if (!p || typeof p !== 'object') {
      erreurs.push(`modes.${m} : page manquante`);
      continue;
    }
    const colonne = Array.isArray(p.colonne) ? p.colonne : [];
    if (colonne.length > 4) avert.push(`modes.${m}.colonne : seuls les quatre premiers boutons s'affichent`);
    const page: PageMode = {
      titre: texte(p.titre) ? p.titre : m,
      colonne: colonne
        .slice(0, 4)
        .map((b, i) => validerBouton(b, `modes.${m}.colonne[${i}]`, erreurs, avert))
        .filter((b): b is Bouton => !!b),
      disposition: p.disposition === 'maquette' ? 'maquette' : 'grille',
      infos: validerSections(p.infos, `modes.${m}.infos`, erreurs, avert, partages),
      categories: [],
      groupesActions: validerGroupesActions(p.groupes_actions, `modes.${m}.groupes_actions`, erreurs, avert),
    };
    if (p.categories !== undefined && (!Array.isArray(p.categories) || !p.categories.every(texte))) {
      erreurs.push(`modes.${m}.categories : liste de noms de catégorie attendue`);
    } else {
      for (const c of (p.categories as string[] | undefined) ?? []) {
        if (dejaRangees.has(c)) avert.push(`modes.${m}.categories : « ${c} » est déjà dans ${dejaRangees.get(c)}, ignorée ici`);
        else {
          dejaRangees.set(c, m);
          page.categories.push(c);
        }
      }
    }
    if (page.disposition === 'maquette') {
      const e = (p.emplacements ?? {}) as Record<string, unknown>;
      page.emplacements = {};
      for (const [cle, b] of Object.entries(e)) {
        if (!(EMPLACEMENTS_MAQUETTE as readonly string[]).includes(cle)) {
          avert.push(`modes.${m}.emplacements.${cle} : emplacement inconnu, ignoré`);
          continue;
        }
        const v = validerBouton(b, `modes.${m}.emplacements.${cle}`, erreurs, avert);
        if (v) page.emplacements[cle as Emplacement] = v;
      }
    } else {
      const g = Array.isArray(p.groupes) ? p.groupes : [];
      page.groupes = g.map((gr, i) => {
        // Un nom : le groupe partagé de la racine (`groupes`).
        if (texte(gr) && !(gr in groupesPartages)) erreurs.push(`modes.${m}.groupes[${i}] : groupe partagé « ${gr} » absent de « groupes »`);
        const o = ((texte(gr) ? groupesPartages[gr] : gr) ?? {}) as Record<string, unknown>;
        const visible = o.visible === undefined ? undefined : validerVoyant(o.visible, `modes.${m}.groupes[${i}].visible`, erreurs);
        if (o.couleur !== undefined && !(COULEURS_GROUPE as readonly unknown[]).includes(o.couleur)) erreurs.push(`modes.${m}.groupes[${i}].couleur : ${COULEURS_GROUPE.join(', ')} attendu`);
        return {
          titre: texte(o.titre) ? o.titre : '',
          ...((COULEURS_GROUPE as readonly unknown[]).includes(o.couleur) ? { couleur: o.couleur as CouleurGroupe } : {}),
          ...(visible ? { visible } : {}),
          boutons: (Array.isArray(o.boutons) ? o.boutons : [])
            .map((b, j) => validerBouton(b, `modes.${m}.groupes[${i}].boutons[${j}]`, erreurs, avert))
            .filter((b): b is Bouton => !!b),
        };
      });
    }
    modes[m] = page;
  }
  const inconnue = (racine as { categorie_inconnue?: unknown }).categorie_inconnue;
  let categorieInconnue: Mode = 'vol';
  if (inconnue !== undefined) {
    if ((MODES as readonly unknown[]).includes(inconnue)) categorieInconnue = inconnue as Mode;
    else erreurs.push(`categorie_inconnue : un mode attendu (${MODES.join(', ')})`);
  }
  const volets: Record<string, Groupe> = {};
  for (const [nom, brutVolet] of Object.entries((racine as { volets?: Record<string, unknown> }).volets ?? {})) {
    if (nom.startsWith('$')) continue;
    const o = (typeof brutVolet === 'object' && brutVolet !== null ? brutVolet : {}) as Record<string, unknown>;
    if (o.couleur !== undefined && !(COULEURS_GROUPE as readonly unknown[]).includes(o.couleur)) erreurs.push(`volets.${nom}.couleur : ${COULEURS_GROUPE.join(', ')} attendu`);
    volets[nom] = {
      titre: texte(o.titre) ? o.titre : nom,
      ...((COULEURS_GROUPE as readonly unknown[]).includes(o.couleur) ? { couleur: o.couleur as CouleurGroupe } : {}),
      boutons: (Array.isArray(o.boutons) ? o.boutons : [])
        .map((b, j) => validerBouton(b, `volets.${nom}.boutons[${j}]`, erreurs, avert))
        .filter((b): b is Bouton => !!b),
    };
  }
  const config: ConfigBoutons = { modes, volets, categorieInconnue };
  if (erreurs.length) return { ok: false, erreurs };
  for (const { id, bouton } of tousLesBoutons(config)) {
    if (bouton.volet && !Object.hasOwn(volets, bouton.volet)) erreurs.push(`${id}.volet : « ${bouton.volet} » absent de « volets »`);
  }
  if (erreurs.length) return { ok: false, erreurs };
  return { ok: true, config, avertissements: avert };
}

/**
 * Les actions de la liste du jeu rangées dans une page, par catégorie, dans l'ordre
 * de la page puis du jeu. Une catégorie qu'aucune page ne nomme va dans
 * `categorieInconnue` : rien de ce que le jeu accepte ne reste sans bouton.
 */
export function actionsDeLaPage<A extends { action_name: string; category: string }>(
  c: ConfigBoutons,
  mode: Mode,
  liste: readonly A[],
): Array<{ categorie: string; actions: A[] }> {
  const rangees = new Set(MODES.flatMap((m) => c.modes[m].categories));
  const parCategorie = new Map<string, A[]>();
  for (const a of liste) {
    const page = rangees.has(a.category) ? undefined : c.categorieInconnue;
    if (page !== undefined && page !== mode) continue;
    if (page === undefined && !c.modes[mode].categories.includes(a.category)) continue;
    const l = parCategorie.get(a.category) ?? [];
    l.push(a);
    parCategorie.set(a.category, l);
  }
  const ordre = c.modes[mode].categories;
  // Les groupes d'abord, dans l'ordre du fichier, avec les seules actions que le jeu a listées.
  const parNom = new Map(liste.map((a) => [a.action_name, a]));
  const groupes = c.modes[mode].groupesActions
    .map((g) => ({ categorie: `${PREFIXE_GROUPE}${g.titre}`, actions: g.actions.flatMap((n) => parNom.get(n) ?? []) }))
    .filter((g) => g.actions.length > 0);
  return [
    ...groupes,
    ...[...parCategorie]
      .sort(([a], [b]) => (ordre.includes(a) ? ordre.indexOf(a) : 999) - (ordre.includes(b) ? ordre.indexOf(b) : 999) || a.localeCompare(b))
      .map(([categorie, actions]) => ({ categorie, actions })),
  ];
}

/** Les noms d'actions des groupes que la liste du jeu ne contient pas : nom mal écrit, ou retiré du jeu. */
export function actionsDeGroupeAbsentes(c: ConfigBoutons, liste: readonly { action_name: string }[]): string[] {
  const connues = new Set(liste.map((a) => a.action_name));
  return [...new Set(MODES.flatMap((m) => c.modes[m].groupesActions.flatMap((g) => g.actions)))].filter((n) => !connues.has(n));
}

/** Un bouton et ses côtés (#86), chacun avec son identifiant. */
export function avecCotes(id: string, bouton: Bouton): Array<{ id: string; bouton: Bouton }> {
  return [
    { id, bouton },
    ...(bouton.moins ? [{ id: `${id}/moins`, bouton: bouton.moins }] : []),
    ...(bouton.plus ? [{ id: `${id}/plus`, bouton: bouton.plus }] : []),
  ];
}

/** Tous les boutons d'une configuration, avec un identifiant stable pour les voyants. */
export function tousLesBoutons(c: ConfigBoutons): Array<{ id: string; bouton: Bouton }> {
  const sortie: Array<{ id: string; bouton: Bouton }> = [];
  for (const m of MODES) {
    const p = c.modes[m];
    p.colonne.forEach((b, i) => sortie.push({ id: `${m}/colonne/${i}`, bouton: b }));
    for (const [cle, b] of Object.entries(p.emplacements ?? {})) if (b) sortie.push({ id: `${m}/${cle}`, bouton: b });
    p.groupes?.forEach((g, i) => g.boutons.forEach((b, j) => sortie.push(...avecCotes(`${m}/g${i}/${j}`, b))));
  }
  for (const [nom, v] of Object.entries(c.volets)) v.boutons.forEach((b, j) => sortie.push(...avecCotes(`volet/${nom}/${j}`, b)));
  return sortie;
}
