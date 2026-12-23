// La fenêtre de lancement (#50) : choisir le rôle et régler l'adresse du pont sans éditer
// config.local.json à la main. Ici, tout ce qui ne dépend pas d'Electron : lire et écrire
// `reseau` et `distant`, retenir le dernier rôle, la page du formulaire et sa lecture.
//
// Le jeton n'est jamais rendu dans la page ni cité dans un message : la page dit seulement
// s'il y en a un. La passphrase du jeu n'entre pas ici.
//
// La page n'a ni JavaScript ni accès à Node : elle soumet un formulaire vers une adresse
// qui n'existe pas, que la coquille intercepte avant toute requête (will-navigate).

import fs from 'node:fs';
import path from 'node:path';
import { estIPv4Privee, PORT_RESEAU, verifierJeton } from '../commun/reseau';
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

/** Le rôle du dernier Start, pour le présélectionner. Rien de secret dans ce fichier. */
export function dernierRole(dossier: string): Role {
  try {
    const r = objet(JSON.parse(fs.readFileSync(fichierRole(dossier), 'utf8'))).role;
    return ROLES.includes(r as Role) ? (r as Role) : 'local';
  } catch {
    return 'local';
  }
}

export function retenirRole(dossier: string, role: Role): void {
  try {
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(fichierRole(dossier), `${JSON.stringify({ role })}\n`);
  } catch {
    // un confort : son échec ne bloque pas le lancement
  }
}

/** Ce que la page montre. Les jetons n'y sont que des booléens. */
export interface Vue {
  role: Role;
  /** Les adresses de LAN de cette machine, pour « Listen on ». */
  adresses: string[];
  ecoute: string;
  jetonPont: boolean;
  hote: string;
  jetonDistant: boolean;
  message?: { texte: string; erreur: boolean };
}

export function construireVue(
  fichier: string,
  adresses: string[],
  role: Role,
  saisie: { ecoute?: string; hote?: string } = {},
  message?: Vue['message'],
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
    message: message ?? ('erreur' in lu ? { texte: lu.erreur, erreur: true } : undefined),
  };
}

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
.message{margin:14px 0 0;padding:8px 10px;border-radius:6px;background:#15181d;color:#9ad29a}
.message.erreur{color:#f0a060}
</style>
<h1>sc-xeneon</h1>
<form method="get" action="${ORIGINE_LANCEUR}/go">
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
${message}
<button class="principal" name="geste" value="demarrer">Start</button>
</form>`;
}

export interface Demande {
  geste: 'demarrer' | 'nouveau' | 'copier';
  role: Role;
  ecoute: string;
  hote: string;
  jeton: string;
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
  const geste = p.get('geste');
  const role = p.get('role');
  if (geste !== 'demarrer' && geste !== 'nouveau' && geste !== 'copier') return undefined;
  return {
    geste,
    role: ROLES.includes(role as Role) ? (role as Role) : 'local',
    ecoute: p.get('ecoute') ?? '',
    hote: (p.get('hote') ?? '').trim(),
    jeton: (p.get('jeton') ?? '').trim(),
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
  | { ok: true; info: string; saisie: { ecoute?: string; hote?: string }; lancer?: Role; lien?: string }
  | { ok: false; erreur: string };

/**
 * Applique une demande à config.local.json : seules les clés `reseau` et `distant` changent.
 * `lien` (Copy URL) porte le jeton : il va au presse-papiers, jamais dans la page ni au journal.
 */
export function appliquer(d: Demande, fichier: string, adresses: readonly string[], tirer: () => string = nouveauJeton): Resultat {
  if (d.geste === 'demarrer' && d.role === 'local') return { ok: true, info: '', saisie: {}, lancer: 'local' };
  const lu = lireLocal(fichier);
  if ('erreur' in lu) return { ok: false, erreur: lu.erreur };
  const local = lu.local;

  if (d.geste === 'demarrer' && d.role === 'distant') {
    const colle = lireCollage(d.hote);
    if (!estIPv4Privee(colle.hote)) return { ok: false, erreur: 'Bridge IP: a private address like 192.168.1.61, or the URL copied on the game PC.' };
    const jeton = d.jeton || colle.jeton || objet(local.distant).jeton;
    if (!jetonValide(jeton)) return { ok: false, erreur: 'Token: paste the token, or the URL copied on the game PC.' };
    ecrireLocal(fichier, { ...local, distant: { hote: colle.hote, jeton } });
    return { ok: true, info: '', saisie: { hote: colle.hote }, lancer: 'distant' };
  }

  // Le pont : Start, New et Copy URL posent tous `reseau`, avec un jeton fixe.
  if (!adresses.includes(d.ecoute) || !estIPv4Privee(d.ecoute)) return { ok: false, erreur: 'Listen on: pick the LAN address of this PC.' };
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
