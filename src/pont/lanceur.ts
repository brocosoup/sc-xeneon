// La fenêtre de lancement (#50) : choisir le rôle et régler l'adresse du pont sans éditer
// config.local.json à la main. Ici, tout ce qui ne dépend pas d'Electron : lire et écrire
// `reseau`, `distant`, le dossier du jeu et la passphrase (#80), retenir le dernier rôle, la
// page du formulaire et sa lecture.
//
// Ni un jeton ni la passphrase ne sont rendus dans la page ou cités dans un message : la page
// dit seulement s'il y en a un, et d'où vient la passphrase.
//
// La page n'a ni JavaScript ni accès à Node : elle soumet un formulaire vers une adresse
// qui n'existe pas, que la coquille intercepte avant toute requête (will-navigate).

import fs from 'node:fs';
import path from 'node:path';
import { estIPv4Privee, PORT_RESEAU, verifierJeton } from '../commun/reseau';
import { ATTRIBUTS_LIVE, DOSSIER_LIVE, dossierDuJeu, lirePassphraseJeu, PASSPHRASE_MAX, trouverAttributs, verifierPassphrase } from './config';
import { nouveauJeton } from './serveur-interface';

export type Role = 'local' | 'pont' | 'distant';
const ROLES: readonly Role[] = ['local', 'pont', 'distant'];

/** L'argument qui lance chaque rôle : ceux de la ligne de commande de l'exe. */
export const DRAPEAU_ROLE: Record<Role, string> = { local: '--local', pont: '--pont-reseau', distant: '--distant' };

/** Où le formulaire se soumet. `.invalid` ne résout jamais (RFC 2606), et rien n'y part. */
export const ORIGINE_LANCEUR = 'http://lanceur.invalid';

/**
 * L'exe installé ouvre le lanceur quand aucun argument ne nomme un rôle ; `--lanceur` le
 * demande partout. Une capture ou une simulation de banc ne l'ouvrent jamais d'elles-mêmes.
 */
export function veutLanceur(args: readonly string[], empaquete: boolean): boolean {
  if (args.includes('--lanceur')) return true;
  const nomme = ['--local', '--distant', '--pont-reseau', '--capture', '--simu'];
  return empaquete && !args.some((a) => nomme.includes(a));
}

/**
 * Les arguments de la relance dans un rôle : le chemin de l'appli hors de l'exe installé,
 * l'argument du rôle, et ce qu'un banc avait donné (simulation, dossier de données).
 */
export function argumentsRelance(role: Role, args: readonly string[], cheminAppli?: string): string[] {
  const garde = args.filter((a) => a === '--simu' || a.startsWith('--user-data-dir='));
  return [...(cheminAppli === undefined ? [] : [cheminAppli]), DRAPEAU_ROLE[role], ...garde];
}

type Local = Record<string, unknown>;

/** config.local.json tel qu'il est, sans le valider : absent, il est vide. */
export function lireLocal(fichier: string): { local: Local } | { erreur: string } {
  let texte: string;
  try {
    texte = fs.readFileSync(fichier, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { local: {} };
    return { erreur: 'The settings file cannot be read.' };
  }
  try {
    const v: unknown = JSON.parse(texte.replace(/^\uFEFF/, ''));
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return { local: v as Local };
  } catch {
    // même message : le contenu ne se cite pas, il peut porter un jeton
  }
  return { erreur: 'The settings file is not valid JSON: fix it or delete it.' };
}

/** Écrit à côté puis renomme : un arrêt en cours d'écriture ne laisse pas un fichier tronqué. */
function ecrireLocal(fichier: string, local: Local): void {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const provisoire = `${fichier}.tmp`;
  fs.writeFileSync(provisoire, `${JSON.stringify(local, null, 2)}\n`);
  fs.renameSync(provisoire, fichier);
}

/**
 * Ce qui peut revenir dans le champ « Bridge IP » après un refus : une forme d'adresse,
 * rien d'autre. L'URL collée porte le jeton, et un jeton collé dans le mauvais champ en
 * est un : ni l'un ni l'autre ne se réaffiche.
 */
export function saisieAffichable(hote: string): string {
  const h = lireCollage(hote).hote;
  return /^[0-9.]{1,15}$/.test(h) ? h : '';
}

const objet = (v: unknown): Local => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Local) : {});
const jetonValide = (v: unknown): v is string => verifierJeton(v) === undefined;

const fichierRole = (dossier: string) => path.join(dossier, 'lanceur.json');

function roleRetenu(dossier: string): Role | undefined {
  try {
    const r = objet(JSON.parse(fs.readFileSync(fichierRole(dossier), 'utf8'))).role;
    return ROLES.find((x) => x === r);
  } catch {
    return undefined;
  }
}

/** Le rôle du dernier Start, pour le présélectionner. Rien de secret dans ce fichier. */
export function dernierRole(dossier: string): Role {
  return roleRetenu(dossier) ?? 'local';
}

export function retenirRole(dossier: string, role: Role): void {
  try {
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(fichierRole(dossier), `${JSON.stringify({ role })}\n`);
  } catch {
    // un confort : son échec ne bloque pas le lancement
  }
}

export type SourcePasscode = 'environnement' | 'enregistre' | 'jeu' | 'aucun';

/** Le chemin enregistré, ou '' pour celui par défaut. */
const attributsEnregistres = (local: Local): string => {
  const a = objet(local.jeu).attributs;
  return typeof a === 'string' ? a.trim() : '';
};

/** D'où viendra la passphrase, dans l'ordre de chargerConfig. */
function sourcePasscode(local: Local, attributsDefaut: string, env: NodeJS.ProcessEnv): SourcePasscode {
  if (env.SC_TELEMETRY_PASSPHRASE?.trim()) return 'environnement';
  if (typeof local.passphrase === 'string' && local.passphrase.trim()) return 'enregistre';
  return lirePassphraseJeu(attributsEnregistres(local) || attributsDefaut) ? 'jeu' : 'aucun';
}

/**
 * Le rôle à lancer sans passer par la fenêtre (#85) : celui du dernier Start, si ses réglages
 * tiennent encore. Passphrase introuvable, PC du jeu sans adresse ou sans jeton, adresse de
 * LAN qui a changé, fichier illisible : `undefined`, et la fenêtre s'ouvre.
 */
export function roleDirect(
  dossier: string,
  fichier: string,
  adresses: readonly string[],
  attributsDefaut = ATTRIBUTS_LIVE,
  env: NodeJS.ProcessEnv = process.env,
): Role | undefined {
  const role = roleRetenu(dossier);
  const lu = lireLocal(fichier);
  if (!role || 'erreur' in lu) return undefined;
  const { local } = lu;
  if (role === 'distant') {
    const d = objet(local.distant);
    return typeof d.hote === 'string' && estIPv4Privee(d.hote) && jetonValide(d.jeton) ? role : undefined;
  }
  if (role === 'pont') {
    const r = objet(local.reseau);
    if (typeof r.ecoute !== 'string' || !adresses.includes(r.ecoute) || !jetonValide(r.jeton)) return undefined;
  }
  return sourcePasscode(local, attributsDefaut, env) === 'aucun' ? undefined : role;
}

/** Ce qui peut revenir dans « Game folder » après un refus : un chemin, jamais un passcode collé là par erreur. */
export function dossierAffichable(dossier: string): string {
  return /^[A-Za-z]:[\\/]/.test(dossier) ? dossier : '';
}

/** Ce que la page montre. Les jetons et la passphrase n'y sont que par leur présence. */
export interface Vue {
  role: Role;
  /** Les adresses de LAN de cette machine, pour « Listen on ». */
  adresses: string[];
  ecoute: string;
  jetonPont: boolean;
  hote: string;
  jetonDistant: boolean;
  /** Le dossier du jeu enregistré ; '' : celui par défaut. */
  dossier: string;
  passcode: SourcePasscode;
  message?: { texte: string; erreur: boolean };
  /** Un test est en cours : le formulaire est figé, sa page va être remplacée. */
  occupe?: boolean;
}

/** Ce que le joueur avait saisi, à remettre dans la page. */
export interface Saisie {
  ecoute?: string;
  hote?: string;
  dossier?: string;
}

export function construireVue(
  fichier: string,
  adresses: string[],
  role: Role,
  saisie: Saisie = {},
  message?: Vue['message'],
  attributsDefaut = ATTRIBUTS_LIVE,
  env: NodeJS.ProcessEnv = process.env,
): Vue {
  const lu = lireLocal(fichier);
  const local = 'local' in lu ? lu.local : {};
  const reseau = objet(local.reseau);
  const distant = objet(local.distant);
  const ecouteLue = typeof reseau.ecoute === 'string' ? reseau.ecoute : '';
  const voulue = saisie.ecoute ?? ecouteLue;
  return {
    role,
    adresses,
    ecoute: adresses.includes(voulue) ? voulue : (adresses[0] ?? ''),
    jetonPont: jetonValide(reseau.jeton),
    hote: saisie.hote !== undefined ? saisieAffichable(saisie.hote) : typeof distant.hote === 'string' && estIPv4Privee(distant.hote) ? distant.hote : '',
    jetonDistant: jetonValide(distant.jeton),
    // Une saisie qui ne se réaffiche pas laisse la place au dossier enregistré : un champ vide
    // le retirerait au geste suivant.
    dossier: dossierAffichable(saisie.dossier ?? '') || dossierDuJeu(attributsEnregistres(local)),
    passcode: sourcePasscode(local, attributsDefaut, env),
    message: message ?? ('erreur' in lu ? { texte: lu.erreur, erreur: true } : undefined),
  };
}

const PASSCODE: Record<SourcePasscode, string> = {
  environnement: 'set by SC_TELEMETRY_PASSPHRASE',
  enregistre: 'saved here',
  jeu: "found in the game's files",
  aucun: 'not found: set the folder, or paste it',
};

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** La page du lanceur. Textes à l'écran en anglais. */
export function htmlLanceur(v: Vue): string {
  const coche = (r: Role) => (v.role === r ? ' checked' : '');
  const options = v.adresses.map((a) => `<option${a === v.ecoute ? ' selected' : ''}>${echapper(a)}</option>`).join('');
  const liste = v.adresses.length ? `<select name="ecoute">${options}</select>` : '<span class="doux">no LAN address on this PC</span>';
  const message = v.message ? `<p class="message${v.message.erreur ? ' erreur' : ''}">${echapper(v.message.texte)}</p>` : '';
  return `<!doctype html><meta charset="utf-8"><title>sc-xeneon</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:18px 22px;background:#0b0d10;color:#e8eaed;font:14px/1.4 system-ui,sans-serif}
h1{margin:0 0 12px;font-size:17px;font-weight:600;letter-spacing:.06em}
label.role{display:flex;align-items:baseline;gap:10px;margin-top:12px;font-weight:600;cursor:pointer}
label.role small,.doux{font-weight:400;color:#9aa0a6}
.champs{display:grid;grid-template-columns:86px 1fr;gap:8px 10px;align-items:center;margin:8px 0 0 26px}
input[type=text],input[type=password],select{width:100%;padding:6px 8px;background:#15181d;color:#e8eaed;border:1px solid #2c3138;border-radius:6px;font:inherit}
input:focus,select:focus{outline:1px solid #f08c20}
.ligne{display:flex;align-items:center;gap:8px}
button{padding:6px 12px;background:#1c2027;color:#e8eaed;border:1px solid #2c3138;border-radius:6px;font:inherit;cursor:pointer}
button:hover{border-color:#f08c20}
button.principal{display:block;margin:18px auto 0;padding:9px 44px;background:#f08c20;border-color:#f08c20;color:#0b0d10;font-weight:700;letter-spacing:.06em}
button.cache{position:absolute;left:-9999px}
fieldset{margin:18px 0 0;padding:10px 0 0;border:0;border-top:1px solid #2c3138}
fieldset .titre{font-weight:600}
fieldset .champs{margin-left:0}
.ligne input{flex:1;min-width:0}
.ligne button{white-space:nowrap}
form[inert] button,form[inert] input,form[inert] select{opacity:.5}
.absent{color:#f0a060}
.message{margin:14px 0 0;padding:8px 10px;border-radius:6px;background:#15181d;color:#9ad29a}
.message.erreur{color:#f0a060}
</style>
<h1>sc-xeneon</h1>
<form method="get" action="${ORIGINE_LANCEUR}/go"${v.occupe ? ' inert' : ''}>
<button class="cache" name="geste" value="demarrer" tabindex="-1">Start</button>
<label class="role"><input type="radio" name="role" value="local"${coche('local')}>This PC <small>game and screen here</small></label>
<label class="role"><input type="radio" name="role" value="pont"${coche('pont')}>Game PC bridge <small>phone, OBS, other PC</small></label>
<div class="champs">
<span>Listen on</span>${liste}
<span>Token</span><span class="ligne"><span class="doux">${v.jetonPont ? 'saved' : 'none yet'}</span><button name="geste" value="nouveau">New</button><button name="geste" value="copier">Copy URL</button></span>
</div>
<label class="role"><input type="radio" name="role" value="distant"${coche('distant')}>Remote screen <small>game on another PC</small></label>
<div class="champs">
<span>Bridge IP</span><input type="text" name="hote" value="${echapper(v.hote)}" placeholder="192.168.1.61, or the copied URL" autocomplete="off" spellcheck="false">
<span>Token</span><input type="password" name="jeton" placeholder="${v.jetonDistant ? 'saved — leave empty to keep it' : 'paste it, or paste the URL above'}" autocomplete="off">
</div>
<fieldset>
<span class="titre">Game on this PC</span>
<div class="champs">
<span>Folder</span><span class="ligne"><input type="text" name="dossier" value="${echapper(v.dossier)}" placeholder="${echapper(DOSSIER_LIVE)}" autocomplete="off" spellcheck="false"><button name="geste" value="parcourir">Browse…</button></span>
<span>Passcode</span><span class="ligne"><input type="password" name="passcode" maxlength="${PASSPHRASE_MAX}" placeholder="${v.passcode === 'aucun' ? 'paste it from the game options' : 'leave empty to keep it'}" autocomplete="off">${v.passcode === 'enregistre' ? '<button name="geste" value="oublier">Forget</button>' : ''}</span>
<span></span><span class="ligne"><span class="${v.passcode === 'aucun' ? 'absent' : 'doux'}" style="flex:1">${PASSCODE[v.passcode]}</span><button name="geste" value="tester">Test connection</button></span>
</div>
</fieldset>
${message}
<button class="principal" name="geste" value="demarrer">Start</button>
</form>`;
}

const GESTES = ['demarrer', 'nouveau', 'copier', 'parcourir', 'oublier', 'tester'] as const;

export interface Demande {
  geste: (typeof GESTES)[number];
  role: Role;
  ecoute: string;
  hote: string;
  jeton: string;
  /** Le dossier du jeu tel que saisi ; '' : celui par défaut. */
  dossier: string;
  /** La passphrase saisie ; '' : garder celle qu'on a. */
  passcode: string;
}

/** La soumission du formulaire, ou `undefined` pour toute autre adresse. */
export function lireDemande(url: string): Demande | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  if (u.origin !== ORIGINE_LANCEUR) return undefined;
  const p = u.searchParams;
  const geste = GESTES.find((g) => g === p.get('geste'));
  const role = p.get('role');
  if (!geste) return undefined;
  return {
    geste,
    role: ROLES.includes(role as Role) ? (role as Role) : 'local',
    ecoute: p.get('ecoute') ?? '',
    hote: (p.get('hote') ?? '').trim(),
    jeton: (p.get('jeton') ?? '').trim(),
    dossier: (p.get('dossier') ?? '').trim().replace(/^"(.*)"$/, '$1'),
    passcode: (p.get('passcode') ?? '').trim(),
  };
}

/** « Bridge IP » accepte l'adresse seule, ou l'URL copiée sur le PC du jeu, qui porte aussi le jeton. */
export function lireCollage(texte: string): { hote: string; jeton?: string } {
  const t = texte.trim();
  if (/^https?:\/\//i.test(t)) {
    try {
      const u = new URL(t);
      return { hote: u.hostname, jeton: u.searchParams.get('jeton') ?? undefined };
    } catch {
      return { hote: t };
    }
  }
  return { hote: t.replace(/:\d{1,5}$/, '') };
}

export type Resultat =
  | { ok: true; info: string; saisie: Saisie; lancer?: Role; lien?: string; tester?: true }
  | { ok: false; erreur: string };

/** Un refus vide le champ de la passphrase, qui ne se réaffiche jamais : le dire. */
const nonEnregistre = (d: Demande): string => (d.passcode ? ' The passcode was not saved: paste it again.' : '');

/**
 * Le dossier du jeu et la passphrase saisis, posés dans `jeu.attributs` et `passphrase` (#80).
 * Un champ inchangé n'écrit rien. Les refus ne citent jamais la passphrase.
 */
function reglerJeu(d: Demande, local: Local): { local: Local; change: boolean } | { erreur: string } {
  const suite: Local = { ...local };
  let change = false;
  if (d.geste !== 'oublier' && d.passcode && verifierPassphrase(d.passcode)) return { erreur: `Passcode: up to ${PASSPHRASE_MAX} characters, without accents.` };
  const ancien = attributsEnregistres(local);
  if (d.dossier !== dossierDuJeu(ancien)) {
    const { attributs: _, ...jeu } = objet(local.jeu);
    if (d.dossier) {
      const attributs = trouverAttributs(d.dossier);
      if (!attributs) return { erreur: 'Folder: no game settings there. Pick the LIVE folder of StarCitizen, and start the game once.' + nonEnregistre(d) };
      suite.jeu = { ...jeu, attributs };
    } else if (Object.keys(jeu).length) suite.jeu = jeu;
    else delete suite.jeu;
    change = true;
  }
  if (d.geste === 'oublier') {
    delete suite.passphrase;
    change = true;
  } else if (d.passcode && d.passcode !== local.passphrase) {
    suite.passphrase = d.passcode;
    change = true;
  }
  return { local: suite, change };
}

/**
 * Applique une demande à config.local.json : seules les clés `reseau`, `distant`, `passphrase`
 * et `jeu.attributs` changent. « Remote screen » ne touche pas aux deux dernières : le jeu est ailleurs.
 * `lien` (Copy URL) porte le jeton : il va au presse-papiers, jamais dans la page ni au journal.
 */
export function appliquer(d: Demande, fichier: string, adresses: readonly string[], tirer: () => string = nouveauJeton): Resultat {
  const lu = lireLocal(fichier);
  if ('erreur' in lu) {
    // Rien de saisi : ce PC se lance quand même, le fichier reste comme il est.
    if (d.geste === 'demarrer' && d.role === 'local' && !d.dossier && !d.passcode) return { ok: true, info: '', saisie: {}, lancer: 'local' };
    return { ok: false, erreur: lu.erreur };
  }
  let local = lu.local;

  if (d.geste === 'demarrer' && d.role === 'distant') {
    const colle = lireCollage(d.hote);
    if (!estIPv4Privee(colle.hote)) return { ok: false, erreur: 'Bridge IP: a private address like 192.168.1.61, or the URL copied on the game PC.' };
    const jeton = d.jeton || colle.jeton || objet(local.distant).jeton;
    if (!jetonValide(jeton)) return { ok: false, erreur: 'Token: paste the token, or the URL copied on the game PC.' };
    ecrireLocal(fichier, { ...local, distant: { hote: colle.hote, jeton } });
    return { ok: true, info: '', saisie: { hote: colle.hote }, lancer: 'distant' };
  }

  // Le jeu est sur ce PC : son dossier et sa passphrase s'enregistrent avec tous les autres gestes.
  const jeu = reglerJeu(d, local);
  if ('erreur' in jeu) return { ok: false, erreur: jeu.erreur };
  local = jeu.local;
  const reglage = d.geste === 'parcourir' || d.geste === 'oublier' || d.geste === 'tester';
  if (reglage || d.role === 'local') {
    if (jeu.change && (reglage || d.geste === 'demarrer')) ecrireLocal(fichier, local);
    const saisie = { ecoute: d.ecoute, hote: d.hote };
    if (d.geste === 'demarrer') return { ok: true, info: '', saisie, lancer: 'local' };
    if (d.geste === 'tester') return { ok: true, info: 'Testing the connection…', saisie, tester: true };
    if (d.geste === 'oublier') return { ok: true, info: 'Saved passcode removed.', saisie };
    if (d.geste === 'parcourir') return { ok: true, info: 'Game folder saved.', saisie };
  }

  // Le pont : Start, New et Copy URL posent tous `reseau`, avec un jeton fixe.
  if (!adresses.includes(d.ecoute) || !estIPv4Privee(d.ecoute)) return { ok: false, erreur: 'Listen on: pick the LAN address of this PC.' + nonEnregistre(d) };
  const ancien = objet(local.reseau).jeton;
  const jeton = d.geste !== 'nouveau' && jetonValide(ancien) ? ancien : tirer();
  ecrireLocal(fichier, { ...local, reseau: { ecoute: d.ecoute, jeton } });
  const saisie = { ecoute: d.ecoute, hote: d.hote };
  if (d.geste === 'nouveau') return { ok: true, info: 'New token saved. Phones, OBS and remote screens need the new URL. Restart the bridge to apply it.', saisie };
  if (d.geste === 'copier') {
    return { ok: true, info: 'URL copied. Paste it in an OBS browser source, or in “Bridge IP” on the other PC.', saisie, lien: `http://${d.ecoute}:${PORT_RESEAU}/?jeton=${jeton}` };
  }
  return { ok: true, info: '', saisie, lancer: 'pont' };
}
